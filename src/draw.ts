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
