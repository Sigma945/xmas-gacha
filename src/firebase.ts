import { initializeApp } from 'firebase/app'
import { getAuth, signInAnonymously } from 'firebase/auth'
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore'
import { quotaMessage } from './draw'

const app = initializeApp({
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
})

// 本機快取（IndexedDB）：30 分鐘內重新打開房間，伺服器只回傳有變動的文件，省下免費方案的讀取額度。
// 多個分頁共用同一份快取；瀏覽器不支援 IndexedDB（例如部分無痕模式）時，SDK 會自動退回記憶體快取
export const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })
const auth = getAuth(app)

// 匿名登入；已登入過的瀏覽器會沿用同一個 uid
export async function ensureUser() {
  await auth.authStateReady()
  return auth.currentUser ?? (await signInAnonymously(auth)).user
}

// 免費方案（Spark）的每日額度用完時，Firestore 回 resource-exhausted，顯示下一次重置的台灣時間
export const errorText = (e: unknown) =>
  (e as { code?: string }).code === 'resource-exhausted' ? quotaMessage() : (e as Error).message
