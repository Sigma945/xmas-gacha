# 抽籤移到 Cloudflare Worker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 抽籤改由 Cloudflare Worker 計算並寫入 Firestore，主辦人的瀏覽器看不到也寫不了配對；`draw()` 加上「可抽對象至少 2 個」和「有沒有解」的檢查。

**Architecture:** 網頁照舊把房間 `open → locked`，接著帶 Firebase ID token 呼叫 Worker `POST /draw`。Worker 用 `jose` 驗 ID token、用服務帳號換 Google 存取權杖，透過 Firestore REST 讀房間／成員／互斥／提示，跑共用的 `src/draw.ts`，一次 `documents:commit` 寫入結果並把房間改成 `drawn`。規則改成網頁不能寫 `results`、`received`，也不能自己 `locked → drawn`。

**Tech Stack:** Cloudflare Workers（wrangler）、`jose`、Firestore REST v1、Vue 3 + TypeScript strict、Node 22 `node --test`、Firebase rules unit testing。

**Spec:** `docs/superpowers/specs/2026-12-24-server-draw-design.md`

## Global Constraints

- 立即實作（使用者 2026-12-24 決定：目前只有自己在開發測試，不必等聖誕節後）。
- 不要 commit、不要 push，等使用者明確指示；commit 用 Sigma945，訊息用 Conventional Commits＋繁體中文，結尾 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`。`.github/workflows/deploy.yml` 的修改要由使用者手動 push（Sigma945 的 token 沒有 workflow 權限）。
- 上線順序：Worker 部署並實測 → 前端部署 → **發布規則（發布前先問使用者）**。反過來的話舊前端會抽不了籤。
- 服務帳號金鑰只由使用者用 `wrangler secret put` 貼上；Claude 不讀、不印、不寫進任何檔案。專案 ID 從金鑰的 `project_id` 取，不另外寫進設定檔。
- Worker 的 `console.log` 只印狀態碼和錯誤類型，不印房間代碼、uid、暱稱、配對。
- CORS 允許的來源固定為：`https://sigma945.github.io`、`http://localhost:5173`、`http://127.0.0.1:5181`。錯誤回應也要帶 CORS 標頭。
- 介面和錯誤訊息用繁體中文，文字照抄：
  - `有人可以抽的對象少於 2 個，請減少互斥名單`
  - `抽不出符合條件的結果，請減少互斥名單`（沿用現有）
  - `抽籤服務沒有回應，請稍後再試`
  - `只有主辦人可以抽籤`
  - `房間狀態已經改變，請重新整理頁面`
  - `登入狀態失效，請重新整理頁面`
- Worker 不能用 firebase-admin；Workers 免費方案每次請求 CPU 上限 10 毫秒（等網路不算）。
- 遵循現有寫法：`src/` 內部 import 不帶副檔名；tests 用 `../src/xxx.ts`；程式註解用繁體中文。
- 本機沒有 Java，`npm run test:rules` 跑不了：規則改用 Firebase 主控台的 Rules Playground 驗證，或先問使用者要不要裝 Java 21。

## Review Focus

- Worker 回 4xx 時沒帶 CORS 標頭 → 瀏覽器拿不到中文錯誤，只看到「沒有回應」（Task 2 測 `json()` 一定帶標頭）。
- 成員超過 Firestore REST 預設的一頁筆數 → 有人沒被抽到（Task 3 列出子集合一律帶 `pageSize=1000`）。
- Worker 其實成功但回應遺失、或主辦人連按兩次 → 第二次回 409，網頁要讀到 `drawn` 當成功，不能改回 `open`（Task 4 沿用現有的重送處理；Task 6 實測連按）。
- 猜禮物模式有人沒填提示 → `handOver()` 的「有人還沒填禮物」原文顯示，房間改回 `open`（Task 6 實測）。
- 7 人每人只剩 2 個對象這類有解但很難抽的房間 → 可能超時，網頁顯示「抽籤服務沒有回應，請稍後再試」且房間改回 `open`（Task 6 實測）。

