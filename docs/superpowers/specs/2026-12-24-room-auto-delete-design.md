# 房間揭曉後 72 小時自動刪除

## 目的
使用者希望活動結束後資料不要一直留著：房間揭曉、狀態變成「結束」後，過 72 小時連同所有資料自動刪除。例：12/25 17:30:08 揭曉 → 12/28 17:30:08 之後刪除。

## 做法比較（使用者選 A）
| 做法 | 實際刪除時間 | 代價 |
|---|---|---|
| **A. GitHub Actions 每小時排程** | 72～73 小時（GitHub 尖峰時可能再延遲） | 需要服務帳戶金鑰放 GitHub Secrets；公開 repo 60 天沒 commit 會暫停排程 |
| B. Cloud Functions 排程 | 誤差數分鐘 | 要升級 Blaze 綁信用卡，多一套部署 |
| C. Firestore TTL | 到期後通常 24 小時內 | 只刪房間文件、不刪子集合；免費方案可用性未確認 |

## 設計
- **結束時間**：揭曉時前端寫 `rooms/{id}.revealedAt = serverTimestamp()`。規則要求它等於 `request.time`，且只能在 `guessing → revealed` 這一步寫，之後不能改（避免主辦人延後刪除）。舊版網頁只寫 status 仍然允許。
- **刪除時間**：`deleteAt(revealedAt) = revealedAt + 72 小時`（`src/draw.ts`），網頁顯示和排程共用同一個函式。
- **排程**：`.github/workflows/cleanup.yml` 每小時第 17 分執行 `scripts/cleanup.ts`（firebase-admin），查 `status == 'revealed'` 的房間：
  - 有 `revealedAt` 且已過刪除時間 → `recursiveDelete` 整個房間（含子集合）。
  - 沒有 `revealedAt`（功能上線前揭曉、或用舊版網頁揭曉）→ 補記為現在，從現在起算 72 小時（Claude 的決定：避免一上線就刪掉剛揭曉的房間）。
  - 只印數量，不印房號或房名（公開 repo 的 Actions 紀錄公開）。
- **網頁**：揭曉後頂端顯示「結束時間 12/25 17:30:08・12/28 17:30:08 之後自動刪除」。房間不存在時顯示「找不到這個房間：揭曉超過 72 小時的房間會自動刪除，或是連結有誤。」，其他訂閱因房間消失而失敗時不蓋掉這段說明。
- **網路重送**：`reveal()` 失敗時檢查房間是否已經是 revealed，是的話視為成功（第一次其實已寫入，重送的伺服器時間不同會被規則擋下）。

## 不做
- 一直沒揭曉的房間（建了沒用）不會被刪；之後需要再加「建立超過 N 天就刪除」。

## 部署順序
1. 發布 `firestore.rules`（新網頁揭曉時會寫 `revealedAt`，舊規則會擋）。
2. 使用者自己在 Firebase 產生服務帳戶金鑰，貼到 GitHub Secrets `FIREBASE_SERVICE_ACCOUNT`。
3. push 到 dev（部署網頁、啟用排程），到 Actions 手動執行一次 Delete expired rooms 確認成功。

## 實測（2026-12-24）
規則（hash `e943bac09fc86b2f`）發布後，在正式環境用 1 個匿名帳號、2 個「[規則實測]」房間驗證 7 項全部通過：非揭曉步驟寫結束時間被拒、揭曉時寫假時間被拒、揭曉時寫伺服器時間允許且讀回是現在、揭曉後改結束時間被拒、舊版只改狀態的揭曉仍允許。
