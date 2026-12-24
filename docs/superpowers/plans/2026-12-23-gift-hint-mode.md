# 「猜禮物」模式 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 新增「猜禮物」房間模式：參加者在抽籤前填注音提示和禮物名稱，扭蛋打開看到自己會收到的禮物提示，在 app 裡猜答案，揭曉時並排比對。

**Architecture:** 沿用現有「主辦人瀏覽器抽籤」的架構。新增 `hints`、`gifts`、`received` 三個子集合，並用 Firestore 規則把讀取權限分開：主辦人讀得到提示、讀不到禮物名稱；收禮者只讀得到自己的 `received`。純邏輯（注音驗證、提示轉交）放在 `src/draw.ts`，用 `node:test` 測試。

**Tech Stack:** Vue 3（`<script setup lang="ts">`）、TypeScript strict、Tailwind v4、Firebase JS SDK v12（匿名登入、Firestore）、Node 22 內建 `node --test`。

**Spec:** `docs/superpowers/specs/2026-12-23-gift-hint-mode-design.md`

## Global Constraints

- 模式值：`'people'`（抽人，預設）和 `'gift'`（猜禮物）。房間文件沒有 `mode` 時一律當成 `'people'`。
- 注音提示：只允許 ㄅ–ㄩ（U+3105–U+3129）、聲調 ˊ ˇ ˋ ˙ 和半形空白，至少要有一個注音符號，長度 1–20。
- 禮物名稱、猜的答案：長度 1–20，不能只有空白，送出前先 `trim()`。
- 現有抽人模式的流程和權限完全不變。現有 `tests/rules.test.ts` 的 `r1` 房間沒有 `mode`，必須照樣通過。
- 介面文字一律用繁體中文。程式註解用繁體中文，技術名詞可以保留英文。
- 遵循現有寫法：`src/` 內部 import 不帶副檔名，tests import `../src/xxx.ts`；Firestore 寫入失敗由 `Room.vue` 的 `run()` 顯示錯誤。
- **不要 commit、不要 push**。使用者的規則是 commit 和 push 都要等明確指示，只在 Task 6 取得同意後才做。
- **發布 Firestore 規則要先問使用者**，而且必須比前端部署早（見 Task 6）。
- 本機沒有 Java，`npm run test:rules` 跑不了。規則的驗證改在 Task 6 用 Firebase 主控台的 Rules Playground 做。

## Review Focus

- 手機輸入法把「ㄧ」轉成中文「一」，或打出全形空白 → 要被拒絕，畫面上看得到說明（Task 1 測試、Task 4 的 `title`）。
- 提示只有空白或只有聲調（例如 `ˇ ˋ`）→ 要被拒絕（Task 1 測試）。
- 有人在其他人都填好之後才加入、還沒填禮物 → 「開始抽籤」要停用；就算硬按，`handOver` 也會丟錯並解除鎖定（Task 1 測試、Task 4）。
- 舊房間沒有 `mode` → 維持抽人流程，不會因為新規則而壞掉（Task 2 執行現有的 `r1` 測試）。
- 被主辦人移除後用同一個瀏覽器重新加入，並填了不同內容 → 要寫得進去（Task 2 規則測試）。

---

### Task 1: 注音驗證與提示轉交的純邏輯

**Files:**
- Modify: `src/draw.ts`（檔尾新增）
- Test: `tests/draw.test.ts`（檔尾新增）

**Interfaces:**
- Produces:
  - `export const HINT_PATTERN: string`：給 HTML `pattern` 用，不含 `^$`，值為 `'[ㄅ-ㄩˊˇˋ˙ ]*[ㄅ-ㄩ][ㄅ-ㄩˊˇˋ˙ ]*'`
  - `export function isHint(s: string): boolean`：`^(?:HINT_PATTERN)$`（flag `u`）且 `s.length <= 20`
  - `export function handOver(result: Record<string, string>, hints: Record<string, string>): Record<string, string>`：輸入 `{ 送禮者: 收禮者 }` 和 `{ uid: 提示 }`，回傳 `{ 收禮者: 送禮者的提示 }`；只要有送禮者沒有提示，就 `throw new Error('有人還沒填禮物')`

