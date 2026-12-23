# 001 — 定義共用緩動曲線，取代手打的彈跳曲線

- **Status**: DONE
- **Commit**: de832d2
- **Severity**: LOW
- **Category**: Cohesion & tokens
- **Estimated scope**: 2 檔，約 6 行

## Problem

專案沒有任何共用的緩動曲線。`src/components/Gacha.vue` 手打了兩條幾乎一樣的彈跳曲線：

```css
/* src/components/Gacha.vue:54-55 — current */
.drop { animation: drop .7s cubic-bezier(.3, 1.6, .5, 1); }
.pop { animation: pop .5s cubic-bezier(.3, 1.8, .5, 1); }
```

後續計畫（002–008）都會用到同一組曲線，先在這裡統一定義。

## Target

`src/style.css` 有兩個 CSS 變數，名稱刻意避開 Tailwind v4 內建的 `--ease-*`，免得蓋掉 Tailwind 的 `ease-out` 等 utility：

```css
:root {
  --motion-out: cubic-bezier(0.23, 1, 0.32, 1);    /* 進場、按壓回饋：起步快、收尾柔 */
  --motion-bounce: cubic-bezier(0.3, 1.6, 0.5, 1); /* 扭蛋掉落、名字彈出：稍微超過再彈回 */
}
```

`.drop` 和 `.pop` 都改用 `var(--motion-bounce)`，時長暫時不動（003 會調整）。

## Repo conventions to follow

- 全域樣式都在 `src/style.css`。檔案開頭是 `@import "tailwindcss";`，後面接 `body`、`.card`、`.btn` 等用 `@apply` 寫的 class。
- 純 CSS 可以和 `@apply` 規則放在同一個檔案。

## Steps

1. `src/style.css`：在第 1 行 `@import "tailwindcss";` 和第 3 行 `body { ... }` 之間插入上面 Target 的 `:root { ... }` 區塊，前後各留一行空行。
2. `src/components/Gacha.vue`：
   - 第 54 行改成 `.drop { animation: drop .7s var(--motion-bounce); }`
   - 第 55 行改成 `.pop { animation: pop .5s var(--motion-bounce); }`

## Boundaries

- 不要用 `@theme` 定義，也不要命名成 `--ease-out` / `--ease-in-out`，會和 Tailwind v4 內建變數衝突。
- 不要改 keyframes 或時長，那是 003 的範圍。
- 不要新增其他曲線（例如 ease-in-out），目前沒有地方用到。
- 程式碼和上面的 current 不一致時（版本 de832d2 之後有改過），停下來回報，不要自行發揮。
- 不要 commit。

## Verification

- **Mechanical**：`npm run build` 零錯誤。已知的 chunk > 500 kB 警告是 Firebase SDK 造成的，原本就有。
- **Feel check**：`npm run dev`，轉一次扭蛋：扭蛋掉落和名字彈出的手感應該和改之前幾乎一樣，只有名字的彈跳稍微收斂（1.8 → 1.6）。
- **Done when**：`grep -n "cubic-bezier" src/components/Gacha.vue` 沒有結果，`grep -n "\-\-motion-" src/style.css` 有 2 行。
