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

export function draw(ids: string[], exclusions: Exclusion[] = [], maxTries = 5000): Record<string, string> {
  if (ids.length < 3) throw new Error('至少要 3 個人才能抽籤')
  const blocked = new Set(exclusions.flatMap(({ a, b }) => [`${a}|${b}`, `${b}|${a}`]))
  for (let t = 0; t < maxTries; t++) {
    const receivers = shuffle(ids)
    if (ids.every((g, i) => g !== receivers[i] && !blocked.has(`${g}|${receivers[i]}`))) {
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
