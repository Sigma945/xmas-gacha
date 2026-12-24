# 抽籤移到伺服器（Cloudflare Worker）

## 目的
目前抽籤在主辦人的瀏覽器計算（`src/room.ts` 的 `startDraw`），有兩個問題：
1. **偷看**：主辦人瀏覽器把所有配對一次寫進資料庫，打開開發者工具的「網路」分頁就看得到全部配對。
2. **作弊**：規則只檢查「是主辦人、在抽籤那一步」，不檢查配對是不是隨機的；懂技術的主辦人可以直接寫入自己指定的配對。

改成由 Cloudflare Worker 抽籤並寫入，主辦人的瀏覽器只會收到「成功／失敗」。

## 目標
- 揭曉前，主辦人跟其他人一樣只看得到自己的結果；沒辦法直接寫入配對，也沒辦法重抽；每人最多 1 組互斥，主辦人不能用互斥名單強制指定配對（4 人房最多偏到五成，人越多偏得越少）。
- 畫面和流程不變：按「開始抽籤」後幾秒內完成，失敗時顯示中文原因（例如互斥太多抽不出來）。
- 抽人、猜禮物兩種模式都走新流程。

## 非目標
- Cloudflare Turnstile：使用者決定先不做（App Check 已擋程式大量建房間，見 `2026-12-24-app-check-design.md`）。
- Worker 端驗證 App Check 通行證：呼叫抽籤要主辦人的登入憑證、房間要在 locked，可濫用的空間小。
- 不讓主辦人看到提示內容：主辦人需要知道誰還沒填提示（見「已知限制」）。

## 反目標
- 把正在用的房間弄壞 → 目前只有使用者自己在開發測試，使用者決定**立即實作**（2026-12-24）；上線順序照「上線順序」一節，避免舊前端抽不了籤。
- 金鑰外流 → 服務帳號金鑰只存在 Cloudflare 的 secret，由使用者自己貼上；不進 repo、不進 log、Claude 不經手。
- 公開的 Actions／Worker 紀錄印出房間代碼或配對。

## 做法比較（使用者選 C）
| 做法 | 速度 | 代價 |
|---|---|---|
| A. GitHub Actions 排程抽籤 | 等 5～30 分鐘以上 | 免費，但當場抽很尷尬 |
| B. Firebase Cloud Functions | 立即 | 要升級 Blaze 綁卡，沒有硬上限 |
| **C. Cloudflare Workers** | 立即 | 免費不用綁卡；多一個平台和一把金鑰，程式較多 |

## 流程
1. 主辦人按「開始抽籤」：瀏覽器照舊把房間從 `open` 改成 `locked`（既有規則，鎖住名單不讓人再加入）。
2. 瀏覽器呼叫 Worker：`POST {VITE_DRAW_URL}/draw`，header `Authorization: Bearer <Firebase ID token>`，body `{ "roomId": "..." }`。
3. Worker：
   1. 驗證 ID token：用 Google 公開金鑰（`https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com`）檢查簽章，`aud` = 專案 ID、`iss` = `https://securetoken.google.com/<專案 ID>`、未過期 → 取得 uid。
   2. 用服務帳號換 Google 存取權杖（scope `https://www.googleapis.com/auth/datastore`），在 Worker 記憶體裡快取到過期前。
   3. 讀房間：存在、`hostUid` = uid、`status` = `locked`，否則回錯誤。
   4. 讀 `members`、`exclusions`；猜禮物模式再讀 `hints`。
   5. 直接 import `src/draw.ts` 的 `draw()`、`handOver()` 計算（跟現在同一份程式）。
   6. 一次 commit（Firestore REST `documents:commit`）：所有 `results/*`、猜禮物模式的 `received/*`、房間 `status` → `drawn`。房間寫入帶前提條件「updateTime 等於剛才讀到的」，避免同時被改回 `open`；`results` 帶前提條件「文件不存在」，確保不會覆寫。
   7. 回 `200 { "ok": true }`；失敗回 4xx/5xx `{ "error": "中文訊息" }`。
4. 瀏覽器：成功就等 `onSnapshot` 看到 `drawn`；失敗沿用現在的處理：重新讀房間，已經是 `drawn` 就當成功（網路重送），否則改回 `open` 並顯示錯誤。

## 互斥名單的限制（審稿發現，使用者選 B）
互斥名單只有主辦人看得到，把自己設成跟 X 以外的人都互斥，就能強制抽到 X。改成：抽籤時任何人「可以抽的對象」（扣掉自己和互斥的人）少於 2 個，就拒絕抽籤，回「有人可以抽的對象少於 2 個，請減少互斥名單」。檢查放在 `draw()`，Worker 和測試共用。
- 考慮過但沒選：A. 互斥名單公開給所有參加者看（透明但不擋）；C. 當成主辦人特權不處理。

