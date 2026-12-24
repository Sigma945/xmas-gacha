# Firebase App Check（reCAPTCHA Enterprise）

## 目的
網站的 Firebase 設定是公開的，任何人都能抄去寫程式，用匿名登入直接存取 Firestore（狂讀耗光每日讀取額度、大量建立房間）。安全規則只檢查「是誰、能不能做」，不檢查「是不是從這個網站發出的」。App Check 讓 Firestore 只接受從真的網站、真的瀏覽器發出的請求。

## 做法比較（使用者選「Worker 抽籤＋App Check，Turnstile 先不做」）
| 做法 | 擋得住 | 代價 |
|---|---|---|
| **App Check＋reCAPTCHA Enterprise** | 程式狂讀、程式大量建房間 | reCAPTCHA 每月免費 10,000 次，用完又沒綁卡就停到下個月 1 號 |
| Cloudflare Turnstile（建立房間時勾選） | 只擋大量建房間；一定要有伺服器驗證 | 擋不住狂讀；開了 App Check 後幾乎多餘 |
| App Check＋Turnstile 自訂驗證 | 同 App Check，且沒有每月上限 | Worker 要多寫發通行證那段 |

App Check 擋不了主辦人偷看抽籤（主辦人用的是真網站），那部分見 `2026-12-24-server-draw-design.md`。

## 設計
- 驗證方式：reCAPTCHA Enterprise（Firebase 建議新專案用；使用者看不到，不用勾選）。免費等級每月 10,000 次，不用綁卡。
- 通行證時效：**1 天**（Enterprise 預設 1 小時）。次數只在發／換通行證時計算，7 人房間交換日約 7～14 次，每月約可撐 700 間以上。時效越長，被偷走的通行證能用越久；這個網站的風險低，1 天可以接受。
- 程式：`src/firebase.ts` 在 `initializeApp` 之後呼叫 `initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(siteKey), isTokenAutoRefreshEnabled: true })`。site key 是公開的，跟 Firebase 設定一樣放 GitHub Actions 變數 `VITE_RECAPTCHA_SITE_KEY`，`deploy.yml` 要多傳這個變數（Sigma945 的 token 沒有 workflow 權限，這個檔案由使用者手動 push）。
- 本機開發：`import.meta.env.DEV` 時設 `self.FIREBASE_APPCHECK_DEBUG_TOKEN = true`，主控台會印出除錯通行證，要在 Firebase 主控台「管理偵錯權杖」登記才能在強制執行後於本機連線。不要把 localhost 加進 reCAPTCHA 允許的網域（官方警告：等於讓任何人都能在本機跑你的網站）。
- **分兩階段上線**：
  1. 上線但**不強制執行**，觀察 Firebase 主控台 App Check →「指標」幾天，確認幾乎所有請求都是「已驗證」（特別是 LINE 內建瀏覽器、Safari）。
  2. 確認後才在 App Check →「API」對 Cloud Firestore 開啟強制執行（約 15 分鐘生效）。這是對外的設定變更，開之前先問使用者。
- 不受影響：GitHub Actions 自動刪除房間（Admin SDK）、規則模擬器測試、之後的抽籤 Worker（服務帳號），都不經過 App Check。

## 使用者要做的設定
1. Google Cloud 主控台（專案 `xmas-gacha-74878`）啟用 reCAPTCHA Enterprise API，建立網站類型的金鑰：網域 `sigma945.github.io`、不使用勾選挑戰。
2. Firebase 主控台 → App Check → 應用程式 → 網頁應用程式 → reCAPTCHA Enterprise，貼上 site key，通行證時效設 1 天。
3. GitHub 變數 `VITE_RECAPTCHA_SITE_KEY`（Claude 可以用 Sigma945 代設）。
4. 手動 push `deploy.yml` 的修改。

## 風險
- 強制執行後若 reCAPTCHA 當月 10,000 次用完，整站停到下個月 1 號；有心人用自動化瀏覽器反覆開網站也能故意耗光。處理：每週看 Google Cloud 主控台的 reCAPTCHA 用量；快用完時到 App Check 關掉強制執行（立即可做，不用改程式）。
- 已確認（2026-12-24）：Spark（未綁卡）專案可以啟用 reCAPTCHA Enterprise API 並建立金鑰，過程沒有要求綁卡。金鑰名稱「xmas-gacha App Check」，網域只有 `sigma945.github.io`，不使用勾選挑戰。

## 不做
- 強制執行後的錯誤訊息（目前會顯示英文的權限錯誤）：第一階段觀察指標時就知道會不會發生，真的有人遇到再補。
- Firebase Authentication 的 App Check（官方還在預覽階段）。

## 實測（2026-12-24，第一階段：未強制執行）
- Firebase 主控台 App Check：網頁應用程式已註冊 Fraud Defense（reCAPTCHA Enterprise），通行證時效 1 天；Cloud Firestore、Authentication 都是「未強制執行」。
- 部署 `38ba8b7` 後打開正式網站的房間頁：載入了 `recaptcha/enterprise.js`，瀏覽器裡出現 `firebase-app-check-database`，通行證 15:52:44 發出、隔天 15:52:44 到期（時效 1 天生效）；房間畫面正常，主控台沒有錯誤。
- 清掉瀏覽器的 App Check 快取後重新打開網站：`exchangeRecaptchaEnterpriseToken` 回 200（重新發通行證）；接著建立房間「[測試] App Check」，Firestore 寫入請求全部 200，主控台沒有錯誤。這間測試房間沒有揭曉，不會被自動刪除。
- 主控台指標（登記後到 16 點左右）：Cloud Firestore 共 103 筆，已驗證 21 筆（20%）、過期的用戶端 82 筆（80%）、來源未知 0、無效 0；Authentication 已驗證 100%。過期的用戶端是部署前就開著、還在跑舊版網頁（沒有 App Check）的分頁和本機開發頁，不是攻擊；舊頁面關掉或重新整理後比例會下降，現在強制執行會擋掉它們。
- 下一步：觀察幾天 App Check →「API」→ Cloud Firestore 的指標，已驗證的請求接近 100% 再問使用者是否開啟強制執行。
