# 003 — 扭蛋掉落和名字出現：不再從極小放大

- **Status**: DONE
- **Commit**: de832d2
- **Severity**: MEDIUM
- **Category**: Physicality & origin
- **Estimated scope**: 1 檔，4 行
- **Depends on**: 001（需要 `--motion-bounce` 變數）

## Problem

```css
/* src/components/Gacha.vue — current（已套用 001） */
.drop { animation: drop .7s var(--motion-bounce); }
.pop { animation: pop .5s var(--motion-bounce); }
@keyframes drop { from { transform: translateY(-90px) scale(.3); opacity: 0; } }
@keyframes pop { from { transform: scale(.2); } }
```

- **名字**：從 0.2 倍放大，而且一開始就是不透明的，看起來像從一個點炸出來。現實中沒有東西會從「無」長出來，入場應該從 0.9 倍左右加上淡入。
- **扭蛋**：一邊落下 90px，一邊從 0.3 倍長大。看起來不像從機器出口掉下來，比較像憑空變出來的。0.7 秒也偏長。

## Target

```css
.drop { animation: drop 500ms var(--motion-bounce); }
.pop { animation: pop 500ms var(--motion-bounce); }
@keyframes drop { from { transform: translateY(-40px); opacity: 0; } }
@keyframes pop { from { transform: scale(.9); opacity: 0; } }
```

- 扭蛋維持原本大小，從機器底座的位置往下掉 40px，同時淡入。`--motion-bounce`（`cubic-bezier(0.3, 1.6, 0.5, 1)`）會讓它稍微超過落點再彈回，像真的掉下來。
- 名字從 0.9 倍加上淡入，保留同一條彈跳曲線。這是整個 app 最重要的一刻，可以有彈性。
- 這兩個都是每人只看一次的驚喜時刻，500ms 在允許範圍內。

## Repo conventions to follow

- 曲線一律用 `src/style.css` 的 `var(--motion-bounce)`，不要再手打 cubic-bezier。
- 時長寫 `ms`，和 002 的 `200ms`、`700ms` 一致。

## Steps

1. `src/components/Gacha.vue` `<style scoped>`：
   - `.drop { ... }` 整行換成 `.drop { animation: drop 500ms var(--motion-bounce); }`
   - `.pop { ... }` 整行換成 `.pop { animation: pop 500ms var(--motion-bounce); }`
   - `@keyframes drop { ... }` 整行換成 `@keyframes drop { from { transform: translateY(-40px); opacity: 0; } }`
   - `@keyframes pop { ... }` 整行換成 `@keyframes pop { from { transform: scale(.9); opacity: 0; } }`

## Boundaries

- 只改這 4 行，不要動 template 或 script。
- 不要加 `animation-fill-mode`。動畫沒有延遲，用不到。
- 程式碼和上面的 current 不一致時，停下來回報。
- 不要 commit。

## Verification

- **Mechanical**：`npm run build` 零錯誤。
- **Feel check**：`npm run dev`，轉扭蛋 → 打開：
  - 扭蛋從機器底座下緣附近淡入、往下掉，落點有一點點回彈。整個過程大小不變。
  - 名字從略小淡入並輕輕彈到正常大小，不像從一個點炸出來。
  - DevTools → Animations 面板把速度調到 10%：確認扭蛋第一格就是正常大小，名字第一格是 90% 而且透明。
  - 回彈的幅度光看程式碼判斷不了，請實際看。如果覺得名字的彈跳不夠熱鬧，回報給人決定，不要自行調整。
- **Done when**：`grep -nE "scale\(\.[23]\)" src/components/Gacha.vue` 沒有結果。