- [ ] **Step 1：寫會失敗的測試**（加在 `tests/draw.test.ts` 最後，import 改成 `import { draw, handOver, isHint } from '../src/draw.ts'`）

```ts
test('注音提示：只收注音、聲調和半形空白，1–20 字', () => {
  for (const ok of ['ㄎㄧㄓㄖㄕ', 'ㄎㄜˇ ㄧˇ', 'ㄅ', 'ㄎ'.repeat(20)]) assert.ok(isHint(ok), ok)
  for (const bad of ['', '   ', 'ˇ ˋ', 'ㄎ一ㄓ', 'ㄎ　ㄧ', '保溫杯', 'abc', 'ㄎ'.repeat(21)]) assert.ok(!isHint(bad), bad)
})
test('提示轉交給收禮者', () => {
  assert.deepEqual(handOver({ a: 'b', b: 'c', c: 'a' }, { a: 'ㄅ', b: 'ㄆ', c: 'ㄇ' }), { b: 'ㄅ', c: 'ㄆ', a: 'ㄇ' })
})
test('有人沒填提示就不能轉交', () => {
  assert.throws(() => handOver({ a: 'b', b: 'c', c: 'a' }, { a: 'ㄅ', b: 'ㄆ' }), /還沒填禮物/)
})
```

- [ ] **Step 2：確認測試失敗**

Run: `npm test`
Expected: FAIL，錯誤訊息類似 `does not provide an export named 'handOver'`

- [ ] **Step 3：在 `src/draw.ts` 實作 `HINT_PATTERN`、`isHint`、`handOver`**（簽章見 Interfaces）

- [ ] **Step 4：確認測試通過**

Run: `npm test`
Expected: `# pass 9`、`# fail 0`（draw 6 個、balls 3 個）

---

### Task 2: 資料層與安全規則

**Files:**
- Modify: `src/room.ts`
- Modify: `firestore.rules`
- Test: `tests/rules.test.ts`（新增第二個 test）

**Interfaces:**
- Consumes：Task 1 的 `handOver`
- Produces（`src/room.ts`）：
  - `export type Mode = 'people' | 'gift'`
  - `Room` 加上 `mode?: Mode`
  - `export type Hint = { hint: string }`、`export type Gift = { name: string }`、`export type Received = { hint: string }`
  - `Guess` 改成 `{ giverUid?: string, answer?: string }`（抽人模式只有 `giverUid`，猜禮物模式只有 `answer`）
  - `createRoom(input: { title: string, budget: string, date: string, nickname: string, mode?: Mode }): Promise<string>`：把 `mode ?? 'people'` 寫進房間文件，其他行為不變
  - `saveGift(id: string, uid: string, hint: string, name: string): Promise<void>`：用同一個 `writeBatch` 寫 `hints/{uid} = { hint }` 和 `gifts/{uid} = { name }`
  - `kick(id: string, uid: string): Promise<void>`：用同一個 `writeBatch` 刪除 `members/{uid}`、`hints/{uid}`、`gifts/{uid}`
  - `guessGift(id: string, uid: string, answer: string): Promise<void>`：寫 `guesses/{uid} = { answer }`
  - `startDraw(id: string, mode: Mode = 'people'): Promise<void>`：猜禮物模式下用 `getDocsFromServer` 讀 `hints` 集合，在寫 batch 之前呼叫 `handOver(result, hints)`；`handOver` 丟錯時走現有的 catch，把狀態解回 open。同一個 batch 裡加寫 `received/{收禮者} = { hint }`

- [ ] **Step 1：寫規則測試**（加在 `tests/rules.test.ts` 最後）

