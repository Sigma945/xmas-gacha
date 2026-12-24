import {
  addDoc, collection, deleteDoc, doc, getDocFromServer, getDocsFromServer, serverTimestamp, setDoc, updateDoc, writeBatch,
  type Timestamp,
} from 'firebase/firestore'
import { db, ensureUser } from './firebase'
import { draw, handOver, type Exclusion } from './draw'

// Firestore 文件格式（對應 firestore.rules）
export type Status = 'open' | 'locked' | 'drawn' | 'guessing' | 'revealed'
export type Mode = 'people' | 'gift' // 抽人／猜禮物；舊房間沒有 mode，當成 people
// revealedAt：揭曉時間（伺服器時間），72 小時後房間會被排程刪除；功能上線前揭曉的房間由排程補記
export type Room = { hostUid: string, title: string, budget: string, date: string, status: Status, mode?: Mode, revealedAt?: Timestamp }
export type Member = { nickname: string }
export type Result = { receiverUid: string }
export type Guess = { giverUid?: string, answer?: string } // 抽人模式填 giverUid，猜禮物模式填 answer
export type Hint = { hint: string }         // hints/{送禮者}：主辦人抽籤時讀
export type Gift = { name: string }         // gifts/{送禮者}：揭曉前只有本人讀得到
export type Received = { hint: string }     // received/{收禮者}：抽籤時轉交

const roomRef = (id: string) => doc(db, 'rooms', id)

export async function createRoom({ title, budget, date, nickname, mode = 'people' }: Omit<Room, 'hostUid' | 'status' | 'revealedAt'> & Member) {
  const user = await ensureUser()
  const ref = await addDoc(collection(db, 'rooms'), {
    // 抽人模式不寫 mode，寫入內容和舊版完全一樣，不依賴新規則
    hostUid: user.uid, title, budget, date, status: 'open', ...(mode === 'gift' ? { mode } : {}),
  })
  await setDoc(doc(ref, 'members', user.uid), { nickname })
  return ref.id
}

export const join = (id: string, uid: string, nickname: string) => setDoc(doc(roomRef(id), 'members', uid), { nickname })
export function kick(id: string, uid: string, mode: Mode = 'people') {
  // 猜禮物模式連提示和禮物名稱一起刪：重新加入的人補填前會標成「還沒填禮物」，被移除者的禮物名稱也不會在揭曉後外流
  // 抽人模式只刪成員，寫入內容和舊版完全一樣
  const batch = writeBatch(db)
  for (const p of mode === 'gift' ? ['members', 'hints', 'gifts'] : ['members']) batch.delete(doc(roomRef(id), p, uid))
  return batch.commit()
}
// 提示和禮物名稱一起寫（規則要求），主辦人只能從有沒有提示判斷誰填好了
export function saveGift(id: string, uid: string, hint: string, name: string) {
  const batch = writeBatch(db)
  batch.set(doc(roomRef(id), 'hints', uid), { hint })
  batch.set(doc(roomRef(id), 'gifts', uid), { name })
  return batch.commit()
}
export const addExclusion = (id: string, a: string, b: string) => addDoc(collection(roomRef(id), 'exclusions'), { a, b })
export const removeExclusion = (id: string, exId: string) => deleteDoc(doc(roomRef(id), 'exclusions', exId))
export const setStatus = (id: string, status: Status) => updateDoc(roomRef(id), { status })
// 揭曉並記錄結束時間；網路重送時第一次其實已成功，重送的伺服器時間不同會被規則擋下，視為成功
export async function reveal(id: string) {
  try {
    await updateDoc(roomRef(id), { status: 'revealed', revealedAt: serverTimestamp() })
  } catch (e) {
    if ((await getDocFromServer(roomRef(id))).get('status') !== 'revealed') throw e
  }
}
export const guess = (id: string, uid: string, giverUid: string) => setDoc(doc(roomRef(id), 'guesses', uid), { giverUid })
export const guessGift = (id: string, uid: string, answer: string) => setDoc(doc(roomRef(id), 'guesses', uid), { answer })

export async function startDraw(id: string, mode: Mode = 'people') {
  // 先鎖名單，避免抽籤途中有人加入
  await setStatus(id, 'locked')
  try {
    const members = await getDocsFromServer(collection(roomRef(id), 'members'))
    const exclusions = await getDocsFromServer(collection(roomRef(id), 'exclusions'))
    const result = draw(members.docs.map((d) => d.id), exclusions.docs.map((d) => d.data() as Exclusion))
    const batch = writeBatch(db)
    for (const [giver, receiverUid] of Object.entries(result)) {
      batch.set(doc(roomRef(id), 'results', giver), { receiverUid })
    }
    if (mode === 'gift') {
      // 把送禮者的提示轉交給收禮者，收禮者看不到是誰送的；有人沒填會丟錯並解除鎖定
      const hints = await getDocsFromServer(collection(roomRef(id), 'hints'))
      const received = handOver(result, Object.fromEntries(hints.docs.map((d) => [d.id, (d.data() as Hint).hint])))
      for (const [receiver, hint] of Object.entries(received)) batch.set(doc(roomRef(id), 'received', receiver), { hint })
    }
    batch.update(roomRef(id), { status: 'drawn' })
    await batch.commit()
  } catch (e) {
    // 網路重送時 batch 其實已成功、只有重送被拒（results 不開放重寫，避免主辦人試寫偷看結果）
    if ((await getDocFromServer(roomRef(id))).get('status') === 'drawn') return
    await setStatus(id, 'open')
    throw e
  }
}
