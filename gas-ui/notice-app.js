(function () {
  'use strict';

  /* 四頁共用頂列樣式 */
  if (!document.getElementById('xbarCss')) {
    const link = document.createElement('link');
    link.id = 'xbarCss';
    link.rel = 'stylesheet';
    link.href = 'https://sinny-hong.github.io/sinny-workspace/gas-ui/toolbar.css?v=' + Date.now();
    document.head.appendChild(link);
  }
  document.addEventListener('click', e => {
    document.querySelectorAll('details.xbar-menu[open]').forEach(m => {
      if (!m.contains(e.target) || e.target.closest('.xbar-list button')) m.open = false;
    });
  });


  const OFFICES = ['教務處', '學務處', '總務處', '輔導室', '校長室'];

  const FALLBACK_INFO = {
    title: '新市國中 115學年度 特殊需求學生簡介',
    greeting: 'OOO老師您好：',
    paragraphs: [
      '為協助您掌握任教班級中特殊需求學生之學習、溝通、情緒與身心狀況，以下整理目前較重要的需求與教學提醒，供課堂安排與班級互動時參考。',
      '學生狀況可能隨時間調整，如有疑問、觀察到新的適應情形，或需要進一步資訊，請與輔導室（6005）或異想教室（6019）聯繫。',
      '本資料涉及學生個人與身心資訊，僅供校內教學與輔導使用，請妥善保管，勿公開、轉傳或另作無關用途。'
    ],
    signoff: '輔導室、異想教室 敬上'
  };

  let a0Meta = {
    termCode: '115-1',
    yearNum: '115',
    schoolShort: '新市國中'
  };

  const state = {
    teachers: new Map(),
    clubs: new Map(),
    studentsByClass: new Map(),
    allStudents: [],
    eligibleTeachers: [],
    info: { ...FALLBACK_INFO },
    activeView: 'teacher',
    grade: 'all',
    loaded: false,
    restoreAfterPrint: null
  };

  const $ = id => document.getElementById(id);

  function text(tag, className, value) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    el.textContent = value;
    return el;
  }

  function classSort(a, b) {
    return String(a).localeCompare(String(b), 'zh-Hant', { numeric: true });
  }

  function studentClassFor(teachingClass) {
    return String(teachingClass || '')
      .trim()
      .replace(/班$/, '')
      .replace(/^7(?=\d{2}$)/, '1')
      .replace(/^8(?=\d{2}$)/, '2')
      .replace(/^9(?=\d{2}$)/, '3');
  }

  function parseA0Rows(rawRows) {
    const rows = Array.isArray(rawRows) ? rawRows : [];
    rows.forEach(row => {
      if (!Array.isArray(row)) return;
      const colA = String(row[0] ?? '').trim();
      const colB = String(row[1] ?? '').trim();
      if (!colA || !colB) return;
      if (colA.includes('學期代碼') || colA === '學期') {
        const m = colB.match(/^(\d+)\s*[-－–]\s*([12])$/);
        if (m) {
          a0Meta.termCode = `${m[1]}-${m[2]}`;
          a0Meta.yearNum = m[1];
        } else {
          const ym = colB.match(/(\d+)/);
          if (ym) a0Meta.yearNum = ym[1];
        }
      } else if (colA.includes('學校名稱') || colA === '學校') {
        a0Meta.schoolShort = colB.replace(/^臺南市立/, '').replace(/國民中學$/, '國中') || '新市國中';
      }
    });
  }

  // 說明文字取自 A0設定「通用備註」列（C 欄套用報表空白或指定特殊生介紹）
  function buildInfo(a0Rows) {
    const paragraphs = [];
    (a0Rows || []).forEach(row => {
      if (!row) return;
      const key = String(row[0] || '').trim();
      const scope = String(row[2] || '').trim();
      if (!key.startsWith('通用備註') || (scope && !/特殊生|介紹|簡介/.test(scope))) return;
      String(row[1] || '').split(/\r?\n/).map(v => v.trim()).filter(Boolean).forEach(v => paragraphs.push(v));
    });
    return {
      info: {
        ...FALLBACK_INFO,
        title: `${a0Meta.schoolShort} ${a0Meta.yearNum}學年度 特殊需求學生簡介`,
        paragraphs: paragraphs.length ? paragraphs : FALLBACK_INFO.paragraphs
      },
      fallback: !paragraphs.length
    };
  }

  function mountShellIfNeeded() {
    if (!document.getElementById('noticeAppStyle')) {
      const style = document.createElement('style');
      style.id = 'noticeAppStyle';
      style.textContent = `
        :root { --ink:#172033; --muted:#64748b; --line:#cbd5e1; --soft:#f1f5f9; --accent:#2563eb; --green:#059669; --danger:#c1121f; }
        * { box-sizing:border-box; }
        html, body { height:auto !important; overflow:auto !important; }
        body { margin:0; color:var(--ink); background:#eef2f7; font-family:"Noto Sans TC","Microsoft JhengHei",sans-serif; }
        button, select { font:inherit; }
        button { cursor:pointer; }
        button:disabled, select:disabled { opacity:.5; cursor:not-allowed; }
        .control-shell { position:sticky; top:0; z-index:20; background:rgba(255,255,255,.97); border-bottom:1px solid #dbe2ea; box-shadow:0 2px 10px #0f172a12; }
        .mode-switch { display:flex; justify-content:center; gap:5px; padding:8px 16px 0; }
        .mode-btn { height:36px; min-width:132px; padding:0 18px; border:1px solid #b8c4d2; border-radius:9px 9px 0 0; background:#f8fafc; color:#475569; font-weight:900; }
        .mode-btn.active { color:#fff; background:#334155; border-color:#334155; }
        .toolbar { display:flex; flex-wrap:wrap; gap:10px; align-items:center; max-width:1180px; margin:auto; padding:10px 16px 8px; }
        .toolbar[hidden] { display:none; }
        .toolbar label { font-weight:800; }
        .toolbar select, .toolbar button { height:39px; border-radius:8px; border:1px solid #b8c4d2; background:#fff; padding:0 12px; }
        .toolbar select { min-width:180px; }
        .toolbar button { font-weight:800; }
        .toolbar button.primary { color:#fff; background:var(--accent); border-color:var(--accent); }
        .toolbar button.all-print { color:#fff; background:var(--green); border-color:var(--green); }
        .grade-options { display:flex; gap:4px; padding:3px; border:1px solid #cbd5e1; border-radius:9px; background:#f1f5f9; }
        .grade-btn { height:31px !important; padding:0 10px !important; border:0 !important; background:transparent !important; color:#475569; }
        .grade-btn.active { color:#fff !important; background:#475569 !important; }
        .status-row { display:flex; justify-content:center; padding:0 16px 9px; }
        .status { color:var(--muted); font-size:13px; }
        .status.error { color:#b91c1c; font-weight:800; }
        .screen-note { max-width:210mm; margin:12px auto 0; color:var(--muted); font-size:13px; }
        #pages { padding:12px 0 32px; }
        .notice-page { width:210mm; height:297mm; margin:0 auto 16px; padding:10mm 10mm 9mm; overflow:hidden; background:#fff; box-shadow:0 4px 18px #0f172a20; break-after:page; page-break-after:always; }
        .notice-page:last-child { break-after:auto; page-break-after:auto; }
        .title-row { display:grid; grid-template-columns:45mm minmax(0,1fr) 34mm; align-items:center; gap:2mm; padding-bottom:2mm; border-bottom:2px solid var(--ink); }
        .notice-page h1 { margin:0; text-align:center; font-size:19px; font-weight:900; letter-spacing:.025em; white-space:nowrap; }
        .office-mark { padding:1px 4px 2px; text-decoration:underline; text-underline-offset:3px; text-decoration-thickness:2px; background:linear-gradient(transparent 38%,#fbcfe8 38%,#fbcfe8 90%,transparent 90%); -webkit-print-color-adjust:exact; print-color-adjust:exact; }
        .teacher-greeting { justify-self:start; padding:1px 4px 2px; font-size:19px; font-weight:950; white-space:nowrap; background:linear-gradient(transparent 38%,#fbcfe8 38%,#fbcfe8 90%,transparent 90%); -webkit-print-color-adjust:exact; print-color-adjust:exact; }
        .admin-office { justify-self:start; font-size:18px; font-weight:950; white-space:nowrap; }
        .header-actions { justify-self:end; display:flex; flex-direction:column; align-items:flex-end; gap:1mm; }
        .confidential-stamp { min-width:30mm; height:10mm; padding:0 2.2mm; display:grid; place-items:center; color:var(--danger); background:#fff5f5; border:2px solid var(--danger); border-radius:5px; font-size:14.5px; font-weight:950; letter-spacing:.04em; white-space:nowrap; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
        .page-number { min-height:4mm; color:#475569; font-size:10.5px; white-space:nowrap; }
        .intro-block { margin-top:1.8mm; padding:1.7mm 2.5mm 1.5mm; border:1px solid var(--line); border-radius:4px; font-size:14px; line-height:1.35; }
        .intro-list { margin:0; padding-left:1.45em; list-style-type:disc; }
        .intro-list li { margin:0 0 .8mm; padding-left:.2em; text-align:justify; }
        .intro-list li:last-child { margin-bottom:.5mm; }
        .signoff { margin:.5mm 0 0; text-align:right; font-weight:800; letter-spacing:.04em; }
        .content-grid { display:grid; grid-template-columns:41mm minmax(0,1fr); gap:3mm; padding-top:2.3mm; }
        .section-title { margin:0 0 2mm; padding:1.5mm 2mm; background:var(--soft); border-left:4px solid #64748b; font-size:15px; font-weight:900; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
        .class-list { border:1px solid var(--line); border-radius:5px; overflow:hidden; }
        .class-item { padding:2.1mm 2.2mm; border-bottom:1px solid var(--line); line-height:1.35; }
        .class-item:last-child { border-bottom:0; }
        .class-code { display:inline-block; min-width:26px; margin-right:5px; font-size:15px; font-weight:900; }
        .subjects { font-size:14px; }
        .student-list { border-top:1.5px solid #94a3b8; }
        .student-item { display:grid; grid-template-columns:52mm minmax(0,1fr); align-items:start; gap:1mm; padding:1.45mm .7mm; border-bottom:1px solid #b9c4d0; line-height:1.3; break-inside:avoid; page-break-inside:avoid; }
        .student-meta { font-size:14.2px; font-weight:800; white-space:nowrap; }
        .student-meta.with-staff { display:grid; justify-content:start; font-variant-numeric:tabular-nums; }
        .student-staff { grid-column:3; margin-top:.3mm; margin-left:-.45em; color:#475569; font-size:11.5px; font-weight:500; }
        .admin-body .intro-block { margin:0 0 3mm; }
        .student-note { font-size:14.2px; overflow-wrap:anywhere; white-space:pre-line; }
        .continuation-header { display:grid; grid-template-columns:minmax(0,1fr) 34mm; align-items:start; gap:4mm; padding-bottom:2mm; border-bottom:2px solid var(--ink); }
        .continuation-title { align-self:center; font-size:18px; font-weight:950; }
        .continuation-body, .admin-body { padding-top:3mm; }
        .admin-filter-note { margin:-.5mm 0 2mm; color:#475569; font-size:12px; text-align:right; }
        .empty { padding:6mm; text-align:center; color:var(--muted); border:1px dashed var(--line); }
        .loading-card { width:min(720px,calc(100% - 32px)); margin:48px auto; padding:28px; text-align:center; background:#fff; border-radius:12px; box-shadow:0 4px 18px #0f172a12; }
        #measureRoot { position:absolute; left:-12000px; top:0; width:210mm; visibility:hidden; pointer-events:none; }
        #measureRoot .notice-page { margin:0; box-shadow:none; }
        @page { size:A4 portrait; margin:0; }
        @media print {
          body { background:#fff !important; }
          .control-shell, .screen-note, .loading-card, #measureRoot { display:none !important; }
          #pages { padding:0 !important; }
          .notice-page { width:210mm; height:297mm; margin:0; box-shadow:none; }
        }
        @media (max-width:850px) {
          .mode-switch { justify-content:flex-start; overflow-x:auto; }
          .toolbar { align-items:stretch; }
          .toolbar label { width:100%; }
          .toolbar select { flex:1; min-width:150px; }
          .grade-options { width:100%; overflow-x:auto; }
          .screen-note { margin-inline:16px; }
          #pages { overflow-x:auto; padding-inline:10px; }
        }
      `;
      document.head.appendChild(style);
    }

    if (document.getElementById('pages')) return;

    document.body.className = '';
    const host = document.getElementById('app') || document.getElementById('noticeApp') || document.body;
    host.innerHTML = `
      <section class="control-shell">
        <header class="xbar">
          <div class="xbar-brand"><span class="xbar-mark"></span><h1 class="xbar-title">異想教室特殊需求學生簡介</h1></div>
          <div class="xbar-actions">
            <div class="xbar-tabs" aria-label="呈現模式">
              <button id="teacherModeBtn" class="active" type="button">教師通知單</button>
              <button id="clubModeBtn" type="button">社團通知單</button>
              <button id="adminModeBtn" type="button">行政總表</button>
            </div>
            <button id="refreshBtn" class="xbar-btn" type="button">🔄 重新讀取</button>
            <details class="xbar-menu"><summary class="xbar-btn print">🖨️ 列印 ▾</summary><div class="xbar-list"><button id="printOneBtn" type="button" disabled>列印本頁</button><hr><button id="printAllBtn" type="button" disabled>列印全部教師通知單</button><button id="printAllClubsBtn" type="button" disabled>列印全部社團通知單</button><button id="printAllOfficesBtn" type="button" disabled>列印全部處室總表</button><button id="printEverythingBtn" type="button" disabled>全部列印</button></div></details>
          </div>
        </header>
        <div id="teacherControls" class="toolbar">
          <label for="teacherSelect">授課教師</label>
          <select id="teacherSelect" disabled><option>資料載入中…</option></select>
        </div>
        <div id="clubControls" class="toolbar" hidden>
          <label for="clubSelect">社團</label>
          <select id="clubSelect" disabled></select>
        </div>
        <div id="adminControls" class="toolbar" hidden>
          <label for="officeSelect">留存處室</label>
          <select id="officeSelect" disabled></select>
          <label>年級</label>
          <div class="grade-options" role="group" aria-label="年級篩選">
            <button class="grade-btn active" type="button" data-grade="all">全校</button>
            <button class="grade-btn" type="button" data-grade="1">一年級</button>
            <button class="grade-btn" type="button" data-grade="2">二年級</button>
            <button class="grade-btn" type="button" data-grade="3">三年級</button>
          </div>
        </div>
        <div class="status-row"><span id="status" class="status" role="status">正在讀取試算表（A5簡介＋A4原班）…</span></div>
      </section>
      <div id="screenNote" class="screen-note">列印時請選 A4、直向、縮放 100%，並關閉頁首與頁尾。整疊列印採全部單面，每一頁都有姓名或留存處室及頁碼。</div>
      <main id="pages"><div class="loading-card">正在整理教師、任教班級與特殊生資料…</div></main>
      <div id="measureRoot" aria-hidden="true"></div>
    `;
  }

  function buildState(teachingRows, studentRows) {
    state.teachers.clear();
    state.studentsByClass.clear();

    for (const [index, r] of (studentRows || []).entries()) {
      const cls = String(r['班級'] || '').trim().replace(/班$/, '');
      const name = String(r['學生'] || '').trim();
      if (!cls || !name) continue;
      const student = {
        className: cls,
        name: name,
        disability: String(r['障礙類別'] || '').trim() || '未填',
        note: String(r['特殊狀況'] || '').trim(),
        tutor: String(r['導師'] || '').trim(),
        resource: String(r['輔導教師'] || '').trim(),
        club: String(r['社團選擇'] || '').trim(),
        order: index
      };
      if (!state.studentsByClass.has(student.className)) state.studentsByClass.set(student.className, []);
      state.studentsByClass.get(student.className).push(student);
    }

    state.allStudents = [...state.studentsByClass.values()]
      .flat()
      .sort((a, b) => classSort(a.className, b.className) || a.order - b.order);

    state.clubs.clear();
    for (const student of state.allStudents) {
      if (!student.club || !/^[12]/.test(student.className)) continue;
      if (!state.clubs.has(student.club)) state.clubs.set(student.club, []);
      state.clubs.get(student.club).push(student);
    }

    for (const r of (teachingRows || [])) {
      const teacher = String(r['教師'] || '').trim();
      const className = String(r['班級'] || '').trim().replace(/班$/, '');
      const subject = String(r['科目'] || '').trim();
      if (!teacher || !className || !subject) continue;
      if (!state.teachers.has(teacher)) state.teachers.set(teacher, new Map());
      const classes = state.teachers.get(teacher);
      if (!classes.has(className)) classes.set(className, new Set());
      classes.get(className).add(subject);
    }

    state.eligibleTeachers = [...state.teachers.keys()]
      .filter(name => [...state.teachers.get(name).keys()].some(c => state.studentsByClass.has(studentClassFor(c))))
      .sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  }

  function teacherData(name) {
    const classes = [...(state.teachers.get(name) || new Map()).entries()]
      .filter(([c]) => state.studentsByClass.has(studentClassFor(c)))
      .sort(([a], [b]) => classSort(a, b));
    const seen = new Set();
    const students = [];
    for (const [teachingClass] of classes) {
      for (const student of state.studentsByClass.get(studentClassFor(teachingClass)) || []) {
        const key = `${student.className}\u0000${student.name}`;
        if (!seen.has(key)) {
          seen.add(key);
          students.push(student);
        }
      }
    }
    students.sort((a, b) => classSort(a.className, b.className) || a.order - b.order);
    return { name, classes, students };
  }

  function greetingFor(name) {
    const template = state.info.greeting || FALLBACK_INFO.greeting;
    if (/OOO/i.test(template)) return template.replace(/OOO/gi, name);
    if (/[○Ｏ]{3}/.test(template)) return template.replace(/[○Ｏ]{3}/g, name);
    if (template.includes('{教師}')) return template.replaceAll('{教師}', name);
    return `${name}老師您好：`;
  }

  function adminStudents() {
    return state.grade === 'all'
      ? state.allStudents
      : state.allStudents.filter(s => s.className.startsWith(state.grade));
  }

  function makeStamp() { return text('div', 'confidential-stamp', '密件勿外流'); }
  function makeHeaderActions() {
    const actions = text('div', 'header-actions', '');
    actions.append(makeStamp(), text('div', 'page-number', ''));
    return actions;
  }

  function makeStudentItem(student, showStaff) {
    const item = text('article', 'student-item', '');
    const meta = text('div', 'student-meta', showStaff ? '' : `${student.className}｜${student.name}｜${student.disability}`);
    if (showStaff) {
      // 行政總表：班級、姓名固定欄寬，導師行與障礙類別第一個字對齊
      const nameEm = Math.max(3, ...state.allStudents.map((s) => [...String(s.name)].length));
      meta.classList.add('with-staff');
      meta.style.gridTemplateColumns = `max-content ${nameEm + 1}em max-content`;
      meta.append(
        text('span', '', `${student.className}｜`),
        text('span', '', `${student.name}｜`),
        text('span', '', student.disability),
        text('div', 'student-staff', `（${student.tutor || '—'}／${student.resource || '—'}）`)
      );
    }
    item.append(meta, text('div', 'student-note', student.note || '—'));
    return item;
  }

  function fillClasses(container, classes) {
    for (const [className, subjects] of classes) {
      const item = text('div', 'class-item', '');
      item.append(
        text('span', 'class-code', className),
        text('span', 'subjects', [...subjects].sort((a, b) => a.localeCompare(b, 'zh-Hant')).join('、'))
      );
      container.append(item);
    }
  }

  function makeIntro() {
    const intro = text('section', 'intro-block', '');
    const list = text('ul', 'intro-list', '');
    state.info.paragraphs.forEach(p => list.append(text('li', '', p)));
    intro.append(list, text('p', 'signoff', state.info.signoff));
    return intro;
  }

  function makeNoticeFirstPage(greeting, leftTitle, fillLeft, studentCount) {
    const page = text('section', 'notice-page', '');
    const header = text('header', 'title-row', '');
    header.append(text('div', 'teacher-greeting', greeting), text('h1', '', state.info.title), makeHeaderActions());
    page.append(header, makeIntro());

    const grid = text('div', 'content-grid', '');
    const left = text('aside', '', '');
    const classes = text('div', 'class-list', '');
    left.append(text('h2', 'section-title', leftTitle));
    fillLeft(classes);
    left.append(classes);

    const right = text('section', '', '');
    right.append(text('h2', 'section-title', `相關特殊生（${studentCount}人）`));
    const students = text('div', 'student-list', '');
    students.dataset.studentList = '';
    right.append(students);

    grid.append(left, right);
    page.append(grid);
    return page;
  }

  function makeNoticeContinuationPage(title) {
    const page = text('section', 'notice-page', '');
    const header = text('header', 'continuation-header', '');
    header.append(text('div', 'continuation-title', title), makeHeaderActions());
    page.append(header);

    const body = text('section', 'continuation-body', '');
    body.append(text('h2', 'section-title', '相關特殊生（續）'));
    const students = text('div', 'student-list', '');
    students.dataset.studentList = '';
    body.append(students);
    page.append(body);
    return page;
  }

  function adminTitle() {
    return `${a0Meta.schoolShort} ${a0Meta.yearNum}學年度 特殊需求學生總表`;
  }

  function gradeLabel() {
    return state.grade === 'all' ? '全校' : `${['', '一', '二', '三'][Number(state.grade)]}年級`;
  }

  function makeAdminFirstPage(office, total) {
    const page = text('section', 'notice-page', '');
    const header = text('header', 'title-row', '');
    const officeLabel = text('div', 'admin-office', '');
    officeLabel.append(text('span', 'office-mark', `${office} 留存`));
    header.append(officeLabel, text('h1', '', adminTitle()), makeHeaderActions());
    page.append(header);

    const body = text('section', 'admin-body', '');
    body.append(
      makeIntro(),
      text('p', 'admin-filter-note', `篩選：${gradeLabel()}`),
      text('h2', 'section-title', `特殊需求學生（${total}人）`)
    );
    const students = text('div', 'student-list', '');
    students.dataset.studentList = '';
    body.append(students);
    page.append(body);
    return page;
  }

  function makeAdminContinuationPage(office) {
    const page = text('section', 'notice-page', '');
    const header = text('header', 'continuation-header', '');
    const title = text('div', 'continuation-title', '');
    title.append(text('span', 'office-mark', office), text('span', '', '｜特殊需求學生總表（續）'));
    header.append(title, makeHeaderActions());
    page.append(header);

    const body = text('section', 'continuation-body', '');
    body.append(text('h2', 'section-title', `特殊需求學生（續｜${gradeLabel()}）`));
    const students = text('div', 'student-list', '');
    students.dataset.studentList = '';
    body.append(students);
    page.append(body);
    return page;
  }

  function pageFits(page) {
    return page.scrollHeight <= page.clientHeight + 1;
  }

  function paginate(students, pageFactory, showStaff) {
    const measure = $('measureRoot');
    const pages = [];
    let index = 0;
    let page = pageFactory(index);
    let list = page.querySelector('[data-student-list]');
    measure.append(page);

    if (!students.length) list.append(text('div', 'empty', '查無符合條件的特殊生'));

    for (const student of students) {
      const item = makeStudentItem(student, showStaff);
      list.append(item);
      if (!pageFits(page) && list.children.length > 1) {
        item.remove();
        pages.push(page);
        index++;
        page = pageFactory(index);
        list = page.querySelector('[data-student-list]');
        measure.append(page);
        list.append(item);
      }
    }

    pages.push(page);
    measure.replaceChildren();

    const total = pages.length;
    pages.forEach((p, i) => {
      const number = p.querySelector('.page-number');
      if (number) number.textContent = total > 1 ? `第 ${i + 1} 頁／共 ${total} 頁` : '';
    });
    return pages;
  }

  function teacherPages(name) {
    const data = teacherData(name);
    return paginate(data.students, index => index === 0
      ? makeNoticeFirstPage(greetingFor(name), '任教班級｜科目', box => fillClasses(box, data.classes), data.students.length)
      : makeNoticeContinuationPage(`${name}老師｜特殊需求學生簡介（續）`));
  }

  function clubPages(club) {
    const students = state.clubs.get(club) || [];
    const fillClub = box => {
      const item = text('div', 'class-item', '');
      item.append(text('span', 'class-code', club));
      box.append(item);
    };
    return paginate(students, index => index === 0
      ? makeNoticeFirstPage(`${club}老師好：`, '社團', fillClub, students.length)
      : makeNoticeContinuationPage(`${club}老師｜特殊需求學生簡介（續）`));
  }

  function adminPages(office) {
    const students = adminStudents();
    return paginate(students, index => index === 0 ? makeAdminFirstPage(office, students.length) : makeAdminContinuationPage(office), true);
  }

  function clubNames() {
    return [...state.clubs.keys()].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  }

  function renderTeacher(names) {
    $('pages').replaceChildren(...names.flatMap(teacherPages));
  }

  function renderAdmin(offices) {
    $('pages').replaceChildren(...offices.flatMap(adminPages));
  }

  function renderClub(names) {
    $('pages').replaceChildren(...names.flatMap(clubPages));
  }

  function renderCurrent() {
    if (!state.loaded) return;
    if (state.activeView === 'club') {
      const club = $('clubSelect').value;
      if (club) renderClub([club]);
      else $('pages').innerHTML = '<div class="loading-card">A5簡介的「社團選擇」欄目前沒有一、二年級學生資料。</div>';
    } else if (state.activeView === 'teacher') {
      const target = $('teacherSelect').value;
      if (target) renderTeacher([target]);
      else $('pages').innerHTML = '<div class="loading-card">目前查無可對應到特殊生的任課教師，請確認 A4原班 與 A5簡介 內容。</div>';
    } else {
      renderAdmin([$('officeSelect').value]);
    }
  }

  function setView(view) {
    state.activeView = view;
    $('teacherModeBtn').classList.toggle('active', view === 'teacher');
    $('adminModeBtn').classList.toggle('active', view === 'admin');
    $('clubModeBtn').classList.toggle('active', view === 'club');
    $('clubControls').hidden = view !== 'club';
    $('teacherControls').hidden = view !== 'teacher';
    $('adminControls').hidden = view !== 'admin';
    $('screenNote').textContent = view !== 'admin'
      ? '列印時請選 A4、直向、縮放 100%，並關閉頁首與頁尾。整疊列印採全部單面，每一頁都有頁碼。'
      : '行政總表使用同一份已載入資料；可依年級篩選，列印採全部單面，每頁都有留存處室及頁碼。';
    renderCurrent();
  }

  function printPages(renderPrint, docTitle) {
    const prevTitle = document.title;
    if (docTitle) document.title = docTitle;
    state.restoreAfterPrint = () => {
      state.restoreAfterPrint = null;
      document.title = prevTitle;
      renderCurrent();
    };
    renderPrint();
    requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
  }

  function printTeachers(all) {
    const teacher = $('teacherSelect').value;
    const fileTitle = all
      ? `${a0Meta.termCode}_特殊需求學生簡介_全部教師`
      : `${a0Meta.termCode}_特殊需求學生簡介_${teacher}`;
    printPages(() => renderTeacher(all ? state.eligibleTeachers : [teacher]), fileTitle);
  }

  function printClubs(all) {
    const club = $('clubSelect').value;
    const fileTitle = `${a0Meta.termCode}_特殊需求學生簡介_社團_${all ? '全部' : club}`;
    printPages(() => renderClub(all ? clubNames() : [club]), fileTitle);
  }

  function printOffices(all) {
    const office = $('officeSelect').value;
    const gTxt = gradeLabel();
    const fileTitle = all
      ? `${a0Meta.termCode}_特殊需求學生總表_全部處室_${gTxt}`
      : `${a0Meta.termCode}_特殊需求學生總表_${office}_${gTxt}`;
    printPages(() => renderAdmin(all ? OFFICES : [office]), fileTitle);
  }

  function populateControls() {
    const teacherSelect = $('teacherSelect');
    const prior = teacherSelect.value;
    teacherSelect.replaceChildren(...state.eligibleTeachers.map(name => {
      const option = text('option', '', name);
      option.value = name;
      return option;
    }));
    if (state.eligibleTeachers.includes(prior)) teacherSelect.value = prior;

    const clubSelect = $('clubSelect');
    const priorClub = clubSelect.value;
    const clubs = clubNames();
    clubSelect.replaceChildren(...clubs.map(name => {
      const option = text('option', '', `${name}（${state.clubs.get(name).length}人）`);
      option.value = name;
      return option;
    }));
    if (clubs.includes(priorClub)) clubSelect.value = priorClub;
    clubSelect.disabled = !clubs.length;
    $('printAllClubsBtn').disabled = !clubs.length;

    const officeSelect = $('officeSelect');
    const priorOffice = officeSelect.value;
    officeSelect.replaceChildren(...OFFICES.map(name => {
      const option = text('option', '', `${name} 留存`);
      option.value = name;
      return option;
    }));
    if (OFFICES.includes(priorOffice)) officeSelect.value = priorOffice;

    const hasTeachers = state.eligibleTeachers.length > 0;
    $('teacherSelect').disabled = !hasTeachers;
    $('printOneBtn').disabled = false;
    $('printEverythingBtn').disabled = false;
    $('printAllBtn').disabled = !hasTeachers;
    $('officeSelect').disabled = false;
    $('printAllOfficesBtn').disabled = false;
  }

  function showLoadError(msg) {
    state.loaded = false;
    $('status').className = 'status error';
    $('status').textContent = '資料載入失敗';
    const card = text('div', 'loading-card', '');
    card.append(
      text('strong', '', '無法讀取試算表（A5簡介／A4原班）'),
      document.createElement('br'),
      text('span', '', msg || '請確認 GAS 已更新並部署 getNoticeData()'),
      document.createElement('br'),
      text('small', '', '請確認試算表包含「A5簡介」與「A4原班」分頁，並已部署最新版網頁應用程式。')
    );
    $('pages').replaceChildren(card);
  }

  // 一格可能有多組「科目＋教師」：分行成對（水墨/郭子維/造構/劉宛青）或每行一組（(單)選數 蔡益明）
  function parseCell(cell) {
    const lines = String(cell).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const pairs = [];
    for (let i = 0; i < lines.length; i++) {
      const parts = lines[i].split(/\s+/);
      if (parts.length >= 2) pairs.push({ subj: parts[0], teaRaw: parts.slice(1).join(' ') });
      else if (i + 1 < lines.length) pairs.push({ subj: lines[i], teaRaw: lines[++i] });
    }
    return pairs;
  }

  function adaptAllSheetsForNotice(res) {
    const sheets = (res && res.sheets) || {};
    const raw = (res && res.raw) || {};
    const names = (res && Array.isArray(res.sheetNames) && res.sheetNames.length)
      ? res.sheetNames
      : Object.keys(sheets);
    const findName = (prefix, kws, fb) =>
      names.find(n => n.toUpperCase().startsWith(prefix)) ||
      names.find(n => kws.some(k => n.includes(k))) || fb;

    const sA0 = findName('A0', ['設定'], 'A0設定');
    const sA4 = findName('A4', ['原班', '班級課表'], 'A4原班');
    const sA5 = findName('A5', ['簡介', '特殊生'], 'A5簡介');

    // 1. 解析 A5簡介學生資料
    const studentRows = (sheets[sA5] || []).map(r => ({
      班級: String(r['班級'] || '').trim().replace(/班$/, ''),
      學生: String(r['學生'] || r['姓名'] || '').trim(),
      障礙類別: String(r['障礙類別'] || r['身心障礙類別'] || '').trim() || '未填',
      特殊狀況: String(r['特殊狀況'] || '').trim(),
      導師: String(r['導師'] || '').trim(),
      輔導教師: String(r['輔導教師'] || '').trim(),
      社團選擇: String(r['社團選擇'] || '').trim()
    })).filter(r => r['班級'] && r['學生']);

    // 2. 直接在前端從 A4原班 萃取「教師任課班級」（班級 / 科目 / 教師）
    const teachingRows = [];
    const seen = {};
    const a4Raw = raw[sA4] || [];
    if (a4Raw.length) {
      let headerRowIdx = a4Raw.findIndex(r => Array.isArray(r) && String(r[0] || '').trim() === '班級');
      if (headerRowIdx < 0) headerRowIdx = 2;
      for (let r = headerRowIdx + 1; r < a4Raw.length; r++) {
        const row = a4Raw[r] || [];
        const rawCls = String(row[0] || '').trim().replace(/班$/, '');
        if (!rawCls) continue;
        for (let col = 1; col <= 40 && col < row.length; col++) {
          const cell = String(row[col] || '').trim();
          if (!cell) continue;
          parseCell(cell).forEach(({ subj, teaRaw }) => {
            // 一、二年級課表上的「社團」不是實際社團老師，改由社團通知單發送
            if (/社團/.test(subj) && /^[78]/.test(rawCls)) return;
            teaRaw.split(/[、,，\/]+/).map(t => t.trim()).filter(Boolean).forEach(tea => {
              const k = `${rawCls}|${subj}|${tea}`;
              if (!seen[k]) {
                seen[k] = true;
                teachingRows.push({ 班級: rawCls, 科目: subj, 教師: tea });
              }
            });
          });
        }
      }
    }

    return {
      teachingRows,
      studentRows,
      a0Rows: raw[sA0] || [],
      updatedAt: (res && res.updatedAt) || ''
    };
  }

  function loadData() {
    [$('teacherSelect'), $('clubSelect'), $('officeSelect'), $('printAllClubsBtn'), $('printOneBtn'), $('printAllBtn'), $('printAllOfficesBtn'), $('printEverythingBtn')]
      .forEach(el => { if (el) el.disabled = true; });
    $('status').className = 'status';
    $('status').textContent = '正在讀取試算表（A5簡介＋A4原班）…';
    $('pages').innerHTML = '<div class="loading-card">正在整理教師、任教班級與特殊生資料…</div>';

    if (!window.google || !google.script || !google.script.run) {
      showLoadError('非 GAS 連線環境，請透過 Apps Script 部署網址（?page=notice）開啟。');
      return;
    }

    try {
      const runner = google.script.run
        .withSuccessHandler(rawRes => {
          try {
            if (!rawRes) throw new Error('後端未回傳資料');
            const data = rawRes.sheets ? adaptAllSheetsForNotice(rawRes) : rawRes;
            if (data.a0Rows) parseA0Rows(data.a0Rows);
            const infoRes = buildInfo(data.a0Rows);
            state.info = infoRes.info;
            buildState(data.teachingRows || [], data.studentRows || []);
            if (!state.allStudents.length) {
              throw new Error('A5簡介目前沒有學生資料列');
            }
            state.loaded = true;
            populateControls();
            renderCurrent();
            const warnNoTea = state.eligibleTeachers.length === 0 ? '（A4原班尚未對應到教師，可先切換至行政總表）' : '';
            $('status').textContent = `已載入 ${state.eligibleTeachers.length} 位相關教師、${state.allStudents.length} 位特殊生${infoRes.fallback ? '；A0 無通用備註，說明採預設文字' : ''}${warnNoTea}；更新時間 ${data.updatedAt || new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}`;
          } catch (err) {
            showLoadError(err.message || String(err));
          }
        })
        .withFailureHandler(err => {
          showLoadError((err && err.message) || String(err));
        });

      if (typeof runner.getAllSheetsData === 'function') {
        runner.getAllSheetsData();
      } else if (typeof runner.getNoticeData === 'function') {
        runner.getNoticeData();
      } else {
        showLoadError('Code.gs 尚未部署 getAllSheetsData()，請貼上最新版程式碼並建立新版本部署。');
      }
    } catch (err) {
      showLoadError((err && err.message) || String(err));
    }
  }

  function bindEvents() {
    $('teacherModeBtn').addEventListener('click', () => setView('teacher'));
    $('adminModeBtn').addEventListener('click', () => setView('admin'));
    $('clubModeBtn').addEventListener('click', () => setView('club'));
    $('teacherSelect').addEventListener('change', renderCurrent);
    $('clubSelect').addEventListener('change', renderCurrent);
    $('officeSelect').addEventListener('change', renderCurrent);
    $('refreshBtn').addEventListener('click', loadData);
    $('printOneBtn').addEventListener('click', () => {
      if (state.activeView === 'teacher') printTeachers(false);
      else if (state.activeView === 'club') printClubs(false);
      else printOffices(false);
    });
    $('printAllClubsBtn').addEventListener('click', () => printClubs(true));
    $('printAllBtn').addEventListener('click', () => printTeachers(true));
    $('printAllOfficesBtn').addEventListener('click', () => printOffices(true));
    $('printEverythingBtn').addEventListener('click', () => printPages(
      () => $('pages').replaceChildren(...state.eligibleTeachers.flatMap(teacherPages), ...clubNames().flatMap(clubPages), ...OFFICES.flatMap(adminPages)),
      `${a0Meta.termCode}_特殊需求學生簡介_全部`));
    document.querySelectorAll('.grade-btn').forEach(button => {
      button.addEventListener('click', () => {
        state.grade = button.dataset.grade;
        document.querySelectorAll('.grade-btn').forEach(b => b.classList.toggle('active', b === button));
        renderCurrent();
      });
    });
    window.addEventListener('afterprint', () => {
      if (state.restoreAfterPrint) state.restoreAfterPrint();
    });
  }

  function boot() {
    mountShellIfNeeded();
    bindEvents();
    loadData();
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