```ts
const ref2 = (uid: string, ...p: string[]) => doc(as(uid), 'rooms', 'r2', ...p)
const gift = (uid: string, hint: string, name: string) => {
  const b = writeBatch(as(uid))
  b.set(ref2(uid, 'hints', uid), { hint })
  b.set(ref2(uid, 'gifts', uid), { name })
  return b.commit()
}

test('猜禮物模式的權限', async () => {
  await assertFails(setDoc(ref2('host'), { hostUid: 'host', title: 't', budget: '1', date: 'd', status: 'open', mode: 'x' }))
  await assertSucceeds(setDoc(ref2('host'), { hostUid: 'host', title: 't', budget: '1', date: 'd', status: 'open', mode: 'gift' }))
  for (const u of ['host', 'b', 'c']) await assertSucceeds(setDoc(ref2(u, 'members', u), { nickname: u }))

  await assertSucceeds(gift('host', 'ㄎㄧㄓㄖㄕ', '保溫杯'))
  await assertSucceeds(gift('b', 'ㄅ', '襪子'))
  await assertSucceeds(gift('b', 'ㄏㄏㄉ', '暖暖包')) // 抽籤前可以改
  await assertFails(setDoc(ref2('c', 'hints', 'c'), { hint: 'ㄇ' })) // 只寫提示
  await assertFails(setDoc(ref2('c', 'gifts', 'c'), { name: '杯子' })) // 只寫禮物名稱
  await assertFails(gift('c', 'ㄎ一ㄓ', '杯子')) // 中文「一」
  await assertFails(gift('c', 'ㄎ'.repeat(21), '杯子'))
  await assertSucceeds(gift('c', 'ㄎ'.repeat(20), '杯子')) // 確認 size() 算的是字數
  await assertFails(gift('b', 'ㄅ', 'x'.repeat(21)))
  await assertFails(setDoc(ref2('c', 'hints', 'b'), { hint: 'ㄅ' })) // 冒名

  await assertSucceeds(getDocs(collection(as('host'), 'rooms/r2/hints')))
  await assertFails(getDoc(ref2('host', 'gifts', 'b'))) // 主辦人讀不到禮物名稱
  await assertFails(getDoc(ref2('c', 'hints', 'b')))
  await assertSucceeds(getDoc(ref2('b', 'gifts', 'b')))

  // 被移除後重新加入，填不同內容
  const k = writeBatch(as('host'))
  for (const p of ['members', 'hints', 'gifts']) k.delete(ref2('host', p, 'c'))
  await assertSucceeds(k.commit())
  await assertSucceeds(setDoc(ref2('c', 'members', 'c'), { nickname: 'c' }))
  await assertSucceeds(gift('c', 'ㄉㄉ', '燈'))

  await assertSucceeds(updateDoc(ref2('host'), { status: 'locked' }))
  await assertFails(gift('b', 'ㄅ', '襪子')) // 鎖定後不能改
  const db = as('host')
  const batch = writeBatch(db)
  for (const [g, r] of [['host', 'b'], ['b', 'c'], ['c', 'host']]) {
    batch.set(doc(db, 'rooms/r2/results', g), { receiverUid: r })
    batch.set(doc(db, 'rooms/r2/received', r), { hint: 'ㄅ' })
  }
  batch.update(doc(db, 'rooms/r2'), { status: 'drawn' })
  await assertSucceeds(batch.commit())

  await assertSucceeds(getDoc(ref2('b', 'received', 'b')))
  await assertFails(getDoc(ref2('b', 'received', 'c')))
  await assertFails(getDoc(ref2('b', 'results', 'b'))) // 送禮者揭曉前不知道送給誰
  await assertFails(setDoc(ref2('host', 'received', 'b'), { hint: 'ㄆ' }))

  await assertSucceeds(updateDoc(ref2('host'), { status: 'guessing' }))
  await assertFails(setDoc(ref2('b', 'guesses', 'b'), { giverUid: 'host' }))
  await assertFails(setDoc(ref2('b', 'guesses', 'b'), { answer: 'x'.repeat(21) }))
  await assertSucceeds(setDoc(ref2('b', 'guesses', 'b'), { answer: '保溫瓶' }))

  await assertSucceeds(updateDoc(ref2('host'), { status: 'revealed' }))
  for (const p of ['results', 'hints', 'gifts', 'guesses']) await assertSucceeds(getDocs(collection(as('c'), `rooms/r2/${p}`)))
  await assertFails(getDocs(collection(as('outsider'), 'rooms/r2/gifts')))
})
```

在第一個 test（`r1`，抽人模式，房間沒有 `mode`）的 `await assertSucceeds(status('host', 'locked'))` 之前加上：

