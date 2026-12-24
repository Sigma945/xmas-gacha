// 抽籤 Worker：POST /draw，由伺服器抽籤並寫入，主辦人的瀏覽器看不到也寫不了配對
// 設計：docs/superpowers/specs/2026-12-24-server-draw-design.md
import { SignJWT, createRemoteJWKSet, importPKCS8, jwtVerify } from 'jose'
import { draw, handOver } from '../../src/draw'
import { cors, drawWrites, json } from './lib'

type Env = { FIREBASE_SERVICE_ACCOUNT: string }
type ServiceAccount = { client_email: string, private_key: string, project_id: string }
type Doc = { name: string, updateTime: string, fields?: Record<string, { stringValue?: string }> }

// 給主辦人看的錯誤（中文）；其他錯誤一律回「沒有回應」
class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}
const NOT_HOST = '只有主辦人可以抽籤'
const CHANGED = '房間狀態已經改變，請重新整理頁面'
// 內部錯誤只用 name 標記哪一步失敗：紀錄只印 name，不印 message（可能含有金鑰片段或房間資料）
const fail = (step: string) => Object.assign(new Error(), { name: step })

// Firebase ID token 的公開金鑰（jose 會自己快取）
const jwks = createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'))

async function verifyUser(req: Request, projectId: string) {
  const token = req.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1]
  try {
    if (!token) throw fail('no-token')
    const { payload } = await jwtVerify(token, jwks, { issuer: `https://securetoken.google.com/${projectId}`, audience: projectId, algorithms: ['RS256'] })
    if (!payload.sub) throw fail('no-sub')
    return payload.sub
  } catch {
    throw new HttpError(401, '登入狀態失效，請重新整理頁面')
  }
}

// 服務帳號換 Google 存取權杖，快取到過期前 5 分鐘
let cached: { token: string, exp: number } | undefined
async function accessToken(sa: ServiceAccount) {
  if (cached && cached.exp - 300_000 > Date.now()) return cached.token
  const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/datastore' })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(sa.client_email)
    .setAudience('https://oauth2.googleapis.com/token')
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(await importPKCS8(sa.private_key, 'RS256'))
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  })
  if (!res.ok) throw fail(`token-${res.status}`)
  const { access_token, expires_in } = await res.json() as { access_token: string, expires_in: number }
  cached = { token: access_token, exp: Date.now() + expires_in * 1000 }
  return access_token
}

const str = (d: Doc, k: string) => d.fields?.[k]?.stringValue
const docId = (d: Doc) => d.name.slice(d.name.lastIndexOf('/') + 1)

async function drawRoom(req: Request, env: Env) {
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT) as ServiceAccount
  const uid = await verifyUser(req, sa.project_id)
  const { roomId } = await req.json().catch(() => ({})) as { roomId?: unknown }
  // 房間代碼是 Firestore 自動產生的英數字；其他格式當成房間不存在
  if (typeof roomId !== 'string' || !/^[A-Za-z0-9]{1,40}$/.test(roomId)) throw new HttpError(403, NOT_HOST)

  const token = await accessToken(sa)
  const base = `projects/${sa.project_id}/databases/(default)/documents`
  const firestore = (path: string, init?: RequestInit) =>
    fetch(`https://firestore.googleapis.com/v1/${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } })
  // 一頁最多 1000 筆，房間人數遠低於這個數字
  const list = async (name: string) => {
    const res = await firestore(`${base}/rooms/${roomId}/${name}?pageSize=1000`)
    if (!res.ok) throw fail(`list-${name}-${res.status}`)
    return ((await res.json() as { documents?: Doc[] }).documents ?? [])
  }

  const res = await firestore(`${base}/rooms/${roomId}`)
  if (res.status === 404) throw new HttpError(403, NOT_HOST)
  if (!res.ok) throw fail(`room-${res.status}`)
  const room = await res.json() as Doc
  if (str(room, 'hostUid') !== uid) throw new HttpError(403, NOT_HOST)
  if (str(room, 'status') !== 'locked') throw new HttpError(409, CHANGED)
  const gift = (str(room, 'mode') ?? 'people') === 'gift' // 舊房間沒有 mode，當成抽人模式

  const [members, exclusions, hints] = await Promise.all([list('members'), list('exclusions'), gift ? list('hints') : []])
  let result: Record<string, string>
  let received: Record<string, string> | null
  try {
    result = draw(members.map(docId), exclusions.map((d) => ({ a: str(d, 'a') ?? '', b: str(d, 'b') ?? '' })))
    received = gift ? handOver(result, Object.fromEntries(hints.map((d) => [docId(d), str(d, 'hint') ?? '']))) : null
  } catch (e) {
    throw new HttpError(422, (e as Error).message) // 互斥太多、有人沒填禮物：原文給主辦人看
  }

  const commit = await firestore(`${base}:commit`, { method: 'POST', body: JSON.stringify({ writes: drawWrites(base, roomId, result, received, room.updateTime) }) })
  if (!commit.ok) {
    const { error } = await commit.json().catch(() => ({})) as { error?: { status?: string } }
    // 房間在讀取後被改過，或結果已經寫過（連按兩次、網路重送）
    if (error?.status === 'FAILED_PRECONDITION' || error?.status === 'ALREADY_EXISTS') throw new HttpError(409, CHANGED)
    throw fail(`commit-${commit.status}`)
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const origin = req.headers.get('Origin')
    if (req.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: cors(origin, new Headers({ 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400' })),
      })
    }
    if (req.method !== 'POST' || new URL(req.url).pathname !== '/draw') return json(404, { error: '找不到這個服務' }, origin)
    try {
      await drawRoom(req, env)
      console.log(200)
      return json(200, { ok: true }, origin)
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500
      // Cloudflare 的紀錄只印狀態碼和錯誤類型，不印房間代碼、uid、配對、錯誤原文
      console.log(status, e instanceof HttpError ? '' : (e as Error).name)
      return json(status, { error: e instanceof HttpError ? e.message : '抽籤服務沒有回應，請稍後再試' }, origin)
    }
  },
}
