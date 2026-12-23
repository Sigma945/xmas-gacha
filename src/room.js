import {
  addDoc, collection, deleteDoc, doc, getDocFromServer, getDocsFromServer, setDoc, updateDoc, writeBatch,
} from 'firebase/firestore'
import { db, ensureUser } from './firebase'
import { draw } from './draw'

const roomRef = (id) => doc(db, 'rooms', id)

export async function createRoom({ title, budget, date, nickname }) {
  const user = await ensureUser()
  const ref = await addDoc(collection(db, 'rooms'), {
    hostUid: user.uid, title, budget, date, status: 'open',
  })
  await setDoc(doc(ref, 'members', user.uid), { nickname })
  return ref.id
}

export const join = (id, uid, nickname) => setDoc(doc(roomRef(id), 'members', uid), { nickname })
export const kick = (id, uid) => deleteDoc(doc(roomRef(id), 'members', uid))
export const addExclusion = (id, a, b) => addDoc(collection(roomRef(id), 'exclusions'), { a, b })
export const removeExclusion = (id, exId) => deleteDoc(doc(roomRef(id), 'exclusions', exId))
export const setStatus = (id, status) => updateDoc(roomRef(id), { status })
export const guess = (id, uid, giverUid) => setDoc(doc(roomRef(id), 'guesses', uid), { giverUid })

export async function startDraw(id) {
  // 先鎖名單，避免抽籤途中有人加入
  await setStatus(id, 'locked')
  try {
    const members = await getDocsFromServer(collection(roomRef(id), 'members'))
    const exclusions = await getDocsFromServer(collection(roomRef(id), 'exclusions'))
    const result = draw(members.docs.map((d) => d.id), exclusions.docs.map((d) => d.data()))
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
