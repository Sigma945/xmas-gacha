import { test } from 'node:test'
import assert from 'node:assert/strict'
import { drawWrites, json } from '../worker/src/lib.ts'

test('抽籤寫入：結果不可覆寫，房間最後改成 drawn 並帶前提條件', () => {
  const w = drawWrites('projects/p/databases/(default)/documents', 'r1', { a: 'b', b: 'c', c: 'a' }, { b: 'ㄅ', c: 'ㄆ', a: 'ㄇ' }, '2026-12-26T00:00:00Z') as any[]
  assert.equal(w.length, 7)
  assert.deepEqual(w[0], { update: { name: 'projects/p/databases/(default)/documents/rooms/r1/results/a', fields: { receiverUid: { stringValue: 'b' } } }, currentDocument: { exists: false } })
  assert.ok(w.slice(3, 6).every((x) => x.update.name.includes('/received/') && x.currentDocument.exists === false))
  assert.deepEqual(w[6], { update: { name: 'projects/p/databases/(default)/documents/rooms/r1', fields: { status: { stringValue: 'drawn' } } }, updateMask: { fieldPaths: ['status'] }, currentDocument: { updateTime: '2026-12-26T00:00:00Z' } })
})

test('抽人模式沒有 received', () => {
  assert.equal(drawWrites('b', 'r1', { a: 'b', b: 'c', c: 'a' }, null, 't').length, 4)
})

test('錯誤回應也帶 CORS 標頭，陌生來源不帶', async () => {
  const r = json(403, { error: '只有主辦人可以抽籤' }, 'https://sigma945.github.io')
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), 'https://sigma945.github.io')
  assert.deepEqual(await r.json(), { error: '只有主辦人可以抽籤' })
  assert.equal(json(200, { ok: true }, 'https://evil.example').headers.get('Access-Control-Allow-Origin'), null)
})
