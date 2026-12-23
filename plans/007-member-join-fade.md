# 007 — 有人即時加入時，名字淡入

- **Status**: DONE
- **Commit**: de832d2
- **Severity**: LOW（missed opportunity）
- **Category**: Missed opportunities
- **Estimated scope**: 2 檔，約 4 行
- **Depends on**: 001（`--motion-out`）

## Problem

參加者名單是 Firestore 即時同步的。主辦人在等大家加入時，新名字會直接冒出來，下面的內容瞬間往下推，很容易沒注意到有人加入。

```html
<!-- src/views/Room.vue:152-160 — current -->
<section v-if="(me || isHost) && status !== 'revealed'" class="card">
  <h3 class="font-bold">參加者（{{ members.length }}）</h3>
  <ul class="space-y-1">
    <li v-for="m in members" :key="m.id" class="flex justify-between">
      ...
    </li>
  </ul>
</section>
```

## Target

- 用 Vue 內建的 `<TransitionGroup>`，**只做進場**：新加入的那一行從下方 4px 淡入，200ms，`var(--motion-out)`。
- 頁面剛載入時已經在名單上的人不做動畫（`TransitionGroup` 預設 `appear` 為 false）。
- 被「移除」的人直接消失，不做離場動畫。沒定義離場 transition 時，Vue 會立刻移除元素，下面的行也不會卡在原位等待。
- 每天看的次數不多，但這是有意義的即時狀態變化，200ms 夠明顯又不拖。

## Repo conventions to follow

- 共用樣式放 `src/style.css`。
- `<TransitionGroup>` 是 Vue 內建元件，SFC template 裡直接用，不需要 import。

## Steps

1. `src/views/Room.vue` 參加者區塊：
   - `<ul class="space-y-1">` 改成 `<TransitionGroup tag="ul" name="join" class="space-y-1">`
   - 對應的 `</ul>` 改成 `</TransitionGroup>`
   - **只改參加者區塊的這一組**。揭曉區塊和互抽組合區塊的 `<ul>` 都不要動。

2. `src/style.css` 最後加上：
   ```css
   .join-enter-from { opacity: 0; transform: translateY(4px); }
   .join-enter-active { transition: opacity 200ms var(--motion-out), transform 200ms var(--motion-out); }
   ```

## Boundaries

- 不要加 `.join-leave-*` 或 `.join-move`：移除和換位都維持瞬間完成。
- 不要加 `appear`。
- 不要動 `<li>` 的內容和 class。
- 程式碼和上面的 current 不一致時，停下來回報。
- 不要 commit。

## Verification

- **Mechanical**：`npm run build` 零錯誤。
- **Feel check**：`npm run dev`，電腦開一個新房間當主辦人，手機（或無痕視窗）用另一個暱稱加入：
  - 電腦上的參加者名單，新名字輕輕淡入，人數同步加一。
  - 重新整理電腦頁面：已在名單上的人直接顯示，沒有整排淡入。（如果名單資料比區塊晚到，第一次可能會一起淡入一次，屬於可接受範圍。）
  - 主辦人按「移除」：那一行立刻消失，下面的行直接補上，沒有殘影。
- **Done when**：新加入有淡入，載入和移除沒有多餘動畫。
