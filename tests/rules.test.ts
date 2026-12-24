import { test, before, after } from 'node:test'
import { readFileSync } from 'node:fs'
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import { doc, getDoc, getDocs, setDoc, updateDoc, collection, writeBatch, serverTimestamp } from 'firebase/firestore'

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
  await assertSucceeds(getDocs(collection(as('b'), 'rooms/r1/exclusions'))) // 成員看得到互斥名單
  await assertFails(getDocs(collection(as('d'), 'rooms/r1/exclusions'))) // 非成員看不到
  await assertFails(setDoc(ref('b', 'exclusions', 'e2'), { a: 'b', b: 'c' })) // 成員不能新增

  const bdb = as('b') // batch 和文件要用同一個實例（as() 每次都建立新的 context）
  const pb = writeBatch(bdb) // 抽人模式不能寫提示和禮物名稱
  pb.set(doc(bdb, 'rooms/r1/hints/b'), { hint: 'ㄅ' })
  pb.set(doc(bdb, 'rooms/r1/gifts/b'), { name: '襪子' })
  await assertFails(pb.commit())

  await assertSucceeds(status('host', 'locked'))
  await assertSucceeds(status('host', 'locked')) // 重送相同內容
  await assertFails(setDoc(ref('d', 'members', 'd'), { nickname: '遲到' }))
  await assertFails(status('host', 'drawn')) // 只有抽籤 Worker 能改成已抽籤
  await assertFails(setDoc(ref('host', 'results', 'host'), { receiverUid: 'b' }))

  // 主辦人自己寫配對被拒；改用關閉規則的方式寫入，模擬抽籤 Worker（服務帳號不受規則限制）
  const pairs1 = [['host', 'b'], ['b', 'c'], ['c', 'host']]
  const db = as('host')
  const batch = writeBatch(db)
  for (const [g, r] of pairs1) batch.set(doc(db, 'rooms/r1/results', g), { receiverUid: r })
  batch.update(doc(db, 'rooms/r1'), { status: 'drawn' })
  await assertFails(batch.commit())
  await env.withSecurityRulesDisabled(async (ctx) => {
    const w = writeBatch(ctx.firestore())
    for (const [g, r] of pairs1) w.set(doc(ctx.firestore(), 'rooms/r1/results', g), { receiverUid: r })
    w.update(doc(ctx.firestore(), 'rooms/r1'), { status: 'drawn' })
    await w.commit()
  })

  await assertSucceeds(getDoc(ref('b', 'results', 'b')))
  await assertFails(getDoc(ref('b', 'results', 'c')))
  await assertFails(getDoc(ref('host', 'results', 'b')))
  await assertFails(getDocs(collection(as('host'), 'rooms/r1/results')))
  await assertFails(setDoc(ref('host', 'results', 'host'), { receiverUid: 'c' }))
  await assertFails(setDoc(ref('host', 'results', 'b'), { receiverUid: 'c' })) // 不能用重寫試出結果
  await assertFails(status('host', 'open'))

  await assertFails(setDoc(ref('b', 'guesses', 'b'), { giverUid: 'host' }))
  await assertFails(updateDoc(ref('host'), { status: 'guessing', revealedAt: serverTimestamp() })) // 只有揭曉時能記錄結束時間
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

const ref2 = (uid: string, ...p: string[]) => doc(as(uid), 'rooms', 'r2', ...p)
const gift = (uid: string, hint: string, name: string) => {
  const db = as(uid)
  const b = writeBatch(db)
  b.set(doc(db, 'rooms/r2/hints', uid), { hint })
  b.set(doc(db, 'rooms/r2/gifts', uid), { name })
  return b.commit()
}

