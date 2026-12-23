# 004 — 打開扭蛋：殼裂成兩半，再出現名字，卡片高度不跳動

- **Status**: DONE
- **Commit**: de832d2
- **Severity**: MEDIUM（missed opportunity：最高情緒時刻目前是直接換畫面）
- **Category**: Missed opportunities
- **Estimated scope**: 1 檔，template 約 10 行、CSS 約 10 行、script 2 行
- **Depends on**: 001（`--motion-out`）、002（template 已改用 `balls`）、003（`.pop` 已調好）

## Problem

點下扭蛋時，`open()` 直接把 `step` 改成 `'open'`：整台機器瞬間消失，名字出現。這是整個 app 情緒最高的一刻，卻是瞬間換畫面。另外三個狀態的內容高度不同（待機 288px、扭蛋 360px、打開 116px），所以下面「猜猜誰送你禮物」的卡片每換一次狀態就會上下跳。

```ts
// src/components/Gacha.vue — current
const step = ref<'idle' | 'spinning' | 'capsule' | 'open'>(read() ? 'open' : 'idle') // idle → spinning → capsule → open
```

```html
<!-- src/components/Gacha.vue — current（已套用 002） -->
<div class="flex flex-col items-center gap-4 text-center">
  ...
  <template v-else>
    <div :class="{ shake: step === 'spinning' }">
      ...機器...
    </div>
    <button v-if="step === 'capsule'" class="capsule drop" aria-label="打開扭蛋" @click="open" />
    <p v-if="step === 'capsule'">點扭蛋打開</p>
    <button v-else class="btn" :disabled="step === 'spinning'" @click="spin">轉動扭蛋</button>
  </template>
</div>
```

```css
/* current */
.capsule { width: 72px; height: 72px; border-radius: 50%; cursor: pointer; background: linear-gradient(#facc15 50%, #fff 50%); border: 3px solid #b45309; }
```

## Target

多一個 `'opening'` 狀態，時間軸如下：

| 時間 | 元素 | 動作 |
|---|---|---|
| 0ms（點擊） | 扭蛋上半殼 | 往左上飛開並旋轉 −25°、淡出，400ms，`var(--motion-out)` |
| 0ms | 扭蛋下半殼 | 往右下掉並旋轉 15°、淡出，400ms，`var(--motion-out)` |
| 0ms | 機器、「點扭蛋打開」文字 | 原地淡出，300ms，`var(--motion-out)`（比殼早結束，換畫面前就已經看不到） |
| 400ms（上半殼 `animationend`） | 名字區塊 | 呼叫 `open()` → `step = 'open'`，名字用 003 的 `pop` 彈出 |

- 扭蛋用兩個半圓 `<span>` 組成，外觀和原本的漸層圓一樣：上黃下白、棕色外框，接縫也是 3px。
- 根容器加 `min-h-90`（360px，剛好是最高的扭蛋狀態），加上 `justify-center`，三個狀態的卡片高度一致，不再跳動。
- 「轉動扭蛋」按鈕只在 idle/spinning 出現。原本的 `v-else` 掛在提示文字上，加了 opening 狀態後必須改寫，否則開殼時按鈕會冒出來。
- 開殼中的扭蛋按鈕設為 `disabled`，避免連點。

## Repo conventions to follow

- 狀態機就是 `step` 這個 ref，型別是字串 union，註解寫流程（`// idle → spinning → ...`）。
- 曲線用 `var(--motion-out)`（定義在 `src/style.css`，值是 `cubic-bezier(0.23, 1, 0.32, 1)`）。
- 樣式寫在 `Gacha.vue` 的 `<style scoped>`，一行一條規則。

## Steps

1. `<script setup>`：`step` 那行改成：
   ```ts
   const step = ref<'idle' | 'spinning' | 'capsule' | 'opening' | 'open'>(read() ? 'open' : 'idle') // idle → spinning → capsule → opening → open
   ```
   `open()` 函式本體不動。

