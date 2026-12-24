// GitHub Actions 每小時執行（.github/workflows/cleanup.yml）：刪除揭曉超過 72 小時的房間，連同底下所有子集合
// 公開 repo 的 Actions 紀錄誰都看得到：這裡只印數量，房號、房名、錯誤訊息寫進 Firestore 的 cleanupLogs（規則沒開放，網頁讀不到）
import { cert, initializeApp } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { deleteAt } from '../src/draw.ts'

const key = process.env.FIREBASE_SERVICE_ACCOUNT
if (!key) throw new Error('缺少 FIREBASE_SERVICE_ACCOUNT（GitHub → Settings → Secrets and variables → Actions → Secrets）')
initializeApp({ credential: cert(JSON.parse(key)) })
const db = getFirestore()

type Room = { id: string; title: string }
const deleted: (Room & { revealedAt: Timestamp })[] = []
const stamped: Room[] = []
const failed: (Room & { error: string })[] = []

const rooms = await db.collection('rooms').where('status', '==', 'revealed').get()
for (const room of rooms.docs) {
  const r: Room = { id: room.id, title: room.get('title') ?? '' }
  const at = room.get('revealedAt') as Timestamp | undefined
  // 一間失敗不擋住其他間
  try {
    if (!at) {
      // 功能上線前就揭曉、或用舊版網頁揭曉的房間沒有結束時間：從現在起算，不會一上線就被刪
      await room.ref.update({ revealedAt: Timestamp.now() })
      stamped.push(r)
    } else if (deleteAt(at.toDate()) <= new Date()) {
      await db.recursiveDelete(room.ref)
      deleted.push({ ...r, revealedAt: at })
    }
  } catch (e) {
    failed.push({ ...r, error: String(e) })
  }
}

// 只在有事發生時留紀錄，每小時的空跑看 Actions 就好
const logs = db.collection('cleanupLogs')
if (deleted.length || stamped.length || failed.length) {
  const ranAt = Timestamp.now()
  await logs.doc(ranAt.toDate().toISOString()).set({ ranAt, deleted, stamped, failed })
}
// 紀錄保留 30 天：房間 72 小時就刪了，房名不該一直留在紀錄裡
const old = await logs.where('ranAt', '<', Timestamp.fromMillis(Date.now() - 30 * 86_400_000)).get()
await Promise.all(old.docs.map((d) => d.ref.delete()))
console.log(`已揭曉的房間 ${rooms.size} 間：刪除 ${deleted.length} 間、補記結束時間 ${stamped.length} 間、失敗 ${failed.length} 間；清掉 30 天前的紀錄 ${old.size} 筆`)
// 有失敗就讓這次執行變紅，GitHub 會寄通知
if (failed.length) process.exitCode = 1
