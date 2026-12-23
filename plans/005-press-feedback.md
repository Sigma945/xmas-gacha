# 005 — 按鈕和扭蛋加上按下去的回饋

- **Status**: DONE
- **Commit**: de832d2
- **Severity**: MEDIUM
- **Category**: Physicality & origin（press feedback）
- **Estimated scope**: 2 檔，4 行
- **Depends on**: 001（`--motion-out`）、004（扭蛋按鈕結構和 `:disabled`）

## Problem

全站所有按鈕（`.btn`、`.btn-sub`）和扭蛋都沒有按下去的回饋。手機上點下去畫面沒反應，要等 Firestore 回應才看得到變化，會讓人懷疑有沒有點到。

```css
/* src/style.css:6-7 — current */
.btn { @apply w-full cursor-pointer rounded-lg bg-red-600 px-4 py-2 font-bold text-white disabled:cursor-not-allowed disabled:opacity-40; }
.btn-sub { @apply cursor-pointer rounded-lg border border-slate-300 px-3 py-1 text-sm disabled:opacity-40; }
```

```css
/* src/components/Gacha.vue — current（已套用 004） */
.capsule { position: relative; width: 72px; height: 72px; cursor: pointer; }
```

## Target

- 按鈕按下時縮到 0.97 倍，扭蛋按下時縮到 0.95 倍（較大、較好玩的目標可以縮多一點）。
- 過渡 `transform 160ms var(--motion-out)`。放開時用同一條過渡回彈。
- 停用中的按鈕（`:disabled`）不縮，以免看起來可以按。
- 只用 `:active`，不加 hover 動畫，所以不必另外處理觸控裝置的假 hover。

## Repo conventions to follow

- `src/style.css` 的元件 class 是用 `@apply` 寫的。這裡用純 CSS 規則寫在同一個檔案，不要硬塞進 `@apply`。
- 曲線用 `var(--motion-out)`（`cubic-bezier(0.23, 1, 0.32, 1)`）。

## Steps

1. `src/style.css`：在 `.btn-sub { ... }` 那行後面加上：
   ```css
   .btn, .btn-sub { transition: transform 160ms var(--motion-out); }
   .btn:active:not(:disabled), .btn-sub:active:not(:disabled) { transform: scale(0.97); }
   ```
2. `src/components/Gacha.vue` `<style scoped>`：
   - `.capsule { ... }` 那行的最後一個分號後面加上 ` transition: transform 160ms var(--motion-out);`，變成：
     ```css
     .capsule { position: relative; width: 72px; height: 72px; cursor: pointer; transition: transform 160ms var(--motion-out); }
     ```
   - 在 `.capsule` 那行下面加一行：
     ```css
     .capsule:active:not(:disabled) { transform: scale(0.95); }
     ```

## Boundaries

- 不要改 `.btn`、`.btn-sub` 原本的 `@apply` 內容。
- 不要加 hover 效果。
- 不要用 `transition: all`。
- 程式碼和上面的 current 不一致時，停下來回報。
- 不要 commit。

## Verification

- **Mechanical**：`npm run build` 零錯誤。
- **Feel check**：`npm run dev`，**用手機實機**（`npm run dev -- --host`，手機連同一個網路）：
  - 按住「建立房間」「加入」「轉動扭蛋」等按鈕，會微微縮小；放開會彈回。
  - 按住 disabled 的按鈕（例如重複的互抽組合「新增」），不會縮。
  - 按住扭蛋會縮得比按鈕明顯一點；開殼中（disabled）不會縮。
  - 快速連點同一個按鈕，縮放不會從頭重播、也不會卡住（transition 會從目前位置接續）。
- **Done when**：所有按鈕和扭蛋都有按壓回饋，停用的元素沒有。
