# 002 — 扭蛋小球改成在機器裡隨機碰撞的物理動畫

- **Status**: DONE
- **Commit**: de832d2
- **Severity**: HIGH
- **Category**: Interruptibility（轉完瞬間跳回原位）＋ 使用者需求（隨機碰撞）
- **Estimated scope**: 新增 2 檔、修改 2 檔，約 120 行（多數是已驗證、可直接貼上的物理程式）
- **Depends on**: 無（001 先做或後做都可以）

## Problem

1. **轉完瞬間跳回原位**。`spin()` 在 1.6 秒時直接把 `step` 改掉，`.tumble` 和 `.shake` 這兩個 class 跟著被拿掉。這兩個是無限循環的 keyframes，而 9 顆小球有 60–540ms 的錯開延遲，所以當下每顆球都停在半空中的不同位置（最多 36px），一拿掉 class 就全部瞬移回原位。另外 1600ms 和 CSS 動畫時長（`.turn` 0.8s × 2）各寫各的，改一邊另一邊就會對不上。
2. **動作太規律**。每顆球都只在同一條斜線上來回擺動，看不出「在機器裡撞來撞去」的感覺。需求是要隨機碰撞。

```ts
// src/components/Gacha.vue:8-11 — current
function spin() {
  step.value = 'spinning'
  setTimeout(() => (step.value = 'capsule'), 1600)
}
```

```html
<!-- src/components/Gacha.vue:27-39 — current -->
<div :class="{ shake: step === 'spinning' }">
  <div class="relative h-40 w-40 overflow-hidden rounded-full border-4 border-red-600 bg-sky-50">
    <span v-for="i in 9" :key="i" class="ball" :class="{ tumble: step === 'spinning' }" :style="{
      left: `${18 + ((i - 1) % 3) * 38}px`,
      top: `${58 + Math.floor((i - 1) / 3) * 30}px`,
      background: ['#f87171', '#facc15', '#34d399'][i % 3],
      animationDelay: `${i * 60}ms`,
    }" />
  </div>
  <div class="mx-auto -mt-2 flex h-20 w-32 items-center justify-center rounded-b-2xl bg-red-600">
    <div class="knob" :class="{ turn: step === 'spinning' }" />
  </div>
</div>
```

```css
/* src/components/Gacha.vue:48-52, 56-58 — current */
.ball { position: absolute; width: 34px; height: 34px; border-radius: 50%; }
.tumble { animation: tumble .4s ease-in-out infinite alternate; }
.shake { animation: shake .2s linear infinite; }
.knob { width: 44px; height: 12px; border-radius: 6px; background: white; }
.turn { animation: turn .8s linear 2; }
@keyframes tumble { to { transform: translate(8px, -36px); } }
@keyframes shake { 25% { transform: translateX(-4px); } 75% { transform: translateX(4px); } }
@keyframes turn { to { transform: rotate(360deg); } }
```

## Target

小球改用一個小型 2D 物理模擬（重力、隨機往上吹的氣流、撞機器內壁、球與球互撞），每一幀用 `requestAnimationFrame` 前進一步，透過 `transform: translate()` 畫出來。只動 transform，不會觸發 layout。

時間軸只有一個來源（JS 常數）：

| 階段 | 時長 | 動作 |
|---|---|---|
| 攪動 | `AGITATE_MS = 1400` | 小球隨機被吹起、互撞；機器搖晃 `200ms × 7`；轉鈕旋轉 `700ms × 2`（CSS 總長 1400ms，與攪動同時結束） |
| 落下 | `SETTLE_MS = 800` | 不再吹氣，小球受重力落回下半部；機器和轉鈕已停在原位 |
| 結束 | — | 停止 rAF，小球定在當下位置，`step = 'capsule'` |

