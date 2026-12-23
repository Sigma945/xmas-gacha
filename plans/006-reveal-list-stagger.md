# 006 — 揭曉名單一行一行出現

- **Status**: DONE
- **Commit**: de832d2
- **Severity**: LOW（missed opportunity）
- **Category**: Missed opportunities / Cohesion（stagger）
- **Estimated scope**: 2 檔，約 8 行
- **Depends on**: 001（`--motion-out`）

## Problem

主辦人按下「揭曉答案」之後，整份配對名單和「神偵探」結果一次全部冒出來。揭曉是整場活動最後的高潮，現在毫無鋪陳。

```html
<!-- src/views/Room.vue:144-150 — current -->
<section v-if="me && status === 'revealed'" class="card">
  <h3 class="font-bold">🎉 揭曉</h3>
  <ul class="space-y-1">
    <li v-for="r in results" :key="r.id">{{ nameOf(r.id) }} → {{ nameOf(r.receiverUid) }}</li>
  </ul>
  <p class="font-bold">神偵探：{{ winners.length ? winners.join('、') : '沒有人猜中' }}</p>
</section>
```

## Target

- 標題「🎉 揭曉」和卡片本身不動（一個容器只做一層進場）。
- 每一行配對從下方 8px 淡入上升，400ms，`var(--motion-out)`。
- **延遲不等距**：第 i 行延遲 `round(sqrt(min(i, 8)) × 120)` ms，依序是 0、120、170、208、240、268、294、317、339ms。間隔越來越短，看起來像一波自然湧上來，不像節拍器。從第 9 行起都和第 8 行一起出現，人再多也不會等太久。
- 「神偵探」那行排在最後一個位置（用 `results.length` 當索引），是整段的收尾。
- 這是一次性的慶祝時刻，總長約 740ms，在允許範圍內。

## Repo conventions to follow

- `Room.vue` 沒有 `<style>` 區塊，共用樣式都放在 `src/style.css`。新的 `.rise` class 也放那裡。
- `Room.vue` 的小工具函式寫成箭頭函式常數，例如 `const nameOf = (id: string) => ...`（第 35 行）、`const isCorrect = (g: WithId<Guess>) => ...`（第 106 行）。

## Steps

1. `src/style.css` 最後加上：
   ```css
   .rise { animation: rise 400ms var(--motion-out) both; }
   @keyframes rise { from { opacity: 0; transform: translateY(8px); } }
   ```
   （`both` 讓還在等延遲的元素先保持透明，不會先閃一下。）

2. `src/views/Room.vue` `<script setup>`：在 `const winners = computed(...)`（第 107 行）下面加一行：
   ```ts
   const riseDelay = (i: number) => ({ animationDelay: `${Math.round(Math.sqrt(Math.min(i, 8)) * 120)}ms` }) // 揭曉名單逐行出現，間隔遞減
   ```

3. `src/views/Room.vue` `<template>` 揭曉區塊：
   - `<li v-for="r in results" :key="r.id">` 改成
     `<li v-for="(r, i) in results" :key="r.id" class="rise" :style="riseDelay(i)">`
   - `<p class="font-bold">神偵探：` 改成
     `<p class="rise font-bold" :style="riseDelay(results.length)">神偵探：`

## Boundaries

- 不要讓 `<section>` 或 `<h3>` 也做進場動畫。
- 不要改成 `<TransitionGroup>`：這裡只有進場，CSS animation 就夠了。
- 不要讓延遲等距（例如 `i * 80`）。
- 「減少動態效果」在 008 處理。
- 程式碼和上面的 current 不一致時，停下來回報。
- 不要 commit。

## Verification

- **Mechanical**：`npm run build` 零錯誤。
- **Feel check**：`npm run dev`，開一個 status 是 revealed 的房間（例如測試房間 `GaidI9jO43Qqb8wQACla`），重新整理頁面：
  - 配對一行一行湧上來，前幾行間隔明顯、後面越來越密，最後「神偵探」收尾。
  - 還沒輪到的行一開始是透明的，不會先閃現再消失。
  - DevTools → Animations 面板調到 25%，確認延遲是越來越短，不是等距。
  - 「像一波湧上來」還是「像一行一行打字」，光看程式碼判斷不了，請實際看。
- **Done when**：揭曉名單和神偵探依序出現，沒有閃爍。
