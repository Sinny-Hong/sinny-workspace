(function () {
  const DAYS = ['', '週一', '週二', '週三', '週四', '週五'];
  const TABS = [
    { id: 'summary', label: '總表（比例）' },
    { id: 'chinese', label: '國文' },
    { id: 'english', label: '英文' },
    { id: 'math', label: '數學' },
    { id: 'other', label: '其他科／巡迴' }
  ];

  // 核心三科每週原班基準節數與「超過半數」門檻
  // 國文 5 節：>= 3 節 -> 100%，否則 50%
  // 數學 4 節：>= 3 節 -> 100%，<= 2 節 -> 50%
  // 英文 3 節：>= 2 節 -> 100%，否則 50%
  const CORE_RULES = {
    chinese: { label: '國文', total: 5, fullThreshold: 3 },
    english: { label: '英文', total: 3, fullThreshold: 2 },
    math: { label: '數學', total: 4, fullThreshold: 3 }
  };

  let currentTab = 'summary';
  let gradeFilter = 'ALL';
  let searchQuery = '';
  let showArrows = true; // 含箭頭指示 / 純淨無箭頭 切換開關
  let toastTimer = null;

  let meta = {
    schoolName: '臺南市立新市國民中學',
    termCode: '115-1',
    semester: '115學年度第一學期',
    version: '',
    notes: []
  };

  function termCodeToSemester(code) {
    const s = String(code || '').trim();
    if (!s) return '115學年度第一學期';
    const m = s.match(/^(\d+)\s*[-－–]\s*([12])$/);
    if (m) return `${m[1]}學年度第${m[2] === '1' ? '一' : '二'}學期`;
    return s;
  }

  function parseA0SheetRows(rawRows) {
    const rows = Array.isArray(rawRows)
      ? rawRows
      : (rawRows && (rawRows.rows || rawRows.values || rawRows.data)) || [];
    if (!Array.isArray(rows) || !rows.length) return;

    let schoolName = meta.schoolName || '臺南市立新市國民中學';
    let termCode = meta.termCode || '115-1';
    let semester = meta.semester || '115學年度第一學期';
    let version = meta.version || '';
    const notes = [];

    rows.forEach(row => {
      if (!Array.isArray(row)) return;
      const colA = String(row[0] ?? '').trim();
      const colB = String(row[1] ?? '').trim();
      const colC = String(row[2] ?? '').trim();
      const isHeader = (colA === '項目' || colA === '項目名稱' || colA === '設定項目') &&
        (colB === '內容' || colB === '設定內容' || colB === '值' || colC.includes('套用'));
      if (isHeader || (!colA && !colB)) return;

      if (colA.includes('學期代碼') || colA === '學期') {
        if (colB) {
          const m = colB.match(/^(\d+)\s*[-－–]\s*([12])$/);
          if (m) {
            termCode = `${m[1]}-${m[2]}`;
            semester = termCodeToSemester(termCode);
          } else {
            semester = termCodeToSemester(colB);
          }
        }
      } else if (colA.includes('排課版本') || colA.includes('當前版本') || colA === '版本代號' || colA === '版本') {
        if (colB) version = colB;
      } else if (colA.includes('分組版本')) {
        // 分組版本供分組表使用，不列入成績比例頁尾備註
      } else if (colA.includes('學校名稱') || colA === '學校') {
        if (colB) schoolName = colB;
      } else if (colB && colC) {
        notes.push({ key: colA, content: colB, applyTo: colC });
      }
    });

    meta = { ...meta, schoolName, termCode, semester, version, notes };
  }

  function getA0NotesFor(keywords) {
    const kws = Array.isArray(keywords) ? keywords : [keywords];
    return (meta.notes || [])
      .filter(n => n.content && n.applyTo && (n.applyTo.includes('全部') || kws.some(k => k && n.applyTo.includes(k))))
      .map(n => n.content);
  }

  let rawStudents = []; // A1 學生基本資料
  let rawGroups = [];   // A3 授課組別與時間代碼
  let a4State = {
    status: 'idle', // idle | loading | loaded | empty | error
    errorMsg: '',
    classes: {},    // { '102': { class, tutor, orig: { '11': '國文\n李老師', ... } } }
    students: []
  };

  let computedRows = []; // 即時運算後的每位學生比例與抽離明細

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function normalizeClassCode(cls) {
    return String(cls || '').trim().replace(/班$/, '');
  }

  function formatClassLabel(cls) {
    const c = normalizeClassCode(cls);
    return c ? `${c}班` : '';
  }

  function inferGradeFromClass(cls) {
    const c = normalizeClassCode(cls);
    if (!c) return '';
    const first = c[0];
    if (first === '1' || first === '7') return '1';
    if (first === '2' || first === '8') return '2';
    if (first === '3' || first === '9') return '3';
    return first;
  }

  function parseCodes(str) {
    if (!str) return [];
    return [...new Set(String(str).split(/[\s,，、]+/).map(c => c.trim()).filter(c => /^[1-5][1-8]$/.test(c)))];
  }

  function parseStudentLabelFallback(label) {
    const clean = String(label || '').replace(/\s+/g, '').trim();
    const m = clean.match(/^(\d{3})(.+)$/);
    if (m) return { cls: m[1], name: m[2], label: `${m[1]}${m[2]}` };
    return { cls: '', name: clean, label: clean };
  }

  function parseCourseDetail(courseStr) {
    if (!courseStr) return { subject: '', teacher: '' };
    const s = String(courseStr).trim();
    if (s.includes('\n')) {
      const parts = s.split(/\r?\n/);
      return { subject: (parts[0] || '').trim(), teacher: (parts[1] || '').trim() };
    }
    const match = s.match(/^([^(（]+)[(（]([^)）]+)[)）]$/);
    if (match) return { subject: match[1].trim(), teacher: match[2].trim() };
    const spaceParts = s.split(/\s+/);
    if (spaceParts.length > 1) return { subject: spaceParts[0].trim(), teacher: spaceParts.slice(1).join(' ').trim() };
    return { subject: s, teacher: '' };
  }

  function classifyCoreSubject(subjectStr) {
    const s = String(subjectStr || '').trim();
    if (!s) return null;
    if (s.includes('國文') || s.includes('國語') || s === '國') return 'chinese';
    if (s.includes('英語') || s.includes('英文') || s === '英') return 'english';
    if (s.includes('數學') || s === '數') return 'math';
    return null;
  }

  function isItinerantGroup(g) {
    if (!g) return false;
    const combined = `${g.name || ''} ${g.subject || ''} ${g.note || ''} ${g.room || ''}`;
    return combined.includes('巡迴');
  }

  function extractOrigSlots(item) {
    const orig = {};
    if (!item || typeof item !== 'object') return orig;
    if (item.orig && typeof item.orig === 'object') {
      Object.entries(item.orig).forEach(([k, v]) => {
        const code = String(k).replace(/^原/, '').trim();
        if (/^[1-5][1-8]$/.test(code) && String(v || '').trim()) orig[code] = String(v).trim();
      });
    }
    for (let d = 1; d <= 5; d++) {
      for (let p = 1; p <= 8; p++) {
        const code = `${d}${p}`;
        if (!orig[code]) {
          const val = item[`原${code}`] || item[code] || '';
          if (String(val).trim()) orig[code] = String(val).trim();
        }
      }
    }
    return orig;
  }

  function normalizeA4Data(raw) {
    const empty = { status: 'empty', errorMsg: '', classes: {}, students: [] };
    if (!raw) return empty;
    const classes = {};
    const students = [];

    if (!Array.isArray(raw) && raw.classes) {
      const list = Array.isArray(raw.classes) ? raw.classes : Object.entries(raw.classes).map(([k, v]) => ({ class: k, ...(v || {}) }));
      list.forEach(item => {
        const cls = normalizeClassCode(item.class || item.className || item['班級'] || '');
        if (!cls) return;
        classes[cls] = {
          class: cls,
          tutor: String(item.tutor || item.homeroomTeacher || item['導師'] || '').trim(),
          orig: extractOrigSlots(item)
        };
      });
    }

    const rawList = Array.isArray(raw) ? raw : (raw.students || raw.rows || raw.data || []);
    (rawList || []).forEach(item => {
      if (!item || typeof item !== 'object') return;
      const cls = normalizeClassCode(item.class || item.className || item['班級'] || '');
      const name = String(item.name || item.studentName || item['姓名'] || '').trim();
      const tutor = String(item.tutor || item.homeroomTeacher || item['導師'] || '').trim();
      const orig = extractOrigSlots(item);

      if (cls && (Object.keys(orig).length || tutor)) {
        if (!classes[cls] || Object.keys(orig).length > Object.keys(classes[cls].orig || {}).length) {
          classes[cls] = {
            class: cls,
            tutor: tutor || (classes[cls] && classes[cls].tutor) || '',
            orig: Object.keys(orig).length ? orig : ((classes[cls] && classes[cls].orig) || {})
          };
        } else if (tutor && !classes[cls].tutor) {
          classes[cls].tutor = tutor;
        }
      }
      if (name && name !== '姓名') {
        students.push({ class: cls, name, label: `${cls}${name}`.replace(/\s+/g, ''), tutor, orig });
      }
    });

    const hasData = Object.keys(classes).length > 0 || students.length > 0;
    return { status: hasData ? 'loaded' : 'empty', errorMsg: '', classes, students };
  }

  function formatVersionNow() {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function setStatus(text, type) {
    const el = document.getElementById('scoresStatusBadge');
    if (!el) return;
    el.textContent = text;
    el.className = 'text-xs font-semibold px-2 py-0.5 rounded border shrink-0 ' +
      (type === 'dirty' ? 'bg-rose-50 text-rose-700 border-rose-200' :
       type === 'loading' ? 'bg-amber-50 text-amber-700 border-amber-200' :
       'bg-emerald-50 text-emerald-700 border-emerald-200');
  }

  function showToast(type, title, msg) {
    const toast = document.getElementById('scoresToast');
    if (!toast) return;
    document.getElementById('scoresToastTitle').textContent = title;
    document.getElementById('scoresToastMsg').textContent = msg;
    document.getElementById('scoresToastBox').className = 'rounded-xl shadow-lg border px-4 py-3 text-sm flex items-start gap-2.5 ' +
      (type === 'danger' ? 'bg-rose-50 border-rose-300 text-rose-900' :
       type === 'info' ? 'bg-amber-50 border-amber-300 text-amber-900' :
       'bg-emerald-50 border-emerald-200 text-emerald-900');
    document.getElementById('scoresToastIcon').textContent = type === 'danger' ? '🚨' : (type === 'info' ? 'ℹ️' : '✅');
    toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.add('hidden'), type === 'danger' ? 5000 : 2800);
  }

  // ---- 核心零公式即時運算引擎（A1 + A3 + A4） ----
  function recomputeAll() {
    // 1. 建立學生主清單（優先 A1，再補上 A3 中出現但 A1 缺漏的學生）
    const stuMap = new Map();
    (rawStudents || []).forEach(s => {
      const cls = normalizeClassCode(s.class || s.className || s['班級'] || '');
      const name = String(s.name || s.studentName || s['姓名'] || '').trim();
      const seatNo = String(s.seatNo || s.seat || s['座號'] || '').trim();
      const label = String(s.label || `${cls}${name}`).replace(/\s+/g, '').trim();
      if (!label) return;
      const parsed = parseStudentLabelFallback(label);
      const finalCls = cls || parsed.cls;
      const finalName = name || parsed.name;
      const a4Cls = a4State.classes[finalCls];
      stuMap.set(label, {
        class: finalCls,
        grade: String(s.grade || inferGradeFromClass(finalCls)),
        seatNo,
        name: finalName,
        label,
        tutor: String(s.tutor || s['導師'] || (a4Cls && a4Cls.tutor) || '').trim()
      });
    });

    (rawGroups || []).forEach(g => {
      (g.students || []).forEach(rawLbl => {
        const clean = String(rawLbl || '').replace(/\s+/g, '').trim();
        if (!clean || stuMap.has(clean)) return;
        const p = parseStudentLabelFallback(clean);
        const a4Cls = a4State.classes[p.cls];
        stuMap.set(p.label, {
          class: p.cls,
          grade: inferGradeFromClass(p.cls),
          seatNo: '',
          name: p.name,
          label: p.label,
          tutor: (a4Cls && a4Cls.tutor) || ''
        });
      });
    });

    const a4Ready = a4State.status === 'loaded';

    // 2. 針對每位學生比對 A3 時間代碼與 A4 原班課表
    computedRows = [...stuMap.values()].map(stu => {
      const a4Cls = a4State.classes[stu.class];
      const a4Stu = a4State.students.find(x => x.label === stu.label || (x.class === stu.class && x.name === stu.name));
      const origMap = (a4Stu && Object.keys(a4Stu.orig || {}).length)
        ? a4Stu.orig
        : ((a4Cls && a4Cls.orig) || {});

      const coreBuckets = {
        chinese: { codes: new Set(), groups: new Set(), spTeachers: new Set(), origTeachers: new Set() },
        english: { codes: new Set(), groups: new Set(), spTeachers: new Set(), origTeachers: new Set() },
        math: { codes: new Set(), groups: new Set(), spTeachers: new Set(), origTeachers: new Set() }
      };
      const otherEntriesMap = new Map(); // key -> { origSubject, origTeacher, groupName, spTeacher, isItinerant, codes: [] }

      (rawGroups || []).forEach(g => {
        const inGroup = (g.students || []).some(lbl => {
          const c = String(lbl || '').replace(/\s+/g, '').trim();
          if (!c) return false;
          if (c === stu.label) return true;
          const p = parseStudentLabelFallback(c);
          return p.cls && stu.class ? (p.cls === stu.class && p.name === stu.name) : (!p.cls && p.name === stu.name);
        });
        if (!inGroup) return;

        const codes = parseCodes(g.timeCode);
        const gName = String(g.name || '').trim();
        const spTeacher = String(g.teacher || '').trim();
        const itinerant = isItinerantGroup(g);

        // 若該組還沒排時間代碼但屬於巡迴／非核心，仍可先記錄在「其他科／巡迴」
        if (!codes.length) {
          if (itinerant || !classifyCoreSubject(g.subject || gName)) {
            const key = `未排時間||${gName}`;
            if (!otherEntriesMap.has(key)) {
              otherEntriesMap.set(key, {
                origSubject: itinerant ? '巡迴輔導' : '未排節次',
                origTeacher: '',
                groupName: gName,
                spTeacher,
                isItinerant: itinerant,
                codes: []
              });
            }
          }
          return;
        }

        codes.forEach(code => {
          const origRaw = origMap[code] || '';
          const parsedOrig = parseCourseDetail(origRaw);
          const origSubject = parsedOrig.subject || '';
          const origTeacher = parsedOrig.teacher || '';

          // 嚴格以 A4 同班同節的原班科目比對；若尚未接通 A4，才暫以 A3 組別科目推算讓畫面可先預覽
          const coreKey = a4Ready
            ? classifyCoreSubject(origSubject)
            : classifyCoreSubject(g.subject || gName);

          if (coreKey && !itinerant) {
            const b = coreBuckets[coreKey];
            b.codes.add(code);
            if (gName) b.groups.add(gName);
            if (spTeacher) b.spTeachers.add(spTeacher);
            if (origTeacher) b.origTeachers.add(origTeacher);
          } else {
            const displayOrigSubj = origSubject || (a4Ready ? '（A4空白）' : '（待接A4）');
            const key = `${displayOrigSubj}|${origTeacher}|${gName}`;
            if (!otherEntriesMap.has(key)) {
              otherEntriesMap.set(key, {
                origSubject: displayOrigSubj,
                origTeacher,
                groupName: gName,
                spTeacher,
                isItinerant: itinerant,
                codes: []
              });
            }
            const entry = otherEntriesMap.get(key);
            if (!entry.codes.includes(code)) entry.codes.push(code);
          }
        });
      });

      // 計算核心三科比例（嚴格超過半數才 100%）
      const coreResult = {};
      Object.keys(CORE_RULES).forEach(k => {
        const rule = CORE_RULES[k];
        const b = coreBuckets[k];
        const count = b.codes.size;
        const pct = count === 0 ? 0 : (count >= rule.fullThreshold ? 100 : 50);
        coreResult[k] = {
          count,
          total: rule.total,
          pct,
          groups: [...b.groups],
          spTeachers: [...b.spTeachers],
          origTeachers: [...b.origTeachers],
          codes: [...b.codes].sort()
        };
      });

      return {
        ...stu,
        core: coreResult,
        others: [...otherEntriesMap.values()]
      };
    }).sort((a, b) =>
      String(a.class || '').localeCompare(String(b.class || ''), 'zh-Hant', { numeric: true }) ||
      (Number(a.seatNo || 999) - Number(b.seatNo || 999)) ||
      String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hant')
    );
  }

  function formatCorePctHtml(info) {
    if (!info || info.pct === 0) return '<span class="text-slate-300">—</span>';
    if (showArrows) {
      if (info.pct === 100) {
        return `<span class="inline-flex items-center gap-0.5 font-bold text-rose-700 whitespace-nowrap">➜ 100%</span><div class="text-[10px] text-slate-500">${info.count}/${info.total}節</div>`;
      }
      return `<span class="inline-flex items-center gap-0.5 font-bold text-indigo-700 whitespace-nowrap">⇄ 50%</span><div class="text-[10px] text-slate-500">${info.count}/${info.total}節</div>`;
    }
    return `<span class="font-bold ${info.pct === 100 ? 'text-rose-700' : 'text-indigo-700'}">${info.pct}%</span><div class="text-[10px] text-slate-500">${info.count}/${info.total}節</div>`;
  }

  function formatCorePctPrint(info) {
    if (!info || info.pct === 0) return '';
    if (showArrows) {
      return info.pct === 100 ? `➜ 100%` : `⇄ 50%`;
    }
    return `${info.pct}%`;
  }

  function formatOtherEntryLine(entry, withArrow) {
    const subjTea = entry.origTeacher
      ? `${entry.origSubject}／${entry.origTeacher}`
      : `${entry.origSubject}`;
    if (withArrow) {
      return `${subjTea} ➜ (${entry.groupName})`;
    }
    return `${subjTea} (${entry.groupName})`;
  }

  function getFilteredRows() {
    const q = searchQuery.trim().toLowerCase();
    return computedRows.filter(r => {
      if (gradeFilter !== 'ALL' && r.grade !== gradeFilter) return false;
      if (q) {
        const hay = `${r.class} ${r.seatNo} ${r.name} ${r.tutor} ${r.others.map(o => `${o.origSubject} ${o.origTeacher} ${o.groupName}`).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  // ---- 自動掛載外殼 UI（若薄殼 HTML 只提供空容器也能完整運作） ----
  function mountShellIfNeeded() {
    if (!document.getElementById('scoresExtraStyle')) {
      const style = document.createElement('style');
      style.id = 'scoresExtraStyle';
      style.textContent = `
        #scoresPrintRoot { display: none; }
        @media print {
          @page { size: A4 portrait; margin: 10mm 10mm; }
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            background: #fff !important;
            height: auto !important;
            overflow: visible !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          body.scores-printing > *:not(#scoresPrintRoot) { display: none !important; }
          body.scores-printing > #scoresPrintRoot { display: block !important; }
          .no-print { display: none !important; }
          .scores-doc-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-family: "DFKai-SB", "BiauKai", "標楷體", "Microsoft JhengHei", serif; }
          .scores-doc-table th, .scores-doc-table td { border: 1px solid #000; padding: 3.5px 4px; vertical-align: middle; color: #000; }
          .scores-doc-table thead { display: table-header-group; }
          .scores-doc-table tr { page-break-inside: avoid; break-inside: avoid; }
        }
      `;
      document.head.appendChild(style);
    }

    if (document.getElementById('scoresMainRoot')) return;

    const host = document.getElementById('app') || document.getElementById('scoresApp') || document.body;
    host.innerHTML = `
      <div id="scoresMainRoot" class="h-screen flex flex-col overflow-hidden bg-slate-100 text-slate-800 text-sm">
        <header class="no-print bg-white border-b border-slate-200 px-3 sm:px-4 py-2 shrink-0 shadow-sm z-20">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <span class="inline-block w-2 h-6 bg-indigo-600 rounded-sm shrink-0"></span>
              <h1 class="text-base sm:text-lg font-bold text-slate-900 truncate">異想教室成績比例與登錄</h1>
              <span id="scoresStatusBadge" class="text-xs font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 shrink-0">讀取中...</span>
            </div>
            <div class="flex flex-wrap items-center gap-1.5 text-xs">
              <button type="button" onclick="ScoresApp.loadData()" class="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold">🔄 重新讀取</button>
              <button type="button" onclick="ScoresApp.printCurrentTab()" class="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-bold shadow-sm">🖨️ 列印</button>
              <button id="btnExportWord" type="button" onclick="ScoresApp.exportWord()" class="px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold">📄 匯出 Word (.docx)</button>
            </div>
          </div>
        </header>

        <!-- 頂部 5 分頁＋箭頭顯示開關＋篩選列 -->
        <div class="no-print bg-slate-50 border-b border-slate-200 px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs">
          <div id="scoresTabBar" class="flex flex-wrap items-center gap-1 bg-slate-200/70 p-0.5 rounded-lg border border-slate-200"></div>
          <div class="flex flex-wrap items-center gap-2">
            <select id="scoresGradeFilter" onchange="ScoresApp.setGradeFilter(this.value)" class="border border-slate-300 bg-white rounded-lg px-2 py-1 text-xs font-medium">
              <option value="ALL">全部年級</option>
              <option value="3">三年級</option>
              <option value="2">二年級</option>
              <option value="1">一年級</option>
            </select>
            <input id="scoresSearchInput" type="search" oninput="ScoresApp.setSearch(this.value)" placeholder="搜尋班級、姓名、老師…" class="w-36 sm:w-44 border border-slate-300 bg-white rounded-lg px-2.5 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-400" />
            <div class="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
              <button id="btnArrowOn" type="button" onclick="ScoresApp.setArrowMode(true)" class="px-2 py-0.5 rounded font-bold">含箭頭指示</button>
              <button id="btnArrowOff" type="button" onclick="ScoresApp.setArrowMode(false)" class="px-2 py-0.5 rounded font-medium">純淨無箭頭</button>
            </div>
          </div>
        </div>

        <main class="flex-1 overflow-auto p-3 sm:p-4">
          <div class="max-w-6xl mx-auto space-y-3">
            <div id="scoresA4Banner" class="no-print hidden rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2"></div>
            <div id="scoresHeaderCard" class="bg-white rounded-xl border border-slate-200 px-4 py-3 shadow-sm flex flex-wrap items-baseline justify-between gap-2"></div>
            <div id="scoresTableWrap" class="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto"></div>
          </div>
        </main>
      </div>

      <div id="scoresToast" class="no-print fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-sm z-50 hidden">
        <div id="scoresToastBox" class="rounded-xl shadow-lg border px-4 py-3 text-sm flex items-start gap-2.5">
          <span id="scoresToastIcon" class="text-lg leading-none mt-0.5">✅</span>
          <div class="flex-1">
            <div id="scoresToastTitle" class="font-bold"></div>
            <div id="scoresToastMsg" class="mt-0.5 leading-relaxed"></div>
          </div>
          <button type="button" onclick="ScoresApp.hideToast()" class="text-slate-400 hover:text-slate-600 text-xl leading-none">&times;</button>
        </div>
      </div>
    `;
  }

  function renderA4Banner() {
    const el = document.getElementById('scoresA4Banner');
    if (!el) return;
    if (a4State.status === 'loaded') {
      el.classList.add('hidden');
      return;
    }
    el.classList.remove('hidden');
    if (a4State.status === 'loading') {
      el.innerHTML = `<span>⏳ 正在同步 A4 原班課表資料...</span>`;
    } else if (a4State.status === 'error') {
      el.innerHTML = `<span>⚠️ 尚未接通 A4 原班課表（${escapeHtml(a4State.errorMsg || '請確認 Code.gs 已提供 A4 原班課表資料')}）。目前先依 A3 抽離組別暫估比例，「其他科」對照待接通 A4 後即自動完整呈現。</span>
        <button type="button" onclick="ScoresApp.loadData()" class="px-2.5 py-1 rounded-lg bg-amber-200 hover:bg-amber-300 text-amber-900 font-bold shrink-0">重試讀取</button>`;
    } else {
      el.innerHTML = `<span>ℹ️ A4 原班課表分頁目前暫無資料，待填入 A4 原班週一～週五 1～8 節後，系統將自動即時比對精準比例與原班任課教師。</span>`;
    }
  }

  function renderTabBarAndToggles() {
    const bar = document.getElementById('scoresTabBar');
    if (bar) {
      bar.innerHTML = TABS.map(t => {
        const active = t.id === currentTab;
        const cls = active
          ? 'px-3 py-1 rounded-md font-bold bg-indigo-600 text-white shadow-sm whitespace-nowrap'
          : 'px-3 py-1 rounded-md font-medium text-slate-600 hover:bg-white/80 whitespace-nowrap';
        return `<button type="button" onclick="ScoresApp.switchTab('${t.id}')" class="${cls}">${t.label}</button>`;
      }).join('');
    }
    const onBtn = document.getElementById('btnArrowOn');
    const offBtn = document.getElementById('btnArrowOff');
    if (onBtn && offBtn) {
      onBtn.className = showArrows
        ? 'px-2 py-0.5 rounded font-bold bg-indigo-600 text-white'
        : 'px-2 py-0.5 rounded font-medium text-slate-600 hover:bg-slate-100';
      offBtn.className = !showArrows
        ? 'px-2 py-0.5 rounded font-bold bg-slate-800 text-white'
        : 'px-2 py-0.5 rounded font-medium text-slate-600 hover:bg-slate-100';
    }
  }

  function getTabMeta(tabId) {
    const term = meta.termCode || '115-1';
    const sem = meta.semester || termCodeToSemester(term);
    const school = meta.schoolName || '臺南市立新市國民中學';
    if (tabId === 'summary') {
      return {
        title: `${school} ${sem} 異想教室成績評量比例總表`,
        fileTitle: `${term}_特教成績比例總表`,
        subtitle: '即時運算規則：國文(5節)抽離≥3節100%、數學(4節)抽離≥3節100%、英文(3節)抽離≥2節100%，其餘未過半皆為50%。'
      };
    }
    if (tabId === 'chinese' || tabId === 'english' || tabId === 'math') {
      const rule = CORE_RULES[tabId];
      return {
        title: `${school} ${sem} 異想教室【${rule.label}科】成績比例與登錄表`,
        fileTitle: `${term}_${rule.label}科成績比例與登錄表`,
        subtitle: `${rule.label}科原班每週 ${rule.total} 節：抽離 ≥ ${rule.fullThreshold} 節為 100%，未過半為 50%。`
      };
    }
    return {
      title: `${school} ${sem} 異想教室【其他科／巡迴】平時表現登記表`,
      fileTitle: `${term}_其他科與巡迴平時表現登記表`,
      subtitle: '列出所有非國英數之原班抽離科目與巡迴課程，並提供三次段考平時表現空白登記格。'
    };
  }

  function renderTableContent() {
    const rows = getFilteredRows();
    const tMeta = getTabMeta(currentTab);
    const ver = meta.version || formatVersionNow();

    const headerCard = document.getElementById('scoresHeaderCard');
    if (headerCard) {
      headerCard.innerHTML = `
        <div>
          <div class="font-bold text-base text-slate-900">${escapeHtml(tMeta.title)}</div>
          <div class="text-xs text-slate-500 mt-0.5">${escapeHtml(tMeta.subtitle)}</div>
        </div>
        <div class="text-xs text-slate-500 whitespace-nowrap">版本：${escapeHtml(ver)}</div>
      `;
    }

    const wrap = document.getElementById('scoresTableWrap');
    if (!wrap) return;

    if (currentTab === 'summary') {
      if (!rows.length) {
        wrap.innerHTML = '<div class="text-center text-slate-400 py-10 text-sm">目前尚無符合條件的學生資料</div>';
        return;
      }
      const trs = rows.map(r => {
        const othersHtml = r.others.length
          ? r.others.map(o => `<div class="leading-snug">${escapeHtml(formatOtherEntryLine(o, showArrows))}</div>`).join('')
          : '<span class="text-slate-300">—</span>';
        return `<tr class="hover:bg-slate-50">
          <td class="py-2 px-2 text-center font-bold whitespace-nowrap">${escapeHtml(formatClassLabel(r.class))}</td>
          <td class="py-2 px-1.5 text-center text-slate-600 whitespace-nowrap">${escapeHtml(r.seatNo)}</td>
          <td class="py-2 px-2 font-bold text-slate-900 whitespace-nowrap">${escapeHtml(r.name)}</td>
          <td class="py-2 px-2 text-center text-slate-600 whitespace-nowrap">${escapeHtml(r.tutor)}</td>
          <td class="py-2 px-2 text-center">${formatCorePctHtml(r.core.chinese)}</td>
          <td class="py-2 px-2 text-center">${formatCorePctHtml(r.core.english)}</td>
          <td class="py-2 px-2 text-center">${formatCorePctHtml(r.core.math)}</td>
          <td class="py-2 px-2.5 text-xs text-slate-800">${othersHtml}</td>
        </tr>`;
      }).join('');

      wrap.innerHTML = `
        <table class="w-full text-sm text-left border-collapse min-w-[780px]">
          <thead>
            <tr class="bg-slate-50 border-b border-slate-200 text-slate-700 text-xs">
              <th class="py-2.5 px-2 text-center w-16">班級</th>
              <th class="py-2.5 px-1.5 text-center w-12">座號</th>
              <th class="py-2.5 px-2 w-24">姓名</th>
              <th class="py-2.5 px-2 text-center w-20">導師</th>
              <th class="py-2.5 px-2 text-center w-24">國文 (5節)</th>
              <th class="py-2.5 px-2 text-center w-24">英文 (3節)</th>
              <th class="py-2.5 px-2 text-center w-24">數學 (4節)</th>
              <th class="py-2.5 px-2.5">其他科／巡迴抽離明細</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">${trs}</tbody>
        </table>
      `;
      return;
    }

    if (currentTab === 'chinese' || currentTab === 'english' || currentTab === 'math') {
      const subRows = rows.filter(r => r.core[currentTab].count > 0);
      if (!subRows.length) {
        wrap.innerHTML = `<div class="text-center text-slate-400 py-10 text-sm">目前沒有學生有【${CORE_RULES[currentTab].label}】抽離紀錄</div>`;
        return;
      }
      const trs = subRows.map(r => {
        const info = r.core[currentTab];
        const origTea = info.origTeachers.join('、') || '—';
        const spTea = info.spTeachers.join('、') || '—';
        const grpTxt = info.groups.join('、') || '—';
        const transferCol = showArrows
          ? `<span class="text-slate-700">${escapeHtml(spTea)}</span> <span class="text-indigo-600 font-bold">➜</span> <span class="text-slate-700">${escapeHtml(origTea)}</span>`
          : `<span>${escapeHtml(origTea)}</span>`;
        return `<tr class="hover:bg-slate-50">
          <td class="py-2 px-2 text-center font-bold whitespace-nowrap">${escapeHtml(formatClassLabel(r.class))}</td>
          <td class="py-2 px-1.5 text-center text-slate-600">${escapeHtml(r.seatNo)}</td>
          <td class="py-2 px-2 font-bold text-slate-900 whitespace-nowrap">${escapeHtml(r.name)}</td>
          <td class="py-2 px-2 text-center text-xs">${escapeHtml(grpTxt)}</td>
          <td class="py-2 px-2 text-center text-xs">${showArrows ? transferCol : escapeHtml(spTea)}</td>
          ${showArrows ? '' : `<td class="py-2 px-2 text-center text-xs">${escapeHtml(origTea)}</td>`}
          <td class="py-2 px-2 text-center">${formatCorePctHtml(info)}</td>
          <td class="py-2 px-2 border-l border-slate-100"></td>
          <td class="py-2 px-2 border-l border-slate-100"></td>
          <td class="py-2 px-2 border-l border-slate-100"></td>
        </tr>`;
      }).join('');

      wrap.innerHTML = `
        <table class="w-full text-sm text-left border-collapse min-w-[780px]">
          <thead>
            <tr class="bg-slate-50 border-b border-slate-200 text-slate-700 text-xs">
              <th class="py-2.5 px-2 text-center w-16">班級</th>
              <th class="py-2.5 px-1.5 text-center w-12">座號</th>
              <th class="py-2.5 px-2 w-24">姓名</th>
              <th class="py-2.5 px-2 text-center w-24">特教組別</th>
              ${showArrows
                ? `<th class="py-2.5 px-2 text-center w-40">成績交付（特教 ➜ 原班）</th>`
                : `<th class="py-2.5 px-2 text-center w-24">特教教師</th><th class="py-2.5 px-2 text-center w-24">原班教師</th>`}
              <th class="py-2.5 px-2 text-center w-24">特教比例</th>
              <th class="py-2.5 px-2 text-center w-24 border-l border-slate-200">一段平時</th>
              <th class="py-2.5 px-2 text-center w-24 border-l border-slate-200">二段平時</th>
              <th class="py-2.5 px-2 text-center w-24 border-l border-slate-200">三段平時</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100">${trs}</tbody>
        </table>
      `;
      return;
    }

    // 其他科／巡迴（含 3 次段考平時表現空白登記格）
    const otherRows = rows.filter(r => r.others.length > 0);
    if (!otherRows.length) {
      wrap.innerHTML = '<div class="text-center text-slate-400 py-10 text-sm">目前沒有其他科或巡迴抽離紀錄</div>';
      return;
    }
    const trs = otherRows.map(r => {
      const detailHtml = r.others
        .map(o => `<div class="leading-snug py-0.5">${escapeHtml(formatOtherEntryLine(o, showArrows))}</div>`)
        .join('');
      return `<tr class="hover:bg-slate-50">
        <td class="py-2 px-2 text-center font-bold whitespace-nowrap">${escapeHtml(formatClassLabel(r.class))}</td>
        <td class="py-2 px-1.5 text-center text-slate-600">${escapeHtml(r.seatNo)}</td>
        <td class="py-2 px-2 font-bold text-slate-900 whitespace-nowrap">${escapeHtml(r.name)}</td>
        <td class="py-2 px-2 text-center text-slate-600 whitespace-nowrap">${escapeHtml(r.tutor)}</td>
        <td class="py-2 px-2.5 text-xs text-slate-800">${detailHtml}</td>
        <td class="py-2 px-2 border-l border-slate-100"></td>
        <td class="py-2 px-2 border-l border-slate-100"></td>
        <td class="py-2 px-2 border-l border-slate-100"></td>
      </tr>`;
    }).join('');

    wrap.innerHTML = `
      <table class="w-full text-sm text-left border-collapse min-w-[820px]">
        <thead>
          <tr class="bg-slate-50 border-b border-slate-200 text-slate-700 text-xs">
            <th class="py-2.5 px-2 text-center w-16">班級</th>
            <th class="py-2.5 px-1.5 text-center w-12">座號</th>
            <th class="py-2.5 px-2 w-24">姓名</th>
            <th class="py-2.5 px-2 text-center w-20">導師</th>
            <th class="py-2.5 px-2.5">原班科目／原班教師 (特教抽離課名)</th>
            <th class="py-2.5 px-2 text-center w-24 border-l border-slate-200">第一次段考<br>平時表現</th>
            <th class="py-2.5 px-2 text-center w-24 border-l border-slate-200">第二次段考<br>平時表現</th>
            <th class="py-2.5 px-2 text-center w-24 border-l border-slate-200">第三次段考<br>平時表現</th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-100">${trs}</tbody>
      </table>
    `;
  }

  // ---- 產生純淨 A4 公文風表格資料（供列印與匯出 .docx 共用） ----
  function buildCurrentTabMatrix() {
    const rows = getFilteredRows();
    const tMeta = getTabMeta(currentTab);

    if (currentTab === 'summary') {
      const headers = ['班級', '座號', '姓名', '導師', '國文(5)', '英文(3)', '數學(4)', '其他科／巡迴抽離明細'];
      const widths = ['9%', '6%', '11%', '10%', '10%', '10%', '10%', '34%'];
      const dataRows = rows.map(r => [
        formatClassLabel(r.class),
        r.seatNo,
        r.name,
        r.tutor,
        formatCorePctPrint(r.core.chinese),
        formatCorePctPrint(r.core.english),
        formatCorePctPrint(r.core.math),
        r.others.map(o => formatOtherEntryLine(o, showArrows)).join('\n')
      ]);
      return { tMeta, headers, widths, dataRows };
    }

    if (currentTab === 'chinese' || currentTab === 'english' || currentTab === 'math') {
      const subRows = rows.filter(r => r.core[currentTab].count > 0);
      const headers = showArrows
        ? ['班級', '座號', '姓名', '特教組別', '特教 ➜ 原班教師', '特教比例', '一段平時', '二段平時', '三段平時']
        : ['班級', '座號', '姓名', '特教組別', '特教教師', '原班教師', '特教比例', '一段平時', '二段平時', '三段平時'];
      const widths = showArrows
        ? ['9%', '6%', '11%', '13%', '21%', '10%', '10%', '10%', '10%']
        : ['8%', '6%', '10%', '12%', '11%', '11%', '9%', '11%', '11%', '11%'];
      const dataRows = subRows.map(r => {
        const info = r.core[currentTab];
        const sp = info.spTeachers.join('、');
        const orig = info.origTeachers.join('、');
        if (showArrows) {
          return [
            formatClassLabel(r.class),
            r.seatNo,
            r.name,
            info.groups.join('、'),
            `${sp} ➜ ${orig}`,
            formatCorePctPrint(info),
            '', '', ''
          ];
        }
        return [
          formatClassLabel(r.class),
          r.seatNo,
          r.name,
          info.groups.join('、'),
          sp,
          orig,
          formatCorePctPrint(info),
          '', '', ''
        ];
      });
      return { tMeta, headers, widths, dataRows };
    }

    const otherRows = rows.filter(r => r.others.length > 0);
    const headers = ['班級', '座號', '姓名', '導師', '原班科目／原班教師 (特教抽離課名)', '一段平時表現', '二段平時表現', '三段平時表現'];
    const widths = ['9%', '6%', '10%', '9%', '36%', '10%', '10%', '10%'];
    const dataRows = otherRows.map(r => [
      formatClassLabel(r.class),
      r.seatNo,
      r.name,
      r.tutor,
      r.others.map(o => formatOtherEntryLine(o, showArrows)).join('\n'),
      '', '', ''
    ]);
    return { tMeta, headers, widths, dataRows };
  }

  function buildPrintHtml(matrix) {
    const ver = meta.version || formatVersionNow();
    const a0Notes = getA0NotesFor(['比例', '成績']);
    const footerNotesHtml = a0Notes.length
      ? `<div style="margin-top:8px;font-size:9.5pt;line-height:1.4;color:#111;">` +
        a0Notes.map(n => `<div style="margin-bottom:2px;white-space:pre-wrap;">${escapeHtml(n)}</div>`).join('') +
        `</div>`
      : '';
    const ths = matrix.headers.map((h, i) => `<th style="width:${matrix.widths[i]};font-size:11pt;font-weight:bold;text-align:center;">${escapeHtml(h)}</th>`).join('');
    const trs = matrix.dataRows.map(row => {
      const tds = row.map((cell, idx) => {
        const isDetail = (currentTab === 'summary' && idx === 7) || (currentTab === 'other' && idx === 4);
        const align = isDetail ? 'left' : 'center';
        const fontSize = isDetail ? '9.5pt' : '10.5pt';
        const htmlVal = escapeHtml(cell).replace(/\n/g, '<br>');
        return `<td style="text-align:${align};font-size:${fontSize};line-height:1.3;">${htmlVal || '&nbsp;'}</td>`;
      }).join('');
      return `<tr>${tds}</tr>`;
    }).join('');

    return `
      <div style="font-family:'DFKai-SB','BiauKai','標楷體','Microsoft JhengHei',serif;color:#000;">
        <div style="text-align:center;font-size:16pt;font-weight:bold;letter-spacing:1px;margin-bottom:3px;">${escapeHtml(matrix.tMeta.title)}</div>
        <div style="display:flex;justify-content:space-between;align-items:baseline;font-size:9.5pt;margin-bottom:6px;">
          <span>${escapeHtml(matrix.tMeta.subtitle)}</span>
          <span style="white-space:nowrap;">版本：${escapeHtml(ver)}</span>
        </div>
        <table class="scores-doc-table">
          <thead><tr>${ths}</tr></thead>
          <tbody>${trs}</tbody>
        </table>
        ${footerNotesHtml}
      </div>
    `;
  }

  window.ScoresApp = {
    hideToast() {
      const el = document.getElementById('scoresToast');
      if (el) el.classList.add('hidden');
    },

    switchTab(tabId) {
      currentTab = tabId;
      this.render();
    },

    setGradeFilter(val) {
      gradeFilter = val || 'ALL';
      this.render();
    },

    setSearch(val) {
      searchQuery = val || '';
      this.render();
    },

    setArrowMode(flag) {
      showArrows = Boolean(flag);
      this.render();
    },

    render() {
      renderTabBarAndToggles();
      renderA4Banner();
      renderTableContent();
    },

    adaptAllSheetsPayload(res) {
      const sheets = (res && res.sheets) || {};
      const raw = (res && res.raw) || {};
      const names = (res && Array.isArray(res.sheetNames) && res.sheetNames.length)
        ? res.sheetNames
        : Object.keys(sheets);
      const findName = (prefix, kws, fb) =>
        names.find(n => n.toUpperCase().startsWith(prefix)) ||
        names.find(n => kws.some(k => n.includes(k))) || fb;

      const sA0 = findName('A0', ['設定'], 'A0設定');
      const sA1 = findName('A1', ['個資', '基本資料'], 'A1個資');
      const sA2 = findName('A2', ['配課', '需求'], 'A2配課');
      const sA3 = findName('A3', ['授課', '分組'], 'A3授課');
      const sA4 = findName('A4', ['原班', '班級課表'], 'A4原班');
      const sA5 = findName('A5', ['簡介', '特殊生'], 'A5簡介');

      const aliases = (cls) => {
        const c = normalizeClassCode(cls);
        if (!c) return [];
        const out = [c];
        if (/^[789]\d{2}$/.test(c)) out.push(String(Number(c[0]) - 6) + c.slice(1));
        else if (/^[123]\d{2}$/.test(c)) out.push(String(Number(c[0]) + 6) + c.slice(1));
        return out;
      };
      const guessSubj = (nm) => {
        const s = String(nm || '');
        if (s.includes('國')) return '國文';
        if (s.includes('英')) return '英文';
        if (s.includes('數')) return '數學';
        if (s.includes('生活')) return '生活';
        if (s.includes('社交')) return '社交';
        if (s.includes('巡迴')) return '巡迴';
        if (s.includes('訓練')) return '訓練';
        return '其他';
      };

      // 解析 A4原班
      const classes = {};
      const a4Raw = raw[sA4] || [];
      if (a4Raw.length) {
        let hIdx = a4Raw.findIndex(r => Array.isArray(r) && String(r[0] || '').trim() === '班級');
        if (hIdx < 0) hIdx = 2;
        for (let r = hIdx + 1; r < a4Raw.length; r++) {
          const row = a4Raw[r] || [];
          const rawCls = normalizeClassCode(row[0]);
          if (!rawCls) continue;
          const orig = {};
          for (let d = 1; d <= 5; d++) {
            for (let p = 1; p <= 8; p++) {
              const col = 1 + (d - 1) * 8 + (p - 1);
              const cell = String(row[col] || '').trim();
              if (cell) orig[`${d}${p}`] = cell.split(/\r?\n/).map(s => s.trim()).filter(Boolean).join('\n');
            }
          }
          aliases(rawCls).forEach(code => { classes[code] = { class: code, tutor: '', orig }; });
        }
      }

      // 合併 A1 + A2 + A4 + A5 學生資料
      const a2ByKey = {};
      (sheets[sA2] || []).forEach(r => {
        const key = normalizeClassCode(r['班級']) + String(r['學生'] || r['姓名'] || '').trim();
        if (key) a2ByKey[key] = r;
      });
      const a5ByKey = {};
      (sheets[sA5] || []).forEach(r => {
        const key = normalizeClassCode(r['班級']) + String(r['學生'] || r['姓名'] || '').trim();
        if (key) a5ByKey[key] = r;
      });

      const students = [];
      (sheets[sA1] || []).forEach(r => {
        const cls = normalizeClassCode(r['班級']);
        const name = String(r['姓名'] || r['學生'] || '').trim();
        if (!cls && !name) return;
        const label = String(r['班級姓名'] || (cls + name)).trim();
        const tutor = String(r['導師'] || '').trim();
        const hitCls = aliases(cls).map(k => classes[k]).find(Boolean);
        if (tutor) {
          aliases(cls).forEach(k => { if (classes[k] && !classes[k].tutor) classes[k].tutor = tutor; });
        }
        const a2 = a2ByKey[cls + name] || {};
        const a5 = a5ByKey[cls + name] || {};
        students.push({
          id: label,
          class: cls,
          grade: inferGradeFromClass(cls),
          seatNo: String(r['座號'] || '').trim(),
          name,
          label,
          tutor: tutor || (hitCls ? hitCls.tutor : ''),
          counselor: String(r['輔導教師'] || '').trim(),
          cat: String(r['身心障礙類別'] || a5['障礙類別'] || '').trim(),
          teamText: String(a2['專團'] || '').trim(),
          specialNote: String(a5['特殊狀況'] || '').trim(),
          orig: hitCls ? hitCls.orig : {}
        });
      });

      const groups = [];
      (sheets[sA3] || []).forEach((r, idx) => {
        const name = String(r['分組'] || '').trim();
        const teacher = String(r['特教教師'] || '').trim();
        if (!name && !teacher) return;
        const stuStr = String(r['學生'] || '').trim();
        const rawP = String(r['節數'] || '').trim();
        groups.push({
          id: 'G_' + (idx + 1),
          note: String(r['備註'] || '').trim(),
          teacher,
          name,
          subject: guessSubj(name),
          periods: rawP === '' ? '' : Number(rawP),
          room: String(r['上課地點'] || '').trim(),
          timeCode: String(r['時間代碼'] || '').trim(),
          timeText: String(r['時間'] || '').trim(),
          students: stuStr ? stuStr.split(/[、,，\n]+/).map(s => s.trim()).filter(Boolean) : []
        });
      });

      return {
        a0Rows: raw[sA0] || [],
        students,
        groups,
        a4: { classes, students },
        updatedAt: (res && res.updatedAt) || ''
      };
    },

    applyLoadedPayload(data) {
      if (data && data.a0Rows) {
        parseA0SheetRows(data.a0Rows);
      }
      if (data && data.meta) {
        meta = { ...meta, ...data.meta };
      } else if (data && data.a0) {
        meta = { ...meta, ...data.a0 };
      }
      if (data && data.updatedAt && !meta.version) meta.version = data.updatedAt;
      if (data && data.version && !meta.version) meta.version = data.version;

      rawStudents = (data && (data.students || data.a1Students)) || [];
      rawGroups = (data && (data.groups || data.a3Groups)) || [];

      const rawA4 = data && (data.a4 || data.a4Base || data.baseTimetable);
      if (rawA4) {
        a4State = normalizeA4Data(rawA4);
      }

      recomputeAll();
      setStatus('已同步', 'ok');
      this.render();
      showToast('success', '讀取完成', `已即時計算 ${computedRows.length} 位學生的成績比例。`);
    },

    loadData() {
      setStatus('讀取試算表中...', 'loading');
      if (!window.google || !google.script || !google.script.run) {
        a4State = { status: 'error', errorMsg: '非 GAS 連線環境（預覽模式）', classes: {}, students: [] };
        recomputeAll();
        setStatus('離線預覽', 'dirty');
        this.render();
        return;
      }

      const runner = google.script.run
        .withSuccessHandler(data => {
          if (data && data.sheets) {
            this.applyLoadedPayload(this.adaptAllSheetsPayload(data));
          } else {
            this.applyLoadedPayload(data || {});
            if (a4State.status !== 'loaded') {
              this.loadA4Only();
            }
          }
        })
        .withFailureHandler(err => {
          setStatus('讀取失敗', 'dirty');
          a4State = { status: 'error', errorMsg: (err && err.message) || String(err), classes: {}, students: [] };
          recomputeAll();
          this.render();
          showToast('danger', '讀取失敗', (err && err.message) || String(err));
        });

      if (typeof runner.getAllSheetsData === 'function') {
        runner.getAllSheetsData();
      } else if (typeof runner.getScoresData === 'function') {
        runner.getScoresData();
      } else if (typeof runner.getInitialData === 'function') {
        runner.getInitialData();
      } else {
        setStatus('後端未就緒', 'dirty');
        a4State = { status: 'error', errorMsg: 'Code.gs 尚未部署 getAllSheetsData()', classes: {}, students: [] };
        recomputeAll();
        this.render();
      }
    },

    loadA4Only() {
      if (!window.google || !google.script || !google.script.run) return;
      a4State.status = 'loading';
      renderA4Banner();
      const onOk = raw => {
        a4State = normalizeA4Data(raw);
        recomputeAll();
        this.render();
      };
      const onErr = err => {
        a4State = { status: 'error', errorMsg: (err && err.message) || 'Code.gs 尚未部署 getAllSheetsData()', classes: {}, students: [] };
        recomputeAll();
        this.render();
      };
      try {
        const r = google.script.run.withSuccessHandler(onOk).withFailureHandler(onErr);
        if (typeof r.getA4BaseTimetable === 'function') {
          r.getA4BaseTimetable();
        } else {
          onErr(new Error('Code.gs 尚未部署 getAllSheetsData()'));
        }
      } catch (e) {
        onErr(e);
      }
    },

    printCurrentTab() {
      const matrix = buildCurrentTabMatrix();
      if (!matrix.dataRows.length) {
        showToast('info', '目前分頁無資料可列印', '');
        return;
      }
      let root = document.getElementById('scoresPrintRoot');
      if (!root) {
        root = document.createElement('div');
        root.id = 'scoresPrintRoot';
        document.body.appendChild(root);
      }
      const prevTitle = document.title;
      document.title = matrix.tMeta.fileTitle;
      root.innerHTML = buildPrintHtml(matrix);
      document.body.classList.add('scores-printing');

      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        document.body.classList.remove('scores-printing');
        if (root) root.innerHTML = '';
        document.title = prevTitle;
        window.removeEventListener('afterprint', cleanup);
      };
      window.addEventListener('afterprint', cleanup);
      setTimeout(() => {
        window.print();
        setTimeout(cleanup, 1800);
      }, 80);
    },

    exportWord() {
      const matrix = buildCurrentTabMatrix();
      if (!matrix.dataRows.length) {
        showToast('info', '目前分頁無資料可匯出', '');
        return;
      }
      if (!window.google || !google.script || !google.script.run || typeof google.script.run.exportRealDocx !== 'function') {
        showToast('info', 'Word 匯出介面已預留', '確認 Code.gs 已包含 exportRealDocx(filename, pagesData) 後即可一鍵產生 .docx。');
        return;
      }
      const btn = document.getElementById('btnExportWord');
      if (btn) { btn.disabled = true; btn.textContent = '產生 .docx 中...'; }

      const a0Notes = getA0NotesFor(['比例', '成績']);
      const footerLines = [
        `${matrix.tMeta.subtitle}（版本：${meta.version || formatVersionNow()}）`,
        ...a0Notes
      ];
      const pagesData = [{
        heading: matrix.tMeta.title,
        rows: [matrix.headers, ...matrix.dataRows],
        footerNote: footerLines.join('\n')
      }];

      google.script.run
        .withSuccessHandler(res => {
          if (btn) { btn.disabled = false; btn.textContent = '📄 匯出 Word (.docx)'; }
          const link = document.createElement('a');
          link.href = 'data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,' + res.base64;
          link.download = res.filename || (matrix.tMeta.fileTitle + '.docx');
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          showToast('success', '已下載 Word 檔', '暫存 Google 文件已自動丟垃圾桶。');
        })
        .withFailureHandler(err => {
          if (btn) { btn.disabled = false; btn.textContent = '📄 匯出 Word (.docx)'; }
          showToast('danger', '匯出 Word 失敗', (err && err.message) || String(err));
        })
        .exportRealDocx(matrix.tMeta.fileTitle, pagesData);
    }
  };

  function boot() {
    mountShellIfNeeded();
    ScoresApp.loadData();
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
