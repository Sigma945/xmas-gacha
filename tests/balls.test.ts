import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stepBalls, HOMES, LIMIT, type Ball } from '../src/balls.ts'

// 固定種子的亂數，讓測試結果可重現
const seeded = (s: number) => () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32
const pile = (): Ball[] => HOMES.map(([x, y]) => ({ x, y, vx: 0, vy: 0 }))
const run = (balls: Ball[], seconds: number, agitate: boolean, rand: () => number) => {
  for (let t = 0; t < seconds; t += 1 / 30) stepBalls(balls, 1 / 30, agitate, rand)
}

test('攪動時小球會在機器裡到處跑，但不會跑出機器外', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const balls = pile(), rand = seeded(seed)
    let wander = 0
    for (let t = 0; t < 1.4; t += 1 / 30) {
      stepBalls(balls, 1 / 30, true, rand)
      for (const [i, b] of balls.entries()) {
        assert.ok(Math.hypot(b.x, b.y) <= LIMIT + 0.01)
        wander = Math.max(wander, Math.hypot(b.x - HOMES[i][0], b.y - HOMES[i][1]))
      }
    }
    assert.ok(wander > 40, `seed ${seed} 小球幾乎沒動`)
  }
})

test('停止攪動 0.8 秒後，小球落回機器下半部', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const balls = pile(), rand = seeded(seed)
    run(balls, 1.4, true, rand)
    run(balls, 0.8, false, rand)
    for (const b of balls) assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y))
    assert.ok(balls.reduce((s, b) => s + b.y, 0) / balls.length > 0, `seed ${seed} 沒有落下`)
  }
})

test('靜止球堆受重力不會再移動', () => {
  const balls = pile()
  run(balls, 1, false, Math.random)
  for (const [i, b] of balls.entries()) assert.ok(Math.hypot(b.x - HOMES[i][0], b.y - HOMES[i][1]) < 2)
})