### 每人最多 1 組互斥（最終審查發現，使用者選 B，2026-12-24）
「至少 2 個對象」擋不住強制指定：互斥是雙向的，合法配對整個反過來也合法，所以只要讓所有合法配對都含有 H↔X 互送就能強制。實測 6 人（H、X、Y、A、B、C）設 8 組互斥（H-A、H-B、H-C、X-Y、X-A、X-C、Y-B、A-C），每人仍有 2～3 個對象、兩道檢查都通過，抽 2000 次 H 都送 X。
- 改成每人最多 1 組互斥：每人至少有「人數 − 2」個對象。4 人房設兩組（A-B、C-D）時 A 只能送 C 或 D，最多偏到五成；人越多偏得越少。
- `draw()` 第一道檢查：只算兩邊都還是成員的互斥（被移除的人留下的互斥不算），重複寫入的同一組只算一次；有人超過 1 組就回「每個人最多只能設 1 組互斥」。Worker 用同一個 `draw()`，主辦人繞過網頁直接寫資料庫也擋得住。
- 網頁：已經有互斥的人在選單裡變灰、選不到，說明文字加「每人最多 1 組」。
- 代價：三個人互相不想抽到彼此（例如三人室友）不支援。
- 「至少 2 個對象」檢查保留：3 人房設任何互斥都會讓某人只剩 1 個對象。「有沒有解」檢查也保留當保險；每人最多 1 組、每人至少 2 個對象時應該都有解。
- 考慮過但沒選：A. 只把文件改成如實描述；C. 檢查每位送禮者至少有 2 個對象出現在某個合法配對裡（擋得住百分之百指定，但仍能偏到九成九，運算更多）。

## 抽不出來時先檢查有沒有解（審稿發現，使用者同意改共用的 `draw.ts`）
實測 `draw()` 在互斥太多、抽不出來時會試滿 5,000 次：7 人 55 毫秒、15 人 108 毫秒、30 人 218 毫秒，遠超過 Worker 每次 10 毫秒 CPU 上限，Cloudflare 會直接中斷，主辦人看到英文連線錯誤。正常抽籤只要 0.03～0.1 毫秒。
- `draw()` 順序：少於 3 人 → 有人超過 1 組互斥 → 有人可抽對象少於 2 個 → 隨機洗牌；試 20 次都不行才用二分圖配對（約 15 行）檢查有沒有解，沒解立刻丟「抽不出符合條件的結果，請減少互斥名單」，有解就繼續洗牌（抽法和公平性不變）。
- 最終審查發現（已修正）：原本先檢查有沒有解，但檢查本身在大房間是 O(n³)：沒有互斥時 60 人 13 毫秒、100 人 54 毫秒，超過 Worker 的 CPU 上限，大房間會永遠抽不出來。改成先洗牌後，100 人 3 毫秒（測試：「沒有互斥的 100 人房間 10 毫秒內抽完」）。
- 剩下的極端情況：有解但解非常少（例如 7 人每人都只剩 2 個對象），洗牌仍可能超時。網頁把呼叫 Worker 的連線失敗顯示成「抽籤服務沒有回應，請稍後再試」。

## 規則變更（`firestore.rules`）
- `results`、`received`：`allow create` 改成 `false`。只有 Worker 的服務帳號寫得進去（服務帳號不受安全規則限制）。
- 房間 `update`：拿掉 `step('locked', 'drawn')`，網頁不能自己把房間改成已抽籤。
- 讀取規則不變。

## 上線順序（跟以往「先發規則」相反）
1. Worker 部署並用測試房間實測。
2. 前端改呼叫 Worker，push 部署（舊規則仍允許，期間不會壞）。
3. 發布新規則（發布前先問使用者）。順序反過來的話，規則一發布舊前端就抽不了籤。

## 檔案
- 新增 `worker/src/index.ts`、`worker/src/lib.ts`（CORS、回應、組 commit 寫入內容的純函式，有單元測試）、`worker/wrangler.jsonc`、`worker/tsconfig.json`、`tests/worker.test.ts`；`package.json` 加 `deploy:worker` 指令。
- 修改 `src/draw.ts`（可抽對象檢查、有沒有解的檢查）、`tests/draw.test.ts`、`src/room.ts`（`startDraw` 改呼叫 Worker）、`firestore.rules`、`tests/rules.test.ts`、`.github/workflows/deploy.yml`（多傳 `VITE_DRAW_URL`，使用者手動 push）、README。
- 依賴：`jose`（驗證 ID token、簽服務帳號的 JWT；firebase-admin 在 Workers 上跑不好）、`wrangler`（部署工具，devDependency）。

## 使用者要做的設定
1. 註冊 Cloudflare 帳號（免費，不用信用卡）。
2. `npx wrangler login` 授權。實際做法：只申請部署需要的權限（`--scopes account:read user:read workers:write workers_scripts:write workers_tail:read`），預設清單連帳單寫入都有。
3. 在 Google Cloud 主控台 IAM 建立 Worker 專用的服務帳號 `xmas-gacha-draw`，只給「Cloud Datastore 使用者」角色（不用 Firebase Admin 那種大權限），使用者自己建立 JSON 金鑰。
4. 先 `npm run deploy:worker` 建立 Worker，再由使用者在專案根目錄執行 `! npx wrangler secret put FIREBASE_SERVICE_ACCOUNT --config worker/wrangler.jsonc < 金鑰檔.json`（直接貼多行內容只會收到第一行），完成後刪掉金鑰檔。
5. 把 Worker 網址設成 GitHub 變數 `VITE_DRAW_URL`。

