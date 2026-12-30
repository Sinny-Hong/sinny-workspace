// 作品分類看資料夾：works/development、admin、teaching、hobby。把 .html 放進去就會自動顯示。
window.WORKSPACE_CATEGORIES = [
  { id: "development", title: "開發中" },
  { id: "admin", title: "已完成｜行政" },
  { id: "teaching", title: "已完成｜教學" },
  { id: "hobby", title: "已完成｜興趣" }
];

// 不在 works/ 裡的作品（外部網站、試算表、心評工具）寫在這裡。
window.WORKSPACE_LINKS = [
  { id: "assessment", title: "心評測驗評分換算", category: "admin", url: "assessment-library.html", description: "識字量、聽覺理解、閱讀推理、數學計算、社會適應、SBASC", status: "", displayMode: "newtab" },
  { id: "sheet-115", title: "115 異想教室｜試算表後台", category: "admin", url: "https://docs.google.com/spreadsheets/d/1OjvsW0rhY_HhYZCqfpHFRI6abEW8Eu8GdQvZN_Twsek/edit", description: "A0設定、A1個資、A2配課、A3授課、A4原班、A5簡介 總控試算表", status: "Sheet", displayMode: "newtab" },
  { id: "grouping-115", title: "115 異想教室｜分組與需求", category: "admin", url: "https://script.google.com/a/macros/ssjhs.tn.edu.tw/s/AKfycbxwS3e7T-MNoM2HSW6HKkH3Acm6KWSdO4HQBQrGJxeUbUy-bhWy_Zxx8zv1uW8riwdUHQ/exec?page=grouping", description: "A2 學生需求勾選、A3 組別表、分組配對與 A4／Word 輸出", status: "GAS", displayMode: "newtab" },
  { id: "schedule-115", title: "115 異想教室｜智慧排課", category: "admin", url: "https://script.google.com/a/macros/ssjhs.tn.edu.tw/s/AKfycbxwS3e7T-MNoM2HSW6HKkH3Acm6KWSdO4HQBQrGJxeUbUy-bhWy_Zxx8zv1uW8riwdUHQ/exec?page=schedule", description: "總課表、教師版、班級通知單、學生個人課表、點名表與教室日誌", status: "GAS", displayMode: "newtab" },
  { id: "scores-115", title: "115 異想教室｜成績比例與登錄", category: "admin", url: "https://script.google.com/a/macros/ssjhs.tn.edu.tw/s/AKfycbxwS3e7T-MNoM2HSW6HKkH3Acm6KWSdO4HQBQrGJxeUbUy-bhWy_Zxx8zv1uW8riwdUHQ/exec?page=scores", description: "國英數抽離過半即時比例運算、其他科／巡迴平時表現登記與列印", status: "GAS", displayMode: "newtab" },
  { id: "notice-115", title: "115 異想教室｜特殊需求學生簡介", category: "admin", url: "https://script.google.com/a/macros/ssjhs.tn.edu.tw/s/AKfycbxwS3e7T-MNoM2HSW6HKkH3Acm6KWSdO4HQBQrGJxeUbUy-bhWy_Zxx8zv1uW8riwdUHQ/exec?page=notice", description: "依 A5簡介 與 A4原班 自動產生教師通知單與五處室行政總表", status: "GAS", displayMode: "newtab" }
];

// 選填：依「檔名」補充名稱與說明，搬資料夾不受影響。沒寫的作品用網頁標題。
window.WORKSPACE_INFO = {
  "ecity-city_tour.html": { title: "E-City｜立體導航城", status: "v0.4" },
  "motion-wall.html": { title: "教學動態效果展示牆" },
  "font-library.html": { title: "教材字型庫", description: "中文、英文、注音字型示範與載入方式" },
  "sinny-test.html": { title: "Sinny 角色庫｜測試頁" },
  "malaysia-trip.html": { title: "馬來西亞親子行程 2027", description: "行程、地圖、想去清單" },
  "where_is_the_cat_index.html": { title: "Where's the Cat?｜貓咪樂園", description: "介係詞互動遊戲" },
  "where_is_the_cat_v2.html": { title: "Where's the Cat? v2｜單箱側視圖", description: "介係詞互動遊戲", status: "v2" },
  "map.html": { title: "台灣 3D 立體紙地圖" },
  "ssjhs-campus-3d.html": { title: "新市國中 3D 互動校園導覽圖" },
  "ssjhs-58.html": { title: "校慶運動會｜班級＆檢錄查詢系統（示範版）", description: "賽程時間表、班級選手、檢錄點名、工作職掌（12 位測試假名）" },
  "guidance-briefing.html": { title: "輔導室升學簡介｜互動簡報（大電視版）", description: "升學管道時程、學制比較、臺南／全國五專地圖、108 分試算、預估積分、15 群科、五專科系與多元管道快查" },
  "tainan-115-choice-booklet.html": { title: "新市國中｜志願試選填參考手冊（B4 橫式雙面）", description: "115 學年官方簡章參考（紅字）／116 最新核定（黑字），含高中職、進修部、完免 8 校、技優甄審、實用技能與五專完優聯", status: "115參考" },
  "tainan-115-choice-sheet.html": { title: "新市國中｜志願試選填手寫單（A4 黑白友善）", description: "每校 6 格科系、防呆須知、108 分檢核、選填時程與家長簽名（可搭配 B4 參考手冊對照填寫）", status: "115參考" },
  "christmas-tree-3d.html": { title: "Merry Christmas｜3D 互動聖誕樹", description: "發光粒子與螺旋光帶、自由掛飾品與音樂盒" }
};

// 備援清單：第一次開啟就查不到 GitHub 時使用。
window.WORKSPACE_FALLBACK = [
  "works/development/ecity-city_tour.html",
  "works/development/motion-wall.html",
  "works/development/font-library.html",
  "works/development/sinny-test.html",
  "works/development/malaysia-trip.html",
  "works/admin/ssjhs-58.html",
  "works/admin/guidance-briefing.html",
  "works/admin/tainan-115-choice-booklet.html",
  "works/admin/tainan-115-choice-sheet.html",
  "works/teaching/where_is_the_cat_index.html",
  "works/teaching/where_is_the_cat_v2.html",
  "works/hobby/map.html",
  "works/hobby/ssjhs-campus-3d.html",
  "works/hobby/christmas-tree-3d.html"
];
