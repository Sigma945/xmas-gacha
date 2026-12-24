// GitHub Actions 每小時執行（.github/workflows/cleanup.yml）：刪除揭曉超過 72 小時的房間，連同底下所有子集合
// 只印數量：公開 repo 的 Actions 紀錄誰都看得到，不能印房號或房名
import { cert, initializeApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { deleteAt } from '../src/draw.ts'

const key = process.env.FIREBASE_SERVICE_ACCOUNT
if (!key) throw new Error('缺少 FIREBASE_SERVICE_ACCOUNT（GitHub → Settings → Secrets and variables → Actions → Secrets）')
initializeApp({ credential: cert(JSON.parse(key)) })
const db = getFirestore()

const rooms = await db.collection('rooms').where('status', '==', 'revealed').get()
let deleted = 0, stamped = 0
for (const room of rooms.docs) {
  const at = room.get('revealedAt') as Timestamp | undefined
  if (!at) {
    // 功能上線前就揭曉、或用舊版網頁揭曉的房間沒有結束時間：從現在起算，不會一上線就被刪
    await room.ref.update({ revealedAt: Timestamp.now() })
    stamped++
  } else if (deleteAt(at.toDate()) <= new Date()) {
    await db.recursiveDelete(room.ref)
    deleted++
  }
}
console.log(`已揭曉的房間 ${rooms.size} 間：刪除 ${deleted} 間、補記結束時間 ${stamped} 間`)
