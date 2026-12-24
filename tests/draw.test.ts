import { test } from 'node:test'
import assert from 'node:assert/strict'
import { draw, handOver, isHint } from '../src/draw.ts'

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