test('猜禮物模式的權限', async () => {
  await assertFails(setDoc(ref2('host'), { hostUid: 'host', title: 't', budget: '1', date: 'd', status: 'open', mode: 'x' }))
  await assertSucceeds(setDoc(ref2('host'), { hostUid: 'host', title: 't', budget: '1', date: 'd', status: 'open', mode: 'gift' }))
  for (const u of ['host', 'b', 'c']) await assertSucceeds(setDoc(ref2(u, 'members', u), { nickname: u }))

  await assertSucceeds(gift('host', 'ㄎㄧㄓㄖㄕ', '保溫杯'))
  await assertSucceeds(gift('b', 'ㄅ', '襪子'))
  await assertSucceeds(gift('b', 'ㄏㄏㄉ', '暖暖包')) // 抽籤前可以改
  await assertFails(setDoc(ref2('c', 'hints', 'c'), { hint: 'ㄇ' })) // 只寫提示
  await assertFails(setDoc(ref2('c', 'gifts', 'c'), { name: '杯子' })) // 只寫禮物名稱
  await assertFails(gift('c', 'ㄎ一ㄓ', '杯子')) // 中文「一」
  await assertFails(gift('c', 'ㄎ'.repeat(21), '杯子'))
  await assertSucceeds(gift('c', 'ㄎ'.repeat(20), '杯子')) // 確認 size() 算的是字數
  await assertFails(gift('b', 'ㄅ', 'x'.repeat(21)))
  await assertFails(setDoc(ref2('c', 'hints', 'b'), { hint: 'ㄅ' })) // 冒名

  await assertSucceeds(getDocs(collection(as('host'), 'rooms/r2/hints')))
  await assertFails(getDoc(ref2('host', 'gifts', 'b'))) // 主辦人讀不到禮物名稱
  await assertFails(getDoc(ref2('c', 'hints', 'b')))
  await assertSucceeds(getDoc(ref2('b', 'gifts', 'b')))

  // 被移除後重新加入，填不同內容
  const hdb = as('host')
  const k = writeBatch(hdb)
  for (const p of ['members', 'hints', 'gifts']) k.delete(doc(hdb, 'rooms/r2', p, 'c'))
  await assertSucceeds(k.commit())
  await assertSucceeds(setDoc(ref2('c', 'members', 'c'), { nickname: 'c' }))
  await assertSucceeds(gift('c', 'ㄉㄉ', '燈'))

  await assertSucceeds(updateDoc(ref2('host'), { status: 'locked' }))
  await assertFails(gift('b', 'ㄅ', '襪子')) // 鎖定後不能改
  const pairs2 = [['host', 'b'], ['b', 'c'], ['c', 'host']]
  const db = as('host')
  const batch = writeBatch(db)
  for (const [g, r] of pairs2) {
    batch.set(doc(db, 'rooms/r2/results', g), { receiverUid: r })
    batch.set(doc(db, 'rooms/r2/received', r), { hint: 'ㄅ' })
  }
  batch.update(doc(db, 'rooms/r2'), { status: 'drawn' })
  await assertFails(batch.commit()) // 主辦人不能自己寫
  await env.withSecurityRulesDisabled(async (ctx) => {
    const w = writeBatch(ctx.firestore())
    for (const [g, r] of pairs2) {
      w.set(doc(ctx.firestore(), 'rooms/r2/results', g), { receiverUid: r })
      w.set(doc(ctx.firestore(), 'rooms/r2/received', r), { hint: 'ㄅ' })
    }
    w.update(doc(ctx.firestore(), 'rooms/r2'), { status: 'drawn' })
    await w.commit()
  })

  await assertSucceeds(getDoc(ref2('b', 'received', 'b')))
  await assertFails(getDoc(ref2('b', 'received', 'c')))
  await assertFails(getDoc(ref2('b', 'results', 'b'))) // 送禮者揭曉前不知道送給誰
  await assertFails(setDoc(ref2('host', 'received', 'b'), { hint: 'ㄆ' }))

  await assertSucceeds(updateDoc(ref2('host'), { status: 'guessing' }))
  await assertFails(setDoc(ref2('b', 'guesses', 'b'), { giverUid: 'host' }))
  await assertFails(setDoc(ref2('b', 'guesses', 'b'), { answer: 'x'.repeat(21) }))
  await assertSucceeds(setDoc(ref2('b', 'guesses', 'b'), { answer: '保溫瓶' }))

  await assertFails(updateDoc(ref2('host'), { status: 'revealed', revealedAt: new Date('2099-01-01') })) // 結束時間要是伺服器時間
  await assertSucceeds(updateDoc(ref2('host'), { status: 'revealed', revealedAt: serverTimestamp() }))
  await assertFails(updateDoc(ref2('host'), { revealedAt: serverTimestamp() })) // 揭曉後不能改結束時間（延後刪除）
  for (const p of ['results', 'hints', 'gifts', 'guesses']) await assertSucceeds(getDocs(collection(as('c'), `rooms/r2/${p}`)))
  await assertFails(getDocs(collection(as('outsider'), 'rooms/r2/gifts')))
})
