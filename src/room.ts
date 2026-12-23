import {
  addDoc, collection, deleteDoc, doc, getDocFromServer, getDocsFromServer, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore'
import { db, ensureUser } from './firebase'
import { draw, type Exclusion } from './draw'

// Firestore 文件格式（對應 firestore.rules）
export type Status = 'open' | 'locked' | 'drawn' | 'guessing' | 'revealed'
export type Room = { hostUid: string, title: string, budget: string, date: string, status: Status }
export type Member = { nickname: string }
export type Result = { receiverUid: string }
export type Guess = { giverUid: string }

const roomRef = (id: string) => doc(db, 'rooms', id)

export async function createRoom({ title, budget, date, nickname }: Omit<Room, 'hostUid' | 'status'> & Member) {
  const user = await ensureUser()
  const ref = await addDoc(collection(db, 'rooms'), {
    hostUid: user.uid, title, budget, date, status: 'open',
  })
  await setDoc(doc(ref, 'members', user.uid), { nickname })
  return ref.id
}

export const join = (id: string, uid: string, nickname: string) => setDoc(doc(roomRef(id), 'members', uid), { nickname })
export const kick = (id: string, uid: string) => deleteDoc(doc(roomRef(id), 'members', uid))
export const addExclusion = (id: string, a: string, b: string) => addDoc(collection(roomRef(id), 'exclusions'), { a, b })
export const removeExclusion = (id: string, exId: string) => deleteDoc(doc(roomRef(id), 'exclusions', exId))
export const setStatus = (id: string, status: Status) => updateDoc(roomRef(id), { status })
export const guess = (id: string, uid: string, giverUid: string) => setDoc(doc(roomRef(id), 'guesses', uid), { giverUid })

export async function startDraw(id: string) {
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
    batch.update(roomRef(id), { status: 'drawn' })
    await batch.commit()
  } catch (e) {
    // 網路重送時 batch 其實已成功、只有重送被拒（results 不開放重寫，避免主辦人試寫偷看結果）
    if ((await getDocFromServer(roomRef(id))).get('status') === 'drawn') return
    await setStatus(id, 'open')
    throw e
  }
}
