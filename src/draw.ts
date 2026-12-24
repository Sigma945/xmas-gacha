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
