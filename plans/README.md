# 動畫改善計畫

來源：`improve-animations` 盤點（2026-12-23，commit `de832d2`）。每份計畫都可以獨立交給 agent 執行，裡面附有現況程式碼、目標數值、步驟、邊界和驗收方式。

## 計畫一覽

| # | 計畫 | 嚴重度 | 狀態 |
|---|---|---|---|
| 001 | [定義共用緩動曲線](001-motion-tokens.md) | LOW | DONE |
| 002 | [扭蛋小球改成隨機碰撞的物理動畫](002-gacha-ball-physics.md) | **HIGH** | DONE |
| 003 | [扭蛋掉落和名字出現不再從極小放大](003-capsule-drop-and-name-pop.md) | MEDIUM | DONE |
| 004 | [打開扭蛋：殼裂開、卡片高度不跳](004-capsule-split-open.md) | MEDIUM | DONE |
| 005 | [按鈕和扭蛋的按壓回饋](005-press-feedback.md) | MEDIUM | DONE |
| 006 | [揭曉名單一行一行出現](006-reveal-list-stagger.md) | LOW | DONE |
| 007 | [新加入參加者淡入](007-member-join-fade.md) | LOW | DONE |
| 008 | [尊重「減少動態效果」](008-reduced-motion.md) | MEDIUM | DONE |

## 執行順序

照編號 001 → 008 依序執行。編號就是建議的順序。

## 相依關係

```
001 曲線 ─┬─ 003 掉落/名字 ─┐
          ├─ 004 開殼 ───────┼─ 005 按壓回饋
          ├─ 006 揭曉名單    │
          └─ 007 加入淡入    │
002 小球物理 ────────────────┘（004 的 template 以 002 為基礎）

002～007 全部完成 → 008 減少動態效果（要涵蓋前面所有動畫）
```

- 002 不依賴 001，可以最先做，也可以和 001 平行。
- 006、007 只改 `Room.vue` 和 `style.css`，和 Gacha 那條線互不影響。
- 008 一定最後做。

## 共用約定（每份計畫內也都有寫）

- 曲線變數定義在 `src/style.css` 的 `:root`：`--motion-out: cubic-bezier(0.23, 1, 0.32, 1)`、`--motion-bounce: cubic-bezier(0.3, 1.6, 0.5, 1)`。
- 驗收：`npm test`、`npm run build` 都要零錯誤；動畫手感一律要實際看過（DevTools Animations 面板放慢、手機實機）。
- 計畫只規定改法，不包含 commit。commit 和 push 等人確認後再做。