```ts
  const pb = writeBatch(as('b')) // 抽人模式不能寫提示和禮物名稱
  pb.set(ref('b', 'hints', 'b'), { hint: 'ㄅ' })
  pb.set(ref('b', 'gifts', 'b'), { name: '襪子' })
  await assertFails(pb.commit())
```

- [ ] **Step 2：改 `firestore.rules`**

在 `rooms/{roomId}` 的 helper 區加上：

```
      function isGiftMode() { return room().get('mode', 'people') == 'gift'; }
      function own(uid) { return signedIn() && request.auth.uid == uid; }
      function text(s) { return s is string && s.size() >= 1 && s.size() <= 20; }
```

rooms 的 `allow create` 改成：

```
      allow create: if signedIn()
        && request.resource.data.keys().hasOnly(['hostUid', 'title', 'budget', 'date', 'status', 'mode'])
        && request.resource.data.hostUid == request.auth.uid
        && request.resource.data.status == 'open'
        && request.resource.data.get('mode', 'people') in ['people', 'gift'];
```

`results` 的 `allow read` 改成：

```
        allow read: if isMember() && (room().status == 'revealed' || (request.auth.uid == giver && !isGiftMode()));
```

`guesses` 的 `allow create` 改成依模式分流：

```
        allow create: if isMember() && request.auth.uid == uid && room().status == 'guessing'
          && ((isGiftMode()
                && request.resource.data.keys().hasOnly(['answer'])
                && text(request.resource.data.answer))
            || (!isGiftMode()
                && request.resource.data.keys().hasOnly(['giverUid'])
                && request.resource.data.giverUid != uid
                && isMemberId(request.resource.data.giverUid)));
```

在 `guesses` 區塊後面新增：

```
      // 猜禮物模式：提示（主辦人抽籤時要讀）和禮物名稱（揭曉前只有本人）分開存，兩份一起寫
      match /hints/{uid} {
        allow read: if own(uid) || isHost() || (isMember() && room().status == 'revealed');
        allow create, update: if own(uid) && room().status == 'open' && isGiftMode()
          && request.resource.data.keys().hasOnly(['hint'])
          && text(request.resource.data.hint)
          && request.resource.data.hint.matches('^[ㄅ-ㄩˊˇˋ˙ ]*[ㄅ-ㄩ][ㄅ-ㄩˊˇˋ˙ ]*$')
          && existsAfter(/databases/$(database)/documents/rooms/$(roomId)/gifts/$(uid));
        allow delete: if signedIn() && room().status == 'open' && (own(uid) || isHost());
      }
      match /gifts/{uid} {
        allow read: if own(uid) || (isMember() && room().status == 'revealed');
        allow create, update: if own(uid) && room().status == 'open' && isGiftMode()
          && request.resource.data.keys().hasOnly(['name'])
          && text(request.resource.data.name)
          && existsAfter(/databases/$(database)/documents/rooms/$(roomId)/hints/$(uid));
        allow delete: if signedIn() && room().status == 'open' && (own(uid) || isHost());
      }
      // 收禮者會收到的提示：和 results 在同一個抽籤 batch 寫入，之後不可修改
      match /received/{uid} {
        allow read: if own(uid) && isMember();
        allow create: if isHost() && room().status == 'locked'
          && getAfter(/databases/$(database)/documents/rooms/$(roomId)).data.status == 'drawn'
          && request.resource.data.keys().hasOnly(['hint']);
      }
```

- [ ] **Step 3：改 `src/room.ts`**（簽章見 Interfaces）

- [ ] **Step 4：驗證**

Run: `npm test && npm run build`
Expected：test `# pass 9`；build 零錯誤。`startDraw` 和 `createRoom` 的 `mode` 都有預設值，所以現有的呼叫端不用改。

如果本機有 Java 21+，再跑 `npm run test:rules`，預期 2 個 test 都通過；沒有 Java 就記下「待 Task 6 用 Rules Playground 驗證」。

---

### Task 3: 建立房間選模式

**Files:**
- Modify: `src/views/Home.vue`

**Interfaces:**
- Consumes：Task 2 的 `createRoom(input: { …, mode?: Mode })`、`type Mode`

- [ ] **Step 1：`form` 加上 `mode: 'people' as Mode`，在「你的暱稱」上方加兩個 radio**

