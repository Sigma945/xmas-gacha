# 008 — 尊重系統的「減少動態效果」設定

- **Status**: DONE
- **Commit**: de832d2
- **Severity**: MEDIUM
- **Category**: Accessibility
- **Estimated scope**: 2 檔，約 15 行
- **Depends on**: 002、003、004、006、007（要涵蓋它們加的所有動畫，所以最後做）

## Problem

全站沒有任何 `prefers-reduced-motion` 處理。小球亂撞、機器搖晃、扭蛋掉落回彈、殼飛開、名單上升，對容易暈眩的使用者都可能造成不適。iOS「輔助使用 → 動態效果 → 減少動態效果」、Android「移除動畫」、Windows「動畫效果」關閉時，瀏覽器都會回報 `reduce`。

## Target

「減少動態效果」不等於「完全沒有動畫」：**拿掉位移和旋轉，保留淡入淡出**，讓狀態變化還是看得懂。

| 動畫 | 一般 | 減少動態效果 |
|---|---|---|
| 小球亂撞、機器搖晃、轉鈕（002） | 2.2 秒 | 完全跳過：按「轉動扭蛋」直接進入扭蛋狀態 |
| 扭蛋掉落（003） | 往下掉 + 回彈 | 原地淡入 200ms `ease` |
| 名字出現（003） | 放大 + 回彈 | 原地淡入 200ms `ease` |
| 殼裂開（004） | 飛開 + 旋轉 + 淡出 | 原地淡出，時長不變（400ms）。`animationend` 必須照常觸發，否則會卡在 opening |
| 機器淡出（004） | 淡出 | 不變（本來就只有透明度） |
| 揭曉名單（006） | 逐行上升 | 全部同時淡入 200ms `ease`，取消延遲 |
| 新加入參加者（007） | 上升淡入 | 只淡入 |
| 按壓縮放（005） | 0.97 / 0.95 | **保留**：沒有位移，是重要的操作回饋 |

## Repo conventions to follow

- 元件自己的動畫放在該元件的 `<style scoped>`（`Gacha.vue`），共用的放在 `src/style.css`。
- Vue scoped style 裡的 `@keyframes` 會自動加上 scope 後綴，所以 `Gacha.vue` 和 `style.css` 都定義 `fade` 不會衝突。

## Steps

1. `src/components/Gacha.vue` `<script setup>`：`spin()` 函式**第一行**插入：
   ```ts
   if (matchMedia('(prefers-reduced-motion: reduce)').matches) { step.value = 'capsule'; return } // 減少動態效果：不攪動，直接掉出扭蛋
   ```

2. `src/components/Gacha.vue` `<style scoped>` 最後加上：
   ```css
   @media (prefers-reduced-motion: reduce) {
     .drop, .pop { animation: fade 200ms ease; }
     .opening .top, .opening .bottom { animation-name: fade-out; }
   }
   @keyframes fade { from { opacity: 0; } }
   @keyframes fade-out { to { opacity: 0; } }
   ```
   （殼只換 `animation-name`，保留 400ms 和 `forwards`，`animationend` 照常觸發 `open()`。）

3. `src/style.css` 最後加上：
   ```css
   @media (prefers-reduced-motion: reduce) {
     .rise { animation: fade 200ms ease both; animation-delay: 0s !important; }
     .join-enter-from { transform: none; }
   }
   @keyframes fade { from { opacity: 0; } }
   ```
   （`!important` 是因為延遲寫在 inline style，沒有它蓋不掉。）

## Boundaries

- 不要用 `animation: none` 處理殼裂開，否則 `animationend` 不會觸發，扭蛋會永遠打不開。
- 不要拿掉按壓縮放。
- 不要用 `* { animation: none !important }` 這類全域清空，原因同上。
- 程式碼和 002–007 完成後的狀態不一致時，停下來回報。
- 不要 commit。

## Verification

- **Mechanical**：`npm run build` 零錯誤；`npm test` 6 個全過。
- **Feel check**：DevTools → ⋮ → More tools → Rendering → 「Emulate CSS media feature prefers-reduced-motion」選 `reduce`，然後：
  - 按「轉動扭蛋」：機器不搖、球不動，扭蛋立刻原地淡入。
  - 點扭蛋：殼原地淡出，約 0.4 秒後名字淡入，不會卡住。
  - 揭曉房間重新整理：名單和神偵探同時淡入。
  - 按鈕按下去仍然會縮。
  - 把模擬改回 `no-preference`，確認 002–007 的一般動畫都恢復。
  - 最後用手機實機打開系統的「減少動態效果」再走一次。
- **Done when**：模擬 `reduce` 時畫面上沒有位移或旋轉，而且每個流程都能走完。