---

### Task 1: `draw()` 加上可抽對象和有沒有解的檢查

**Files:**
- Modify: `src/draw.ts`（`draw()`，第 20～29 行附近）
- Test: `tests/draw.test.ts`

**Interfaces:**
- Produces: `export function solvable(ids: string[], ok: (giver: string, receiver: string) => boolean): boolean`；`draw()` 簽名不變。

- [ ] **Step 1: 寫失敗的測試**

```ts
test('有人可以抽的對象少於 2 個要報錯', () => {
  assert.throws(() => draw(['a', 'b', 'c', 'd'], [{ a: 'a', b: 'b' }, { a: 'a', b: 'c' }]), /少於 2 個/)
})
test('檢查有沒有解', () => {
  const ids = ['a', 'b', 'c', 'd', 'e']
  const ok = (ex: string[][]) => (g: string, r: string) => g !== r && !ex.some(([x, y]) => (x === g && y === r) || (x === r && y === g))
  // a、b、c 互相互斥：三個人只能送給 d、e，沒解
  assert.equal(solvable(ids, ok([['a', 'b'], ['a', 'c'], ['b', 'c']])), false)
  assert.equal(solvable(ids, ok([])), true)
})
test('沒解時直接報錯', () => {
  assert.throws(() => draw(['a', 'b', 'c', 'd', 'e'], [{ a: 'a', b: 'b' }, { a: 'a', b: 'c' }, { a: 'b', b: 'c' }]), /抽不出符合條件的結果/)
})
test('每人剛好 2 個對象、有解時照樣抽得出來', () => {
  const ex = [{ a: 'a', b: 'b' }, { a: 'c', b: 'd' }]
  for (let i = 0; i < 50; i++) {
    const r = draw(['a', 'b', 'c', 'd'], ex)
    for (const { a, b } of ex) assert.ok(r[a] !== b && r[b] !== a)
  }
})
```
import 加上 `solvable`。現有的「互斥到無解要報錯」（3 人、a-b 互斥）會改丟「少於 2 個」，仍然通過。

- [ ] **Step 2: 執行，確認失敗**

Run: `npm test`
Expected: FAIL，`does not provide an export named 'solvable'`

- [ ] **Step 3: 實作**

`draw()` 依序：少於 3 人 → 任何人可抽對象（`g !== r` 且不在互斥）少於 2 個 → `!solvable(ids, ok)` 丟「抽不出符合條件的結果，請減少互斥名單」→ 現有的洗牌重試。`solvable` 用二分圖最大配對（Kuhn 擴增路徑）判斷能不能讓每個送禮者配到不同的收禮者。加 `ponytail:` 註解說明上限：有解但解很少時洗牌仍可能試滿 5,000 次。

- [ ] **Step 4: 執行，確認通過**

Run: `npm test`
Expected: 全部 PASS（原 13 個＋新 4 個）

- [ ] **Step 5: 等使用者同意後 commit**：`feat: 抽籤前檢查可抽對象和有沒有解`

### Task 2: Worker 骨架和純函式

**Files:**
- Create: `worker/wrangler.jsonc`、`worker/tsconfig.json`、`worker/src/lib.ts`
- Modify: `package.json`（依賴、scripts）
- Test: `tests/worker.test.ts`

**Interfaces:**
- Produces（`worker/src/lib.ts`）:
  - `export const ORIGINS: string[]`（Global Constraints 的三個來源）
  - `export function json(status: number, body: { ok: true } | { error: string }, origin: string | null): Response`：`Content-Type: application/json; charset=utf-8`；`origin` 在 `ORIGINS` 內才加 `Access-Control-Allow-Origin: <origin>` 和 `Vary: Origin`。
  - `export function drawWrites(base: string, roomId: string, result: Record<string, string>, received: Record<string, string> | null, roomUpdateTime: string): object[]`：`base` = `projects/<p>/databases/(default)/documents`。回傳 Firestore REST `Write[]`：每個 `results/<giver>`（`fields.receiverUid.stringValue`、`currentDocument: { exists: false }`）、每個 `received/<receiver>`（`fields.hint.stringValue`、`exists: false`），最後一筆是房間（`fields.status.stringValue = 'drawn'`、`updateMask: { fieldPaths: ['status'] }`、`currentDocument: { updateTime: roomUpdateTime }`）。