2. `<template>` 根元素：
   `<div class="flex flex-col items-center gap-4 text-center">` 改成
   `<div class="flex min-h-90 flex-col items-center justify-center gap-4 text-center">`

3. `<template v-else>` 裡：
   - 機器外層 `<div :class="{ shake: step === 'spinning' }">` 改成
     `<div :class="{ shake: step === 'spinning', 'fade-out': step === 'opening' }">`
   - 把這三行：
     ```html
     <button v-if="step === 'capsule'" class="capsule drop" aria-label="打開扭蛋" @click="open" />
     <p v-if="step === 'capsule'">點扭蛋打開</p>
     <button v-else class="btn" :disabled="step === 'spinning'" @click="spin">轉動扭蛋</button>
     ```
     換成：
     ```html
     <template v-if="step === 'capsule' || step === 'opening'">
       <button class="capsule drop" :class="{ opening: step === 'opening' }" aria-label="打開扭蛋" :disabled="step === 'opening'" @click="step = 'opening'">
         <span class="half top" @animationend="open" />
         <span class="half bottom" />
       </button>
       <p :class="{ 'fade-out': step === 'opening' }">點扭蛋打開</p>
     </template>
     <button v-else class="btn" :disabled="step === 'spinning'" @click="spin">轉動扭蛋</button>
     ```

4. `<style scoped>`：
   - `.capsule { ... }` 整行換成：
     ```css
     .capsule { position: relative; width: 72px; height: 72px; cursor: pointer; }
     .half { position: absolute; left: 0; width: 100%; height: 50%; border: 3px solid #b45309; }
     .top { top: 0; border-radius: 36px 36px 0 0; border-bottom-width: 1.5px; background: #facc15; }
     .bottom { bottom: 0; border-radius: 0 0 36px 36px; border-top-width: 1.5px; background: #fff; }
     .opening .top { animation: split-top 400ms var(--motion-out) forwards; }
     .opening .bottom { animation: split-bottom 400ms var(--motion-out) forwards; }
     .fade-out { opacity: 0; transition: opacity 300ms var(--motion-out); }
     ```
   - 在 keyframes 區塊最後加上：
     ```css
     @keyframes split-top { to { transform: translate(-12px, -28px) rotate(-25deg); opacity: 0; } }
     @keyframes split-bottom { to { transform: translate(10px, 16px) rotate(15deg); opacity: 0; } }
     ```

## Boundaries

- `open()` 只能由上半殼的 `animationend` 觸發。不要另外用 `setTimeout(400)`，否則時長會有兩個來源。
- `@animationend` 只掛在 `.top` 上：`.drop` 的掉落動畫是在按鈕（父元素）上，animationend 事件只會往上冒泡，不會往下傳，所以不會誤觸。
- 不要用 Vue `<Transition>` 包 v-if/v-else。上面的做法已經避免了瞬間換畫面，用不到。
- 不要動 `.drop`、`.pop`、小球、`spin()`。
- 程式碼和上面的 current 不一致時，停下來回報。
- 不要 commit。

## Verification

- **Mechanical**：`npm run build` 零錯誤（vue-tsc 會檢查 `step = 'opening'` 符合型別）。
- **Feel check**：`npm run dev`，用還沒打開過的瀏覽器（或清掉 localStorage 的 `opened:<房間id>`）轉扭蛋 → 點扭蛋：
  - 殼的上半往左上飛開、下半往右下掉，同時機器淡出；殼消失後名字才彈出來，中間沒有空白一閃，也沒有機器瞬間消失。
  - 從待機 → 轉動 → 扭蛋 → 打開，整張卡片的高度都不變，下面的卡片不會跳。
  - 開殼過程中連點扭蛋不會有反應。
  - DevTools → Animations 面板調到 10%：殼飛開的方向和旋轉看起來像「被打開」，不像兩塊各自滑走。
  - 重新整理頁面：直接顯示名字（localStorage 記住已打開），不會卡在 opening。
- **Done when**：上面每一點都成立。