已完成（2026-12-24）：Worker 網址 `https://xmas-gacha-draw.jerry258038.workers.dev`。第一次部署後的前幾分鐘，Cloudflare 會回 1042／1104 錯誤，同步完就正常。

## CORS
只允許 `https://sigma945.github.io` 和本機開發網址（`http://localhost:5173`、`http://127.0.0.1:5181`）。

## 額度
- Workers 免費方案每天 10 萬次請求、每次 10 毫秒 CPU（等網路不算）。每次抽籤 1 次請求；簽章約 1～2 毫秒。
- Firestore 讀寫量跟現在一樣，只是改由 Worker 讀寫。

## 錯誤與紀錄
- Worker 的錯誤訊息回給主辦人看（中文）；Cloudflare 的紀錄只印狀態碼和錯誤類型，不印房間代碼、uid、配對。
- `draw()` 抽不出來時丟的錯誤訊息照原樣回傳。
- 連不到 Worker 或被 Cloudflare 中斷（回應沒有 CORS 標頭，瀏覽器只拿到 `Failed to fetch`）：網頁顯示「抽籤服務沒有回應，請稍後再試」。

## 已知限制
- 主辦人仍讀得到每位送禮者的提示（為了顯示誰還沒填）。抽完後如果看到別人扭蛋打開的提示，可以反推是誰送的。要完全避免，需要把「已填」標記和提示內容分開存，之後再評估。
- 每人最多 1 組互斥時，主辦人在 4 人房仍能讓某人送給指定對象的機率提高到五成（人越多越低），使用者接受。
- Worker 掛掉時無法抽籤，主辦人會看到錯誤，房間會改回 `open`，可以稍後重試。

## 測試
- `node --test`：`draw()` 有人只剩 1 個對象被拒、沒解時立刻丟錯（不再試滿 5,000 次）、正常抽籤結果不變；Worker 中「把抽籤結果組成 commit 寫入內容」的純函式。
- 規則測試：主辦人直接寫 `results`／`received` 被拒、直接把房間改成 `drawn` 被拒。
- 實測（本機前端＋已部署的 Worker＋測試房間）：抽人模式、猜禮物模式、互斥太多抽不出來、非主辦人呼叫被拒、主辦人的網路分頁看不到配對。

### 實測結果（2026-12-24，規則尚未發布）
直接呼叫 Worker（Node 腳本，5 個匿名測試帳號），16 項全部通過：
- 房間還是 `open` 時呼叫 → 409。
- 無解（3 人互斥，每人 2 個對象）→ 422「抽不出符合條件的結果…」。
- 有人只剩 1 個對象 → 422「有人可以抽的對象少於 2 個…」。
- 失敗後房間停在 `locked`（由網頁改回 `open`）。
- 非主辦人呼叫 → 403。
- 主辦人同時呼叫兩次 → 一次 200、一次 409，最後是 `drawn`；抽完再呼叫 → 409。
- 每人讀得到自己的對象、不是自己；讀別人的結果被拒。
- 猜禮物模式：有人沒填 → 422「有人還沒填禮物」；全部填好 → 200，3 人收到的提示都不是自己的、互不相同；揭曉前讀自己的配對被拒。
- 沒帶登入或帶假的 ID token → 401，回應帶 CORS 標頭。
- 允許的來源 `OPTIONS` → 204。

本機網頁（`localhost:5173`＋已部署的 Worker）：
- 抽人 3 人：互斥讓主辦人只剩 1 個對象，畫面顯示 Worker 回的錯誤，房間回到「邀請中」。刪掉互斥後連按兩次「開始抽籤」→「進行中」，沒有錯誤殘留。測試帳號讀得到自己的對象，呼叫 Worker → 403。
- 猜禮物 3 人：抽籤成功（Cloudflare 即時紀錄 `200`，只有狀態碼）。測試帳號收到別人的提示；主辦人扭到別人的提示。
- 偏差：Chrome 擴充功能的網路紀錄抓不到對 `workers.dev` 的請求，改用 `wrangler tail` 確認。Worker 的成功回應只有 `{"ok":true}`，主辦人的網頁拿不到配對。

規則（使用者選 Rules Playground，本機沒有 Java 跑不了 `npm run test:rules`）：新規則貼進主控台編輯器、不發布，對真實測試房間模擬 6 項全部符合預期——主辦人把已鎖定房間改成 `drawn` 被拒（對照：改回 `open` 允許）、主辦人自己建立 `results`／`received` 被拒、成員讀自己的結果允許、讀別人的被拒。模擬完按「捨棄」，上線的規則沒有變動。`tests/rules.test.ts` 的修改沒有實際跑過。

尚未驗證：正式網站、規則發布後的實際行為。

## 留給實作者決定
- Worker 內部的程式結構、錯誤碼對應、存取權杖快取方式。
- `wrangler.jsonc` 的 Worker 名稱。