- 搖晃和轉鈕改成有限次數，最後一格就是原位。等到 2200ms 拿掉 class 時，它們早就停了，所以不會跳。
- 小球從頭到尾都由物理位置決定，沒有 class 可以「拿掉」，所以也不會瞬移。
- 待機時的小球改成擺在 `HOMES`。這是讓舊的 3×3 排列受重力落下後得到的靜止球堆，看起來像真的堆在機器底部。
- 物理是用固定小步長（最多 1/120 秒）模擬的，低幀率手機會在一幀內拆成多步，所以 30、60、120Hz 的手感一致。
- 元件卸載時（例如主辦人在你轉的途中按了揭曉）會取消 rAF。

下面的物理參數已經用暫存腳本模擬驗證過：

- 500 次在 30、60、120Hz 下都沒有 NaN，也沒有球超出機器；
- 攪動時球最高到得了機器頂部（y = −59），最遠離開原位 118px；
- 落下 0.8 秒時，每 16ms 的位移中位數約 0.5px，這時定住看不出來；
- `HOMES` 受重力 1 秒，漂移小於 1px。

## Repo conventions to follow

- 純邏輯放在 `src/` 底下的 `.ts`，測試放 `tests/`，用 `node:test` + `node:assert/strict`，以 `../src/xxx.ts` 帶副檔名 import。範例：`src/draw.ts` 和 `tests/draw.test.ts`。
- `src/` 內部互相 import 不帶副檔名，例如 `import * as api from '../room'`。
- 註解用繁體中文；刻意的簡化要標 `ponytail:` 註解。
- `tsconfig.json` 開了 `strict`、`verbatimModuleSyntax`、`erasableSyntaxOnly`，所以不能用 `enum`，只匯入型別時要寫 `import type`。

## Steps

1. **新增 `src/balls.ts`**，內容整份如下（已驗證，不要改數值）：

```ts
// 扭蛋機裡的小球：簡易 2D 物理（重力、隨機氣流、撞牆、互撞）
// 座標以機器圓心為原點，單位 px、秒
export type Ball = { x: number, y: number, vx: number, vy: number }

// ponytail: 手調數值，要改手感只改這裡
const BALL_R = 17                        // 小球半徑（34px）
export const LIMIT = 76 - BALL_R         // 球心離圓心的最大距離（機器內徑 152px）
const GRAVITY = 900                      // 重力 px/s²
const KICK = 420                         // 一次氣流最多改變多少速度 px/s
const KICK_EVERY = 0.12                  // 攪動時每顆球平均幾秒被吹一次
const BOUNCE = 0.8                       // 撞擊反彈係數
const QUIET = 30                         // 撞擊速度低於此值就不反彈，球堆才不會一直彈
const DRAG = { agitate: 0.4, settle: 5 } // 每秒速度損失比例
const MAX_STEP = 1 / 120                 // 一步最多模擬幾秒；低幀率手機會拆成多步，手感才一致

// 靜止時的球堆位置（球心座標），由舊的 3×3 排列受重力落下求得
export const HOMES: [number, number][] = [[-39, -2], [-6, -7], [24, 9], [-51, 30], [-5, 27], [57, 16], [-26, 53], [8, 58], [39, 45]]

// 前進一幀（dt 秒）；agitate = true 時隨機往上吹，false 時只受重力落下
export function stepBalls(balls: Ball[], dt: number, agitate: boolean, rand = Math.random): void {
  if (dt > MAX_STEP) {
    const n = Math.ceil(dt / MAX_STEP)
    for (let k = 0; k < n; k++) stepBalls(balls, dt / n, agitate, rand)
    return
  }
  const drag = Math.max(0, 1 - (agitate ? DRAG.agitate : DRAG.settle) * dt)
  for (const b of balls) {
    if (agitate && rand() < dt / KICK_EVERY) {
      b.vx += (rand() * 2 - 1) * KICK
      b.vy -= (0.4 + rand() * 0.6) * KICK // 氣流偏向往上吹
    }
    b.vy += GRAVITY * dt
    b.vx *= drag
    b.vy *= drag
    b.x += b.vx * dt
    b.y += b.vy * dt
  }
  for (let pass = 0; pass < 4; pass++) { // 多解幾次，球堆才不會抖
    for (let i = 0; i < balls.length; i++) {
      for (let j = i + 1; j < balls.length; j++) collide(balls[i], balls[j])
    }
    for (const b of balls) hitWall(b) // 撞牆放在互撞之後，球才不會被擠出機器
  }
}

// 兩球互撞：等質量，先推開再交換法線方向的速度
function collide(a: Ball, b: Ball) {
  const dx = a.x - b.x, dy = a.y - b.y
  const d = Math.hypot(dx, dy)
  if (d === 0 || d >= BALL_R * 2) return
  const nx = dx / d, ny = dy / d
  const push = (BALL_R * 2 - d) / 2
  a.x += nx * push; a.y += ny * push
  b.x -= nx * push; b.y -= ny * push
  const vn = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny
  if (vn >= 0) return
  const k = ((vn < -QUIET ? 1 + BOUNCE : 1) * vn) / 2
  a.vx -= k * nx; a.vy -= k * ny
  b.vx += k * nx; b.vy += k * ny
}

// 撞到機器內壁：推回圓內，沿法線反彈
function hitWall(b: Ball) {
  const d = Math.hypot(b.x, b.y)
  if (d <= LIMIT) return
  const nx = b.x / d, ny = b.y / d
  b.x = nx * LIMIT
  b.y = ny * LIMIT
  const vn = b.vx * nx + b.vy * ny
  if (vn <= 0) return
  const k = (vn > QUIET ? 1 + BOUNCE : 1) * vn
  b.vx -= k * nx
  b.vy -= k * ny
}
```