- [ ] **Step 1: 寫失敗的測試**（`tests/worker.test.ts`，import `../worker/src/lib.ts`）

```ts
test('抽籤寫入：結果不可覆寫，房間最後改成 drawn 並帶前提條件', () => {
  const w = drawWrites('projects/p/databases/(default)/documents', 'r1', { a: 'b', b: 'c', c: 'a' }, { b: 'ㄅ', c: 'ㄆ', a: 'ㄇ' }, '2026-12-26T00:00:00Z') as any[]
  assert.equal(w.length, 7)
  assert.deepEqual(w[0], { update: { name: 'projects/p/databases/(default)/documents/rooms/r1/results/a', fields: { receiverUid: { stringValue: 'b' } } }, currentDocument: { exists: false } })
  assert.ok(w.slice(3, 6).every((x) => x.update.name.includes('/received/') && x.currentDocument.exists === false))
  assert.deepEqual(w[6], { update: { name: 'projects/p/databases/(default)/documents/rooms/r1', fields: { status: { stringValue: 'drawn' } } }, updateMask: { fieldPaths: ['status'] }, currentDocument: { updateTime: '2026-12-26T00:00:00Z' } })
})
test('抽人模式沒有 received', () => {
  assert.equal(drawWrites('b', 'r1', { a: 'b', b: 'c', c: 'a' }, null, 't').length, 4)
})
test('錯誤回應也帶 CORS 標頭，陌生來源不帶', async () => {
  const r = json(403, { error: '只有主辦人可以抽籤' }, 'https://sigma945.github.io')
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), 'https://sigma945.github.io')
  assert.deepEqual(await r.json(), { error: '只有主辦人可以抽籤' })
  assert.equal(json(200, { ok: true }, 'https://evil.example').headers.get('Access-Control-Allow-Origin'), null)
})
```
`package.json` 的 `test` script 加上 `tests/worker.test.ts`。

- [ ] **Step 2: 執行，確認失敗**

Run: `npm test`
Expected: FAIL，找不到 `../worker/src/lib.ts`

- [ ] **Step 3: 實作 `lib.ts`；`npm i jose`、`npm i -D wrangler @cloudflare/workers-types`；建立 `worker/wrangler.jsonc`**（`name: "xmas-gacha-draw"`、`main: "src/index.ts"`、`compatibility_date: "2026-12-01"`）和 `worker/tsconfig.json`（沿用根目錄的 strict 設定，`types: ["@cloudflare/workers-types"]`，`include: ["src"]`）；`package.json` 加 `"deploy:worker": "wrangler deploy --config worker/wrangler.jsonc"`。`lib.ts` 只能用標準的 `Response`／`Headers`，不能用 Workers 專屬型別：根目錄的 `vue-tsc` 會經由 `tests/worker.test.ts` 檢查它。

- [ ] **Step 4: 執行，確認通過**

Run: `npm test && npm run build`
Expected: 全部 PASS；build 無錯誤（`worker/` 不在 Vite 的建置範圍內）

- [ ] **Step 5: 等使用者同意後 commit**：`feat: 抽籤 Worker 骨架與寫入內容`

### Task 3: Worker `POST /draw`，部署

**Files:**
- Create: `worker/src/index.ts`

