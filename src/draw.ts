// 抽籤：回傳 { 送禮者uid: 收禮者uid }
export type Exclusion = { a: string, b: string }

function randomInt(n: number) {
  const buf = new Uint32Array(1)
  const limit = Math.floor(0x100000000 / n) * n // 避免取餘數造成偏差
  do { crypto.getRandomValues(buf) } while (buf[0] >= limit)
  return buf[0] % n
}

function shuffle<T>(list: T[]) {
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// 能不能讓每個送禮者都配到不同的收禮者（二分圖完美配對，Kuhn 擴增路徑；人數少，O(n³) 綽綽有餘）
export function solvable(ids: string[], ok: (giver: string, receiver: string) => boolean) {
  const owner = new Map<string, string>() // 收禮者 → 目前配到的送禮者
  const assign = (g: string, seen: Set<string>): boolean => ids.some((r) => {
    if (!ok(g, r) || seen.has(r)) return false
    seen.add(r)
    const prev = owner.get(r)
    if (prev !== undefined && !assign(prev, seen)) return false
    owner.set(r, g)
    return true
  })
  return ids.every((g) => assign(g, new Set()))
}

export function draw(ids: string[], exclusions: Exclusion[] = [], maxTries = 5000): Record<string, string> {
  if (ids.length < 3) throw new Error('至少要 3 個人才能抽籤')
  const blocked = new Set(exclusions.flatMap(({ a, b }) => [`${a}|${b}`, `${b}|${a}`]))
  const ok = (g: string, r: string) => g !== r && !blocked.has(`${g}|${r}`)
  // 互斥名單只有主辦人看得到：每人最多 1 組互斥，主辦人就沒辦法用互斥強制指定配對（4 人房最多偏到五成）
  // 已移除成員的互斥、重複寫入的同一組不算
  const members = new Set(ids)
  const pairs = new Set(exclusions.filter(({ a, b }) => a !== b && members.has(a) && members.has(b)).map(({ a, b }) => [a, b].sort().join('|')))
  const people = [...pairs].flatMap((p) => p.split('|'))
  if (new Set(people).size < people.length) throw new Error('每個人最多只能設 1 組互斥')
  // 不讓任何人被縮到只剩 1 個對象（3 人房設了互斥就會這樣）
  if (ids.some((g) => ids.filter((r) => ok(g, r)).length < 2)) throw new Error('有人可以抽的對象少於 2 個，請減少互斥名單')
  // 抽籤 Worker 每次只有 10 毫秒 CPU：一般房間洗牌幾次就抽到，先洗牌；試 20 次都不行才檢查有沒有解（大房間檢查本身就要幾十毫秒），沒解就不用試滿 maxTries 次
  // ponytail: 有解但解很少時（例如每人都只剩 2 個對象），洗牌仍可能試滿 maxTries 次而超時；真的遇到再改成直接從配對結果隨機產生
  for (let t = 0; t < maxTries; t++) {
    if (t === 20 && !solvable(ids, ok)) throw new Error('抽不出符合條件的結果，請減少互斥名單')
    const receivers = shuffle(ids)
    if (ids.every((g, i) => ok(g, receivers[i]))) {
      return Object.fromEntries(ids.map((g, i) => [g, receivers[i]]))
    }
  }
  throw new Error('抽不出符合條件的結果，請減少互斥名單')
}

// 猜禮物模式：注音提示只收注音符號（ㄅ～ㄩ）、聲調和半形空白，至少一個注音；給 HTML pattern 用，不含 ^$
export const HINT_PATTERN = '[ㄅ-ㄩˊˇˋ˙ ]*[ㄅ-ㄩ][ㄅ-ㄩˊˇˋ˙ ]*'
const hintRe = new RegExp(`^(?:${HINT_PATTERN})$`, 'u')
export const isHint = (s: string) => s.length <= 20 && hintRe.test(s)

// 把每位送禮者的提示轉交給收禮者：回傳 { 收禮者uid: 提示 }
export function handOver(result: Record<string, string>, hints: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(result).map(([giver, receiver]) => {
    if (!hints[giver]) throw new Error('有人還沒填禮物')
    return [receiver, hints[giver]]
  }))
}
// 猜禮物模式的答案是自由填寫，寬鬆比對：只看文字和數字（去掉空白、標點，英文不分大小寫）
// 互相包含 → 猜中；有共同的字 → 差一點；其他 → 沒猜中
export type Verdict = 'hit' | 'close' | 'miss'
export function judge(answer: string | undefined, gift: string): Verdict {
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  const a = norm(answer ?? ''), g = norm(gift)
  if (!a || !g) return 'miss'
  if (a.includes(g) || g.includes(a)) return 'hit'
  return [...a].some((c) => g.includes(c)) ? 'close' : 'miss'
}
// 揭曉後保留 72 小時，之後由 GitHub Actions 每小時的排程（scripts/cleanup.ts）刪除整個房間
export const KEEP_HOURS = 72
export const deleteAt = (revealedAt: Date) => new Date(revealedAt.getTime() + KEEP_HOURS * 3_600_000)

// Firebase 免費方案的每日額度在太平洋時間午夜重置（台灣冬令下午 4 點、夏令下午 3 點）
const DAY = 86_400_000
const LA = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles', hourCycle: 'h23',
  year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
})
// 太平洋時間的時鐘讀數，當成 UTC 的毫秒數，方便直接加減
const laClock = (d: Date) => {
  const p = Object.fromEntries(LA.formatToParts(d).map((x) => [x.type, Number(x.value)]))
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
}
export function quotaResetAt(now = new Date()) {
  const clock = laClock(now)
  const midnight = Math.floor(clock / DAY) * DAY + DAY
  const t = now.getTime() + midnight - clock // 先用現在的時差換算
  return new Date(t + midnight - laClock(new Date(t))) // 午夜時差不同（日光節約時間切換當天）再修正
}
// 自己組字串：各瀏覽器格式化時夾的空白不一樣（Node 是 U+2009 細空白）
const TPE = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })
export function quotaMessage(now = new Date()) {
  const p = Object.fromEntries(TPE.formatToParts(quotaResetAt(now)).map((x) => [x.type, x.value]))
  return `今天的免費額度用完了，台灣時間 ${p.month}/${p.day} ${p.dayPeriod}${p.hour}:${p.minute} 左右恢復`
}
