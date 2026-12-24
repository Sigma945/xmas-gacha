import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deleteAt, draw, handOver, isHint, judge, quotaMessage, quotaResetAt, solvable } from '../src/draw.ts'

test('不會抽到自己、每人剛好收一份、遵守互斥', () => {
  const ids = ['a', 'b', 'c', 'd', 'e']
  for (let i = 0; i < 2000; i++) {
    const r = draw(ids, [{ a: 'a', b: 'b' }])
    assert.deepEqual(Object.values(r).sort(), ids)
    for (const g of ids) assert.notEqual(r[g], g)
    assert.notEqual(r.a, 'b')
    assert.notEqual(r.b, 'a')
  }
})
test('少於 3 人要報錯', () => assert.throws(() => draw(['a', 'b'])))
test('互斥到無解要報錯', () => assert.throws(() => draw(['a', 'b', 'c'], [{ a: 'a', b: 'b' }])))
test('有人可以抽的對象少於 2 個要報錯', () => {
  assert.throws(() => draw(['a', 'b', 'c'], [{ a: 'a', b: 'b' }]), /少於 2 個/)
})
test('檢查有沒有解', () => {
  const ids = ['a', 'b', 'c', 'd', 'e']
  const ok = (ex: string[][]) => (g: string, r: string) => g !== r && !ex.some(([x, y]) => (x === g && y === r) || (x === r && y === g))
  // a、b、c 互相互斥：三個人只能送給 d、e，沒解
  assert.equal(solvable(ids, ok([['a', 'b'], ['a', 'c'], ['b', 'c']])), false)
  assert.equal(solvable(ids, ok([])), true)
})
test('每人最多 1 組互斥：擋住主辦人用互斥指定配對', () => {
  // 6 人、8 組互斥：每人都還有 2～3 個對象，但所有合法配對都是 H 送 X（審查實測 2000/2000）
  const ex = [['H', 'A'], ['H', 'B'], ['H', 'C'], ['X', 'Y'], ['X', 'A'], ['X', 'C'], ['Y', 'B'], ['A', 'C']].map(([a, b]) => ({ a, b }))
  assert.throws(() => draw(['H', 'X', 'Y', 'A', 'B', 'C'], ex), /每個人最多只能設 1 組互斥/)
  assert.throws(() => draw(['a', 'b', 'c', 'd', 'e'], [{ a: 'a', b: 'b' }, { a: 'a', b: 'c' }]), /每個人最多只能設 1 組互斥/)
})
test('已移除成員的互斥、重複的互斥不算第 2 組', () => {
  // k 被移除後互斥還留著；a－b 重複寫了兩次
  const r = draw(['a', 'b', 'c', 'd'], [{ a: 'a', b: 'k' }, { a: 'a', b: 'b' }, { a: 'b', b: 'a' }])
  assert.ok(r.a !== 'b' && r.b !== 'a')
})
test('沒有互斥的 100 人房間 10 毫秒內抽完（抽籤 Worker 每次只有 10 毫秒 CPU）', () => {
  // 28 字元、依字母排序的 uid，跟 Firestore 列出成員的順序一樣
  const ids = Array.from({ length: 100 }, (_, i) => `u${String(i).padStart(27, '0')}`)
  draw(ids)
  const t = performance.now()
  draw(ids)
  assert.ok(performance.now() - t < 10, `${(performance.now() - t).toFixed(1)} ms`)
})
test('每人剛好 2 個對象、有解時照樣抽得出來', () => {
  const ex = [{ a: 'a', b: 'b' }, { a: 'c', b: 'd' }]
  for (let i = 0; i < 50; i++) {
    const r = draw(['a', 'b', 'c', 'd'], ex)
    for (const { a, b } of ex) assert.ok(r[a] !== b && r[b] !== a)
  }
})
test('注音提示：只收注音、聲調和半形空白，1–20 字', () => {
  for (const ok of ['ㄎㄧㄓㄖㄕ', 'ㄎㄜˇ ㄧˇ', 'ㄅ', 'ㄎ'.repeat(20)]) assert.ok(isHint(ok), ok)
  for (const bad of ['', '   ', 'ˇ ˋ', 'ㄎ一ㄓ', 'ㄎ　ㄧ', '保溫杯', 'abc', 'ㄎ'.repeat(21)]) assert.ok(!isHint(bad), bad)
})
test('提示轉交給收禮者', () => {
  assert.deepEqual(handOver({ a: 'b', b: 'c', c: 'a' }, { a: 'ㄅ', b: 'ㄆ', c: 'ㄇ' }), { b: 'ㄅ', c: 'ㄆ', a: 'ㄇ' })
})
test('有人沒填提示就不能轉交', () => {
  assert.throws(() => handOver({ a: 'b', b: 'c', c: 'a' }, { a: 'ㄅ', b: 'ㄆ' }), /還沒填禮物/)
})

test('猜禮物答案寬鬆比對：猜中／差一點／沒猜中', () => {
  assert.equal(judge('保溫杯', '保溫杯'), 'hit')
  assert.equal(judge(' 保溫 杯！', '保溫杯'), 'hit') // 空白、標點不算
  assert.equal(judge('iPhone', 'iphone'), 'hit') // 英文不分大小寫
  assert.equal(judge('不鏽鋼保溫杯', '保溫杯'), 'hit') // 互相包含
  assert.equal(judge('保溫瓶', '保溫杯'), 'close') // 有共同的字
  assert.equal(judge('熱水壺', '保溫杯'), 'miss')
  assert.equal(judge('杯，', '書，'), 'miss') // 共同的標點不算
  assert.equal(judge('！！', '保溫杯'), 'miss') // 只有標點等於沒填
  assert.equal(judge(undefined, '保溫杯'), 'miss')
})

test('揭曉後 72 小時刪除房間', () => {
  // 使用者的例子：12/25 17:30:08 揭曉 → 12/28 17:30:08 刪除
  assert.equal(deleteAt(new Date('2026-12-25T17:30:08+08:00')).getTime(), new Date('2026-12-28T17:30:08+08:00').getTime())
})

test('免費額度在下一個太平洋時間午夜重置', () => {
  const at = (now: string) => quotaResetAt(new Date(now)).toISOString()
  // 冬令：台灣下午 4 點；還沒到就是當天，過了就是隔天
  assert.equal(at('2026-12-25T10:00:00+08:00'), new Date('2026-12-25T16:00:00+08:00').toISOString())
  assert.equal(at('2026-12-25T20:00:00+08:00'), new Date('2026-12-26T16:00:00+08:00').toISOString())
  // 夏令：台灣下午 3 點
  assert.equal(at('2026-07-01T12:00:00+08:00'), new Date('2026-07-01T15:00:00+08:00').toISOString())
  // 日光節約時間切換當天凌晨（太平洋 01:30），下一個午夜已經是另一種時差
  assert.equal(at('2026-11-01T08:30:00Z'), '2026-11-02T08:00:00.000Z')
  assert.equal(at('2026-03-08T09:30:00Z'), '2026-03-09T07:00:00.000Z')
})

test('額度用完的提示帶出台灣時間的恢復日期和時間', () => {
  assert.equal(quotaMessage(new Date('2026-12-25T20:00:00+08:00')), '今天的免費額度用完了，台灣時間 12/26 下午4:00 左右恢復')
})