2. **新增 `tests/balls.test.ts`**，內容整份如下：

```ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stepBalls, HOMES, LIMIT, type Ball } from '../src/balls.ts'

// 固定種子的亂數，讓測試結果可重現
const seeded = (s: number) => () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32
const pile = (): Ball[] => HOMES.map(([x, y]) => ({ x, y, vx: 0, vy: 0 }))
const run = (balls: Ball[], seconds: number, agitate: boolean, rand: () => number) => {
  for (let t = 0; t < seconds; t += 1 / 30) stepBalls(balls, 1 / 30, agitate, rand)
}

test('攪動時小球會在機器裡到處跑，但不會跑出機器外', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const balls = pile(), rand = seeded(seed)
    let wander = 0
    for (let t = 0; t < 1.4; t += 1 / 30) {
      stepBalls(balls, 1 / 30, true, rand)
      for (const [i, b] of balls.entries()) {
        assert.ok(Math.hypot(b.x, b.y) <= LIMIT + 0.01)
        wander = Math.max(wander, Math.hypot(b.x - HOMES[i][0], b.y - HOMES[i][1]))
      }
    }
    assert.ok(wander > 40, `seed ${seed} 小球幾乎沒動`)
  }
})

test('停止攪動 0.8 秒後，小球落回機器下半部', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const balls = pile(), rand = seeded(seed)
    run(balls, 1.4, true, rand)
    run(balls, 0.8, false, rand)
    for (const b of balls) assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y))
    assert.ok(balls.reduce((s, b) => s + b.y, 0) / balls.length > 0, `seed ${seed} 沒有落下`)
  }
})

test('靜止球堆受重力不會再移動', () => {
  const balls = pile()
  run(balls, 1, false, Math.random)
  for (const [i, b] of balls.entries()) assert.ok(Math.hypot(b.x - HOMES[i][0], b.y - HOMES[i][1]) < 2)
})
```

3. **`package.json`**：`"test": "node --test tests/draw.test.ts"` 改成 `"test": "node --test tests/draw.test.ts tests/balls.test.ts"`。CI 的 `npm test` 會跟著跑新的測試。

