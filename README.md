# sinny-workspace
Sinny's Personal Workspace（個人開發工作台）

## 檔案
| 檔案 | 用途 |
|---|---|
| `index.html` | 首頁：待辦、工作紀錄、作品目錄 |
| `viewer.html?category=…` | 分類瀏覽頁（沿用 Lab 實驗區外框） |
| `workspace-data.js` | 分類名稱、外部連結、選填的作品說明 |
| `workspace-loader.js` | 讀取 `works/` 資料夾 |
| `workspace-log.js` | 待辦事項、工作紀錄 |
| `skills.html`、`skills-data.js` | Skills 技能庫 |
| `works/` | 作品網頁 |
| `assessment-library.html`、`assessment/` | 心評評分換算工具 |

## 新增與分類作品
分類看資料夾，放進去就自動顯示（GitHub Pages 約需一兩分鐘更新）：

| 資料夾 | 分類 |
|---|---|
| `works/development/` | 開發中 |
| `works/admin/` | 已完成｜行政 |
| `works/teaching/` | 已完成｜教學 |
| `works/hobby/` | 已完成｜興趣 |

- 完成後把檔案搬到對應資料夾即可；搭配的圖片要一起搬。
- 只偵測資料夾第一層的 `.html`；名稱取網頁的 `<title>`。
- 要自訂名稱或說明，在 `workspace-data.js` 的 `WORKSPACE_INFO` 依檔名填寫（選填）。
- 外部網站、試算表寫在 `WORKSPACE_LINKS`；不允許嵌入的設 `displayMode: "newtab"`。

## 注意
本倉庫公開。不要放未公開考題、學生個資、API 金鑰、密碼，或「知道連結即可檢視」的私人試算表網址。
