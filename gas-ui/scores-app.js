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


  const TABS = [
    { id: 'summary', label: '評分比例' },
    { id: 'chinese', label: '國文成績' },
    { id: 'english', label: '英文成績' },
    { id: 'math', label: '數學成績' },
    { id: 'noncore', label: '其他成績' }
  ];

  // 核心三科每週原班基準節數與「超過半數」門檻（104.1.7 特推會決議）
  // 國文 5 節：>= 3 節 -> 100%，< 3 節 -> 50%
  // 英文 3 節：>= 2 節 -> 100%，< 2 節 -> 50%
  // 數學 4 節：>= 3 節 -> 100%，<= 2 節 -> 50%
  const CORE_RULES = {
    chinese: { label: '國文', total: 5, fullThreshold: 3 },
    english: { label: '英文', total: 3, fullThreshold: 2 },
    math: { label: '數學', total: 4, fullThreshold: 3 }
  };

  let currentTab = 'summary';
  let examValue = '上學期|第一次';
  let selectedOriginalTeacher = 'all';
  let selectedResourceTeacher = 'all';
  let viewMode = 'compact'; // compact（班級集中｜格內 50%）| arrow（比例分區｜箭頭）
  let summaryGradeFilter = 'ALL';
  let summarySearch = '';
  let studentSearch = '';
  let toastTimer = null;

  const excludedByTab = {
    chinese: loadExcludedSet('scores-excluded-chinese'),
    english: loadExcludedSet('scores-excluded-english'),
    math: loadExcludedSet('scores-excluded-math'),
    noncore: loadExcludedSet('scores-excluded-noncore')
  };

  let meta = {
    schoolName: '臺南市立新市國民中學',
    termCode: '115-1',
    yearNum: '115',
    semester: '115學年度第一學期',
    version: '',
    notes: []
  };

  let rawStudents = [];
  let rawGroups = [];
  let a4State = {
    status: 'idle', // idle | loading | loaded | empty | error
    errorMsg: '',
    classes: {},
    students: []
  };

  // 即時運算後的各科評分單紀錄與比例總表列
  let computed = {
    chinese: [],  // [{ id, className, seat, name, originalTeacher, resourceTeacher, pulloutCount, subject:'國文' }]
    english: [],  // [{ id, className, seat, name, originalTeacher, resourceTeacher, pulloutCount, subject:'英文' }]
    math: [],     // [{ id, className, seat, name, originalTeacher, resourceTeacher, pulloutCount, subject:'數學' }]
    noncore: [],  // [{ id, className, seat, name, originalSubject, withdrawnSubject, resourceTeacher, originalTeacher }]
    summary: []   // 內部核對用比例總表
  };

  /* ==================== 基礎工具 ==================== */

  function loadExcludedSet(key) {
    try {
      return new Set(JSON.parse(sessionStorage.getItem(key) || '[]'));
    } catch (_) {
      return new Set();
    }
  }

  function saveExcludedSet(tabId) {
    try {
      const set = excludedByTab[tabId];
      if (set) sessionStorage.setItem('scores-excluded-' + tabId, JSON.stringify([...set]));
    } catch (_) {}
  }

  function escapeHtml(val) {
    return String(val ?? '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[ch]);
  }

  function normalizeKey(val) {
    return String(val ?? '').replace(/[\s　:：()（）_\-]/g, '').toLowerCase();
  }

  function normalizeClassCode(cls) {
    return String(cls || '').trim().replace(/班$/, '');
  }

  function classAliases(cls) {
    const c = normalizeClassCode(cls);
    if (!c) return [];
    const out = [c];
    if (/^[789]\d{2}$/.test(c)) out.push(String(Number(c[0]) - 6) + c.slice(1));
    else if (/^[123]\d{2}$/.test(c)) out.push(String(Number(c[0]) + 6) + c.slice(1));
    return out;
  }

  function inferGradeFromClass(cls) {
    const ch = normalizeClassCode(cls).charAt(0);
    if (ch === '7' || ch === '1') return '1';
    if (ch === '8' || ch === '2') return '2';
    if (ch === '9' || ch === '3') return '3';
    return ch;
  }

  function guessGroupSubject(name) {
    const s = String(name || '');
    if (s.includes('國')) return '國文';
    if (s.includes('英')) return '英文';
    if (s.includes('數')) return '數學';
    if (s.includes('生活')) return '生活';
    if (s.includes('社交')) return '社交';
    if (s.includes('巡迴')) return '巡迴';
    if (s.includes('訓練')) return '訓練';
    return '其他';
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
      const parts = s.split(/\r?\n/).map(x => x.trim()).filter(Boolean);
      return { subject: parts[0] || '', teacher: parts.slice(1).join(' ').trim() };
    }
    const match = s.match(/^([^(（]+)[(（]([^)）]+)[)）]$/);
    if (match) return { subject: match[1].trim(), teacher: match[2].trim() };
    const sp = s.split(/\s+/);
    if (sp.length > 1) return { subject: sp[0].trim(), teacher: sp.slice(1).join(' ').trim() };
    return { subject: s, teacher: '' };
  }

  function classifyCoreSubject(subjectStr) {
    const s = String(subjectStr || '').trim();
    if (!s) return null;
    if (/^(國文|國語|國)$/.test(s) || (s.includes('國文') && !s.includes('選'))) return 'chinese';
    if (/^(英文|英語|英)$/.test(s) || ((s.includes('英文') || s.includes('英語')) && !s.includes('選'))) return 'english';
    if (/^(數學|數)$/.test(s) || (s.includes('數學') && !s.includes('選'))) return 'math';
    return null;
  }

  // 以下邏輯比照教學網站（A7抽課）：特教○師＝學生所在的國文／數學／英語組授課教師
  const CORE_GROUP_NAME = { chinese: /^國(文|語)/, english: /^英(文|語)/, math: /^數學/ };

  function subjectGroupTeachers(groups, stu, subKey) {
    const teachers = (groups || [])
      .filter(g => CORE_GROUP_NAME[subKey].test(String(g.name || '').trim()) && doesGroupIncludeStudent(g, stu))
      .map(g => String(g.teacher || '').trim())
      .filter(Boolean);
    return [...new Set(teachers)].join('、');
  }

  // 其他科目的特教課程名稱去掉組別代號（生活管理B → 生活管理）
  function shortCourseName(names) {
    const list = String(names || '').split('、').map(n => n.trim().replace(/([一二三][A-D]?|[A-D])$/, '')).filter(Boolean);
    return [...new Set(list)].join('＋');
  }

  function dailyScoreRatio(subKey, pulloutCount) {
    const rule = CORE_RULES[subKey];
    if (!rule) return 100;
    return pulloutCount >= rule.fullThreshold ? 100 : 50;
  }

  function termCodeToSemester(code) {
    const s = String(code || '').trim();
    if (!s) return '115學年度第一學期';
    const m = s.match(/^(\d+)\s*[-－–]\s*([12])$/);
    if (m) return `${m[1]}學年度第${m[2] === '1' ? '一' : '二'}學期`;
    return s;
  }

  function parseA0SheetRows(rawRows) {
    const rows = Array.isArray(rawRows) ? rawRows : [];
    if (!rows.length) return;

    let schoolName = meta.schoolName || '臺南市立新市國民中學';
    let termCode = meta.termCode || '115-1';
    let yearNum = meta.yearNum || '115';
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
            yearNum = m[1];
            semester = termCodeToSemester(termCode);
            const defaultSemTerm = m[2] === '2' ? '下學期' : '上學期';
            const periodPart = examValue.split('|')[1] || '第一次';
            examValue = `${defaultSemTerm}|${periodPart}`;
          } else {
            semester = termCodeToSemester(colB);
            const ym = colB.match(/(\d+)/);
            if (ym) yearNum = ym[1];
          }
        }
      } else if (colA.includes('排課版本') || colA.includes('當前版本') || colA === '版本代號' || colA === '版本') {
        if (colB) version = colB;
      } else if (colA.includes('分組版本')) {
        // 分組版本不混入評分單
      } else if (colA.includes('學校名稱') || colA === '學校') {
        if (colB) schoolName = colB;
      } else if (colB && colC) {
        notes.push({ key: colA, content: colB, applyTo: colC });
      }
    });

    meta = { ...meta, schoolName, termCode, yearNum, semester, version, notes };
  }

  function getA0NotesFor(keywords) {
    const kws = Array.isArray(keywords) ? keywords : [keywords];
    return (meta.notes || [])
      .filter(n => n.content && n.applyTo && (n.applyTo.includes('全部') || kws.some(k => k && n.applyTo.includes(k))))
      .map(n => n.content);
  }

  /* ==================== 萬用全分頁資料轉接（getAllSheetsData） ==================== */

  function extractOrigSlots(item) {
    const orig = {};
    if (!item || typeof item !== 'object') return orig;
    if (item.orig && typeof item.orig === 'object') {
      Object.entries(item.orig).forEach(([k, v]) => {
        const code = String(k).replace(/^原/, '').trim();
        if (/^[1-5][1-8]$/.test(code) && String(v || '').trim()) orig[code] = String(v).trim();
      });
    }
    return orig;
  }

  function normalizeA4Data(raw) {
    const empty = { status: 'empty', errorMsg: '', classes: {}, students: [] };
    if (!raw) return empty;
    const classes = {};
    const students = [];

    if (!Array.isArray(raw) && raw.classes) {
      const list = Array.isArray(raw.classes)
        ? raw.classes
        : Object.entries(raw.classes).map(([k, v]) => ({ class: k, ...(v || {}) }));
      list.forEach(item => {
        const cls = normalizeClassCode(item.class || item.className || item['班級'] || '');
        if (!cls) return;
        const orig = extractOrigSlots(item);
        const tutor = String(item.tutor || item['導師'] || '').trim();
        classAliases(cls).forEach(code => {
          classes[code] = { class: code, tutor: tutor || (classes[code] && classes[code].tutor) || '', orig };
        });
      });
    }

    const rawList = Array.isArray(raw) ? raw : (raw.students || raw.rows || raw.data || []);
    (rawList || []).forEach(item => {
      if (!item || typeof item !== 'object') return;
      const cls = normalizeClassCode(item.class || item.className || item['班級'] || '');
      const name = String(item.name || item.studentName || item['姓名'] || '').trim();
      const tutor = String(item.tutor || item['導師'] || '').trim();
      const orig = extractOrigSlots(item);
      if (cls && (Object.keys(orig).length || tutor)) {
        classAliases(cls).forEach(code => {
          if (!classes[code]) classes[code] = { class: code, tutor, orig };
          else {
            if (tutor && !classes[code].tutor) classes[code].tutor = tutor;
            if (!Object.keys(classes[code].orig || {}).length) classes[code].orig = orig;
          }
        });
      }
      if (name) {
        students.push({
          class: cls,
          seatNo: String(item.seatNo || item['座號'] || '').trim(),
          name,
          label: String(item.label || `${cls}${name}`).trim(),
          tutor,
          orig
        });
      }
    });

    const hasData = Object.keys(classes).length > 0 || students.length > 0;
    return { status: hasData ? 'loaded' : 'empty', errorMsg: '', classes, students };
  }

  function adaptAllSheetsPayload(res) {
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

    // 解析 A4原班（701/801/901 <-> 101/201/301 雙向相容）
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
        classAliases(rawCls).forEach(code => { classes[code] = { class: code, tutor: '', orig }; });
      }
    }

    // 合併 A1 + A2 + A4 + A5 學生資料
    const a2ByKey = {};
    (sheets[sA2] || []).forEach(r => {
      const k = normalizeClassCode(r['班級']) + String(r['學生'] || r['姓名'] || '').trim();
      if (k) a2ByKey[k] = r;
    });
    const a5ByKey = {};
    (sheets[sA5] || []).forEach(r => {
      const k = normalizeClassCode(r['班級']) + String(r['學生'] || r['姓名'] || '').trim();
      if (k) a5ByKey[k] = r;
    });

    const students = [];
    (sheets[sA1] || []).forEach(r => {
      const cls = normalizeClassCode(r['班級']);
      const name = String(r['姓名'] || r['學生'] || '').trim();
      if (!cls && !name) return;
      const label = String(r['班級姓名'] || (cls + name)).trim();
      const tutor = String(r['導師'] || '').trim();
      const hitCls = classAliases(cls).map(k => classes[k]).find(Boolean);
      if (tutor) {
        classAliases(cls).forEach(k => { if (classes[k] && !classes[k].tutor) classes[k].tutor = tutor; });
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
        subject: guessGroupSubject(name),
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
  }

  /* ==================== 核心即時比對引擎（零公式中繼） ==================== */

  function findStudentOrigMap(stu) {
    if (stu.orig && Object.keys(stu.orig).length) return stu.orig;
    const cls = normalizeClassCode(stu.class);
    for (const alias of classAliases(cls)) {
      if (a4State.classes[alias] && Object.keys(a4State.classes[alias].orig || {}).length) {
        return a4State.classes[alias].orig;
      }
    }
    const stuHit = (a4State.students || []).find(s =>
      s.label === stu.label || (s.name === stu.name && (!cls || classAliases(s.class).includes(cls)))
    );
    return (stuHit && stuHit.orig) || {};
  }

  /** 從該班整週 A4原班 尋找核心三科的原班任課教師（作為補位防呆） */
  function findClassCoreTeacherFromA4(origMap, coreKey) {
    const teachers = new Set();
    Object.values(origMap || {}).forEach(val => {
      const parsed = parseCourseDetail(val);
      if (classifyCoreSubject(parsed.subject) === coreKey && parsed.teacher) {
        teachers.add(parsed.teacher);
      }
    });
    return [...teachers].join('、');
  }

  function doesGroupIncludeStudent(group, stu) {
    const list = (group && group.students) || [];
    const stuLabel = String(stu.label || '').replace(/\s+/g, '');
    const stuName = String(stu.name || '').trim();
    const stuAliases = classAliases(stu.class);
    return list.some(raw => {
      const clean = String(raw || '').replace(/\(.*?\)|（.*?）/g, '').replace(/\s+/g, '').trim();
      if (!clean) return false;
      if (stuLabel && clean === stuLabel) return true;
      const p = parseStudentLabelFallback(clean);
      if (p.name && stuName && p.name === stuName) {
        if (!p.cls || !stuAliases.length || stuAliases.includes(p.cls)) return true;
      }
      return false;
    });
  }

  function recomputeAll() {
    // 1. 建立學生總冊（A1 為主，若 A3 有額外名單自動補齊）
    const stuMap = new Map();
    (rawStudents || []).forEach(s => {
      const cls = normalizeClassCode(s.class);
      const name = String(s.name || '').trim();
      if (!name) return;
      const label = String(s.label || `${cls}${name}`).trim();
      stuMap.set(label, {
        class: cls,
        grade: s.grade || inferGradeFromClass(cls),
        seatNo: String(s.seatNo || '').trim(),
        name,
        label,
        tutor: String(s.tutor || '').trim(),
        orig: s.orig || {}
      });
    });

    (rawGroups || []).forEach(g => {
      (g.students || []).forEach(rawLbl => {
        const clean = String(rawLbl || '').replace(/\(.*?\)|（.*?）/g, '').trim();
        if (!clean) return;
        const p = parseStudentLabelFallback(clean);
        if (!stuMap.has(p.label)) {
          const hit = [...stuMap.values()].find(x => x.name === p.name && (!p.cls || classAliases(x.class).includes(p.cls)));
          if (!hit) {
            stuMap.set(p.label, {
              class: p.cls,
              grade: inferGradeFromClass(p.cls),
              seatNo: '',
              name: p.name,
              label: p.label,
              tutor: '',
              orig: {}
            });
          }
        }
      });
    });

    const allStudents = [...stuMap.values()].sort((a, b) =>
      a.class.localeCompare(b.class, 'zh-Hant', { numeric: true }) ||
      (Number(a.seatNo || 999) - Number(b.seatNo || 999)) ||
      a.name.localeCompare(b.name, 'zh-Hant')
    );

    const chineseRecs = [];
    const englishRecs = [];
    const mathRecs = [];
    const noncoreRecs = [];
    const summaryRows = [];

    allStudents.forEach(stu => {
      const origMap = findStudentOrigMap(stu);
      const coreBucket = {
        chinese: { slots: new Set(), origTeachers: new Set(), spTeachers: new Set(), groups: new Set() },
        english: { slots: new Set(), origTeachers: new Set(), spTeachers: new Set(), groups: new Set() },
        math:    { slots: new Set(), origTeachers: new Set(), spTeachers: new Set(), groups: new Set() }
      };
      // 非學科以 (原班科目|原班教師) 彙整，避免同班同科多節重複出現在同一位老師紙本上
      const noncoreMap = new Map();

      (rawGroups || []).forEach(g => {
        if (!doesGroupIncludeStudent(g, stu)) return;
        const codes = parseCodes(g.timeCode);
        const spTea = String(g.teacher || '').trim();
        const grpName = String(g.name || '').trim();
        const grpSubKey = classifyCoreSubject(g.subject || guessGroupSubject(grpName));

        if (codes.length > 0) {
          codes.forEach(code => {
            const rawOrig = origMap[code] || '';
            const parsedOrig = parseCourseDetail(rawOrig);
            const origCoreKey = classifyCoreSubject(parsedOrig.subject);

            if (origCoreKey) {
              const b = coreBucket[origCoreKey];
              b.slots.add(code);
              if (parsedOrig.teacher) b.origTeachers.add(parsedOrig.teacher);
              if (spTea) b.spTeachers.add(spTea);
              if (grpName) b.groups.add(grpName);
            } else if (parsedOrig.subject) {
              // 非國英數 -> 非學科評分單（依原班科目＋原班教師分組）
              const origTea = parsedOrig.teacher || '（未填原班教師）';
              const ncKey = `${parsedOrig.subject}\u0000${origTea}`;
              if (!noncoreMap.has(ncKey)) {
                noncoreMap.set(ncKey, {
                  originalSubject: parsedOrig.subject,
                  originalTeacher: origTea,
                  withdrawnSubjects: new Set(),
                  resourceTeachers: new Set(),
                  slots: new Set()
                });
              }
              const entry = noncoreMap.get(ncKey);
              entry.slots.add(code);
              if (grpName) entry.withdrawnSubjects.add(grpName);
              if (spTea) entry.resourceTeachers.add(spTea);
            } else if (grpSubKey) {
              // 若 A4 該節暫無資料但特教組別本身是國英數，仍計入節數防呆
              const b = coreBucket[grpSubKey];
              b.slots.add(code);
              if (spTea) b.spTeachers.add(spTea);
              if (grpName) b.groups.add(grpName);
            }
          });
        } else if (grpSubKey && Number(g.periods) > 0) {
          // 尚未排定時間代碼時的暫估防呆
          const b = coreBucket[grpSubKey];
          for (let k = 0; k < Number(g.periods); k++) b.slots.add(`un_${g.id}_${k}`);
          if (spTea) b.spTeachers.add(spTea);
          if (grpName) b.groups.add(grpName);
        }
      });

      // 輸出三科核心評分單紀錄
      const pushCore = (subKey, targetArr) => {
        const b = coreBucket[subKey];
        const count = b.slots.size;
        const spTea = subjectGroupTeachers(rawGroups, stu, subKey);
        if (count <= 0 || !spTea) return; // 沒有該科組別老師的學生不列入評分單
        const origTea = findClassCoreTeacherFromA4(origMap, subKey) || [...b.origTeachers].join('、') || '（未填原班教師）';
        targetArr.push({
          id: `${subKey}-${stu.class}-${stu.seatNo}-${stu.name}`,
          className: stu.class,
          seat: stu.seatNo,
          name: stu.name,
          originalTeacher: origTea,
          resourceTeacher: spTea,
          pulloutCount: count,
          subject: CORE_RULES[subKey].label,
          groups: [...b.groups]
        });
      };

      pushCore('chinese', chineseRecs);
      pushCore('english', englishRecs);
      pushCore('math', mathRecs);

      // 輸出非學科評分單紀錄
      const noncoreList = [];
      let ncIdx = 0;
      noncoreMap.forEach(entry => {
        ncIdx++;
        const rec = {
          id: `noncore-${stu.class}-${stu.seatNo}-${stu.name}-${ncIdx}`,
          className: stu.class,
          seat: stu.seatNo,
          name: stu.name,
          originalSubject: entry.originalSubject,
          withdrawnSubject: [...entry.withdrawnSubjects].join('、'),
          resourceTeacher: [...entry.resourceTeachers].join('、'),
          originalTeacher: entry.originalTeacher,
          pulloutCount: entry.slots.size
        };
        noncoreRecs.push(rec);
        noncoreList.push(rec);
      });

      const hasAny = coreBucket.chinese.slots.size || coreBucket.english.slots.size || coreBucket.math.slots.size || noncoreList.length;
      if (hasAny) {
        summaryRows.push({
          class: stu.class,
          grade: stu.grade,
          seatNo: stu.seatNo,
          name: stu.name,
          tutor: stu.tutor,
          core: {
            chinese: {
              count: coreBucket.chinese.slots.size,
              ratio: coreBucket.chinese.slots.size ? dailyScoreRatio('chinese', coreBucket.chinese.slots.size) : 0,
              origTea: findClassCoreTeacherFromA4(origMap, 'chinese') || [...coreBucket.chinese.origTeachers].join('、'),
              spTea: subjectGroupTeachers(rawGroups, stu, 'chinese')
            },
            english: {
              count: coreBucket.english.slots.size,
              ratio: coreBucket.english.slots.size ? dailyScoreRatio('english', coreBucket.english.slots.size) : 0,
              origTea: findClassCoreTeacherFromA4(origMap, 'english') || [...coreBucket.english.origTeachers].join('、'),
              spTea: subjectGroupTeachers(rawGroups, stu, 'english')
            },
            math: {
              count: coreBucket.math.slots.size,
              ratio: coreBucket.math.slots.size ? dailyScoreRatio('math', coreBucket.math.slots.size) : 0,
              origTea: findClassCoreTeacherFromA4(origMap, 'math') || [...coreBucket.math.origTeachers].join('、'),
              spTea: subjectGroupTeachers(rawGroups, stu, 'math')
            }
          },
          noncore: noncoreList
        });
      }
    });

    computed = {
      chinese: chineseRecs,
      english: englishRecs,
      math: mathRecs,
      noncore: noncoreRecs,
      summary: summaryRows
    };
  }

  /* ==================== 分組與紙本通知單 HTML 產生（嚴格對齊 report_card1~4） ==================== */

  function getActiveTabRecords() {
    if (currentTab === 'summary') return [];
    const list = computed[currentTab] || [];
    if (selectedResourceTeacher === 'all') return list;
    return list.filter(rec =>
      rec.resourceTeacher === selectedResourceTeacher ||
      rec.resourceTeacher.split('、').includes(selectedResourceTeacher)
    );
  }

  function getTeacherGroups() {
    const map = new Map();
    getActiveTabRecords().forEach(rec => {
      const key = rec.originalTeacher || '（未填原班教師）';
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(rec);
    });
    return [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b, 'zh-Hant'))
      .map(([teacher, students]) => ({
        teacher,
        students: students.sort((a, b) =>
          a.className.localeCompare(b.className, 'zh-Hant', { numeric: true }) ||
          (Number(a.seat || 999) - Number(b.seat || 999)) ||
          a.name.localeCompare(b.name, 'zh-Hant')
        )
      }));
  }

  function ratioHouseHtml(ratio, kind) {
    return `<div class="ratio-house ${kind}" aria-label="${kind === 'daily' ? '日常' : '定期'}評量 ${ratio}%">${ratio}%</div>`;
  }

  function ratioGuideHtml(dailyRatio, tabId) {
    const cls = tabId === 'chinese' ? 'ratio-guide chinese-guide' : 'ratio-guide';
    return `<div class="${cls}" aria-label="成績比例箭頭">
      ${ratioHouseHtml(dailyRatio, 'daily')}
      ${ratioHouseHtml(100, 'exam')}
    </div>`;
  }

  // 1. 國文科（完全復刻 report_card4.html：班級/姓名/座號/科目/日常評量/定期評量(+作文分數)/異想教室老師 ＋ 虛線剪裁線與定期評量成績回條）
  function buildChineseTableHtml(students, showCorner) {
    return `<table class="grade-table main-table chinese-table">
      <thead><tr>
        <th class="col-class">班級</th>
        <th class="col-name">姓名</th>
        <th class="col-seat">座號</th>
        <th class="col-subject">科目</th>
        <th class="col-daily">日常評量</th>
        <th class="col-exam">定期評量</th>
        <th class="col-teacher">異想教室老師</th>
      </tr></thead>
      <tbody>${students.map(st => `<tr>
        <td>${escapeHtml(st.className)}</td>
        <td>${escapeHtml(st.name)}</td>
        <td>${escapeHtml(st.seat)}</td>
        <td>國文</td>
        <td class="col-daily">${showCorner && dailyScoreRatio('chinese', st.pulloutCount) === 50 ? '<span class="ratio-corner">50%</span>' : ''}</td>
        <td class="col-exam"><span class="composition-note">＋作文分數</span></td>
        <td>${escapeHtml(st.resourceTeacher)}</td>
      </tr>`).join('')}</tbody>
    </table>`;
  }

  function buildChineseReceiptHtml(students) {
    const teachers = [...new Set(students.map(s => s.resourceTeacher).filter(Boolean))];
    const mixed = teachers.length > 1;
    const target = mixed ? '異想教室任課老師' : `${teachers[0] || '異想教室任課'}老師`;
    const instruction = `<span class="highlight-mark">定期評量成績加上作文分數後</span>，請將回條交給${escapeHtml(target)}，以利成績登記，感謝。`;
    return `
      <div class="cut-line" aria-hidden="true"><span>✂</span></div>
      <section class="receipt">
        <h3 class="receipt-title">定期評量成績回條</h3>
        <p class="receipt-instruction">☆ ${instruction}</p>
        <table class="grade-table receipt-table${mixed ? ' mixed-teachers' : ''}">
          <thead><tr>
            <th class="col-class">班級</th>
            <th class="col-name">姓名</th>
            <th class="col-seat">座號</th>
            <th class="col-subject">科目</th>
            <th class="col-composition">作文分</th>
            <th class="col-score">定期評量</th>
            ${mixed ? '<th class="col-return">交回老師</th>' : ''}
          </tr></thead>
          <tbody>${students.map(st => `<tr>
            <td>${escapeHtml(st.className)}</td>
            <td>${escapeHtml(st.name)}</td>
            <td>${escapeHtml(st.seat)}</td>
            <td>國文</td>
            <td aria-label="作文分手寫欄"></td>
            <td aria-label="定期評量手寫欄"></td>
            ${mixed ? `<td>${escapeHtml(st.resourceTeacher)}</td>` : ''}
          </tr>`).join('')}</tbody>
        </table>
      </section>
    `;
  }

  function buildChineseNoticeHtml(group, students) {
    const [semester, period] = examValue.split('|');
    const yearStr = `${meta.yearNum || '115'}學年度`;
    let body = '';

    if (viewMode === 'compact') {
      body = `<div class="table-block">${buildChineseTableHtml(students, true)}</div>`;
    } else {
      const fifty = students.filter(s => dailyScoreRatio('chinese', s.pulloutCount) === 50);
      const hundred = students.filter(s => dailyScoreRatio('chinese', s.pulloutCount) === 100);
      if (fifty.length) {
        body += `<section class="ratio-section">
          <div class="table-block">${ratioGuideHtml(50, 'chinese')}${buildChineseTableHtml(fifty, false)}</div>
          <div class="ratio-note"><p>異想教室上課節數未達原班 50%者，請老師參閱此成績，依 50%比例評定該生日常成績。</p></div>
        </section>`;
      }
      if (hundred.length) {
        body += `<section class="ratio-section">
          <div class="table-block">${ratioGuideHtml(100, 'chinese')}${buildChineseTableHtml(hundred, false)}</div>
          <div class="ratio-note"><p>異想教室上課節數超過原班 50%者，由異想教室評定 100%日常成績。</p></div>
        </section>`;
      }
    }

    const extraNotes = getA0NotesFor(['比例', '評分單', '成績']);
    body += `<div class="notes">
      <p>☆依據 104.1.7 特推會決議，請老師參閱此分數作為上傳成績之依據：</p>
      <p>1. 課程科目與原班符合，定期評量成績須加上作文分數後登記。</p>
      <p>2. 異想教室上課節數超過原班 50%者，由異想教室評定 100%日常成績。</p>
      <p>3. 異想教室上課節數未達原班 50%者，請老師參閱此成績依 50%比例評定該生日常成績。</p>
      ${extraNotes.map(n => `<p>${escapeHtml(n)}</p>`).join('')}
    </div>`;

    return `<article class="notice-unit">
      <section class="main-notice">
        <h2 class="notice-title">${escapeHtml(yearStr)} ${escapeHtml(semester)} 異想教室${escapeHtml(period)}成績</h2>
        <p class="teacher-name"><span class="name">${escapeHtml(group.teacher)}</span> 老師：</p>
        ${body}
      </section>
      ${buildChineseReceiptHtml(students)}
    </article>`;
  }

  // 2 & 3. 英文科 / 數學科（完全復刻 report_card2.html & report_card3.html）
  function buildEngMathTableHtml(subKey, students, showCorner) {
    const label = CORE_RULES[subKey].label;
    return `<table class="grade-table engmath-table">
      <thead><tr>
        <th class="col-class">班級</th>
        <th class="col-seat">座號</th>
        <th class="col-name">姓名</th>
        <th class="col-withdrawn">抽離課程</th>
        <th class="col-daily">日常評量</th>
        <th class="col-exam">定期評量</th>
        <th class="col-teacher">異想教室老師</th>
      </tr></thead>
      <tbody>${students.map(st => {
        const isFifty = dailyScoreRatio(subKey, st.pulloutCount) === 50;
        return `<tr>
          <td>${escapeHtml(st.className)}</td>
          <td>${escapeHtml(st.seat)}</td>
          <td>${escapeHtml(st.name)}</td>
          <td>${escapeHtml(label)}</td>
          <td class="col-daily">${showCorner && isFifty ? '<span class="daily-ratio">佔50%</span>' : ''}</td>
          <td></td>
          <td>${escapeHtml(st.resourceTeacher)}</td>
        </tr>`;
      }).join('')}</tbody>
    </table>`;
  }

  function buildEngMathNoticeHtml(subKey, group, students) {
    const [semester, period] = examValue.split('|');
    const yearStr = `${meta.yearNum || '115'}學年度`;
    const extraNotes = getA0NotesFor(['比例', '評分單', '成績']);
    let body = '';

    if (viewMode === 'arrow') {
      const fifty = students.filter(s => dailyScoreRatio(subKey, s.pulloutCount) === 50);
      const hundred = students.filter(s => dailyScoreRatio(subKey, s.pulloutCount) === 100);
      if (fifty.length) {
        body += `<section class="ratio-section">
          <div class="table-block">${ratioGuideHtml(50, subKey)}${buildEngMathTableHtml(subKey, fifty, false)}</div>
          <div class="ratio-note"><p>異想教室上課節數未達原班 50%者，請老師參閱此成績依 50%比例評定該生日常成績。</p></div>
        </section>`;
      }
      if (hundred.length) {
        body += `<section class="ratio-section">
          <div class="table-block">${ratioGuideHtml(100, subKey)}${buildEngMathTableHtml(subKey, hundred, false)}</div>
          <div class="ratio-note"><p>異想教室上課節數超過原班 50%者，由異想教室評定 100%日常成績。</p></div>
        </section>`;
      }
      body += `<div class="notes">
        <p>☆依據 104.1.7 特推會決議，請老師參閱此分數作為上傳成績之依據：</p>
        <p>課程科目與原班符合，段考試題由異想教室出題，故由異想教室評定 100%定期成績。</p>
        ${extraNotes.map(n => `<p>${escapeHtml(n)}</p>`).join('')}
      </div>`;
    } else {
      body = `<div class="table-block">${buildEngMathTableHtml(subKey, students, true)}</div>
        <div class="notes">
          <p>☆依據 104.1.7 特推會決議，請老師參閱此分數作為上傳成績之依據：</p>
          <p>1. 課程科目與原班符合，段考試題由異想教室出題，故由異想教室評定 100%定期成績。</p>
          <p>2. 異想教室上課節數超過原班 50%者，由異想教室評定 100%日常成績。</p>
          <p>3. 異想教室上課節數未達原班 50%者，請老師參閱此成績依 50%比例評定該生日常成績。</p>
          ${extraNotes.map(n => `<p>${escapeHtml(n)}</p>`).join('')}
        </div>`;
    }

    return `<article class="notice">
      <h2 class="notice-title">${escapeHtml(yearStr)} ${escapeHtml(semester)} 異想教室${escapeHtml(period)}成績</h2>
      <p class="teacher-name"><span class="name">${escapeHtml(group.teacher)}</span> 老師：</p>
      ${body}
    </article>`;
  }

  // 4. 非學科評分單（完全復刻 report_card1.html）
  function buildNonCoreNoticeHtml(group, students) {
    const [semester, period] = examValue.split('|');
    const yearStr = `${meta.yearNum || '115'}學年度`;
    const extraNotes = getA0NotesFor(['比例', '評分單', '成績']);
    return `<article class="notice">
      <h2 class="notice-title">${escapeHtml(yearStr)} ${escapeHtml(semester)} 異想教室${escapeHtml(period)}段考成績</h2>
      <p class="teacher-name"><span class="name">${escapeHtml(group.teacher)}</span> 老師：</p>
      <table class="grade-table noncore-table">
        <thead><tr>
          <th class="col-class">班級</th>
          <th class="col-seat">座號</th>
          <th class="col-name">姓名</th>
          <th class="col-original">原班科目</th>
          <th class="col-daily">日常評量</th>
          <th class="col-withdrawn">抽離課程</th>
          <th class="col-resource">異想教室老師</th>
        </tr></thead>
        <tbody>${students.map(st => `<tr>
          <td>${escapeHtml(st.className)}</td>
          <td>${escapeHtml(st.seat)}</td>
          <td>${escapeHtml(st.name)}</td>
          <td>${escapeHtml(st.originalSubject)}</td>
          <td aria-label="日常評量手寫欄"></td>
          <td>${escapeHtml(st.withdrawnSubject)}</td>
          <td>${escapeHtml(st.resourceTeacher)}</td>
        </tr>`).join('')}</tbody>
      </table>
      <div class="notes">
        <p>☆依據104.1.7特推會決議，請老師參閱此分數作為上傳成績之依據：</p>
        <p>原班科目被異想教室抽離，且任課老師無法評定該生平時成績，由異想教室評100%日常成績。</p>
        ${extraNotes.map(n => `<p>${escapeHtml(n)}</p>`).join('')}
      </div>
    </article>`;
  }

  // 5. 比例總表（特教老師內部核對）
  function buildSummaryHtml() {
    const q = normalizeKey(summarySearch);
    const rows = (computed.summary || []).filter(r => {
      if (summaryGradeFilter !== 'ALL' && r.grade !== summaryGradeFilter) return false;
      if (!q) return true;
      const hay = normalizeKey(`${r.class}${r.seatNo}${r.name}${r.tutor}${r.core.chinese.origTea}${r.core.english.origTea}${r.core.math.origTea}${r.noncore.map(x => x.originalSubject + x.originalTeacher + x.withdrawnSubject).join('')}`);
      return hay.includes(q);
    });

    if (!rows.length) {
      return '<div class="empty">目前沒有符合篩選條件的學生比例資料。</div>';
    }

    const coreCell = (c) => c.count
      ? `<td${c.ratio === 100 ? ' class="full"' : ''}>${c.count}</td>`
      : '<td></td>';

    const trs = rows.map(r => {
      const { total, other } = summaryCounts(r);
      const ncHtml = r.noncore.map(o => `<div>${escapeHtml(o.originalSubject)}／${escapeHtml(o.originalTeacher)}（${escapeHtml(shortCourseName(o.withdrawnSubject))}）</div>`).join('');
      return `<tr>
        <td>${escapeHtml(r.class)}</td>
        <td>${escapeHtml(r.seatNo)}</td>
        <td class="stu">${escapeHtml(r.name)}</td>
        <td>${total}</td>
        ${coreCell(r.core.chinese)}
        ${coreCell(r.core.math)}
        ${coreCell(r.core.english)}
        <td>${other || ''}</td>
        <td class="nc">${ncHtml}</td>
      </tr>`;
    }).join('');

    return `<div class="summary-wrap">
      <h2 class="summary-title">${escapeHtml(meta.schoolName)} ${escapeHtml(meta.semester)}<br>異想教室成績評量比例總表</h2>
      <table class="summary-table">
        <thead><tr>
          <th style="width:8%;">原班</th>
          <th style="width:7%;">座號</th>
          <th style="width:13%;">學生</th>
          <th style="width:7%;">抽離</th>
          <th style="width:7%;">國文</th>
          <th style="width:7%;">數學</th>
          <th style="width:7%;">英文</th>
          <th style="width:7%;">其他</th>
          <th style="width:37%;">其他科目</th>
        </tr></thead>
        <tbody>${trs}</tbody>
      </table>
      <div class="summary-rules">
        <p>數字為每週抽離節數。<span class="full-key">底色</span>表示該科日常評分由異想班老師評 100%；無底色為原班老師及異想班老師各評 50%。</p>
        <p>規則：國文(5節)≥3節、英文(3節)≥2節、數學(4節)≥3節為 100%，其餘未過半皆 50%。</p>
        <p>版本：${escapeHtml(meta.version || '即時運算')}</p>
      </div>
    </div>` + SUBJECT_SHEETS.map(sheet => buildSubjectSheetHtml(sheet, rows)).join('');
  }

  const SUBJECT_SHEETS = [
    { key: 'chinese', label: '國文', short: '國' },
    { key: 'english', label: '英文', short: '英' },
    { key: 'math', label: '數學', short: '數' }
  ];
  const SUBJECT_SHEET_NOTE = '以下學生的段考在異想教室考試，成績會在段考後送達各位任課老師桌上，再麻煩任課老師和班上同學的成績一起上傳，其中幾位同學因抽課節數較少(未達半數)，日常評分為原班老師及異想班老師各評 50%，謝謝。';

  function summaryCounts(r) {
    const other = r.noncore.reduce((n, o) => n + (o.pulloutCount || 0), 0);
    return { other, total: other + r.core.chinese.count + r.core.math.count + r.core.english.count };
  }

  // 國英數單科抽離說明（各一張）
  function buildSubjectSheetHtml(sheet, rows) {
    const list = rows.filter(r => r.core[sheet.key].count && r.core[sheet.key].spTea);
    if (!list.length) return '';
    const trs = list.map(r => {
      const c = r.core[sheet.key];
      return `<tr>
        <td>${escapeHtml(r.class)}</td>
        <td>${escapeHtml(r.seatNo)}</td>
        <td class="stu">${escapeHtml(r.name)}</td>
        <td>${c.count}</td>
        <td${c.ratio === 100 ? ' class="full"' : ''}>${c.ratio}%</td>
        <td>${escapeHtml(c.origTea || '')}</td>
        <td>${escapeHtml(c.spTea)}</td>
      </tr>`;
    }).join('');
    return `<div class="summary-wrap subject-sheet">
      <h2 class="summary-title">學生抽課節數和日常評分比例(${sheet.label})</h2>
      <p class="summary-note">${SUBJECT_SHEET_NOTE}</p>
      <table class="summary-table">
        <thead><tr>
          <th style="width:9%;">原班</th>
          <th style="width:8%;">座號</th>
          <th style="width:15%;">學生</th>
          <th style="width:13%;">${sheet.label}抽離</th>
          <th style="width:14%;">日常評分<br>比例</th>
          <th style="width:17%;">原班${sheet.short}師</th>
          <th style="width:24%;">特教${sheet.short}師</th>
        </tr></thead>
        <tbody>${trs}</tbody>
      </table>
    </div>`;
  }

  /* ==================== UI 掛載與互動渲染 ==================== */

  function mountShellIfNeeded() {
    if (!document.getElementById('scoresSlipStyle')) {
      const style = document.createElement('style');
      style.id = 'scoresSlipStyle';
      style.textContent = `
        :root {
          --ink: #111827; --muted: #64748b; --panel: #ffffff; --page: #ffffff;
          --navy: #0f172a; --blue: #2563eb; --green: #059669; --border: #cbd5e1;
          --row-height: 1.3cm; --print-font-size: 18pt;
        }
        * { box-sizing: border-box; }
        html, body { margin: 0; min-height: 100%; height: auto !important; overflow: auto !important; }
        body { color: var(--ink); background: #f1f5f9; font-family: "Microsoft JhengHei", "Noto Sans TC", sans-serif; }
        button, select, input { font: inherit; }

        .sync-badge { display: inline-flex; align-items: center; gap: 6px; padding: 2px 8px; border-radius: 4px; font-size: 12px; font-weight: 700; border: 1px solid #fde68a; color: #b45309; background: #fffbeb; }
        .sync-dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; }
        .sync-badge.connecting .sync-dot { animation: pulse 1.1s infinite; }
        .sync-badge.success { color: #047857; background: #ecfdf5; border-color: #a7f3d0; }
        .sync-badge.error { color: #be123c; background: #fff1f2; border-color: #fecdd3; }
        @keyframes pulse { 50% { opacity: .3; } }

        .tab-strip {
          background: #fff; border-bottom: 1px solid #dbe2ea; padding: 8px 20px;
          display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
        }
        .tab-btn {
          height: 36px; padding: 0 14px; border: 1px solid #cbd5e1; border-radius: 8px;
          background: #f8fafc; color: #475569; font-size: 14px; font-weight: 700; cursor: pointer;
        }
        .tab-btn.active { background: var(--blue); border-color: var(--blue); color: #fff; box-shadow: 0 2px 6px #2563eb33; }

        .layout {
          width: min(1480px, 100%); margin: 0 auto; padding: 20px;
          display: grid; grid-template-columns: 280px minmax(0, 1fr); gap: 22px; align-items: start;
        }
        .sidebar { position: sticky; top: 84px; display: flex; flex-direction: column; gap: 14px; }
        .card {
          padding: 16px; background: var(--panel); border: 1px solid #e2e8f0;
          border-radius: 10px; box-shadow: 0 2px 8px #0f172a12;
        }
        .card h2 { margin: 0 0 12px; color: #64748b; font-size: 13px; letter-spacing: .06em; font-weight: 800; }
        .field { display: block; margin-bottom: 12px; }
        .field:last-child { margin-bottom: 0; }
        .field span { display: block; margin-bottom: 5px; font-size: 13px; font-weight: 700; color: #334155; }
        .field select, .field input {
          width: 100%; height: 38px; padding: 5px 10px; color: var(--ink);
          background: #fff; border: 1px solid #94a3b8; border-radius: 7px; font-size: 14px;
        }
        .button-stack { display: grid; gap: 9px; }
        .button {
          min-height: 40px; padding: 8px 12px; border: 0; border-radius: 7px;
          color: #fff; background: var(--blue); font-weight: 700; cursor: pointer; font-size: 14px;
        }
        .button.green { background: var(--green); }
        .button.word { background: #2563eb; }
        .button.slate { background: #475569; }
        .button.small { min-height: 34px; font-size: 13px; }
        .button:disabled { opacity: .48; cursor: not-allowed; }
        .tip { margin: 10px 0 0; color: #475569; font-size: 12px; line-height: 1.6; }

        .filter-card { padding: 0; overflow: hidden; }
        .filter-card summary {
          padding: 14px 16px; color: #475569; font-size: 13px; font-weight: 800;
          cursor: pointer; user-select: none;
        }
        .filter-card[open] summary { border-bottom: 1px solid #e2e8f0; }
        .filter-content { padding: 14px 16px 16px; }
        .student-filter-list { max-height: 280px; margin-top: 8px; overflow-y: auto; border: 1px solid #e2e8f0; border-radius: 7px; }
        .student-filter-item {
          display: grid; grid-template-columns: auto 1fr; gap: 8px; align-items: center;
          padding: 7px 9px; border-bottom: 1px solid #e2e8f0; font-size: 13px; cursor: pointer;
        }
        .student-filter-item:last-child { border-bottom: 0; }
        .student-filter-item:hover { background: #f8fafc; }
        .student-filter-item input { width: 16px; height: 16px; accent-color: var(--blue); }
        .student-filter-item.excluded { color: #94a3b8; text-decoration: line-through; }
        .filter-summary { margin: 8px 0 0; color: var(--muted); font-size: 12px; }

        .preview-title { margin: 0 0 8px 4px; color: #64748b; font-size: 14px; font-weight: 700; }
        .paper {
          width: 210mm; min-height: 297mm; margin: 0 auto 24px; padding: 16mm 12mm;
          background: var(--page); box-shadow: 0 12px 28px #0f172a2b;
        }

        /* ===== 紙本評分單嚴格規格（標楷體 18pt / 列高 1.3cm / A4 直向） ===== */
        .notice, .notice-unit {
          color: #000;
          font-family: "DFKai-SB", "BiauKai", "標楷體", "PMingLiU", serif;
          font-size: var(--print-font-size);
          line-height: 1.3;
          break-inside: avoid;
          page-break-inside: avoid;
        }
        .notice + .notice { margin-top: 16mm; }
        .notice-unit + .notice-unit { margin-top: 14mm; }
        .notice-title {
          margin: 0 0 2mm; text-align: center; font-size: 1.05em; font-weight: 400; white-space: nowrap;
        }
        .teacher-name { margin: 0 0 2mm 9mm; font-size: 1.18em; font-weight: 700; line-height: 1.25; }
        .teacher-name .name { text-decoration: underline; text-underline-offset: 3px; }
        .table-block { margin-top: 2mm; break-inside: avoid; page-break-inside: avoid; }

        .ratio-guide {
          width: 100%; min-height: 14mm; display: grid;
          grid-template-columns: 10% 9% 15% 15% 15% 13% 23%;
          align-items: end; margin: 0 auto 1.5mm;
        }
        .ratio-guide.chinese-guide { grid-template-columns: 10% 14% 9% 10% 15% 19% 23%; }
        .ratio-house {
          width: 18mm; height: 14mm; display: flex; align-items: flex-start; justify-content: center;
          padding-top: 2.5mm; background: #eef2f7; color: #111827;
          clip-path: polygon(0 0, 100% 0, 100% 68%, 50% 100%, 0 68%);
          box-shadow: inset 0 0 0 .35mm #111827;
          font-family: "Microsoft JhengHei", "Noto Sans TC", sans-serif;
          font-size: 11.5pt; font-weight: 800; line-height: 1;
          -webkit-print-color-adjust: exact; print-color-adjust: exact;
        }
        .ratio-house.daily { grid-column: 5; justify-self: center; }
        .ratio-house.exam { grid-column: 6; justify-self: center; }

        .grade-table { width: 100%; margin: 0 auto; border-collapse: collapse; table-layout: fixed; font-size: .83em; }
        .grade-table th, .grade-table td {
          height: var(--row-height); padding: 1mm; border: 1px solid #000;
          text-align: center; vertical-align: middle; overflow-wrap: anywhere; font-weight: 400;
        }
        .grade-table th { height: auto; min-height: 9mm; white-space: nowrap; }

        /* 國文科欄寬 (report_card4) */
        .chinese-table .col-class { width: 10%; }
        .chinese-table .col-name { width: 14%; }
        .chinese-table .col-seat { width: 9%; }
        .chinese-table .col-subject { width: 10%; }
        .chinese-table .col-daily { width: 15%; position: relative; }
        .chinese-table .col-exam { width: 19%; position: relative; }
        .chinese-table .col-teacher { width: 23%; }

        /* 英文科 / 數學科欄寬 (report_card2 & report_card3) */
        .engmath-table .col-class { width: 10%; }
        .engmath-table .col-seat { width: 9%; }
        .engmath-table .col-name { width: 15%; }
        .engmath-table .col-withdrawn { width: 15%; }
        .engmath-table .col-daily { width: 15%; position: relative; }
        .engmath-table .col-exam { width: 13%; }
        .engmath-table .col-teacher { width: 23%; }

        /* 非學科欄寬 (report_card1) */
        .noncore-table { font-size: .8em; }
        .noncore-table .col-class { width: 9%; }
        .noncore-table .col-seat { width: 8%; }
        .noncore-table .col-name { width: 14%; }
        .noncore-table .col-original { width: 16%; }
        .noncore-table .col-daily { width: 16%; }
        .noncore-table .col-withdrawn { width: 17%; }
        .noncore-table .col-resource { width: 20%; }

        /* 格內右下角黃底比例與作文提醒 */
        .daily-ratio {
          position: absolute; right: 0; bottom: 0; display: inline-block; margin: 0;
          padding: 0.2mm 0.7mm 0.1mm; color: #111827; background: #fde047;
          font-family: "Microsoft JhengHei", "Noto Sans TC", sans-serif;
          font-size: 12pt; font-weight: 400; line-height: 1; white-space: nowrap;
          -webkit-print-color-adjust: exact; print-color-adjust: exact;
        }
        .ratio-corner, .composition-note {
          position: absolute; right: 1mm; bottom: .7mm; padding: .4mm 1.2mm .3mm;
          border-radius: 1.2mm; background: #fde047;
          font-family: "Microsoft JhengHei", "Noto Sans TC", sans-serif;
          font-size: 11.5pt; font-weight: 800; line-height: 1; color: #111827; white-space: nowrap;
          -webkit-print-color-adjust: exact; print-color-adjust: exact;
        }
        .ratio-section + .ratio-section { margin-top: 6mm; }
        .ratio-note { margin: 1.8mm 0 0; font-size: .62em; line-height: 1.45; }
        .ratio-note p, .notes p { margin: 0; }
        .notes { margin-top: 3mm; font-size: .65em; line-height: 1.45; }

        /* 國文科虛線剪裁線＋作文回條 */
        .cut-line { position: relative; height: 8mm; margin: 4mm 0 3mm; border-bottom: 1.5px dashed #a3a3a3; }
        .cut-line span { position: absolute; left: 5mm; bottom: -.58em; padding: 0 2mm; color: #737373; background: #fff; font: 16px "Microsoft JhengHei", "Noto Sans TC", sans-serif; }
        .receipt-title { margin: 0 0 1mm; text-align: center; font-size: .9em; font-weight: 700; }
        .receipt-instruction { margin: 0 0 2mm; font-size: .62em; line-height: 1.55; }
        .highlight-mark {
          padding: 0 .3mm;
          background: linear-gradient(transparent 15%, rgba(250,204,21,.62) 15%, rgba(250,204,21,.62) 90%, transparent 90%);
          -webkit-box-decoration-break: clone; box-decoration-break: clone;
          -webkit-print-color-adjust: exact; print-color-adjust: exact;
        }
        .receipt-table { font-size: .72em; }
        .receipt-table th, .receipt-table td { height: 10mm; }
        .receipt-table .col-class { width: 13%; } .receipt-table .col-name { width: 18%; }
        .receipt-table .col-seat { width: 12%; } .receipt-table .col-subject { width: 12%; }
        .receipt-table .col-composition { width: 18%; } .receipt-table .col-score { width: 25%; }
        .receipt-table .col-return { width: 17%; }
        .receipt-table.mixed-teachers .col-class { width: 11%; } .receipt-table.mixed-teachers .col-name { width: 17%; }
        .receipt-table.mixed-teachers .col-seat { width: 10%; } .receipt-table.mixed-teachers .col-subject { width: 11%; }
        .receipt-table.mixed-teachers .col-composition { width: 16%; } .receipt-table.mixed-teachers .col-score { width: 18%; }

        /* 比例總表 */
        .summary-wrap { font-family: "Microsoft JhengHei", "Noto Sans TC", sans-serif; color: #000; }
        .summary-title { margin: 0 0 10px; text-align: center; font-size: 19pt; font-weight: 800; line-height: 1.35; }
        .summary-note { margin: 0 0 10px; font-size: 13pt; line-height: 1.6; text-align: justify; }
        .summary-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 13pt; }
        .summary-table th, .summary-table td { border: 1px solid #000; padding: 4px 3px; text-align: center; vertical-align: middle; overflow-wrap: anywhere; }
        .summary-table th { background: #e2e8f0; font-weight: 800; }
        .summary-table td.stu { font-weight: 700; }
        .summary-table td.nc { text-align: left; font-size: 11pt; line-height: 1.25; }
        .summary-table td.full, .full-key { background: #fff176; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .summary-rules { margin-top: 8px; font-size: 11.5pt; line-height: 1.5; }
        .summary-rules p { margin: 0; }
        .subject-sheet { margin-top: 14mm; }

        .empty { padding: 50mm 10mm; color: #64748b; text-align: center; font-family: "Microsoft JhengHei", sans-serif; font-size: 15px; }
        .toast {
          position: fixed; bottom: 16px; right: 20px; max-width: 360px; z-index: 60;
          padding: 12px 16px; border-radius: 10px; box-shadow: 0 8px 20px #0f172a26;
          font-size: 13px; border: 1px solid #cbd5e1; background: #fff;
        }
        .toast.hidden { display: none; }

        @media (max-width: 960px) {
          .layout { display: flex; flex-direction: column; width: 100%; padding: 14px; }
          .sidebar { position: static; width: 100%; }
          .preview { width: 100%; overflow-x: auto; }
        }
        @page { size: A4 portrait; margin: 16mm 12mm; }
        @media print {
          html, body { width: auto; max-width: 100%; min-height: auto; background: #fff !important; }
          .no-print { display: none !important; }
          .print-section + .print-section { break-before: page; page-break-before: always; }
          .summary-title { font-size: 18pt; margin-bottom: 3mm; }
          .summary-table { font-size: 12.5pt; line-height: 1.2; }
          .summary-table th, .summary-table td { padding: 0.8mm 0.6mm; }
          .summary-table td.nc { font-size: 10.5pt; }
          .summary-rules { break-inside: avoid; }
          .subject-sheet { break-before: page; page-break-before: always; margin-top: 0; }
          .subject-sheet .summary-table { font-size: 11.5pt; line-height: 1.15; }
          .subject-sheet .summary-table th, .subject-sheet .summary-table td { padding: 0.45mm 0.6mm; }
          .subject-sheet .summary-title { font-size: 16pt; }
          .subject-sheet .summary-note { font-size: 12pt; line-height: 1.45; margin-bottom: 2.5mm; }
          .summary-table tr { break-inside: avoid; page-break-inside: avoid; }
          .summary-table thead { display: table-header-group; }
          .layout { display: block; width: auto; margin: 0; padding: 0; }
          .preview { overflow: visible; }
          .paper { width: 100%; max-width: 100%; min-height: 0; margin: 0; padding: 0 0.7mm; box-shadow: none; }
          .notice, .notice-unit, .table-block { break-inside: avoid-page !important; page-break-inside: avoid !important; }
          .notice + .notice { margin-top: 12mm; }
          .notice-unit + .notice-unit { margin-top: 10mm; }
          .daily-ratio, .ratio-house, .ratio-corner, .composition-note, .highlight-mark {
            -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important;
          }
        }
      `;
      document.head.appendChild(style);
    }

    if (document.getElementById('scoresRootShell')) return;

    document.body.className = '';
    const host = document.getElementById('app') || document.getElementById('scoresApp') || document.body;
    host.innerHTML = `
      <div id="scoresRootShell">
        <header class="xbar no-print">
          <div class="xbar-brand"><span class="xbar-mark"></span><h1 class="xbar-title">異想教室成績比例與登錄</h1><div id="syncBadge" class="sync-badge connecting" aria-live="polite"><span class="sync-dot"></span><span id="syncText">讀取中...</span></div></div>
          <div class="xbar-actions">
            <nav id="scoresTabBar" class="xbar-tabs" aria-label="評分單類型"></nav>
            <button id="reloadBtn" class="xbar-btn" type="button">🔄 重新讀取</button>
            <details id="printMenu" class="xbar-menu"><summary class="xbar-btn print">🖨️ 列印 ▾</summary><div class="xbar-list"><button type="button" data-print="page">列印本頁</button><hr><button type="button" data-print="summary">列印評分比例</button><button type="button" data-print="chinese">列印國文成績</button><button type="button" data-print="english">列印英文成績</button><button type="button" data-print="math">列印數學成績</button><button type="button" data-print="noncore">列印其他成績</button><button type="button" data-print="all">全部列印</button><hr><button id="downloadWordBtn" type="button">下載 Word（本頁）</button></div></details>
          </div>
        </header>

        <main class="layout">
          <aside class="sidebar no-print">
            <section class="card" id="slipSettingsCard">
              <h2>📋 評分單設定</h2>
              <label class="field">
                <span>學期與段考</span>
                <select id="examSelect">
                  <option value="上學期|第一次">上學期 第一次段考</option>
                  <option value="上學期|第二次">上學期 第二次段考</option>
                  <option value="上學期|第三次">上學期 第三次段考</option>
                  <option value="下學期|第一次">下學期 第一次段考</option>
                  <option value="下學期|第二次">下學期 第二次段考</option>
                  <option value="下學期|第三次">下學期 第三次段考</option>
                </select>
              </label>
              <label class="field">
                <span id="origTeacherLabel">收件教師（原班任課老師）</span>
                <select id="origTeacherSelect"><option value="all">全部教師</option></select>
              </label>
              <label class="field">
                <span>異想教室授課老師</span>
                <select id="resourceTeacherSelect"><option value="all">全部教師</option></select>
              </label>
              <label class="field" id="viewModeField">
                <span>版面模式</span>
                <select id="viewModeSelect">
                  <option value="compact">班級集中｜格內 50%</option>
                  <option value="arrow">比例分區｜箭頭</option>
                </select>
              </label>
            </section>

            <section class="card" id="summarySettingsCard" style="display:none;">
              <h2>🔍 比例總表篩選</h2>
              <label class="field">
                <span>年級</span>
                <select id="summaryGradeSelect">
                  <option value="ALL">全部年級</option>
                  <option value="3">三年級</option>
                  <option value="2">二年級</option>
                  <option value="1">一年級</option>
                </select>
              </label>
              <label class="field">
                <span>搜尋學生或老師</span>
                <input id="summarySearchInput" type="search" placeholder="班級、姓名或任課教師">
              </label>
            </section>

            <section class="card">
              <p class="tip"><strong>請使用單面列印。</strong><br>A4、直向、比例 100%、關閉頁首頁尾。<br>收件教師 <strong id="teacherCount">0</strong> 位｜紀錄 <strong id="studentCount">0</strong> 筆<br>「列印本頁」照畫面篩選；其他列印項目一律印全部老師與學生。</p>
            </section>

            <details class="card filter-card" id="studentFilterCard">
              <summary id="filterToggleText">✅ 學生篩選（點此展開）</summary>
              <div class="filter-content">
                <label class="field">
                  <span>搜尋學生</span>
                  <input id="studentSearchInput" type="search" placeholder="輸入班級、座號、姓名或教師">
                </label>
                <div id="studentFilters" class="student-filter-list"></div>
                <p id="filterSummary" class="filter-summary"></p>
                <button id="restoreStudentsBtn" class="button small slate" style="width:100%;margin-top:10px" type="button">全部恢復顯示</button>
              </div>
            </details>
          </aside>

          <section class="preview">
            <p class="preview-title no-print" id="previewHeading">👁️ A4 紙本評分單預覽</p>
            <div id="single-page" class="paper">
              <div id="notice"><div class="empty">正在讀取試算表資料……</div></div>
            </div>
          </section>
        </main>

        <div id="scoresToast" class="toast hidden no-print"></div>
      </div>
    `;
  }

  function showToast(msg, isError) {
    const el = document.getElementById('scoresToast');
    if (!el) return;
    el.textContent = msg;
    el.style.background = isError ? '#fef2f2' : '#ecfdf5';
    el.style.borderColor = isError ? '#fca5a5' : '#6ee7b7';
    el.style.color = isError ? '#991b1b' : '#065f46';
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
  }

  function setSyncBadge(type, msg) {
    const badge = document.getElementById('syncBadge');
    const txt = document.getElementById('syncText');
    if (badge) badge.className = `sync-badge ${type}`;
    if (txt) txt.textContent = msg;
  }

  function refreshControls() {
    const tabBar = document.getElementById('scoresTabBar');
    if (tabBar) {
      tabBar.innerHTML = TABS.map(t => {
        return `<button type="button" class="${t.id === currentTab ? 'active' : ''}" data-tab="${t.id}">${t.label}</button>`;
      }).join('');
      tabBar.querySelectorAll('[data-tab]').forEach(btn => {
        btn.addEventListener('click', () => {
          currentTab = btn.dataset.tab;
          selectedOriginalTeacher = 'all';
          selectedResourceTeacher = 'all';
          studentSearch = '';
          const si = document.getElementById('studentSearchInput');
          if (si) si.value = '';
          refreshControls();
          renderPreview();
        });
      });
    }

    const isSummary = currentTab === 'summary';
    const slipCard = document.getElementById('slipSettingsCard');
    const sumCard = document.getElementById('summarySettingsCard');
    const filterCard = document.getElementById('studentFilterCard');
    const viewField = document.getElementById('viewModeField');
    if (slipCard) slipCard.style.display = isSummary ? 'none' : '';
    if (sumCard) sumCard.style.display = isSummary ? '' : 'none';
    if (filterCard) filterCard.style.display = isSummary ? 'none' : '';
    if (viewField) viewField.style.display = (currentTab === 'noncore') ? 'none' : '';

    const examSel = document.getElementById('examSelect');
    if (examSel) examSel.value = examValue;
    const vmSel = document.getElementById('viewModeSelect');
    if (vmSel) vmSel.value = viewMode;

    const topSub = document.getElementById('topSub');
    if (topSub) {
      topSub.textContent = `${meta.yearNum}學年度｜Word 原稿標楷體版面｜A4 直向單面列印${meta.version ? '｜' + meta.version : ''}`;
    }

    if (isSummary) {
      document.getElementById('teacherCount').textContent = '—';
      document.getElementById('studentCount').textContent = (computed.summary || []).length;
      document.getElementById('previewHeading').textContent = '👁️ 成績比例總表預覽（特教老師內部核對）';
      return;
    }

    // 更新異想教室授課老師選單
    const tabRecs = computed[currentTab] || [];
    const resTeachers = [...new Set(tabRecs.flatMap(r => String(r.resourceTeacher || '').split('、')).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'zh-Hant'));
    const resSel = document.getElementById('resourceTeacherSelect');
    if (resSel) {
      resSel.innerHTML = '<option value="all">全部教師</option>' +
        resTeachers.map(t => `<option value="${escapeHtml(t)}">${escapeHtml(t)} 老師</option>`).join('');
      if (selectedResourceTeacher !== 'all' && !resTeachers.includes(selectedResourceTeacher)) {
        selectedResourceTeacher = 'all';
      }
      resSel.value = selectedResourceTeacher;
    }

    // 更新收件教師（原班任課老師）選單
    const labelMap = {
      chinese: '收件教師（原班國師）',
      english: '收件教師（原班英師）',
      math: '收件教師（原班數師）',
      noncore: '收件教師（原班任課老師）'
    };
    const origLbl = document.getElementById('origTeacherLabel');
    if (origLbl) origLbl.textContent = labelMap[currentTab] || '收件教師';

    const groupsList = getTeacherGroups();
    const origSel = document.getElementById('origTeacherSelect');
    if (origSel) {
      origSel.innerHTML = '<option value="all">全部教師</option>' +
        groupsList.map(g => `<option value="${escapeHtml(g.teacher)}">${escapeHtml(g.teacher)} 老師 (${g.students.length}人)</option>`).join('');
      if (selectedOriginalTeacher !== 'all' && !groupsList.some(g => g.teacher === selectedOriginalTeacher)) {
        selectedOriginalTeacher = 'all';
      }
      origSel.value = selectedOriginalTeacher;
    }

    document.getElementById('teacherCount').textContent = groupsList.length;
    document.getElementById('studentCount').textContent = getActiveTabRecords().length;

    const tabObj = TABS.find(t => t.id === currentTab);
    document.getElementById('previewHeading').textContent = `👁️ A4 紙本預覽｜${tabObj ? tabObj.label : ''}`;
    renderStudentFilters();
  }

  function renderStudentFilters() {
    if (currentTab === 'summary') return;
    const excluded = excludedByTab[currentTab];
    const kw = normalizeKey(studentSearch);
    const list = getTeacherGroups()
      .filter(g => selectedOriginalTeacher === 'all' || g.teacher === selectedOriginalTeacher)
      .flatMap(g => g.students.map(st => ({ ...st, recipient: g.teacher })));

    const filtered = list.filter(st =>
      !kw || normalizeKey(`${st.className}${st.seat}${st.name}${st.originalSubject || st.subject}${st.recipient}${st.resourceTeacher}`).includes(kw)
    );

    const wrap = document.getElementById('studentFilters');
    if (wrap) {
      wrap.innerHTML = filtered.length ? filtered.map(st => {
        const isEx = excluded.has(st.id);
        const subText = st.originalSubject
          ? `${st.originalSubject} → ${st.recipient}老師`
          : `${st.subject} → ${st.recipient}老師｜抽離 ${st.pulloutCount} 節`;
        return `<label class="student-filter-item${isEx ? ' excluded' : ''}">
          <input type="checkbox" data-sid="${escapeHtml(st.id)}" ${isEx ? '' : 'checked'}>
          <span>${escapeHtml(st.className)}班 ${escapeHtml(st.seat)}號 ${escapeHtml(st.name)}<br><small>${escapeHtml(subText)}</small></span>
        </label>`;
      }).join('') : '<div style="padding:10px;color:#64748b;font-size:12.5px;">找不到符合條件的學生。</div>';

      wrap.querySelectorAll('[data-sid]').forEach(inp => {
        inp.addEventListener('change', e => {
          const sid = e.currentTarget.dataset.sid;
          if (e.currentTarget.checked) excluded.delete(sid);
          else excluded.add(sid);
          saveExcludedSet(currentTab);
          renderPreview();
          renderStudentFilters();
        });
      });
    }

    const inc = list.filter(st => !excluded.has(st.id)).length;
    const summaryEl = document.getElementById('filterSummary');
    const toggleEl = document.getElementById('filterToggleText');
    if (summaryEl) summaryEl.textContent = `目前保留 ${inc} 筆，排除 ${list.length - inc} 筆。`;
    if (toggleEl) toggleEl.textContent = `✅ 學生篩選（保留 ${inc}／排除 ${list.length - inc}）`;
  }

  function renderPreview() {
    const noticeEl = document.getElementById('notice');
    if (!noticeEl) return;

    if (currentTab === 'summary') {
      noticeEl.innerHTML = buildSummaryHtml();
      return;
    }

    const excluded = excludedByTab[currentTab];
    const visibleGroups = getTeacherGroups()
      .filter(g => selectedOriginalTeacher === 'all' || g.teacher === selectedOriginalTeacher)
      .map(g => ({ ...g, students: g.students.filter(s => !excluded.has(s.id)) }))
      .filter(g => g.students.length > 0);

    if (!visibleGroups.length) {
      noticeEl.innerHTML = `<div class="empty">${
        a4State.status === 'error'
          ? `尚未讀取到 A4原班 資料（${escapeHtml(a4State.errorMsg)}）。`
          : '目前篩選沒有可產出的評分單資料。'
      }</div>`;
      return;
    }

    if (currentTab === 'chinese') {
      noticeEl.innerHTML = visibleGroups.map(g => buildChineseNoticeHtml(g, g.students)).join('');
    } else if (currentTab === 'english' || currentTab === 'math') {
      noticeEl.innerHTML = visibleGroups.map(g => buildEngMathNoticeHtml(currentTab, g, g.students)).join('');
    } else {
      noticeEl.innerHTML = visibleGroups.map(g => buildNonCoreNoticeHtml(g, g.students)).join('');
    }
  }

  /* ==================== 列印與 Word (.docx) 匯出（內建 report-card-word.js 規格） ==================== */

  function getExportFileName() {
    const [semester, period] = examValue.split('|');
    const tabLabel = (TABS.find(t => t.id === currentTab) || {}).label || '評分單';
    const teaSuffix = (currentTab !== 'summary' && selectedOriginalTeacher !== 'all') ? `_${selectedOriginalTeacher}老師` : '';
    return `${meta.yearNum}學年度_${semester}_${period}段考_${tabLabel}${teaSuffix}`.replace(/[\\/:*?"<>|]/g, '_');
  }

  function doPrint() {
    const prevTitle = document.title;
    document.title = getExportFileName();
    const restore = () => {
      document.title = prevTitle;
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    requestAnimationFrame(() => window.print());
  }

  // 整批列印：暫時清掉畫面篩選產生內容，再還原使用者原本的設定
  function buildFullTabHtml(tab) {
    const keep = { currentTab, selectedOriginalTeacher, selectedResourceTeacher, summaryGradeFilter, summarySearch };
    const keptExcluded = excludedByTab[tab];
    currentTab = tab;
    selectedOriginalTeacher = 'all';
    selectedResourceTeacher = 'all';
    summaryGradeFilter = 'ALL';
    summarySearch = '';
    if (tab !== 'summary') excludedByTab[tab] = new Set();
    const holder = document.getElementById('notice');
    renderPreview();
    const html = holder.querySelector(':scope > .empty') ? '' : holder.innerHTML;
    if (tab !== 'summary') excludedByTab[tab] = keptExcluded;
    ({ currentTab, selectedOriginalTeacher, selectedResourceTeacher, summaryGradeFilter, summarySearch } = keep);
    return html;
  }

  function printBatch(kind) {
    if (kind === 'page') return doPrint();
    const ids = kind === 'all' ? TABS.map(x => x.id) : [kind];
    const parts = ids.map(buildFullTabHtml).filter(Boolean);
    if (!parts.length) {
      renderPreview();
      showToast('目前沒有可列印的資料。', true);
      return;
    }
    document.getElementById('notice').innerHTML = parts.map(p => `<div class="print-section">${p}</div>`).join('');
    const prevTitle = document.title;
    const [semester, period] = examValue.split('|');
    const label = kind === 'all' ? '全部' : TABS.find(x => x.id === kind).label;
    document.title = `${meta.yearNum}學年度_${semester}_${period}段考_${label}`;
    const restore = () => {
      document.title = prevTitle;
      renderPreview();
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    requestAnimationFrame(() => window.print());
  }

  async function doDownloadWord() {
    const btn = document.getElementById('downloadWordBtn');
    const notices = [...document.querySelectorAll('#notice > article')];

    // 比例總表或無 article 時走 GAS exportRealDocx
    if (currentTab === 'summary' || !notices.length) {
      if (currentTab !== 'summary') {
        showToast('目前沒有可匯出的評分單。', true);
        return;
      }
      return fallbackGasWordExport();
    }

    if (btn) { btn.disabled = true; btn.textContent = '正在製作 Word…'; }
    try {
      const {
        AlignmentType, BorderStyle, Document, HeightRule, HighlightColor, ImageRun,
        Packer, Paragraph, Table, TableCell, TableLayoutType, TableRow, TextRun,
        VerticalAlign, WidthType
      } = await import('https://cdn.jsdelivr.net/npm/docx@9.5.1/+esm');

      const twips = pixels => Math.round((parseFloat(pixels) || 0) * 15);
      const contentWidth = 10546;
      const noBorder = { style: BorderStyle.NONE };
      const noBorders = Object.fromEntries(
        ['top', 'bottom', 'left', 'right', 'insideHorizontal', 'insideVertical'].map(s => [s, noBorder])
      );

      function makeRun(text, el) {
        const css = getComputedStyle(el);
        const isLabel = el.matches('.daily-ratio,.ratio-corner,.highlight-mark,.composition-note');
        return new TextRun({
          text,
          font: css.fontFamily.split(',')[0].replace(/["']/g, ''),
          size: Math.round(parseFloat(css.fontSize) * 1.5),
          bold: parseInt(css.fontWeight, 10) >= 600,
          underline: css.textDecorationLine.includes('underline') ? {} : undefined,
          highlight: isLabel ? HighlightColor.YELLOW : undefined
        });
      }

      function makeRuns(el) {
        return [...el.childNodes].flatMap(node => {
          if (node.nodeType === Node.TEXT_NODE) {
            return node.textContent.trim() ? [makeRun(node.textContent.replace(/\s+/g, ' '), el)] : [];
          }
          if (node.nodeName === 'BR') return [new TextRun({ break: 1 })];
          return node.nodeType === Node.ELEMENT_NODE ? makeRuns(node) : [];
        });
      }

      function makePara(el, { extraBefore = 0, ...opts } = {}) {
        const css = getComputedStyle(el);
        const heading = el.matches('h2,h3,h4');
        const parentSpacing = el === el.parentElement.firstElementChild &&
          el.parentElement.matches('.notes,.ratio-note')
          ? twips(getComputedStyle(el.parentElement).marginTop) : 0;
        const content = makeRuns(el);
        const lineHeight = parseFloat(css.lineHeight) || parseFloat(css.fontSize) * 1.3;
        const corner = el.querySelector('.daily-ratio,.ratio-corner,.composition-note');
        return new Paragraph({
          alignment: corner ? AlignmentType.RIGHT :
            css.textAlign === 'center' ? AlignmentType.CENTER : AlignmentType.LEFT,
          indent: { left: twips(css.marginLeft) },
          keepNext: heading || el.matches('.teacher-name'),
          spacing: {
            before: twips(css.marginTop) + parentSpacing + extraBefore,
            after: twips(css.marginBottom),
            line: twips(lineHeight),
            lineRule: 'exact'
          },
          children: content.length ? content : [makeRun('', el)],
          ...opts
        });
      }

      function getColWidths(tblEl) {
        const widths = [...tblEl.rows[0].cells].map(c => c.getBoundingClientRect().width);
        const total = widths.reduce((s, w) => s + w, 0) || 1;
        return widths.map(w => Math.round(contentWidth * w / total));
      }

      function makeTable(tblEl, keepWithNext) {
        const colWidths = getColWidths(tblEl);
        return new Table({
          width: { size: contentWidth, type: WidthType.DXA },
          columnWidths: colWidths,
          layout: TableLayoutType.FIXED,
          margins: { top: 57, bottom: 57, left: 57, right: 57 },
          rows: [...tblEl.rows].map(row => {
            const isHead = row.parentElement.tagName === 'THEAD';
            return new TableRow({
              cantSplit: true,
              tableHeader: isHead,
              height: isHead ? undefined : { value: twips(getComputedStyle(row.cells[0]).height), rule: HeightRule.ATLEAST },
              children: [...row.cells].map((cell, idx) => new TableCell({
                width: { size: colWidths[idx], type: WidthType.DXA },
                verticalAlign: cell.querySelector('.daily-ratio,.ratio-corner,.composition-note')
                  ? VerticalAlign.BOTTOM : VerticalAlign.CENTER,
                children: [makePara(cell, { keepNext: keepWithNext || row.rowIndex < tblEl.rows.length - 1 })]
              }))
            });
          })
        });
      }

      function makeArrowImage(labelEl) {
        const css = getComputedStyle(labelEl);
        const w = Math.round(18 * 96 / 25.4);
        const h = Math.round(14 * 96 / 25.4);
        const canvas = document.createElement('canvas');
        canvas.width = w * 3;
        canvas.height = h * 3;
        const ctx = canvas.getContext('2d');
        ctx.scale(3, 3);
        ctx.beginPath();
        ctx.moveTo(1, 1);
        ctx.lineTo(w - 1, 1);
        ctx.lineTo(w - 1, h * 0.68);
        ctx.lineTo(w / 2, h - 1);
        ctx.lineTo(1, h * 0.68);
        ctx.closePath();
        ctx.fillStyle = css.backgroundColor;
        ctx.fill();
        ctx.strokeStyle = css.color;
        ctx.stroke();
        ctx.fillStyle = css.color;
        ctx.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(labelEl.textContent.trim(), w / 2, 10);
        return new ImageRun({ type: 'png', data: canvas.toDataURL(), transformation: { width: w, height: h } });
      }

      function makeGuide(guideEl) {
        const colWidths = getColWidths(guideEl.nextElementSibling);
        const labels = new Map([...guideEl.querySelectorAll('.ratio-house')].map(lbl =>
          [Number(getComputedStyle(lbl).gridColumnStart) - 1, lbl]));
        return new Table({
          width: { size: contentWidth, type: WidthType.DXA },
          columnWidths: colWidths,
          layout: TableLayoutType.FIXED,
          borders: noBorders,
          rows: [new TableRow({
            cantSplit: true,
            children: colWidths.map((w, idx) => new TableCell({
              width: { size: w, type: WidthType.DXA },
              children: [new Paragraph({
                alignment: AlignmentType.CENTER,
                keepNext: true,
                spacing: { after: 85 },
                children: labels.has(idx) ? [makeArrowImage(labels.get(idx))] : []
              })]
            }))
          })]
        });
      }

      const children = notices.flatMap((notice, index) => {
        const blocks = [...notice.querySelectorAll('h2,h3,h4,p,table,.ratio-guide,.cut-line')];
        const noticeGap = notice.matches('.notice') ? 680 : 567;
        return blocks.map((el, pos) => {
          const keepNext = pos < blocks.length - 1;
          if (el.tagName === 'TABLE') return makeTable(el, keepNext);
          if (el.matches('.ratio-guide')) return makeGuide(el);
          if (el.matches('.cut-line')) return new Paragraph({
            alignment: AlignmentType.CENTER,
            keepNext,
            spacing: { before: 110, after: 110 },
            children: [new TextRun('✂ ────────────────────────────────')]
          });
          return makePara(el, { keepNext, extraBefore: index > 0 && pos === 0 ? noticeGap : 0 });
        });
      });

      const docFile = new Document({
        sections: [{
          properties: {
            page: {
              size: { width: 11906, height: 16838 },
              margin: { top: 907, bottom: 907, left: 680, right: 680 }
            }
          },
          children
        }]
      });

      const url = URL.createObjectURL(await Packer.toBlob(docFile));
      const a = document.createElement('a');
      a.href = url;
      a.download = getExportFileName() + '.docx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('已下載原稿版面 Word (.docx)！');
    } catch (err) {
      console.warn('docx CDN 失敗，嘗試 GAS 備援：', err);
      await fallbackGasWordExport();
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '📄 下載 Word (.docx)'; }
    }
  }

  function fallbackGasWordExport() {
    if (!window.google || !google.script || !google.script.run || typeof google.script.run.exportRealDocx !== 'function') {
      showToast('無法匯出 Word，請直接使用「列印評分單 (A4)」。', true);
      return;
    }
    const rows = [['原班', '座號', '學生', '抽離', '國文', '數學', '英文', '其他', '其他科目']];
    const fmt = c => c.count ? `${c.count}${c.ratio === 100 ? '★' : ''}` : '';
    (computed.summary || []).forEach(r => {
      const { total, other } = summaryCounts(r);
      rows.push([
        r.class, r.seatNo, r.name, String(total),
        fmt(r.core.chinese), fmt(r.core.math), fmt(r.core.english), other ? String(other) : '',
        r.noncore.map(o => `${o.originalSubject}／${o.originalTeacher}(${shortCourseName(o.withdrawnSubject)})`).join('\n')
      ]);
    });
    const pagesData = [{
      heading: `${meta.schoolName} ${meta.semester} 異想教室成績評量比例總表`,
      rows,
      footerNote: `★＝日常評分由異想班老師評 100%，其餘各評 50%。${meta.version ? `版本：${meta.version}` : ''}`
    }];
    SUBJECT_SHEETS.forEach(sheet => {
      const list = (computed.summary || []).filter(r => r.core[sheet.key].count && r.core[sheet.key].spTea);
      if (!list.length) return;
      pagesData.push({
        heading: `學生抽課節數和日常評分比例(${sheet.label})`,
        rows: [['原班', '座號', '學生', `${sheet.label}抽離`, '日常評分比例', `原班${sheet.short}師`, `特教${sheet.short}師`],
          ...list.map(r => { const c = r.core[sheet.key]; return [r.class, r.seatNo, r.name, String(c.count), `${c.ratio}%`, c.origTea || '', c.spTea]; })],
        footerNote: SUBJECT_SHEET_NOTE
      });
    });
    google.script.run
      .withSuccessHandler(res => {
        const link = document.createElement('a');
        link.href = 'data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,' + res.base64;
        link.download = res.filename || (getExportFileName() + '.docx');
        document.body.appendChild(link);
        link.click();
        link.remove();
        showToast('已透過 GAS 下載 Word 檔。');
      })
      .withFailureHandler(err => showToast('Word 產生失敗：' + ((err && err.message) || err), true))
      .exportRealDocx(getExportFileName(), pagesData);
  }

  /* ==================== 資料讀取與事件綁定 ==================== */

  function applyLoadedData(data) {
    if (data && data.a0Rows) parseA0SheetRows(data.a0Rows);
    if (data && data.updatedAt && !meta.version) meta.version = data.updatedAt;
    rawStudents = (data && (data.students || data.a1Students)) || [];
    rawGroups = (data && (data.groups || data.a3Groups)) || [];
    if (data && (data.a4 || data.a4Base)) {
      a4State = normalizeA4Data(data.a4 || data.a4Base);
    }
    recomputeAll();
    refreshControls();
    renderPreview();
    setSyncBadge('success', '已同步');
    showToast(`已即時運算：國文 ${computed.chinese.length}、英文 ${computed.english.length}、數學 ${computed.math.length}、非學科 ${computed.noncore.length} 筆`);
  }

  function loadData() {
    setSyncBadge('connecting', '正在讀取雲端試算表……');
    if (!window.google || !google.script || !google.script.run) {
      a4State = { status: 'error', errorMsg: '非 GAS 連線環境，請由 Apps Script 部署網址開啟', classes: {}, students: [] };
      setSyncBadge('error', '非 GAS 連線環境');
      refreshControls();
      renderPreview();
      return;
    }

    const runner = google.script.run
      .withSuccessHandler(res => {
        if (res && res.sheets) {
          applyLoadedData(adaptAllSheetsPayload(res));
        } else {
          applyLoadedData(res || {});
        }
      })
      .withFailureHandler(err => {
        const msg = (err && err.message) || String(err);
        a4State = { status: 'error', errorMsg: msg, classes: {}, students: [] };
        setSyncBadge('error', '讀取失敗');
        refreshControls();
        renderPreview();
        showToast('讀取失敗：' + msg, true);
      });

    if (typeof runner.getAllSheetsData === 'function') {
      runner.getAllSheetsData();
    } else if (typeof runner.getScoresData === 'function') {
      runner.getScoresData();
    } else if (typeof runner.getInitialData === 'function') {
      runner.getInitialData();
    } else {
      setSyncBadge('error', 'Code.gs 尚未部署 getAllSheetsData()');
    }
  }

  function bindEvents() {
    document.getElementById('examSelect').addEventListener('change', e => {
      examValue = e.target.value;
      renderPreview();
    });
    document.getElementById('origTeacherSelect').addEventListener('change', e => {
      selectedOriginalTeacher = e.target.value;
      renderPreview();
      renderStudentFilters();
    });
    document.getElementById('resourceTeacherSelect').addEventListener('change', e => {
      selectedResourceTeacher = e.target.value;
      refreshControls();
      renderPreview();
    });
    document.getElementById('viewModeSelect').addEventListener('change', e => {
      viewMode = e.target.value;
      renderPreview();
    });
    document.getElementById('studentSearchInput').addEventListener('input', e => {
      studentSearch = e.target.value;
      renderStudentFilters();
    });
    document.getElementById('restoreStudentsBtn').addEventListener('click', () => {
      if (currentTab === 'summary') return;
      const excluded = excludedByTab[currentTab];
      getTeacherGroups()
        .filter(g => selectedOriginalTeacher === 'all' || g.teacher === selectedOriginalTeacher)
        .flatMap(g => g.students)
        .forEach(s => excluded.delete(s.id));
      saveExcludedSet(currentTab);
      renderPreview();
      renderStudentFilters();
    });
    document.getElementById('summaryGradeSelect').addEventListener('change', e => {
      summaryGradeFilter = e.target.value;
      renderPreview();
    });
    document.getElementById('summarySearchInput').addEventListener('input', e => {
      summarySearch = e.target.value;
      renderPreview();
    });
    const menu = document.getElementById('printMenu');
    menu.querySelectorAll('[data-print]').forEach(btn => btn.addEventListener('click', () => {
      menu.open = false;
      printBatch(btn.dataset.print);
    }));
    document.getElementById('downloadWordBtn').addEventListener('click', () => { menu.open = false; doDownloadWord(); });
    document.getElementById('reloadBtn').addEventListener('click', loadData);
  }

  window.ScoresApp = { loadData, doPrint, doDownloadWord };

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
