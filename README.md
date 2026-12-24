# 聖誕扭蛋交換禮物

Vue 3 + Tailwind + Firebase（匿名登入 + Firestore），部署在 GitHub Pages。

## 上線步驟
1. Firebase 主控台建立專案，新增「網頁」應用程式
2. Authentication → 登入方式 → 啟用「匿名」
3. Authentication → 設定 → 授權網域，加入 `你的帳號.github.io`
4. 建立 Firestore 資料庫，把 `firestore.rules` 全部貼到「規則」分頁並發布
5. GitHub repo → Settings → Secrets and variables → Actions → **Variables**，新增 `.env.example` 裡的四個 Firebase 變數（App Check 的金鑰見第 7 步）
6. Settings → Pages → Source 選 **GitHub Actions**，推到 `dev`
7. App Check（擋直接用程式存取資料庫）：Google Cloud 主控台啟用 reCAPTCHA Enterprise，建立網站金鑰（網域只填 `你的帳號.github.io`，不要加 localhost）→ Firebase 主控台 → App Check 登記這把金鑰、通行證時效設 1 天 → 把金鑰 ID 加到 GitHub Variables 的 `VITE_RECAPTCHA_SITE_KEY`。先觀察 App Check 指標，確認請求幾乎都已驗證，再對 Cloud Firestore 開啟強制執行。設計見 `docs/superpowers/specs/2026-12-24-app-check-design.md`
8. 自動刪除房間：Firebase 主控台 → 專案設定 → 服務帳戶 → 產生新的私密金鑰，把下載的 JSON **整份內容**貼到 GitHub → Settings → Secrets and variables → Actions → **Secrets**，名稱 `FIREBASE_SERVICE_ACCOUNT`。貼完刪掉下載的檔案，不要放進專案

## 本機開發
    cp .env.example .env.local   # 填入設定值
    npm install
    npm run dev

## 測試
    npm test              # 抽籤邏輯
    npm run test:rules    # 安全規則（需要 Java 21+，首次會下載模擬器）

## 使用方式
主辦人建立房間 → 把邀請連結貼到群組 → 大家加入 → 開始抽籤 → 各自轉扭蛋
→ 交換當天開放猜測 → 揭曉

兩種玩法（建立房間時選）：抽人＝打開扭蛋看你要送誰，交換當天猜誰送你；猜禮物＝大家在抽籤前填禮物的注音提示，打開扭蛋看你會收到的禮物提示，交換當天猜是什麼，揭曉後再照名單交換。

揭曉後 72 小時，房間會連同所有資料自動刪除（GitHub Actions 每小時檢查一次，實際刪除會晚一點）。刪了哪些房間、哪些刪除失敗，記在 Firebase 主控台 → Firestore → `cleanupLogs`，保留 30 天（Actions 紀錄是公開的，只印數量）。

## 限制
- 身分綁在瀏覽器上；LINE 內建瀏覽器和 Safari 算不同人。邀請訊息請提醒大家固定用同一個瀏覽器
- 抽籤在主辦人瀏覽器計算，懂開發者工具的主辦人可以偷看
- repo 連續 60 天沒有 commit，GitHub 會暫停自動刪除的排程，要到 Actions → Delete expired rooms 手動重新啟用
- Firebase 免費方案每天讀取 5 萬次，大約 40 間 7 人房間同一天交換就會用完；用完時網頁會顯示實際恢復的台灣時間（太平洋時間午夜重置：冬令下午 4 點、夏令下午 3 點）。估算見 `docs/superpowers/specs/2026-12-24-free-quota-design.md`