**Interfaces:**
- Consumes: `json`、`drawWrites`、`ORIGINS`（Task 2）；`draw`、`handOver`（`src/draw.ts`）。
- Produces: `POST /draw`，header `Authorization: Bearer <Firebase ID token>`，body `{ "roomId": string }` → `200 { ok: true }` 或 `{ error }`：401 `登入狀態失效，請重新整理頁面`、403 `只有主辦人可以抽籤`、409 `房間狀態已經改變，請重新整理頁面`（房間不是 `locked`，或 commit 回 `FAILED_PRECONDITION`／`ALREADY_EXISTS`）、422 `draw()`／`handOver()` 丟出的原文、500 `抽籤服務沒有回應，請稍後再試`。`OPTIONS` 回 204 並帶 `Access-Control-Allow-Methods: POST`、`Access-Control-Allow-Headers: Authorization, Content-Type`、`Access-Control-Max-Age: 86400`。

- [ ] **Step 1: 實作 `index.ts`**
  - ID token：`createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'))`（模組層級建立一次），`jwtVerify(token, jwks, { issuer: 'https://securetoken.google.com/' + projectId, audience: projectId })`，uid = `payload.sub`。
  - 存取權杖：`env.FIREBASE_SERVICE_ACCOUNT` 是 JSON 字串（`client_email`、`private_key`、`project_id`）。`importPKCS8(private_key, 'RS256')`，`SignJWT({ scope: 'https://www.googleapis.com/auth/datastore' })` 簽 1 小時、`aud` = `https://oauth2.googleapis.com/token`，POST 到同網址（`grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer`）。模組層級快取到過期前 5 分鐘。
  - 讀取：`GET https://firestore.googleapis.com/v1/<base>/rooms/<roomId>`；子集合 `.../members?pageSize=1000`、`exclusions`、`hints`（只在 `mode` 是 `gift`，沒有 `mode` 當 `people`），回應沒有 `documents` 代表空集合。uid 取文件名稱最後一段。
  - 檢查順序：房間不存在或 `hostUid` 不等於 uid → 403；`status` 不是 `locked` → 409。
  - 寫入：`POST https://firestore.googleapis.com/v1/<base>:commit`，body `{ writes: drawWrites(...) }`。
  - 只印 `console.log(status, errorName)`。

- [ ] **Step 2: 型別檢查**

Run: `npx tsc --noEmit -p worker`
Expected: 無錯誤

- [ ] **Step 3: 使用者設定**（Claude 不經手金鑰）
  1. 註冊 Cloudflare；`! npx wrangler login`
  2. Google Cloud 主控台 → IAM → 服務帳號：建立 Worker 專用帳號，角色只給「Cloud Datastore 使用者」，建立 JSON 金鑰
  3. `! npx wrangler secret put FIREBASE_SERVICE_ACCOUNT --config worker/wrangler.jsonc`，貼上金鑰後刪掉下載的檔案

- [ ] **Step 4: 部署並驗證錯誤路徑**

Run: `npm run deploy:worker`，再對印出的網址：
- `curl -i -X OPTIONS -H "Origin: https://sigma945.github.io" <url>/draw` → 204，帶 `Access-Control-Allow-Origin`
- `curl -i -X POST -H "Origin: https://sigma945.github.io" <url>/draw -d '{"roomId":"x"}'` → 401，body 是 `{"error":"登入狀態失效，請重新整理頁面"}`，帶 CORS 標頭

- [ ] **Step 5: 等使用者同意後 commit**：`feat: 抽籤 Worker`

### Task 4: 網頁改呼叫 Worker

**Files:**
- Modify: `src/room.ts`（`startDraw`）、`src/views/Room.vue:309`、`src/env.d.ts`、`.env.example`、`.github/workflows/deploy.yml`

**Interfaces:**
- Consumes: Task 3 的 `POST /draw`。
- Produces: `export async function startDraw(id: string): Promise<void>`（拿掉 `mode` 參數，Worker 自己讀房間的 mode）。