文案固定如下：
- `抽人：打開扭蛋看你要送誰`（value `people`，預設選取）
- `猜禮物：打開扭蛋看禮物的注音提示`（value `gift`）

外層用 `<fieldset>`，`<legend>` 寫「玩法」，排版沿用 `label.block`。

- [ ] **Step 2：驗證**

Run: `npm run build`
Expected：零錯誤。

---

### Task 4: 房間頁：我的禮物、未填標示、抽籤條件

**Files:**
- Modify: `src/views/Room.vue`

**Interfaces:**
- Consumes：
  - Task 1 的 `HINT_PATTERN`；
  - Task 2 的 `saveGift`、`startDraw(id, mode)`、`type Hint`、`type Gift`。

- [ ] **Step 1：狀態與訂閱**
  - `const isGift = computed(() => room.value?.mode === 'gift')`
  - 已加入 ∧ 猜禮物模式時，訂閱 `hints/{uid}` → `myHint`、`gifts/{uid}` → `myGift`（用現有的 `watchRef`、`one<T>`）。
  - 主辦人 ∧ 猜禮物模式時，訂閱 `hints` 集合 → `hintIds = computed(() => new Set(hints.map((h) => h.id)))`。
  - `missing = computed(() => isGift.value ? members.value.filter((m) => !hintIds.value.has(m.id)) : [])`

- [ ] **Step 2：「我的禮物」區塊**（猜禮物模式 ∧ 已加入 ∧ `status === 'open'`，放在加入表單之後）

固定文案和欄位：
- 標題：`我的禮物（抽籤前都可以改）`
- 欄位「禮物提示（注音）」：`:pattern="HINT_PATTERN"`、`maxlength="20"`、`required`、`placeholder="ㄎㄧㄓㄖㄕ"`、`title="只能填注音符號（ㄅ～ㄩ）、聲調和半形空白"`
- 欄位下方說明：`用一句話形容你的禮物，每個字只寫第一個注音。例：可以裝熱水 → ㄎㄧㄓㄖㄕ`
- 欄位「禮物名稱」：`maxlength="20"`、`pattern=".*\S.*"`、`required`、`placeholder="保溫杯"`
- 欄位下方說明：`揭曉前只有你看得到`
- 按鈕：`儲存`。送出時呼叫 `run(() => api.saveGift(id, uid, hint.trim(), giftName.trim()))`，成功後顯示 `已儲存`。
- `myHint` 或 `myGift` 第一次載入時，把值填進輸入框（只填一次，不要蓋掉正在輸入的內容）。

- [ ] **Step 3：主辦人**
  - 參加者名單：猜禮物模式下，主辦人看到 `missing` 裡的人旁邊有 `<small class="text-amber-600">還沒填禮物</small>`。其他參加者看不到。
  - 「開始抽籤」：`:disabled` 加上 `missing.length > 0`；呼叫改成 `api.startDraw(id, room.mode ?? 'people')`；`missing.length > 0` 時按鈕下方顯示 `還有 {{ missing.length }} 人沒填禮物`。
  - 「交換當天：開放猜測」：猜禮物模式下，按鈕下方顯示 `<p class="text-sm">大家先猜，揭曉後再照名單交換禮物</p>`。

- [ ] **Step 4：驗證**

Run: `npm run build`
Expected：零錯誤。

---

### Task 5: 房間頁：扭蛋提示、猜答案、揭曉並排

**Files:**
- Modify: `src/components/Gacha.vue`
- Modify: `src/views/Room.vue`

**Interfaces:**
- Consumes：Task 2 的 `guessGift`、`type Received`、`type Hint`、`type Gift`；Task 4 的 `isGift`
- Produces：`Gacha` 的 props 改成 `{ heading: string, name: string, note: string, storageKey: string }`，打開後依序顯示 `heading`、`🎁 {name}`（保留 `pop` class）、`note`

- [ ] **Step 1：`Gacha.vue`**：把寫死的「你要送禮物給」和「要保密喔！」改成 `heading` 和 `note` props。動畫、樣式、localStorage 邏輯都不動。

