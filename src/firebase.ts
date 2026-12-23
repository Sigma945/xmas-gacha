import { initializeApp } from 'firebase/app'
import { getAuth, signInAnonymously } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'

const app = initializeApp({
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
})

export const db = getFirestore(app)
const auth = getAuth(app)

// 匿名登入；已登入過的瀏覽器會沿用同一個 uid
export async function ensureUser() {
  await auth.authStateReady()
  return auth.currentUser ?? (await signInAnonymously(auth)).user
}
