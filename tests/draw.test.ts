import { test } from 'node:test'
import assert from 'node:assert/strict'
import { draw } from '../src/draw.ts'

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
