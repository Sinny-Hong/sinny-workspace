# sinny-workspace
Sinny's Personal Workspace（個人開發工作台）

## 檔案
| 檔案 | 用途 |
|---|---|
| `index.html` | 首頁：待辦、工作紀錄、作品目錄 |
| `viewer.html?category=…` | 分類瀏覽頁（沿用 Lab 實驗區外框） |
| `workspace-data.js` | 所有作品資料 |
| `workspace-log.js` | 待辦事項、工作紀錄 |
| `skills.html`、`skills-data.js` | Skills 技能庫 |
| `works/` | 作品網頁 |
| `assessment-library.html`、`assessment/` | 心評評分換算工具 |

## 新增作品
在 `workspace-data.js` 的 `WORKSPACE_WORKS` 加一行，其他頁面會自動更新。

```js
{ id: "my-work", title: "作品名稱", category: "development", url: "works/my-work.html", description: "", status: "", displayMode: "iframe" },
```

- `id`：英文小寫，不可重複
- `category`：`development`（開發中）、`admin`（行政）、`teaching`（教學）、`hobby`（興趣）。改這個值，作品就換分類
- `url`：本倉庫路徑或完整 `https://` 網址
- `status`、`description`：選填
- `displayMode`：`iframe`（瀏覽頁內顯示）或 `newtab`（不允許嵌入的網站、需要登入的試算表）

## 注意
本倉庫公開。不要放未公開考題、學生個資、API 金鑰、密碼，或「知道連結即可檢視」的私人試算表網址。