4. **`src/components/Gacha.vue` `<script setup>`**：
   - 第 2 行 `import { ref } from 'vue'` 改成：
     ```ts
     import { onBeforeUnmount, ref } from 'vue'
     import { HOMES, stepBalls } from '../balls'
     ```
   - 第 8–11 行的 `spin()` 整段換成：
     ```ts
     const balls = ref(HOMES.map(([x, y]) => ({ x, y, vx: 0, vy: 0 })))
     const AGITATE_MS = 1400 // 小球被吹動的時間；CSS 的機器搖晃（200ms × 7）和轉鈕（700ms × 2）也是 1400ms
     const SETTLE_MS = 800   // 停止攪動後讓小球落下的時間，之後定住並掉出扭蛋
     let raf = 0

     function spin() {
       step.value = 'spinning'
       const start = performance.now()
       let last = start
       const tick = (now: number) => {
         // 切到背景分頁再回來時，dt 最多算 0.1 秒，避免一次補算太久
         stepBalls(balls.value, Math.min(Math.max(now - last, 0), 100) / 1000, now - start < AGITATE_MS)
         last = now
         if (now - start < AGITATE_MS + SETTLE_MS) raf = requestAnimationFrame(tick)
         else step.value = 'capsule'
       }
       raf = requestAnimationFrame(tick)
     }
     onBeforeUnmount(() => cancelAnimationFrame(raf))
     ```
   - `open()` 不動。

5. **`src/components/Gacha.vue` `<template>`**：第 29–34 行的 `<span v-for="i in 9" ...>` 整段換成：
   ```html
   <span v-for="(b, i) in balls" :key="i" class="ball" :style="{
     transform: `translate(${b.x}px, ${b.y}px)`,
     background: ['#f87171', '#facc15', '#34d399'][(i + 1) % 3],
   }" />
   ```
   `(i + 1) % 3` 是為了保留原本 1-based `i % 3` 的配色順序。外層的 `shake`、`turn` class 綁定都不要動。

6. **`src/components/Gacha.vue` `<style scoped>`**：
   - `.ball` 改成 `.ball { position: absolute; left: calc(50% - 17px); top: calc(50% - 17px); width: 34px; height: 34px; border-radius: 50%; }`（讓 `translate(0, 0)` 剛好在圓心）。
   - 刪掉 `.tumble { ... }` 和 `@keyframes tumble { ... }` 兩行。
   - `.shake` 改成 `.shake { animation: shake 200ms linear 7; }`。
   - `.turn` 改成 `.turn { animation: turn 700ms linear 2; }`。
   - `@keyframes shake` 和 `@keyframes turn` 不動（第一格和最後一格都是原位）。

## Boundaries

- 不要改 `src/balls.ts` 裡的任何數值或演算法；要調手感，留給人工試玩後再改。
- 不要引入動畫或物理套件（Matter.js 等），也不要用 canvas。這裡只有 9 顆球，DOM + transform 就夠了。
- 不要動 `open()`、localStorage 邏輯和 `step === 'open'` 的區塊。
- 不要動 `.capsule`、`.drop`、`.pop`，那是 003、004、005 的範圍。
- 「減少動態效果」的處理在 008，這裡先不要加。
- 程式碼和上面的 current 不一致時，停下來回報。
- 不要 commit。

## Verification

- **Mechanical**：
  - `npm test` → `# pass 6`、`# fail 0`（draw 3 個 + balls 3 個）。
  - `npm run build` 零錯誤（vue-tsc + vite；chunk > 500 kB 警告是原本就有的）。
- **Feel check**：`npm run dev`，進一個狀態是 drawn 的房間，在還沒打開過扭蛋的瀏覽器上按「轉動扭蛋」：
  - 9 顆球被隨機吹起、在機器裡互撞、撞到內壁會彈回，每次轉的路線都不一樣。
  - 1.4 秒後機器停止搖晃、轉鈕停在原本角度，小球落回底部；約 2.2 秒時扭蛋掉出來。**全程沒有任何一顆球瞬移**。
  - DevTools → Performance 錄一次轉動：沒有長任務，幀率維持 60fps；手機上至少 Chrome DevTools 開 4× CPU throttling 試一次。
  - DevTools → Rendering → Frame Rendering Stats，確認轉動時沒有掉幀。
  - 如果覺得球太亂或太慢，記下感受回報，不要自行改數值。
- **Done when**：測試 6 個全過、build 成功、轉動全程沒有瞬移。
