// Skills 技能庫。status 只能是 "built"（已建立）、"idea"（構想中）、"research"（待研究）。
// 範例：{ name: "技能名稱", purpose: "用途", status: "idea", url: "" }
window.WORKSPACE_SKILLS = [
  {
    name: "sinny-assessment-handout｜能力評估互動電子講義",
    purpose: "將歷屆能力評估考古題 PDF 轉製為單檔 A4 互動式電子講義（含批改、提示、詳解、注音與學生／注音／教師三模式列印）。",
    status: "built",
    url: "https://github.com/Sinny-Hong/spedu-labs/blob/main/life/assessment/SKILL.md"
  },
  {
    name: "sinny-grammar-handout｜英文文法拆解與電子講義",
    purpose: "涵蓋英文文法概念拆解（v2.0 規格）、正式 Word A 卷講義製作（母版 v0.1）與單檔 HTML 互動電子講義轉換（母版 v1.4，含批改、原位解答、點讀／手寫與學生／教師雙模式列印）。",
    status: "built",
    url: "https://github.com/Sinny-Hong/spedu-labs/blob/main/eng-grammar/topic/SKILL.md"
  },
  {
    name: "exam-to-tts-js｜段考報讀（網站 JS 題庫版）",
    purpose: "【Sinny 自用・放網站】將考卷忠實轉成純資料 JS 題庫檔，由 spedu-labs 段考報讀共用母版讀取；改一次母版即可全站升級，檔案小且省 token。",
    status: "built",
    url: "https://github.com/Sinny-Hong/spedu-labs/blob/main/classroom/tts-exam/SKILL.md"
  },
  {
    name: "exam-to-tts-html-single｜段考報讀（一題一頁獨立 HTML 版）",
    purpose: "【同事協作／離線分享】將考卷轉成單一獨立 HTML 檔（內含題庫與播放器）；適合無法上傳 JS 至網站的同事製作，或直接離線傳給學生／家長雙擊開啟。",
    status: "built",
    url: "https://github.com/Sinny-Hong/spedu-labs/blob/main/classroom/tts-exam/html-single/SKILL.md"
  },
  {
    name: "exam-to-tts-layout-pdf｜段考報讀（原卷排版 PDF 版）",
    purpose: "【未來 PDF 考卷用】以 PyMuPDF 保留文字型 PDF 紙本原排版，做成整份往下捲、點哪句唸哪句的報讀網頁（HTML＋圖片資料夾，或 --embed 單檔）；文字型 PDF 免重打整卷。",
    status: "built",
    url: "https://github.com/Sinny-Hong/spedu-labs/blob/main/classroom/tts-exam/layout-pdf/SKILL.md"
  },
  {
    name: "sinny-iep-minutes｜IEP 會議紀錄會前擬稿與改寫",
    purpose: "涵蓋新生期初訂定、寒假第一次檢討（含國三升學轉銜模組）、暑假第二次檢討（含國三畢業轉銜模組）、舊生新學年訂定（未來另補小六升國一新生轉銜模組）。開工前必確認日期、當年度主席、學生是否升級與最新格式；不確定處先條列口頭補充後再生成，學生現況／輔導不確定處一律反紅。",
    status: "built",
    url: "https://github.com/Sinny-Hong/sinny-workspace/blob/main/skills/sinny-iep-minutes/SKILL.md"
  }
];