- [ ] **Step 1: 實作**
  - `startDraw`：`setStatus(id, 'locked')` → `fetch(import.meta.env.VITE_DRAW_URL + '/draw', { method: 'POST', headers: { Authorization: 'Bearer ' + await user.getIdToken(), 'Content-Type': 'application/json' }, body: JSON.stringify({ roomId: id }) })`。`fetch` 本身丟錯 → `抽籤服務沒有回應，請稍後再試`；`!res.ok` → 回應的 `error`，讀不到就用同一句。失敗處理沿用現有 catch：伺服器上已是 `drawn` 就當成功，否則改回 `open` 再丟錯。
  - `room.ts` 不再 import `draw`、`handOver`、`writeBatch`（其他函式還在用的保留）。
  - `Room.vue:309` 改成 `api.startDraw(id)`。
  - `env.d.ts` 加 `readonly VITE_DRAW_URL: string`；`.env.example` 加 `VITE_DRAW_URL=`（註解：抽籤 Worker 網址）；`deploy.yml` build 的 env 加 `VITE_DRAW_URL: ${{ vars.VITE_DRAW_URL }}`。

- [ ] **Step 2: 驗證**

Run: `npm test && npm run build`
Expected: 全部 PASS；build 無錯誤

- [ ] **Step 3: 等使用者同意後 commit**（`deploy.yml` 由使用者手動 push）：`feat: 抽籤改由 Worker 執行`

### Task 5: 規則改成網頁不能寫抽籤結果

**Files:**
- Modify: `firestore.rules`、`tests/rules.test.ts`

- [ ] **Step 1: 改測試**
  - `r1`、`r2` 兩段「主辦人 batch 寫 results（和 received）＋改成 drawn」改成 `assertFails`，接著用 `env.withSecurityRulesDisabled(async (ctx) => { ... })` 以同樣內容寫入，模擬 Worker。
  - 在 `r1` 鎖定後加：`await assertFails(status('host', 'drawn'))`、`await assertFails(setDoc(ref('host', 'results', 'host'), { receiverUid: 'b' }))`。
  - 其餘讀取權限的斷言不動。

- [ ] **Step 2: 改規則**
  - `results`、`received` 拿掉 `allow create`（註解：只有抽籤 Worker 的服務帳號寫得進去，服務帳號不受規則限制）。
  - 房間 `update` 拿掉 `|| step('locked', 'drawn')`。

- [ ] **Step 3: 驗證**

本機有 Java 21：`npm run test:rules` → 全部 PASS。沒有 Java：在 Firebase 主控台 → Firestore → 規則 → Rules Playground（不發布）模擬主辦人寫 `rooms/<id>/results/<uid>` 被拒、把 `locked` 房間改成 `drawn` 被拒。

- [ ] **Step 4: 等使用者同意後 commit**：`feat: 規則禁止網頁寫入抽籤結果`（**先不要發布規則**，見 Task 6）

### Task 6: 實測、上線、更新文件

- [ ] **Step 1: 本機實測**（`VITE_DRAW_URL` 設成 Worker 網址；本機啟動器從線上網站讀 Firebase 設定，只放在行程環境變數，不寫檔）
  - 抽人模式 3 人：抽籤成功，主辦人「網路」分頁看不到其他人的配對
  - 猜禮物模式：抽籤成功、每人扭到的提示正確；有人沒填提示 → 「有人還沒填禮物」，房間回到 `open`
  - 互斥讓某人只剩 1 個對象 → 「有人可以抽的對象少於 2 個…」；無解 → 「抽不出符合條件的結果…」
  - 主辦人快速連按兩次「開始抽籤」→ 最後是 `drawn`，沒有錯誤殘留
  - 非主辦人用 curl 帶自己的 ID token 呼叫 → 403
- [ ] **Step 2: 上線**：使用者設 GitHub 變數 `VITE_DRAW_URL`、手動 push → 等 Pages 部署完成，用正式網站再抽一次 → **問使用者後**發布 `firestore.rules`。
- [ ] **Step 3: 文件**：README 刪掉「抽籤在主辦人瀏覽器計算，懂開發者工具的主辦人可以偷看」，上線步驟加 Worker 設定；把實測結果和任何偏差寫回 spec 的「測試」段落。