- [ ] **Step 2：訂閱**
  - 猜禮物模式 ∧ 已加入 ∧ 狀態 drawn／guessing／revealed：訂閱 `received/{uid}` → `myReceived`，**不訂閱** `results/{uid}`（規則會擋，訂了會跳權限錯誤）。抽人模式維持現狀。
  - 猜禮物模式 ∧ 狀態 revealed：另外訂閱 `hints`、`gifts` 集合。`results` 和 `guesses` 沿用現有的訂閱。

- [ ] **Step 3：扭蛋**
  - 抽人模式：`<Gacha v-if="myResult" heading="你要送禮物給" :name="nameOf(myResult.receiverUid)" note="要保密喔！" … />`
  - 猜禮物模式：`<Gacha v-if="myReceived" heading="你會收到的禮物提示" :name="myReceived.hint" note="猜猜看是什麼？" … />`
  - `storage-key` 兩種模式都沿用 `opened:${id}`。

- [ ] **Step 4：猜測**（猜禮物模式）
  - 標題：`猜猜你會收到什麼？`
  - 文字輸入：`maxlength="20"`、`pattern=".*\S.*"`、`required`、`placeholder="例如：保溫瓶"`；按鈕 `送出（不能修改）`；呼叫 `run(() => api.guessGift(id, uid, answer.trim()))`。
  - 已猜時顯示：`你猜的是 <b>{{ myGuess.answer }}</b>，等主辦人揭曉。`
  - 抽人模式的猜測區塊不動。

- [ ] **Step 5：揭曉**（猜禮物模式；抽人模式不動）
  - 每一組一個 `<li class="rise" :style="riseDelay(i)">`，三行：
    1. `{{ nameOf(r.id) }} → {{ nameOf(r.receiverUid) }}`
    2. `{{ 送禮者的提示 }} ＝ {{ 送禮者的禮物名稱 }}`，以 `r.id` 去 hints／gifts 查
    3. `<span class="text-sm text-slate-500">` 內放 `{收禮者}猜：{answer}`；收禮者沒有猜時，改成 `{收禮者}沒有猜`。以 `r.receiverUid` 去 guesses 查
  - 不顯示「神偵探」那一行。

- [ ] **Step 6：驗證**

Run: `npm test && npm run build`
Expected：test `# pass 9`、build 零錯誤。

---

### Task 6: 文件、發布、部署、實測

**Files:**
- Modify: `README.md`（「使用方式」段落）

- [ ] **Step 1：README**：在「使用方式」後面補上一段：
  `兩種玩法（建立房間時選）：抽人＝打開扭蛋看你要送誰，交換當天猜誰送你；猜禮物＝大家在抽籤前填禮物的注音提示，打開扭蛋看你會收到的禮物提示，交換當天猜是什麼，揭曉後再照名單交換。`

- [ ] **Step 2：問使用者是否發布 `firestore.rules`**，等使用者明確同意。

- [ ] **Step 3：在 Firebase 主控台發布規則**（`xmas-gacha-74878` → Firestore → 規則），發布前比對內容長度或雜湊，確認和本機一致。

- [ ] **Step 4：用 Rules Playground 實測**（room 文件要先有對應的 `mode`、`status`、`hostUid`）。預期結果：
  - 20 個注音字的提示：create **允許**；
  - 含中文「一」的提示：**拒絕**；
  - 主辦人 get `gifts/{別人}`：**拒絕**；
  - 猜禮物模式送禮者在 drawn 時 get 自己的 `results`：**拒絕**；
  - get 別人的 `received`：**拒絕**。

- [ ] **Step 5：問使用者是否以 Sigma945 身分 commit 並 push 到 `dev`**；同意後 commit（Conventional Commits、繁體中文描述、`Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`），push，再用 `gh run watch` 看部署。

- [ ] **Step 6：列出使用者要用手機實測的項目**
  - 猜禮物完整流程：建立 → 兩支手機加入 → 填寫和修改我的禮物 → 抽籤 → 轉扭蛋看到提示 → 開放猜測 → 輸入答案 → 揭曉並排；
  - 有人沒填時不能抽籤；
  - iOS 和 Android 打得出單獨的注音符號；
  - 另外開一個抽人模式房間，原本流程不變。
