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
  { id: "grouping-115", title: "115 異想教室分組與需求系統", category: "development", url: "https://script.google.com/macros/s/AKfycbwns2D5U81lzoACxdlcW2pPyRRmN7ug_w2KEOo4NrX6npdas1sgYyZgpcSF8YHrmvRaUA/exec", description: "GAS 試算表連線版（A2 需求勾選、A3 組別表、分組配對與 A4 輸出）", status: "GAS", displayMode: "newtab" }
];

// 選填：依「檔名」補充名稱與說明，搬資料夾不受影響。沒寫的作品用網頁標題。
window.WORKSPACE_INFO = {
  "ecity-city_tour.html": { title: "E-City｜立體導航城", status: "v0.4" },
  "motion-wall.html": { title: "教學動態效果展示牆" },
  "sinny-test.html": { title: "Sinny 角色庫｜測試頁" },
  "malaysia-trip.html": { title: "馬來西亞親子行程 2027", description: "行程、地圖、想去清單" },
  "where_is_the_cat_index.html": { title: "Where's the Cat?｜貓咪樂園", description: "介係詞互動遊戲" },
  "where_is_the_cat_v2.html": { title: "Where's the Cat? v2｜單箱側視圖", description: "介係詞互動遊戲", status: "v2" },
  "map.html": { title: "台灣 3D 立體紙地圖" },
  "ssjhs-campus-3d.html": { title: "新市國中 3D 互動校園導覽圖" },
  "ssjhs-58.html": { title: "第58屆校慶運動會｜班級＆檢錄查詢系統", description: "賽程時間表、班級選手、檢錄單、工作職掌" },
  "christmas-tree-3d.html": { title: "Merry Christmas｜3D 互動聖誕樹", description: "發光粒子與螺旋光帶、自由掛飾品與音樂盒" }
};

// 備援清單：第一次開啟就查不到 GitHub 時使用。
window.WORKSPACE_FALLBACK = [
  "works/development/ecity-city_tour.html",
  "works/development/motion-wall.html",
  "works/development/sinny-test.html",
  "works/development/malaysia-trip.html",
  "works/admin/ssjhs-58.html",
  "works/teaching/where_is_the_cat_index.html",
  "works/teaching/where_is_the_cat_v2.html",
  "works/hobby/map.html",
  "works/hobby/ssjhs-campus-3d.html",
  "works/hobby/christmas-tree-3d.html"
];
