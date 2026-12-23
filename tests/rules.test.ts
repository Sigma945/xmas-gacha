import { test, before, after } from 'node:test'
import { readFileSync } from 'node:fs'
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { doc, getDoc, getDocs, setDoc, updateDoc, collection, writeBatch } from 'firebase/firestore'

let env: RulesTestEnvironment
const as = (uid: string) => env.authenticatedContext(uid).firestore()
const ref = (uid: string, ...p: string[]) => doc(as(uid), 'rooms', 'r1', ...p)
const status = (uid: string, s: string) => updateDoc(ref(uid), { status: s })

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-xmas',
    firestore: { rules: readFileSync('firestore.rules', 'utf8') },
  })
})
after(() => env?.cleanup())

test('完整流程的權限', async () => {
  const roomData = { hostUid: 'host', title: 't', budget: '300', date: '2026-12-25', status: 'open' }
  await assertSucceeds(setDoc(ref('host'), roomData))
  await assertSucceeds(setDoc(ref('host'), roomData)) // 重送相同內容
  await assertFails(setDoc(ref('host'), { ...roomData, title: '改' }))
  await assertFails(setDoc(ref('b'), roomData))
  for (const u of ['host', 'b', 'c']) await assertSucceeds(setDoc(ref(u, 'members', u), { nickname: u }))
  await assertSucceeds(setDoc(ref('b', 'members', 'b'), { nickname: 'b' })) // 重送相同內容
  await assertFails(setDoc(ref('b', 'members', 'b'), { nickname: '改名' }))
  await assertFails(setDoc(ref('c', 'members', 'b'), { nickname: 'b' }))
  await assertFails(setDoc(ref('b', 'members', 'x'), { nickname: '冒名' }))
  await assertFails(status('b', 'locked'))
  await assertFails(status('host', 'revealed'))
  await assertFails(setDoc(ref('host', 'results', 'host'), { receiverUid: 'b' }))

  await assertSucceeds(setDoc(ref('host', 'exclusions', 'e1'), { a: 'b', b: 'c' }))
  await assertSucceeds(setDoc(ref('host', 'exclusions', 'e1'), { a: 'b', b: 'c' })) // 重送相同內容
  await assertFails(setDoc(ref('host', 'exclusions', 'e1'), { a: 'b', b: 'host' }))

  await assertSucceeds(status('host', 'locked'))
  await assertSucceeds(status('host', 'locked')) // 重送相同內容
  await assertFails(setDoc(ref('d', 'members', 'd'), { nickname: '遲到' }))

  const db = as('host')
  const batch = writeBatch(db)
  for (const [g, r] of [['host', 'b'], ['b', 'c'], ['c', 'host']]) {
    batch.set(doc(db, 'rooms/r1/results', g), { receiverUid: r })
  }
  batch.update(doc(db, 'rooms/r1'), { status: 'drawn' })
  await assertSucceeds(batch.commit())

  await assertSucceeds(getDoc(ref('b', 'results', 'b')))
  await assertFails(getDoc(ref('b', 'results', 'c')))
  await assertFails(getDoc(ref('host', 'results', 'b')))
  await assertFails(getDocs(collection(as('host'), 'rooms/r1/results')))
  await assertFails(setDoc(ref('host', 'results', 'host'), { receiverUid: 'c' }))
  await assertFails(setDoc(ref('host', 'results', 'b'), { receiverUid: 'c' })) // 不能用重寫試出結果
  await assertFails(status('host', 'open'))

  await assertFails(setDoc(ref('b', 'guesses', 'b'), { giverUid: 'host' }))
  await assertSucceeds(status('host', 'guessing'))
  await assertFails(setDoc(ref('b', 'guesses', 'b'), { giverUid: 'b' }))
  await assertSucceeds(setDoc(ref('b', 'guesses', 'b'), { giverUid: 'host' }))
  await assertSucceeds(setDoc(ref('b', 'guesses', 'b'), { giverUid: 'host' })) // 重送相同內容
  await assertFails(setDoc(ref('b', 'guesses', 'b'), { giverUid: 'c' }))
  await assertFails(getDoc(ref('c', 'guesses', 'b')))

  await assertSucceeds(status('host', 'revealed'))
  await assertSucceeds(getDocs(collection(as('b'), 'rooms/r1/results')))
  await assertSucceeds(getDocs(collection(as('c'), 'rooms/r1/guesses')))
  await assertFails(getDocs(collection(as('outsider'), 'rooms/r1/results')))
})
