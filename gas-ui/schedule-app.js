(function () {
  const DAYS = ['', '週一', '週二', '週三', '週四', '週五'];
  const WEEKDAYS_FULL = ['星期一', '星期二', '星期三', '星期四', '星期五'];
  const DEFAULT_START_DATE = '2026-08-31';

  const PERIODS = [
    { id: 1, label: '第1節', cnLabel: '第一節', start: '08:20', end: '09:05', time: '08:20-09:05' },
    { id: 2, label: '第2節', cnLabel: '第二節', start: '09:15', end: '10:00', time: '09:15-10:00' },
    { id: 3, label: '第3節', cnLabel: '第三節', start: '10:10', end: '10:55', time: '10:10-10:55' },
    { id: 4, label: '第4節', cnLabel: '第四節', start: '11:05', end: '11:50', time: '11:05-11:50' },
    { id: 5, label: '第5節', cnLabel: '第五節', start: '13:15', end: '14:00', time: '13:15-14:00' },
    { id: 6, label: '第6節', cnLabel: '第六節', start: '14:10', end: '14:55', time: '14:10-14:55' },
    { id: 7, label: '第7節', cnLabel: '第七節', start: '15:05', end: '15:50', time: '15:05-15:50' }
  ];
  const PERIODS_8 = [
    ...PERIODS,
    { id: 8, label: '第8節', cnLabel: '第八節', start: '16:00', end: '16:45', time: '16:00-16:45' }
  ];

  const PRESET_ROOMS = ['異想C', '異想M', '異想E', '異想L', '合作社', '直播室'];
  const ITINERANT_KEY = '巡迴輔導';
  const SUPPORT_KEY = '支持性服務';

  const COLORS = [
    { card: 'bg-emerald-50 border-emerald-300 text-emerald-950', dot: 'bg-emerald-500', printBg: '#ecfdf5', printBorder: '#6ee7b7', printDot: '#10b981' },
    { card: 'bg-sky-50 border-sky-300 text-sky-950', dot: 'bg-sky-500', printBg: '#f0f9ff', printBorder: '#7dd3fc', printDot: '#0ea5e9' },
    { card: 'bg-rose-50 border-rose-300 text-rose-950', dot: 'bg-rose-500', printBg: '#fff1f2', printBorder: '#fda4af', printDot: '#f43f5e' },
    { card: 'bg-amber-50 border-amber-300 text-amber-950', dot: 'bg-amber-500', printBg: '#fffbeb', printBorder: '#fcd34d', printDot: '#f59e0b' },
    { card: 'bg-purple-50 border-purple-300 text-purple-950', dot: 'bg-purple-500', printBg: '#faf5ff', printBorder: '#d8b4fe', printDot: '#a855f7' },
    { card: 'bg-teal-50 border-teal-300 text-teal-950', dot: 'bg-teal-500', printBg: '#f0fdfa', printBorder: '#5eead4', printDot: '#14b8a6' },
    { card: 'bg-indigo-50 border-indigo-300 text-indigo-950', dot: 'bg-indigo-500', printBg: '#eef2ff', printBorder: '#a5b4fc', printDot: '#6366f1' }
  ];

  const CHECK_PALETTE = ['#be123c', '#15803d', '#1d4ed8', '#a21caf', '#b45309', '#0369a1', '#be185d', '#4d7c0f', '#4338ca', '#0f766e'];

  let groups = [];
  let viewMode = 'all'; // all | teacher | class | student（教室版已移至列印選單）
  let filterValue = '';
  let highlightTarget = '';
  let showOrigSubjectHint = false;
  let selectedBlock = null; // { groupIdx, code }
  let isDirty = false;
  let undoStack = [];
  let toastTimer = null;
  let versionCode = '';
  let sidebarOpen = window.innerWidth >= 768;
  let sidebarSection = 'all';
  let sidebarEl = null;
  let activeSheetModalType = 'check'; // 'check' | 'diary'
  let localSnapshots = []; // 當次操作存檔的時間方案快照（方便快速切換比對）

  // A4 原班課表底圖（唯讀，支援「一班一列」或「一生一列」格式）
  let a4State = {
    status: 'idle',
    errorMsg: '',
    version: '',
    specialTeamText: '',
    contactInfoText: '',
    groupsDict: {},
    classes: {}, // { '102': { class: '102', tutor: '...', orig: { '11': '...', ... } } }
    students: []
  };

  // A0設定（統一讀取學期代碼、當前版本、報表頁尾備註與 E:G 時間版本快照）
  let a0State = {
    loaded: false,
    schoolName: '臺南市立新市國民中學',
    termCode: '115-1',
    semesterText: '115學年度第一學期',
    currentVersion: '',
    notes: [],    // [{ key, content, applyTo }]
    versions: []  // [{ savedAt, name, snapshotRaw }]
  };

  function termCodeToSemester(code) {
    const s = String(code || '').trim();
    if (!s) return '115學年度第一學期';
    const m = s.match(/^(\d+)\s*[-－–]\s*([12])$/);
    if (m) return `${m[1]}學年度第${m[2] === '1' ? '一' : '二'}學期`;
    if (s.includes('學年度')) return s;
    return s;
  }

  function inferTermCodeFromSemester(sem) {
    const s = String(sem || '').trim();
    const m = s.match(/(\d+)\s*學年度.*第\s*([一二12])\s*學期/);
    if (m) return `${m[1]}-${(m[2] === '二' || m[2] === '2') ? '2' : '1'}`;
    return '';
  }

  function parseA0SheetRows(rawRows) {
    const rows = Array.isArray(rawRows)
      ? rawRows
      : (rawRows && (rawRows.rows || rawRows.values || rawRows.data)) || [];
    if (!Array.isArray(rows) || !rows.length) return;

    let schoolName = a0State.schoolName || '臺南市立新市國民中學';
    let termCode = a0State.termCode || '115-1';
    let semesterText = a0State.semesterText || '115學年度第一學期';
    let currentVersion = '';
    const notes = [];
    const versions = [];

    rows.forEach(row => {
      if (!Array.isArray(row)) return;
      const colA = String(row[0] ?? '').trim();
      const colB = String(row[1] ?? '').trim();
      const colC = String(row[2] ?? '').trim();

      const isLeftHeader = (colA === '項目' || colA === '項目名稱' || colA === '設定項目') &&
        (colB === '內容' || colB === '設定內容' || colB === '值' || colC.includes('套用'));

      if (!isLeftHeader && (colA || colB)) {
        if (colA.includes('學期代碼') || colA === '學期') {
          if (colB) {
            const m = colB.match(/^(\d+)\s*[-－–]\s*([12])$/);
            if (m) {
              termCode = `${m[1]}-${m[2]}`;
              semesterText = termCodeToSemester(termCode);
            } else {
              semesterText = termCodeToSemester(colB);
              const inferred = inferTermCodeFromSemester(colB);
              if (inferred) termCode = inferred;
            }
          }
        } else if (colA.includes('排課版本') || colA.includes('當前版本') || colA === '版本代號' || colA === '版本') {
          if (colB) currentVersion = colB;
        } else if (colA.includes('分組版本')) {
          // 分組版本供分組表使用，不列入課表頁尾備註
        } else if (colA.includes('學校名稱') || colA === '學校') {
          if (colB) schoolName = colB;
        } else if (colB && colC) {
          notes.push({ key: colA, content: colB, applyTo: colC });
        }
      }

      // 右半邊 E:G（index 4, 5, 6）：存檔時間、版本名稱、時間代碼快照
      const colE = String(row[4] ?? '').trim();
      const colF = String(row[5] ?? '').trim();
      const colG = row[6];
      const isRightHeader = (colE.includes('存檔時間') || colE === '時間') &&
        (colF.includes('版本名稱') || colF.includes('版本'));

      if (!isRightHeader && (colE || colF) && colG !== undefined && String(colG).trim() !== '') {
        versions.push({
          savedAt: colE,
          name: colF || colE || '未命名版本',
          snapshotRaw: colG
        });
      }
    });

    a0State = {
      loaded: true,
      schoolName,
      termCode,
      semesterText,
      currentVersion,
      notes,
      versions: versions.reverse()
    };
  }

  function getA0NotesFor(keywords) {
    const kws = Array.isArray(keywords) ? keywords : [keywords];
    return (a0State.notes || [])
      .filter(n => n.content && n.applyTo && (n.applyTo.includes('全部') || kws.some(k => k && n.applyTo.includes(k))))
      .map(n => n.content);
  }

  function getEffectiveVersion() {
    return a0State.currentVersion || a4State.version || versionCode || formatVersionNow('');
  }

  function getSchoolName() {
    return a0State.schoolName || '臺南市立新市國民中學';
  }

  function getSemesterText() {
    return a0State.semesterText || termCodeToSemester(a0State.termCode) || '115學年度第一學期';
  }

  function getTermCode() {
    return a0State.termCode || '115-1';
  }

  let detectedSheets = {
    a0: 'A0設定',
    a1: 'A1個資',
    a2: 'A2配課',
    a3: 'A3授課',
    a4: 'A4原班',
    a5: 'A5簡介'
  };
  let a0VersionKey = '排課版本';

  function findSheetName(allRes, codePrefix, keywords, fallback) {
    const names = (allRes && Array.isArray(allRes.sheetNames) && allRes.sheetNames.length)
      ? allRes.sheetNames
      : Object.keys((allRes && allRes.sheets) || {});
    const byPrefix = names.find(n => n.toUpperCase().startsWith(codePrefix));
    if (byPrefix) return byPrefix;
    const byKw = names.find(n => (keywords || []).some(k => n.includes(k)));
    return byKw || fallback;
  }

  function classAliases(cls) {
    const c = String(cls || '').trim().replace(/班$/, '');
    if (!c) return [];
    const out = [c];
    if (/^[789]\d{2}$/.test(c)) out.push(String(Number(c[0]) - 6) + c.slice(1));
    else if (/^[123]\d{2}$/.test(c)) out.push(String(Number(c[0]) + 6) + c.slice(1));
    return out;
  }

  function guessSubject(name) {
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

  /* 存檔防呆：只比對網頁會寫回的欄位，偵測讀取後試算表是否被別人改過 */
  let a3Signature = null;
  function a3SignatureOf(rows) {
    if (!Array.isArray(rows) || !rows.length) return null;
    const head = rows[0].map(h => String(h || '').trim());
    const idx = ['特教教師', '分組', '節數', '上課地點', '時間代碼', '學生'].map(k => head.indexOf(k));
    return JSON.stringify(rows.slice(1)
      .map(r => idx.map(i => (i < 0 ? '' : String(r[i] === undefined || r[i] === null ? '' : r[i]).trim())))
      .filter(v => v[0] || v[1]));
  }
  function refreshA3Signature() {
    a3Signature = null;
    google.script.run
      .withSuccessHandler(rows => { a3Signature = a3SignatureOf(rows); })
      .getSheetRows(detectedSheets.a3);
  }
  function writeA3IfUnchanged(headers, rowObjects, onOk, onErr) {
    google.script.run
      .withFailureHandler(onErr)
      .withSuccessHandler(rows => {
        if (!a3Signature || a3SignatureOf(rows) !== a3Signature) {
          onErr(new Error('試算表的分組資料在您讀取後已被更改。為避免蓋掉，這次沒有存檔；請按重新讀取後再修改。'));
          return;
        }
        google.script.run
          .withFailureHandler(onErr)
          .withSuccessHandler(res => { refreshA3Signature(); onOk(res); })
          .replaceSheetColumnsByHeader(detectedSheets.a3, headers, rowObjects);
      })
      .getSheetRows(detectedSheets.a3);
  }

  function buildUnifiedScheduleDataFromAllSheets(res) {
    const sheets = (res && res.sheets) || {};
    const raw = (res && res.raw) || {};

    detectedSheets = {
      a0: findSheetName(res, 'A0', ['設定'], 'A0設定'),
      a1: findSheetName(res, 'A1', ['個資', '基本資料'], 'A1個資'),
      a2: findSheetName(res, 'A2', ['配課', '需求'], 'A2配課'),
      a3: findSheetName(res, 'A3', ['授課', '分組'], 'A3授課'),
      a4: findSheetName(res, 'A4', ['原班', '班級課表'], 'A4原班'),
      a5: findSheetName(res, 'A5', ['簡介', '特殊生'], 'A5簡介')
    };

    // 1. 解析 A0設定（並偵測版本鍵名是「排課版本」還是「當前版本」）
    const a0Raw = raw[detectedSheets.a0] || [];
    if (a0Raw.length) {
      parseA0SheetRows(a0Raw);
      const foundKeyRow = a0Raw.find(r => Array.isArray(r) && (String(r[0] || '').includes('排課版本') || String(r[0] || '').includes('當前版本')));
      if (foundKeyRow) a0VersionKey = String(foundKeyRow[0]).trim();
    }

    // 2. 解析 A4原班（701/801/901 <-> 101/201/301 雙向相容）
    const classes = {};
    const a4Raw = raw[detectedSheets.a4] || [];
    if (a4Raw.length) {
      let headerIdx = a4Raw.findIndex(r => Array.isArray(r) && String(r[0] || '').trim() === '班級');
      if (headerIdx < 0) headerIdx = 2;
      for (let r = headerIdx + 1; r < a4Raw.length; r++) {
        const row = a4Raw[r] || [];
        const rawCls = String(row[0] || '').trim().replace(/班$/, '');
        if (!rawCls) continue;
        const orig = {};
        for (let d = 1; d <= 5; d++) {
          for (let p = 1; p <= 8; p++) {
            const col = 1 + (d - 1) * 8 + (p - 1);
            const cell = String(row[col] || '').trim();
            if (cell) orig[`${d}${p}`] = cell.split(/\r?\n/).map(s => s.trim()).filter(Boolean).join('\n');
          }
        }
        classAliases(rawCls).forEach(code => {
          classes[code] = { class: code, tutor: '', orig };
        });
      }
    }

    // 3. 合併 A1個資 + A2配課 + A4原班 + A5簡介 為統一學生清單
    const a2ByKey = {};
    (sheets[detectedSheets.a2] || []).forEach(r => {
      const cls = String(r['班級'] || '').trim().replace(/班$/, '');
      const name = String(r['學生'] || r['姓名'] || '').trim();
      if (name) a2ByKey[cls + name] = r;
    });
    const a5ByKey = {};
    (sheets[detectedSheets.a5] || []).forEach(r => {
      const cls = String(r['班級'] || '').trim().replace(/班$/, '');
      const name = String(r['學生'] || r['姓名'] || '').trim();
      if (name) a5ByKey[cls + name] = r;
    });

    const mergedStudents = [];
    (sheets[detectedSheets.a1] || []).forEach(r => {
      const cls = String(r['班級'] || '').trim().replace(/班$/, '');
      const name = String(r['姓名'] || r['學生'] || '').trim();
      if (!cls && !name) return;
      const label = String(r['班級姓名'] || (cls + name)).trim();
      const tutor = String(r['導師'] || '').trim();
      const counselor = String(r['輔導教師'] || '').trim();
      const seatNo = String(r['座號'] || '').trim();
      const hitCls = classAliases(cls).map(k => classes[k]).find(Boolean);
      if (tutor) {
        classAliases(cls).forEach(k => { if (classes[k] && !classes[k].tutor) classes[k].tutor = tutor; });
      }
      const a2 = a2ByKey[cls + name] || {};
      const a5 = a5ByKey[cls + name] || {};
      mergedStudents.push({
        class: cls,
        seatNo,
        name,
        label,
        tutor: tutor || (hitCls ? hitCls.tutor : ''),
        counselor,
        cat: String(r['身心障礙類別'] || a5['障礙類別'] || '').trim(),
        teamText: String(a2['專團'] || '').trim(),
        specialNote: String(a5['特殊狀況'] || '').trim(),
        orig: hitCls ? hitCls.orig : {}
      });
    });

    // 4. 解析 A3授課（前端判斷科目）
    const parsedGroups = [];
    (sheets[detectedSheets.a3] || []).forEach((r, idx) => {
      const name = String(r['分組'] || '').trim();
      const teacher = String(r['特教教師'] || '').trim();
      if (!name && !teacher) return;
      const rawP = String(r['節數'] || '').trim();
      const stuStr = String(r['學生'] || '').trim();
      const timeCode = String(r['時間代碼'] || '').trim();
      parsedGroups.push({
        id: 'G_' + (idx + 1),
        note: String(r['備註'] || '').trim(),
        teacher,
        name,
        subject: guessSubject(name),
        periods: rawP === '' ? '' : Number(rawP),
        room: String(r['上課地點'] || '').trim(),
        timeCode,
        timeText: String(r['時間'] || '').trim(),
        students: stuStr ? stuStr.split(/[、,，\n]+/).map(s => s.trim()).filter(Boolean) : [],
        _codes: parseCodes(timeCode)
      });
    });

    return {
      groups: parsedGroups,
      a4RawObj: { classes, students: mergedStudents },
      updatedAt: (res && res.updatedAt) || formatVersionNow('已同步')
    };
  }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function pushUndo() { undoStack.push(clone(groups)); if (undoStack.length > 20) undoStack.shift(); }

  function parseCodes(str) {
    if (!str) return [];
    return [...new Set(String(str).split(/[\s,，、]+/).map(c => c.trim()).filter(c => /^[1-5][1-7]$/.test(c)))];
  }

  function codesToText(codes) {
    return codes.map(c => `${DAYS[Number(c[0])]}(${c[1]})`).join('、');
  }

  function teacherPalette(name) {
    if (!name) return COLORS[0];
    let h = 0;
    for (let i = 0; i < name.length; i++) h = name.charCodeAt(i) + ((h << 5) - h);
    return COLORS[Math.abs(h) % COLORS.length];
  }

  function getCheckGroupColor(subject) {
    if (!subject) return '#000000';
    let h = 0;
    for (let i = 0; i < subject.length; i++) h = subject.charCodeAt(i) + ((h << 5) - h);
    return CHECK_PALETTE[Math.abs(h) % CHECK_PALETTE.length];
  }

  function fullTeacher(name) {
    const s = String(name || '').trim();
    return s || '未定';
  }

  function isItinerantGroup(g) {
    if (!g) return false;
    const combined = `${g.name || ''} ${g.subject || ''} ${g.note || ''} ${g.room || ''}`;
    return combined.includes('巡迴');
  }

  function isSupportGroup(g) {
    if (!g) return false;
    const t = String(g.teacher || '').trim();
    return t === SUPPORT_KEY || t.includes('支持') || (!t && g.subject === '訓練');
  }

  function getTeacherSheetKey(g) {
    if (isItinerantGroup(g)) return ITINERANT_KEY;
    if (isSupportGroup(g)) return SUPPORT_KEY;
    return String(g.teacher || '').trim();
  }

  // 固定輸出順序：常態特教教師（各自 1 份）＋ 支持性服務（1 份）＋ 巡迴輔導（合併 1 份）
  function getOrderedTeacherSheetKeys() {
    const regularSet = new Set();
    let hasSupport = false;
    let hasItinerant = false;

    groups.forEach(g => {
      if (isItinerantGroup(g)) {
        hasItinerant = true;
      } else if (isSupportGroup(g)) {
        hasSupport = true;
      } else {
        const t = String(g.teacher || '').trim();
        if (t) regularSet.add(t);
      }
    });

    const list = [...regularSet].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
    if (hasSupport) list.push(SUPPORT_KEY);
    if (hasItinerant) list.push(ITINERANT_KEY);
    return list;
  }

  function getHighlightOptions() {
    const ordered = getOrderedTeacherSheetKeys();
    const list = [...ordered];
    if (!list.includes(SUPPORT_KEY)) list.push(SUPPORT_KEY);
    if (!list.includes(ITINERANT_KEY)) list.push(ITINERANT_KEY);
    return list;
  }

  function isGroupHighlighted(g, target) {
    if (!target || !g) return false;
    if (target === ITINERANT_KEY) return isItinerantGroup(g);
    if (target === SUPPORT_KEY) return isSupportGroup(g);
    return String(g.teacher || '').trim() === target;
  }

  function shortRoom(room) {
    if (!room) return '';
    const r = String(room).trim();
    const roomCode = r.match(/^異想(?:教室)?\s*([A-ZＡ-Ｚ0-9])$/i);
    if (roomCode) return roomCode[1].normalize('NFKC').toUpperCase();
    const upper = r.toUpperCase();
    const letterMatch = upper.match(/[A-Z]/);
    if (letterMatch) return letterMatch[0];
    if (r.includes('合作社')) return '合';
    if (r.includes('校')) return '校';
    if (r.includes('直播')) return '直';
    if (r.includes('巡迴')) return '巡';
    if (r.includes('資源')) return '資';
    if (r.includes('輔導')) return '輔';
    if (r.includes('特教')) return '特';
    if (r.includes('原')) return '原';
    const stripped = r.replace(/^異想/, '').replace(/教室$/, '').trim();
    return stripped ? Array.from(stripped)[0] : Array.from(r)[0] || '';
  }

  function resolveGroupLocationChar(g) {
    if (!g) return '';
    if (g.room) return shortRoom(g.room);
    const dict = a4State.groupsDict || {};
    const entries = dict[String(g.name || '').trim()] || [];
    if (entries.length && entries[0].location) return shortRoom(entries[0].location);
    return '';
  }

  function getAllRoomOptions() {
    const set = new Set(PRESET_ROOMS);
    groups.forEach(g => {
      const r = String(g.room || '').trim();
      if (r) set.add(r);
    });
    Object.values(a4State.groupsDict || {}).flat().forEach(entry => {
      const r = String((entry && entry.location) || '').trim();
      if (r) set.add(r);
    });
    return [...set];
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ---- 21 週日期計算工具（比照 table-check / table-diary） ----
  function parseUtcDate(value) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || DEFAULT_START_DATE);
    if (!m) return new Date(Date.UTC(2026, 7, 31));
    return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  }

  function addUtcDays(date, days) {
    const r = new Date(date.getTime());
    r.setUTCDate(r.getUTCDate() + days);
    return r;
  }

  function getMondayOfWeek(date) {
    const day = date.getUTCDay();
    const dist = day === 0 ? -6 : 1 - day;
    return addUtcDays(date, dist);
  }

  function generate21Weeks(startValue) {
    const firstMonday = getMondayOfWeek(parseUtcDate(startValue));
    return Array.from({ length: 21 }, (_, weekIndex) => ({
      number: weekIndex + 1,
      dates: Array.from({ length: 5 }, (_, dayIndex) => addUtcDays(firstMonday, weekIndex * 7 + dayIndex))
    }));
  }

  function formatMonthDay(date) {
    return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
  }

  // ---- A4 原班課表解析與比對工具（相容「一班一列」與「一生一列」格式） ----
  function normalizeClassCode(cls) {
    return String(cls || '').trim().replace(/班$/, '');
  }

  function formatClassLabel(cls) {
    const c = normalizeClassCode(cls);
    return c ? `${c}班` : '';
  }

  function parseStudentLabelFallback(label) {
    const clean = String(label || '').replace(/\s+/g, '').trim();
    const m = clean.match(/^(\d{3})(.+)$/);
    if (m) return { cls: m[1], name: m[2], label: `${m[1]}${m[2]}` };
    return { cls: '', name: clean, label: clean };
  }

  function extractOrigSlots(item) {
    const orig = {};
    if (!item || typeof item !== 'object') return orig;
    if (item.orig && typeof item.orig === 'object') {
      Object.entries(item.orig).forEach(([k, v]) => {
        const code = String(k).replace(/^原/, '').trim();
        if (/^[1-5][1-8]$/.test(code) && String(v || '').trim()) {
          orig[code] = String(v).trim();
        }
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
    const emptyState = {
      status: 'empty',
      errorMsg: '',
      version: '',
      specialTeamText: '',
      contactInfoText: '',
      groupsDict: {},
      classes: {},
      students: []
    };
    if (!raw) return emptyState;

    const classes = {};
    const students = [];

    // 1. 支援 raw.classes 物件或陣列（一班一列）
    if (!Array.isArray(raw) && raw.classes) {
      if (Array.isArray(raw.classes)) {
        raw.classes.forEach(item => {
          const cls = normalizeClassCode(item.class || item.className || item['班級'] || '');
          if (!cls) return;
          classes[cls] = {
            class: cls,
            tutor: String(item.tutor || item.homeroomTeacher || item['導師'] || '').trim(),
            orig: extractOrigSlots(item)
          };
        });
      } else if (typeof raw.classes === 'object') {
        Object.entries(raw.classes).forEach(([k, item]) => {
          const cls = normalizeClassCode((item && (item.class || item.className || item['班級'])) || k);
          if (!cls) return;
          const orig = (item && item.orig) ? extractOrigSlots(item) : extractOrigSlots(item);
          classes[cls] = {
            class: cls,
            tutor: String((item && (item.tutor || item.homeroomTeacher || item['導師'])) || '').trim(),
            orig
          };
        });
      }
    }

    // 2. 支援陣列列資料（可能是「一班一列」或「一生一列」）
    const rawList = Array.isArray(raw) ? raw : (raw.students || raw.rows || raw.data || []);
    (rawList || []).forEach(item => {
      if (!item || typeof item !== 'object') return;
      const cls = normalizeClassCode(item.class || item.className || item['班級'] || (item._resolved_info && item._resolved_info.class) || '');
      const name = String(item.name || item.studentName || item['姓名'] || (item._resolved_info && item._resolved_info.name) || '').trim();
      const tutor = String(item.tutor || item.homeroomTeacher || item['導師'] || (item._resolved_info && item._resolved_info.tutor) || '').trim();
      const counselor = String(item.counselor || item.caseTeacher || item['輔導教師'] || item['個管'] || (item._resolved_info && item._resolved_info.counselor) || '').trim();
      const orig = extractOrigSlots(item);

      if (cls && (Object.keys(orig).length > 0 || tutor)) {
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
        const label = String(item.label || `${cls}${name}`).replace(/\s+/g, '').trim();
        students.push({ class: cls, name, label, tutor, counselor, orig });
      }
    });

    // 若學生沒有獨立 orig/tutor，從對應班級補上
    students.forEach(s => {
      const cObj = s.class ? classes[s.class] : null;
      if (cObj) {
        if (!s.tutor && cObj.tutor) s.tutor = cObj.tutor;
        if (!Object.keys(s.orig || {}).length && Object.keys(cObj.orig || {}).length) {
          s.orig = { ...cObj.orig };
        }
      }
    });

    const version = String((!Array.isArray(raw) && (raw.version || raw.versionString || raw.versionCode || raw['版本代號'])) || '').trim();
    const specialTeamText = String((!Array.isArray(raw) && (raw.specialTeamText || raw.specialTeam || raw['專團'])) || '').trim();
    const contactInfoText = String((!Array.isArray(raw) && (raw.contactInfoText || raw.contactInfo || raw['聯絡資訊'])) || '').trim();
    const groupsDict = (!Array.isArray(raw) && (raw.groupsDict || raw.specialEdGroupsDict)) || {};
    const hasData = students.length > 0 || Object.keys(classes).length > 0;

    return {
      status: hasData ? 'loaded' : 'empty',
      errorMsg: '',
      version,
      specialTeamText,
      contactInfoText,
      groupsDict,
      classes,
      students
    };
  }

  function parseCourseDetail(courseStr) {
    if (!courseStr) return { subject: '', teacher: '' };
    const s = String(courseStr).trim();
    if (s.includes('\n')) {
      const parts = s.split(/\r?\n/);
      return { subject: (parts[0] || '').trim(), teacher: (parts[1] || '').trim() };
    }
    const match = s.match(/^([^(（]+)[(（]([^)）]+)[)）]$/);
    if (match) {
      return { subject: match[1].trim(), teacher: match[2].trim() };
    }
    const spaceParts = s.split(/\s+/);
    if (spaceParts.length > 1) {
      return { subject: spaceParts[0].trim(), teacher: spaceParts.slice(1).join(' ').trim() };
    }
    return { subject: s, teacher: '' };
  }

  function findA4StudentByLabel(label) {
    if (!label || !a4State.students.length) return null;
    const clean = String(label).replace(/\s+/g, '').trim();
    let hit = a4State.students.find(s => s.label === clean || `${s.class}${s.name}` === clean);
    if (hit) return hit;
    const parsed = parseStudentLabelFallback(clean);
    if (parsed.cls && parsed.name) {
      hit = a4State.students.find(s => s.class === parsed.cls && s.name === parsed.name);
      if (hit) return hit;
    }
    const byName = a4State.students.filter(s => s.name === (parsed.name || clean));
    return byName.length === 1 ? byName[0] : null;
  }

  function getA4ClassOrig(cls) {
    const c = normalizeClassCode(cls);
    if (!c) return null;
    return a4State.classes[c] || null;
  }

  function getAllStudentsCatalog() {
    const map = new Map();
    a4State.students.forEach(s => {
      const key = s.label || `${s.class}${s.name}`;
      const cObj = getA4ClassOrig(s.class);
      map.set(key, {
        ...s,
        tutor: s.tutor || (cObj && cObj.tutor) || '',
        orig: Object.keys(s.orig || {}).length ? s.orig : ((cObj && cObj.orig) || {})
      });
    });
    groups.forEach(g => {
      (g.students || []).forEach(lbl => {
        const clean = String(lbl || '').replace(/\s+/g, '').trim();
        if (!clean) return;
        if (findA4StudentByLabel(clean) || map.has(clean)) return;
        const p = parseStudentLabelFallback(clean);
        const cObj = getA4ClassOrig(p.cls);
        map.set(p.label, {
          class: p.cls,
          name: p.name,
          label: p.label,
          tutor: (cObj && cObj.tutor) || '',
          counselor: '',
          orig: (cObj && cObj.orig) ? { ...cObj.orig } : {}
        });
      });
    });
    return [...map.values()].sort((a, b) =>
      String(a.class || '').localeCompare(String(b.class || ''), 'zh-Hant', { numeric: true }) ||
      String(a.name || '').localeCompare(String(b.name || ''), 'zh-Hant')
    );
  }

  function getAllClassesCatalog() {
    const clsSet = new Set();
    getAllStudentsCatalog().forEach(s => {
      if (s.class) clsSet.add(normalizeClassCode(s.class));
    });
    return [...clsSet].sort((a, b) => a.localeCompare(b, 'zh-Hant', { numeric: true }));
  }

  function doesGroupIncludeStudent(g, studentObj) {
    if (!g || !studentObj) return false;
    const targetLabel = String(studentObj.label || `${studentObj.class}${studentObj.name}`).replace(/\s+/g, '');
    const targetName = String(studentObj.name || '').trim();
    return (g.students || []).some(lbl => {
      const c = String(lbl || '').replace(/\s+/g, '').trim();
      if (!c) return false;
      if (c === targetLabel) return true;
      const p = parseStudentLabelFallback(c);
      if (p.cls && studentObj.class) return p.cls === studentObj.class && p.name === targetName;
      return !p.cls && targetName && p.name === targetName;
    });
  }

  function getStudentOrigSubjectFull(label, code) {
    if (!code) return '';
    const stu = findA4StudentByLabel(label);
    let rawCourse = (stu && stu.orig && stu.orig[code]) ? stu.orig[code] : '';
    if (!rawCourse) {
      const parsedStu = parseStudentLabelFallback(label);
      const cObj = getA4ClassOrig(parsedStu.cls);
      if (cObj && cObj.orig && cObj.orig[code]) rawCourse = cObj.orig[code];
    }
    if (!rawCourse) return '';
    const parsed = parseCourseDetail(rawCourse);
    return parsed.subject || '';
  }

  function formatStudentWithOptionalOrig(label, code) {
    if (!showOrigSubjectHint || !code) return label;
    const subj = getStudentOrigSubjectFull(label, code);
    return subj ? `${label} (${subj})` : label;
  }

  // ---- table-class / table-student 專用配色與簡稱規則 ----
  function getClassDotColor(subject) {
    const s = String(subject || '');
    if (s.includes('國文') || s.includes('國')) return '#dc2626';
    if (s.includes('英語') || s.includes('英文') || s.includes('英')) return '#1e40af';
    if (s.includes('數學') || s.includes('數')) return '#15803d';
    if (s.includes('生活') || s.includes('訓練') || s.includes('社交') || s.includes('自閉') || s.includes('溝通') || s.includes('生管') || s.includes('社巧')) {
      return '#6d28d9';
    }
    return '#b45309';
  }

  function getStudentStampStyle(subject) {
    const s = String(subject || '');
    if (s.includes('國文') || s.includes('國')) return 'border-color:#dc2626;color:#dc2626;background-color:#fff5f5;';
    if (s.includes('英語') || s.includes('英文') || s.includes('英')) return 'border-color:#1e40af;color:#1e40af;background-color:#eff6ff;';
    if (s.includes('數學') || s.includes('數')) return 'border-color:#15803d;color:#15803d;background-color:#f0fdf4;';
    if (s.includes('生活') || s.includes('訓練') || s.includes('社交') || s.includes('自閉') || s.includes('溝通')) {
      return 'border-color:#6d28d9;color:#6d28d9;background-color:#f5f3ff;';
    }
    return 'border-color:#b45309;color:#b45309;background-color:#fffbeb;';
  }

  function getShortStudentName(name) {
    return Array.from(String(name || '').trim()).slice(-2).join('');
  }

  function getClassDisplaySpecialName(subject) {
    const full = String(subject || '').trim();
    if (/^國文/.test(full)) return '國文';
    if (/^英語|^英文/.test(full)) return '英語';
    if (/^數學/.test(full)) return '數學';
    if (/^生活管理/.test(full)) return '生管';
    if (/^生活訓練/.test(full)) return '生訓';
    if (/^社交/.test(full)) return '社交';
    if (/^自閉巡迴/.test(full)) return '自閉';
    if (/^情障巡迴/.test(full)) return '情障';
    if (/^聽語巡迴/.test(full)) return '聽語';
    return Array.from(full).slice(0, 2).join('');
  }

  function getStudentStampCourseName(subject) {
    const full = String(subject || '').trim();
    let display = full;
    if (/^生活管理/.test(full)) display = '生活管理';
    else if (/^生活訓練/.test(full)) display = '生活訓練';
    else if (/^自閉巡迴/.test(full)) display = '自閉巡迴';
    else if (/^情障巡迴/.test(full)) display = '情障巡迴';
    else if (/^聽語巡迴/.test(full)) display = '聽語巡迴';
    return Array.from(display).slice(0, 4).join('');
  }

  function buildThreeLineTimeHtml(timeStr, fontSizeCss, lineHeightCss, extraClass) {
    const parts = String(timeStr || '').split('-');
    const start = escapeHtml(parts[0] || '');
    const end = escapeHtml(parts[1] || '');
    if (extraClass) {
      return `
        <div class="${extraClass}">
          <div>${start}</div>
          <div class="leading-none">～</div>
          <div>${end}</div>
        </div>
      `;
    }
    return `
      <div style="text-align:center;font-weight:normal;font-size:${fontSizeCss};line-height:${lineHeightCss};color:#1e293b;">
        <div style="white-space:nowrap;">${start}</div>
        <div style="line-height:0.85;white-space:nowrap;">～</div>
        <div style="white-space:nowrap;">${end}</div>
      </div>
    `;
  }

  function getShortOrigSubjectTag(subj) {
    const s = String(subj || '').trim();
    if (!s) return '';
    if (s.startsWith('選') && s.length >= 2) return s.slice(0, 2);
    if (s.includes('國文') || s.includes('國語')) return '國';
    if (s.includes('英語') || s.includes('英文')) return '英';
    if (s.includes('數學')) return '數';
    if (s.includes('自然') || s.includes('理化') || s.includes('生物') || s.includes('地科')) return '自';
    if (s.includes('歷史')) return '歷';
    if (s.includes('地理')) return '地';
    if (s.includes('公民')) return '公';
    if (s.includes('體育')) return '體';
    if (s.includes('輔導')) return '輔';
    if (s.includes('綜合')) return '綜';
    if (s.includes('音樂')) return '音';
    if (s.includes('視藝') || s.includes('美術')) return '美';
    if (s.includes('表藝')) return '表';
    if (s.includes('童軍')) return '童';
    if (s.includes('家政')) return '家';
    if (s.includes('資科') || s.includes('資訊')) return '資';
    if (s.includes('生科') || s.includes('生活科技')) return '生';
    if (s.includes('健康')) return '健';
    if (s.includes('本土') || s.includes('閩') || s.includes('客')) return '本';
    if (s.includes('社團')) return '社';
    return s.slice(0, 1);
  }

  function buildStudentRowsScreenHtml(studentList, code) {
    const list = (studentList || []).filter(Boolean);
    if (!list.length) return '';
    // 維持左右兩排；開啟「顯示原班科目」時，於姓名旁附註精簡原班科目小字（滑鼠移上可看完整課名）
    if (showOrigSubjectHint && code) {
      return `<div class="w-[96%] mx-auto grid grid-cols-2 gap-x-1 gap-y-0.5 text-center text-[11px] leading-tight opacity-95">` +
        list.map(st => {
          const fullSubj = getStudentOrigSubjectFull(st, code);
          const shortTag = getShortOrigSubjectTag(fullSubj);
          const badge = shortTag
            ? `<span class="ml-0.5 px-0.5 rounded bg-indigo-100/90 text-indigo-800 text-[9px] font-bold leading-none shrink-0" title="原班：${escapeHtml(fullSubj)}">${escapeHtml(shortTag)}</span>`
            : '';
          return `<span class="inline-flex items-center justify-center min-w-0 whitespace-nowrap" title="${escapeHtml(fullSubj ? `${st}（原班：${fullSubj}）` : st)}"><span class="truncate">${escapeHtml(st)}</span>${badge}</span>`;
        }).join('') +
        `</div>`;
    }
    return `<div class="w-[92%] mx-auto grid grid-cols-2 gap-x-1 gap-y-0 text-center text-[11px] leading-tight opacity-95">` +
      list.map(st => `<span class="truncate whitespace-nowrap">${escapeHtml(st)}</span>`).join('') +
      `</div>`;
  }

  function buildStudentVerticalScreenHtml(studentList, code) {
    const list = (studentList || []).filter(Boolean);
    if (!list.length) return '';
    return list
      .map(st => {
        const display = formatStudentWithOptionalOrig(st, code);
        return `<div class="whitespace-nowrap truncate text-[13px] leading-snug text-center text-slate-900">${escapeHtml(display)}</div>`;
      })
      .join('');
  }

  function formatTodayDateStr() {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
  }

  function formatVersionNow(note) {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
    return note ? `${stamp} (${note})` : stamp;
  }

  function setStatus(text, type) {
    const el = document.getElementById('statusBadge');
    if (!el) return;
    el.textContent = text;
    el.className = 'text-xs font-semibold px-2 py-0.5 rounded border shrink-0 ' +
      (type === 'dirty' ? 'bg-rose-50 text-rose-700 border-rose-200' :
       type === 'loading' ? 'bg-amber-50 text-amber-700 border-amber-200' :
       'bg-emerald-50 text-emerald-700 border-emerald-200');
  }

  function markDirty() { isDirty = true; setStatus('有未儲存變更', 'dirty'); }

  function showToast(type, title, msg) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    document.getElementById('toastTitle').textContent = title;
    document.getElementById('toastMsg').textContent = msg;
    document.getElementById('toastBox').className = 'rounded-xl shadow-lg border px-4 py-3 text-sm flex items-start gap-2.5 ' +
      (type === 'danger' ? 'bg-rose-50 border-rose-300 text-rose-900' :
       type === 'info' ? 'bg-amber-50 border-amber-300 text-amber-900' :
       'bg-emerald-50 border-emerald-200 text-emerald-900');
    document.getElementById('toastIcon').textContent = type === 'danger' ? '🚨' : (type === 'info' ? 'ℹ️' : '✅');
    toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.add('hidden'), type === 'danger' ? 5000 : 2500);
  }

  function findConflicts(list) {
    const byCode = {};
    list.forEach((g, idx) => {
      g._codes.forEach(code => {
        if (!byCode[code]) byCode[code] = [];
        byCode[code].push({ idx, g });
      });
    });
    const issues = [];
    const conflictIdxSet = new Set();

    Object.keys(byCode).sort().forEach(code => {
      const items = byCode[code];
      const tMap = {}, rMap = {}, sMap = {};
      items.forEach(item => {
        const { g } = item;
        if (g.teacher && g.teacher !== SUPPORT_KEY) { (tMap[g.teacher] = tMap[g.teacher] || []).push(item); }
        if (g.room) { (rMap[g.room] = rMap[g.room] || []).push(item); }
        (g.students || []).forEach(st => { (sMap[st] = sMap[st] || []).push(item); });
      });
      Object.entries(tMap).forEach(([t, arr]) => {
        if (arr.length > 1) {
          arr.forEach(a => conflictIdxSet.add(a.idx + '_' + code));
          issues.push({ code, type: '教師', msg: `${DAYS[Number(code[0])]}第${code[1]}節：${t}（${arr.map(x => x.g.name).join('、')}）` });
        }
      });
      Object.entries(rMap).forEach(([r, arr]) => {
        if (arr.length > 1) {
          arr.forEach(a => conflictIdxSet.add(a.idx + '_' + code));
          issues.push({ code, type: '教室', msg: `${DAYS[Number(code[0])]}第${code[1]}節：${r}（${arr.map(x => x.g.name).join('、')}）` });
        }
      });
      Object.entries(sMap).forEach(([st, arr]) => {
        if (arr.length > 1) {
          arr.forEach(a => conflictIdxSet.add(a.idx + '_' + code));
          issues.push({ code, type: '學生', msg: `${DAYS[Number(code[0])]}第${code[1]}節：${st}（${arr.map(x => x.g.name).join('、')}）` });
        }
      });
    });

    return { issues, conflictIdxSet };
  }

  function closeRoomPopover() {
    const pop = document.getElementById('schRoomPopover');
    if (pop) pop.classList.add('hidden');
  }

  function injectEnhancedUI() {
    // 1. 動態注入 A4 純淨列印樣式（含總課表、教師/教室版、班級通知單、學生個人、點名表、教室日誌）
    if (!document.getElementById('schAppExtraStyle')) {
      const style = document.createElement('style');
      style.id = 'schAppExtraStyle';
      style.textContent = `
        #schPrintRoot { display: none; }
        .sch-hl-screen {
          background-color: #fef9c3 !important;
          border-color: #eab308 !important;
          color: #1e293b !important;
        }
        .sch-hl-print {
          background-color: #fff7ae !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }

        /* 班級通知單與學生個人課表：復刻 table-class.html / table-student.html */
        .sch-official-doc {
          font-family: "DFKai-SB", "標楷體", "BiauKai", "Noto Serif TC", serif !important;
          color: #000;
          line-height: 1.35;
          background: #fff;
          position: relative;
          box-sizing: border-box;
          display: flex;
          flex-direction: column;
          justify-content: flex-start;
        }
        .sch-preview-paper {
          width: 210mm;
          min-height: 296mm;
          padding: 10mm 13mm;
          margin: 10px auto;
          box-shadow: 0 6px 20px rgba(15, 23, 42, 0.14);
          border: 1px solid #cbd5e1;
        }
        .sch-doc-title {
          text-align: center;
          font-size: 26px;
          font-weight: bold;
          line-height: 1.1;
          letter-spacing: 2.5px;
          margin-bottom: 2px;
          padding: 0 54px;
        }
        .sch-doc-subtitle {
          text-align: center;
          font-size: 18px;
          line-height: 1.15;
          margin-bottom: 4px;
          font-weight: bold;
          letter-spacing: 1px;
        }
        .sch-doc-receipt-stamp {
          position: absolute;
          top: 10mm;
          right: 13mm;
          border: 1.5px dashed #475569;
          padding: 5px 8px;
          font-size: 13px;
          font-weight: bold;
          line-height: 1.3;
          text-align: left;
          border-radius: 4px;
          background-color: #f8fafc !important;
          color: #1e293b;
        }
        .sch-student-info-line {
          width: 100%;
          margin-bottom: 5px;
          font-size: 16.5px;
          font-weight: bold;
          display: flex;
          box-sizing: border-box;
        }
        .sch-info-class-students {
          width: 66.6%;
          text-align: left;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .sch-info-tutor {
          width: 33.4%;
          text-align: left;
          padding-left: 2px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .sch-official-table {
          width: 100%;
          border-collapse: collapse;
          table-layout: fixed;
        }
        .sch-official-table th, .sch-official-table td {
          border: 2px solid #000;
          text-align: center;
          vertical-align: middle;
          box-sizing: border-box;
          padding: 0;
        }
        .sch-official-table th {
          height: 34px;
          background-color: #f8fafc !important;
          font-size: 16px;
          font-weight: bold;
        }
        .sch-time-cell {
          padding: 3px 0 !important;
          line-height: 1.2;
          text-align: center;
          background-color: #fdfdfd !important;
        }
        .sch-period-title {
          font-size: 16.5px;
          font-weight: bold;
          margin-bottom: 2px;
        }
        .sch-time-digit {
          font-size: 13px;
          font-weight: normal;
          color: #111;
          line-height: 1.15;
        }
        .sch-class-cell-wrap {
          height: 97px;
          display: grid;
          grid-template-rows: 26px 18px 53px;
          align-items: center;
          justify-items: center;
          padding: 1px;
          box-sizing: border-box;
          overflow: hidden;
        }
        .sch-orig-subj {
          font-weight: bold;
          line-height: 1.1;
          height: 25px;
          display: flex;
          align-items: center;
          justify-content: center;
          width: 100%;
          color: #1e293b;
        }
        .sch-orig-tea {
          font-size: 13px;
          color: #334155;
          line-height: 1.1;
          height: 17px;
          display: flex;
          align-items: center;
          justify-content: center;
          width: 100%;
        }
        .sch-ext-list {
          width: 96%;
          height: 52px;
          padding-top: 1px;
          display: flex;
          flex-direction: column;
          align-items: stretch;
          justify-content: flex-start;
          overflow: hidden;
          box-sizing: border-box;
        }
        .sch-ext-list.items-1, .sch-ext-list.items-2 {
          justify-content: center;
          gap: 1px;
        }
        .sch-ext-item {
          width: 100%;
          height: 16.5px;
          min-height: 16.5px;
          display: flex;
          align-items: center;
          justify-content: flex-start;
          gap: 2px;
          color: #111827;
          font-weight: 700;
          font-size: 12.5px;
          letter-spacing: -0.25px;
          text-align: left;
          line-height: 16.5px;
          white-space: nowrap;
          overflow: hidden;
          box-sizing: border-box;
        }
        .sch-ext-list.items-1 .sch-ext-item, .sch-ext-list.items-2 .sch-ext-item {
          height: 18.5px;
          min-height: 18.5px;
          line-height: 18.5px;
        }
        .sch-ext-bullet { flex: 0 0 auto; font-size: 10px; line-height: 1; }
        .sch-ext-text {
          display: inline-block;
          min-width: 0;
          padding: 0 2px;
          overflow: hidden;
          text-overflow: ellipsis;
          background: #fef08a !important;
          border-radius: 3px;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        .sch-ext-loc { font-size: 11px; letter-spacing: -0.25px; }
        .sch-stu-cell-wrap {
          height: 92px;
          display: grid;
          grid-template-rows: 25px 19px 36px;
          align-items: center;
          justify-items: center;
          padding: 4px 2px;
          box-sizing: border-box;
          overflow: hidden;
        }
        .sch-stu-stamp {
          display: flex;
          align-items: center;
          justify-content: center;
          border: 2px solid #dc2626;
          font-weight: 900;
          padding: 0 6px;
          border-radius: 4px;
          font-size: 14px;
          letter-spacing: 0.6px;
          height: 26px;
          max-width: 95%;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          box-sizing: border-box;
        }
        .sch-doc-footer {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          width: 100%;
          font-size: 13px;
          line-height: 1.3;
          margin-top: 6px;
          text-align: left;
        }
        .sch-footer-ver { font-size: 13.5px; font-weight: bold; margin-bottom: 2px; text-align: left; }
        .sch-footer-line { width: 100%; white-space: normal; overflow-wrap: anywhere; text-align: left; }
        .sch-footer-cont { box-sizing: border-box; padding-left: 0; text-align: left; }

        /* 點名表與教室日誌：復刻 table-check.html / table-diary.html */
        .sch-att-title { margin: 0; font-size: 22px; font-weight: 700; letter-spacing: 4px; line-height: 1.2; text-align: center; }
        .sch-att-subtitle { margin: 2px 0 0; font-size: 19px; font-weight: 700; letter-spacing: 2px; line-height: 1.2; text-align: center; }
        .sch-att-meta { display: flex; justify-content: space-between; align-items: baseline; margin: 5px 4px 3px; font-size: 15px; font-weight: 700; }
        .sch-att-meta-val { display: inline-block; min-width: 80px; padding: 0 8px 1px; border-bottom: 1.5px solid #000; text-align: center; }
        .sch-att-week-val { display: inline-block; min-width: 56px; padding: 0 4px 1px; border-bottom: 1.5px solid #000; text-align: center; }
        .sch-diary-title-row { display: flex; justify-content: flex-end; align-items: baseline; gap: 14px; margin: 0 4px 4px; font-size: 18px; font-weight: 700; line-height: 1.2; white-space: nowrap; }
        .sch-diary-title { font-size: 20px; letter-spacing: 2px; }
        .sch-att-table { width: 100%; border: 2.5px solid #000; border-collapse: collapse; table-layout: fixed; }
        .sch-att-table th, .sch-att-table td { border: 1px solid #000; }
        .sch-att-table th { height: 25px; padding: 1.5px 2px; background: #fff !important; font-size: 14px; font-weight: 700; line-height: 1.15; text-align: center; }
        .sch-att-table thead tr:last-child th { border-bottom-width: 2px; }
        .sch-att-table tbody td { padding: 1px 2px; overflow: hidden; vertical-align: middle; font-size: 11.5px; line-height: 1.05; }
        .sch-att-period-cell { width: 15%; padding: 2px 1px !important; vertical-align: middle !important; font-size: 14.5px !important; font-weight: 700; line-height: 1.15; text-align: center; }
        .sch-att-period-time { margin-top: 2px; color: #374151; font-size: 12px; font-weight: 400; line-height: 1.08; }
        .sch-check-course-row td { height: 90px; }
        .sch-diary-course-row td { height: 97px; padding-top: 5px; }
        .sch-diary-course-row td:not(.sch-att-period-cell) { vertical-align: top !important; }
        .sch-att-abs-row td { height: 26px; padding: 1px 3px; vertical-align: middle; font-size: 14px; line-height: 1; }
        .sch-att-abs-label { font-size: 14px; font-weight: 700; text-align: center; }
        .sch-att-sig-row { display: flex; justify-content: space-between; align-items: flex-end; padding: 0 5px; font-size: 15px; font-weight: 700; line-height: 1.2; margin-top: 6px; }

        @media print {
          @page { size: A4 portrait; margin: 0; }
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            background: #fff !important;
            height: auto !important;
            overflow: visible !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          * {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          body.sch-printing > *:not(#schPrintRoot) { display: none !important; }
          body.sch-printing > #schPrintRoot { display: block !important; }
          header, aside, #schToolbarBar, #toast, #schRoomPopover, #schSheetPrintModal, #schVersionLoadModal, .no-print { display: none !important; }
          .sch-print-page {
            width: 210mm;
            height: 296mm;
            overflow: hidden;
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            justify-content: flex-start;
            background: #fff;
            color: #000;
            page-break-after: always;
            break-after: page;
          }
          .sch-print-master { padding: 7mm 6.5mm; justify-content: flex-start; }
          .sch-print-spacious { padding: 9mm 11mm; justify-content: flex-start; }
          .sch-print-doc { padding: 10mm 13mm; justify-content: flex-start; }
          .sch-print-doc .sch-doc-receipt-stamp { top: 10mm; right: 13mm; }
          .sch-print-sheet { padding: 10mm 13mm; justify-content: flex-start; }
          .sch-print-diary { padding: 10mm 13mm; justify-content: flex-start; }
          .sch-print-page:last-child { page-break-after: auto; break-after: auto; }
        }
      `;
      document.head.appendChild(style);
    }

    // 2. 在主課表上方建立「A4 狀態提醒列」、「螢幕正式表頭」與「班級版公文預覽」容器
    const scheduleBody = document.getElementById('scheduleBody');
    const scheduleTable = scheduleBody ? scheduleBody.closest('table') : null;
    if (scheduleTable) {
      scheduleTable.style.tableLayout = 'fixed';
      const ths = scheduleTable.querySelectorAll('thead th');
      if (ths.length === 6) {
        ths[0].style.width = '6%';
        for (let i = 1; i <= 5; i++) ths[i].style.width = '18.8%';
      }
      if (!document.getElementById('schA4NoticeBar')) {
        const notice = document.createElement('div');
        notice.id = 'schA4NoticeBar';
        notice.className = 'no-print hidden mb-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 flex items-center justify-between gap-2';
        scheduleTable.parentElement.insertBefore(notice, scheduleTable);
      }
      if (!document.getElementById('schScreenHeader')) {
        const hdr = document.createElement('div');
        hdr.id = 'schScreenHeader';
        hdr.className = 'no-print mb-2 bg-white border border-slate-200 rounded-lg px-3.5 py-2.5 shadow-sm';
        scheduleTable.parentElement.insertBefore(hdr, scheduleTable);
      }
      if (!document.getElementById('schClassPreviewWrap')) {
        const wrap = document.createElement('div');
        wrap.id = 'schClassPreviewWrap';
        wrap.className = 'hidden w-full overflow-x-auto pb-6';
        scheduleTable.parentElement.insertBefore(wrap, scheduleTable.nextSibling);
      }
    }

    // 3. 精簡頂部視圖切換列：隱藏「教室版」，依序保留 總課表 / 教師課表 / 學生課表 / 班級課表 四個分頁
    const btnRoom = document.getElementById('btnView_room');
    if (btnRoom) {
      btnRoom.classList.add('hidden');
      btnRoom.style.display = 'none';
      const btnTea = document.getElementById('btnView_teacher');
      if (btnTea) btnTea.textContent = '教師課表';
      if (btnRoom.parentElement && !document.getElementById('btnView_student')) {
        const makeViewBtn = (id, mode, label) => {
          const b = document.createElement('button');
          b.id = id;
          b.type = 'button';
          b.textContent = label;
          b.className = 'px-3 py-1.5 rounded-md font-medium text-slate-600 hover:bg-slate-200/70 whitespace-nowrap';
          b.onclick = () => SchApp.setView(mode);
          return b;
        };
        btnRoom.parentElement.appendChild(makeViewBtn('btnView_student', 'student', '學生課表'));
        btnRoom.parentElement.appendChild(makeViewBtn('btnView_class', 'class', '班級課表'));
      }
    }

    // 4. 尋找左側側邊欄容器
    const unplacedPool = document.getElementById('unplacedPool');
    if (unplacedPool) {
      sidebarEl = unplacedPool.closest('aside') || unplacedPool.parentElement?.parentElement || null;
      unplacedPool.addEventListener('click', (e) => {
        if (e.target === unplacedPool && selectedBlock && selectedBlock.code) {
          SchApp.removeCode(selectedBlock.groupIdx, selectedBlock.code);
        }
      });
      unplacedPool.addEventListener('dragover', (e) => {
        e.preventDefault();
        unplacedPool.classList.add('bg-amber-100/70', 'ring-2', 'ring-amber-400');
      });
      unplacedPool.addEventListener('dragleave', () => {
        unplacedPool.classList.remove('bg-amber-100/70', 'ring-2', 'ring-amber-400');
      });
      unplacedPool.addEventListener('drop', (e) => {
        e.preventDefault();
        unplacedPool.classList.remove('bg-amber-100/70', 'ring-2', 'ring-amber-400');
        try {
          const data = JSON.parse(e.dataTransfer.getData('text/plain'));
          if (data && data.code) SchApp.removeCode(data.groupIdx, data.code);
        } catch (_) {}
      });
    }

    // 5. 重新定義頂部 3 顆操作按鈕（↺ 返回 / 🔄 讀取 / 💾 存檔）＋ 縮短 filterSelect 寬度
    const header = document.querySelector('header');
    if (header) {
      const filterSel = document.getElementById('filterSelect');
      if (filterSel) {
        filterSel.classList.add('max-w-[148px]', 'truncate');
      }
      header.querySelectorAll('button').forEach(btn => {
        const oc = btn.getAttribute('onclick') || '';
        if (oc.includes('undoLast')) {
          btn.textContent = '↺ 返回';
          btn.title = '復原上一步拖曳操作';
        } else if (oc.includes('loadData')) {
          btn.textContent = '🔄 讀取';
          btn.title = '重新讀取最新 A3 或選擇時間版本';
          btn.setAttribute('onclick', 'SchApp.openVersionLoadModal()');
        } else if (btn.id === 'btnSave' || oc.includes('saveToA3')) {
          btn.textContent = '💾 存檔';
          btn.title = '存檔回寫 A3 並記錄時間版本';
        }
      });
    }

    // 5b. 精簡工具列＋整合完整「🖨️ 列印 ▾」選單（合併總課表＋6師醒目為單一 7 頁選項）
    if (header && !document.getElementById('schToolbarBar')) {
      const bar = document.createElement('div');
      bar.id = 'schToolbarBar';
      bar.className = 'no-print relative z-30 bg-slate-50 border-b border-slate-200 px-3 sm:px-4 py-1.5 flex items-center justify-between gap-2 shrink-0 text-xs';
      bar.innerHTML = `
        <div class="flex flex-wrap items-center gap-1.5 min-w-0">
          <button id="btnToggleConflicts" type="button" onclick="SchApp.toggleSidebar('conflicts')" class="px-2.5 py-1 rounded-lg border font-bold bg-white border-slate-300 text-slate-700 hover:bg-slate-100 transition whitespace-nowrap">
            ⚠️ 衝堂 (0)
          </button>
          <button id="btnToggleUnplaced" type="button" onclick="SchApp.toggleSidebar('unplaced')" class="px-2.5 py-1 rounded-lg border font-bold bg-white border-slate-300 text-slate-700 hover:bg-slate-100 transition whitespace-nowrap">
            📌 未排 (0)
          </button>
          <label id="schOrigHintToggleWrap" class="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-medium cursor-pointer select-none whitespace-nowrap transition" title="總課表維持左右兩排，並於學生姓名旁附註原班科目小字（滑鼠移上顯示完整課名）">
            <input id="chkShowOrigHint" type="checkbox" onchange="SchApp.toggleOrigSubjectHint(this.checked)" class="rounded border-slate-300 text-indigo-600" />
            <span>顯示原班科目</span>
          </label>
          <button id="btnReturnUnplaced" type="button" onclick="SchApp.returnSelectedToUnplaced()" class="hidden px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold shadow-sm transition whitespace-nowrap">
            ↩ 移回未排
          </button>
          <span id="schSelectionHint" class="text-slate-500 hidden xl:inline truncate"></span>
        </div>
        <div class="relative shrink-0" id="schPrintMenuWrap">
          <button id="btnPrintMenu" type="button" onclick="SchApp.togglePrintMenu(event)" class="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-bold shadow-sm transition whitespace-nowrap flex items-center gap-1">
            <span>🖨️ 列印</span><span class="text-[10px] opacity-80">▾</span>
          </button>
          <div id="schPrintMenu" class="hidden absolute right-0 top-full mt-1 w-64 bg-white border border-slate-200 rounded-xl shadow-xl py-1 z-50 text-xs text-slate-800">
            <button type="button" onclick="SchApp.runPrintAction('current')" class="w-full text-left px-3 py-2 hover:bg-indigo-50 hover:text-indigo-700 font-medium">
              列印本頁
            </button>
            <button type="button" onclick="SchApp.runPrintAction('masterBundle7')" class="w-full text-left px-3 py-2 hover:bg-amber-50 hover:text-amber-800 font-medium">
              列印總課表（含6師醒目，共7頁）
            </button>
            <button type="button" onclick="SchApp.runPrintAction('allTeachers')" class="w-full text-left px-3 py-2 hover:bg-indigo-50 hover:text-indigo-700 font-medium">
              列印所有教師課表
            </button>
            <button type="button" onclick="SchApp.runPrintAction('allRooms')" class="w-full text-left px-3 py-2 hover:bg-indigo-50 hover:text-indigo-700 font-medium">
              列印所有教室課表
            </button>
            <div class="my-1 border-t border-slate-100"></div>
            <button type="button" onclick="SchApp.openSheetPrintModal('check')" class="w-full text-left px-3 py-2 hover:bg-teal-50 hover:text-teal-800 font-medium">
              列印出缺席點名表…
            </button>
            <button type="button" onclick="SchApp.openSheetPrintModal('diary')" class="w-full text-left px-3 py-2 hover:bg-teal-50 hover:text-teal-800 font-medium">
              列印教室日誌…
            </button>
            <div class="my-1 border-t border-slate-100"></div>
            <button type="button" onclick="SchApp.runPrintAction('allClasses')" class="w-full text-left px-3 py-2 hover:bg-emerald-50 hover:text-emerald-700 font-medium">
              列印所有班級通知單
            </button>
            <button type="button" onclick="SchApp.runPrintAction('allStudents')" class="w-full text-left px-3 py-2 hover:bg-emerald-50 hover:text-emerald-700 font-medium">
              列印所有學生個人課表
            </button>
          </div>
        </div>
      `;
      header.insertAdjacentElement('afterend', bar);
    }

    // 6. 地點快速切換浮動選單（點擊卡片上的 C/M/E/L 或 未 時彈出）
    if (!document.getElementById('schRoomPopover')) {
      const pop = document.createElement('div');
      pop.id = 'schRoomPopover';
      pop.className = 'no-print hidden fixed z-[60] w-36 bg-white border border-slate-300 rounded-xl shadow-xl py-1 text-xs text-slate-800';
      document.body.appendChild(pop);
    }

    // 7. 點名表 / 教室日誌 列印設定輕量小視窗
    if (!document.getElementById('schSheetPrintModal')) {
      const modal = document.createElement('div');
      modal.id = 'schSheetPrintModal';
      modal.className = 'no-print hidden fixed inset-0 z-[70] bg-slate-900/40 items-center justify-center p-4';
      modal.innerHTML = `
        <div class="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-sm p-4 space-y-3.5 text-sm" onclick="event.stopPropagation()">
          <div class="flex items-center justify-between border-b border-slate-100 pb-2">
            <h3 id="schSheetModalTitle" class="font-bold text-base text-slate-900">🖨️ 列印出缺席點名表</h3>
            <button type="button" onclick="SchApp.closeSheetPrintModal()" class="text-slate-400 hover:text-slate-600 text-2xl leading-none">&times;</button>
          </div>
          <div class="space-y-2">
            <div class="text-xs font-bold text-slate-600">列印範圍</div>
            <label class="flex items-center gap-2 cursor-pointer">
              <input type="radio" name="schSheetScope" value="all6" checked onchange="SchApp.onSheetScopeChange()" class="accent-indigo-600" />
              <span id="schSheetAllLabel">全部 6 份（常態教師＋支持性服務＋巡迴輔導）</span>
            </label>
            <label class="flex items-center gap-2 cursor-pointer">
              <input type="radio" name="schSheetScope" value="single" onchange="SchApp.onSheetScopeChange()" class="accent-indigo-600" />
              <span>單一教師：</span>
              <select id="schSheetSingleSelect" class="flex-1 border border-slate-300 rounded-lg px-2 py-1 text-xs bg-white disabled:bg-slate-100 disabled:text-slate-400"></select>
            </label>
          </div>
          <div class="space-y-2 pt-2 border-t border-slate-100">
            <div class="text-xs font-bold text-slate-600">日期格式</div>
            <label class="flex items-center gap-2 cursor-pointer">
              <input type="radio" name="schSheetDateMode" value="blank" checked onchange="SchApp.onSheetDateModeChange()" class="accent-indigo-600" />
              <span>空白（預設，每份 1 頁）</span>
            </label>
            <label class="flex items-center gap-2 cursor-pointer">
              <input type="radio" name="schSheetDateMode" value="auto" onchange="SchApp.onSheetDateModeChange()" class="accent-indigo-600" />
              <span>帶入 21 週日期</span>
            </label>
            <div class="pl-6 flex items-center gap-2 text-xs">
              <span class="text-slate-600 whitespace-nowrap">開學日：</span>
              <input id="schSheetStartDate" type="date" value="${DEFAULT_START_DATE}" disabled class="flex-1 border border-slate-300 rounded-lg px-2 py-1 bg-white disabled:bg-slate-100 disabled:text-slate-400" />
            </div>
            <p class="pl-6 text-[11px] text-slate-500 leading-snug">會自動回推至該週星期一，連續產生 21 週日期。</p>
          </div>
          <div class="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button type="button" onclick="SchApp.closeSheetPrintModal()" class="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 text-xs font-medium">取消</button>
            <button type="button" onclick="SchApp.confirmSheetPrint()" class="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold shadow-sm">🖨️ 開始列印</button>
          </div>
        </div>
      `;
      modal.onclick = () => SchApp.closeSheetPrintModal();
      document.body.appendChild(modal);
    }

    // 7b. 時間版本讀取切換小視窗（點頂部「🔄 讀取」開啟）
    if (!document.getElementById('schVersionLoadModal')) {
      const vModal = document.createElement('div');
      vModal.id = 'schVersionLoadModal';
      vModal.className = 'no-print hidden fixed inset-0 z-[70] bg-slate-900/40 items-center justify-center p-4';
      vModal.innerHTML = `
        <div class="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-sm p-4 space-y-3 text-sm" onclick="event.stopPropagation()">
          <div class="flex items-center justify-between border-b border-slate-100 pb-2">
            <h3 class="font-bold text-base text-slate-900">🔄 讀取時間版本</h3>
            <button type="button" onclick="SchApp.closeVersionLoadModal()" class="text-slate-400 hover:text-slate-600 text-2xl leading-none">&times;</button>
          </div>
          <button type="button" onclick="SchApp.closeVersionLoadModal(); SchApp.loadData(true);" class="w-full text-left px-3 py-2.5 rounded-xl border-2 border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 transition flex items-center justify-between gap-2">
            <div>
              <div class="font-bold text-indigo-900">目前最新 A3 試算表</div>
              <div class="text-[11px] text-indigo-700/80">重新同步雲端最新排課資料</div>
            </div>
            <span class="text-xs font-bold text-indigo-700 shrink-0">載入 →</span>
          </button>
          <div class="space-y-1.5">
            <div class="text-xs font-bold text-slate-500">歷史時間方案 / 備份紀錄</div>
            <div id="schVersionList" class="max-h-60 overflow-y-auto space-y-1.5 text-xs"></div>
          </div>
          <div class="flex justify-end pt-2 border-t border-slate-100">
            <button type="button" onclick="SchApp.closeVersionLoadModal()" class="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 text-xs font-medium">關閉</button>
          </div>
        </div>
      `;
      vModal.onclick = () => SchApp.closeVersionLoadModal();
      document.body.appendChild(vModal);
    }

    // 8. 全域點擊外部 / Esc / 捲動自動關閉彈窗
    document.addEventListener('click', (e) => {
      const printWrap = document.getElementById('schPrintMenuWrap');
      const printMenu = document.getElementById('schPrintMenu');
      if (printMenu && !printMenu.classList.contains('hidden') && printWrap && !printWrap.contains(e.target)) {
        printMenu.classList.add('hidden');
      }
      const roomPop = document.getElementById('schRoomPopover');
      if (roomPop && !roomPop.classList.contains('hidden') && !roomPop.contains(e.target)) {
        roomPop.classList.add('hidden');
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const printMenu = document.getElementById('schPrintMenu');
        if (printMenu) printMenu.classList.add('hidden');
        closeRoomPopover();
        SchApp.closeSheetPrintModal();
        SchApp.closeVersionLoadModal();
      }
    });
    window.addEventListener('scroll', closeRoomPopover, true);

    applySidebarVisibility();
  }

  function applySidebarVisibility() {
    if (!sidebarEl) return;
    sidebarEl.classList.toggle('hidden', !sidebarOpen);
  }

  function styleFilterSelectForMode() {
    const sel = document.getElementById('filterSelect');
    if (!sel) return;
    if (viewMode === 'all' && highlightTarget) {
      sel.style.backgroundColor = '#fef9c3';
      sel.style.borderColor = '#eab308';
    } else {
      sel.style.backgroundColor = '';
      sel.style.borderColor = '';
    }
  }

  function renderA4NoticeBar() {
    const bar = document.getElementById('schA4NoticeBar');
    if (!bar) return;
    const needsA4 = (viewMode === 'class' || viewMode === 'student' || showOrigSubjectHint);
    if (!needsA4 || a4State.status === 'loaded') {
      bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');
    if (a4State.status === 'loading') {
      bar.innerHTML = `<span>⏳ 正在讀取 A4 原班課表底圖...</span>`;
    } else if (a4State.status === 'error') {
      bar.innerHTML = `<span>⚠️ 尚未接通 A4 原班課表（${escapeHtml(a4State.errorMsg || 'Code.gs 尚未新增 getA4BaseTimetable()')}），目前僅顯示特教抽離課程；不影響 A3 排課與存檔。</span>
        <button type="button" onclick="SchApp.loadA4Base(true)" class="px-2 py-0.5 rounded bg-amber-200 hover:bg-amber-300 text-amber-900 font-bold shrink-0">重試讀取 A4</button>`;
    } else {
      bar.innerHTML = `<span>ℹ️ A4 分頁目前暫無原班課表資料（原11～原58），目前僅顯示特教抽離課程。</span>
        <button type="button" onclick="SchApp.loadA4Base(true)" class="px-2 py-0.5 rounded bg-amber-200 hover:bg-amber-300 text-amber-900 font-bold shrink-0">重新讀取 A4</button>`;
    }
  }

  // 螢幕預覽正式表頭（讓總課表、教師版、學生版的畫面預覽與列印長相一致）
  function renderScreenHeader(activeStudentObj) {
    const el = document.getElementById('schScreenHeader');
    if (!el) return;
    if (viewMode === 'class') {
      el.classList.add('hidden');
      return;
    }
    el.classList.remove('hidden');
    const verText = getEffectiveVersion();
    const schoolSem = `${getSchoolName()} ${getSemesterText()}`;

    if (viewMode === 'all') {
      const hlBadge = highlightTarget
        ? `<span class="inline-block ml-2 px-2 py-0.5 rounded bg-yellow-200 border border-yellow-400 text-xs font-bold text-slate-900">醒目：${escapeHtml(highlightTarget)}</span>`
        : '';
      el.innerHTML = `
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <div class="font-bold text-base sm:text-lg text-slate-900 flex flex-wrap items-center">
            <span>${escapeHtml(schoolSem)} 異想教室總課表</span>${hlBadge}
          </div>
          <div class="text-xs text-slate-500 whitespace-nowrap">版本：${escapeHtml(verText)}</div>
        </div>
      `;
    } else if (viewMode === 'teacher') {
      const key = filterValue || '未指定';
      const isIt = (key === ITINERANT_KEY);
      const tGroups = groups.filter(g => getTeacherSheetKey(g) === key);
      const totalP = tGroups.reduce((s, g) => s + (g._codes ? g._codes.length : 0), 0);
      let leftMeta = `教師姓名：<b class="text-base text-slate-900">${escapeHtml(key)}</b>（共 ${totalP} 節）`;
      if (isIt) {
        const itNames = [...new Set(tGroups.map(g => String(g.teacher || '').trim()).filter(Boolean))];
        leftMeta = `巡迴輔導教師：<b class="text-base text-slate-900">${escapeHtml(itNames.join('、') || ITINERANT_KEY)}</b>（共 ${totalP} 節）`;
      }
      el.innerHTML = `
        <div class="text-center font-bold text-base sm:text-lg text-slate-900">${escapeHtml(schoolSem)} 異想教室教師課表</div>
        <div class="mt-1 flex flex-wrap items-baseline justify-between gap-2 text-sm text-slate-700">
          <div>${leftMeta}</div>
          <div class="text-xs text-slate-500 whitespace-nowrap">版本：${escapeHtml(verText)}</div>
        </div>
      `;
    } else if (viewMode === 'student') {
      const stu = activeStudentObj || { class: '', name: '未指定', tutor: '', counselor: '' };
      const clsTxt = formatClassLabel(stu.class) || '未填班級';
      el.innerHTML = `
        <div class="text-center font-bold text-base sm:text-lg text-slate-900">${escapeHtml(schoolSem)} 異想教室個別學生課表</div>
        <div class="mt-1 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-sm text-slate-700">
          <div>班級/學生：<b class="text-slate-900">${escapeHtml(clsTxt)} ${escapeHtml(stu.name || '')}</b></div>
          <div>導師：<b class="text-slate-900">${escapeHtml(stu.tutor || '未填寫')}</b></div>
          <div>輔導教師：<b class="text-slate-900">${escapeHtml(stu.counselor || '未填寫')}</b></div>
          <div class="text-xs text-slate-500 whitespace-nowrap">版本：${escapeHtml(verText)}</div>
        </div>
      `;
    }
  }

  function buildOfficialFooterHtml(reportKeywords) {
    const ver = getEffectiveVersion();
    const a0Lines = getA0NotesFor(reportKeywords || ['班級', '學生']);
    const lines = a0Lines.length
      ? a0Lines
      : [a4State.specialTeamText, a4State.contactInfoText].filter(Boolean);
    return `
      <div class="sch-doc-footer">
        <div class="sch-footer-ver">版本代號：${escapeHtml(ver)}</div>
        ${lines.map(line => {
          const parts = String(line).replace(/\r\n?/g, '\n').split('\n').map(s => s.trim()).filter(Boolean);
          return `<div class="sch-footer-line">${parts.map(part => `<div style="text-align:left;padding-left:0;">${escapeHtml(part)}</div>`).join('')}</div>`;
        }).join('')}
      </div>
    `;
  }

  function buildCompactA0FooterHtml(reportKeywords, fontSizePx) {
    const notes = getA0NotesFor(reportKeywords);
    if (!notes.length) return { html: '', heightMm: 0 };
    const lineCount = notes.reduce((sum, txt) => sum + String(txt).replace(/\r\n?/g, '\n').split('\n').length, 0);
    const heightMm = Math.min(24, lineCount * (fontSizePx <= 9.5 ? 3.8 : 4.5) + 2.5);
    const html = `<div style="margin-top:1.5mm;font-size:${fontSizePx}px;line-height:1.3;color:#111;text-align:left;padding-left:0;">` +
      notes.map(txt => {
        const parts = String(txt).replace(/\r\n?/g, '\n').split('\n').map(s => s.trim()).filter(Boolean);
        return parts.map(p => `<div style="margin-bottom:0.5mm;text-align:left;padding-left:0;">${escapeHtml(p)}</div>`).join('');
      }).join('') +
      `</div>`;
    return { html, heightMm };
  }

  function buildPrintStudentsGridHtml(studentList, fontSizePx, lineHeightPx, code) {
    const list = (studentList || []).filter(Boolean);
    if (!list.length) return '';
    if (showOrigSubjectHint && code) {
      return `<div style="width:96%;margin:0 auto;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:2.5px;row-gap:0.5px;text-align:center;font-size:${fontSizePx}px;line-height:${lineHeightPx}px;color:#000;">` +
        list.map(st => {
          const fullSubj = getStudentOrigSubjectFull(st, code);
          const shortTag = getShortOrigSubjectTag(fullSubj);
          const badge = shortTag
            ? `<span style="margin-left:1.5px;padding:0 1.5px;border-radius:2px;background-color:#e0e7ff !important;color:#312e81;font-size:8.2px;font-weight:bold;line-height:1;flex-shrink:0;-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important;">${escapeHtml(shortTag)}</span>`
            : '';
          return `<span style="display:inline-flex;align-items:center;justify-content:center;min-width:0;max-width:100%;white-space:nowrap;"><span style="overflow:hidden;text-overflow:ellipsis;">${escapeHtml(st)}</span>${badge}</span>`;
        }).join('') +
        `</div>`;
    }
    return `<div style="width:92%;margin:0 auto;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:3px;row-gap:0;text-align:center;font-size:${fontSizePx}px;line-height:${lineHeightPx}px;color:#000;">` +
      list.map(st => `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%;">${escapeHtml(st)}</span>`).join('') +
      `</div>`;
  }

  function buildPrintStudentsVerticalCenteredHtml(studentList, code) {
    const list = (studentList || []).filter(Boolean);
    if (!list.length) return '';
    return `<div style="display:flex;flex-direction:column;align-items:center;gap:1px;margin-top:2px;font-size:13.2px;line-height:1.35;color:#000;">` +
      list.map(st => {
        const display = formatStudentWithOptionalOrig(st, code);
        return `<div style="white-space:nowrap;text-align:center;">${escapeHtml(display)}</div>`;
      }).join('') +
      `</div>`;
  }

  // 1. 總課表列印（A4 直式 1 頁、安全邊界 7mm×6.5mm、縮小節次寬度 6% 與星期高度 5.5mm）
  function buildMasterPrintPageHtml(title, activeHighlight) {
    const masterFooter = buildCompactA0FooterHtml(['總課表'], 8.8);
    // 296mm - 14mm(上下安全邊界) = 282mm；標題 7mm + 星期列 5.5mm + 底部緩衝 2mm = 14.5mm
    const AVAILABLE_BODY_MM = Math.max(225, 282 - 7 - 5.5 - 2 - masterFooter.heightMm);
    const TABLE_HEIGHT_MM = (AVAILABLE_BODY_MM + 5.5).toFixed(2);
    const rowWeights = PERIODS.map(p => {
      let maxLines = 2.2;
      for (let d = 1; d <= 5; d++) {
        const code = `${d}${p.id}`;
        const cellGroups = groups.filter(g => g._codes.includes(code));
        if (!cellGroups.length) continue;
        let lines = 0;
        cellGroups.forEach(g => {
          const stCount = (g.students || []).filter(Boolean).length;
          lines += 1 + Math.ceil(stCount / 2) + 0.35;
        });
        if (lines > maxLines) maxLines = lines;
      }
      return maxLines;
    });
    const totalWeight = rowWeights.reduce((a, b) => a + b, 0) || 1;
    const rowHeightsMm = rowWeights.map(w => (w / totalWeight) * AVAILABLE_BODY_MM);

    let tbodyHtml = '';
    PERIODS.forEach((p, idx) => {
      const hMm = rowHeightsMm[idx].toFixed(2);
      let rowCells = `<td style="border:1px solid #000;text-align:center;vertical-align:middle;width:6%;padding:0.5px;font-weight:bold;color:#000;">
        <div style="font-size:10.5px;line-height:1.15;white-space:nowrap;margin-bottom:1px;">${p.label}</div>
        ${buildThreeLineTimeHtml(p.time, '8.5px', '1.04')}
      </td>`;

      for (let d = 1; d <= 5; d++) {
        const code = `${d}${p.id}`;
        const cellGroups = groups.filter(g => g._codes.includes(code));
        const itemsHtml = cellGroups.map((g, gIdx) => {
          const pal = teacherPalette(g.teacher);
          const rm = resolveGroupLocationChar(g);
          const isHl = isGroupHighlighted(g, activeHighlight);
          const stuHtml = buildPrintStudentsGridHtml(g.students, 9.8, 11.2, code);
          const hlClass = isHl ? 'sch-hl-print' : '';
          const hlStyle = isHl
            ? 'background-color:#fff7ae !important;-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important;padding:1px 2.5px;margin-left:-2px;margin-right:-2px;border-radius:2px;'
            : '';
          const sepStyle = gIdx > 0 ? 'margin-top:2px;padding-top:1.5px;border-top:0.5px dotted #94a3b8;' : '';

          return `<div class="${hlClass}" style="${sepStyle}${hlStyle}">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:2px;font-size:10.3px;line-height:11.8px;font-weight:bold;color:#000;white-space:nowrap;">
              <span style="display:flex;align-items:center;gap:2px;min-width:0;overflow:hidden;">
                <span style="display:inline-block;width:5.5px;height:5.5px;border-radius:50%;background:${pal.printDot};flex-shrink:0;"></span>
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(g.name)}(${escapeHtml(fullTeacher(g.teacher))})</span>
              </span>
              ${rm ? `<span style="font-size:9.8px;line-height:11px;font-weight:bold;flex-shrink:0;margin-left:2px;">${escapeHtml(rm)}</span>` : ''}
            </div>
            ${stuHtml}
          </div>`;
        }).join('');

        rowCells += `<td style="border:1px solid #000;vertical-align:top;width:18.8%;padding:1.5px 4px;overflow:hidden;">${itemsHtml}</td>`;
      }
      tbodyHtml += `<tr style="height:${hMm}mm;">${rowCells}</tr>`;
    });

    const verText = getEffectiveVersion();
    const hlBadge = activeHighlight
      ? `<span class="sch-hl-print" style="background-color:#fff7ae !important;border:1px solid #ca8a04;border-radius:3px;padding:0.5px 6px;margin-left:8px;font-size:11.5px;font-weight:bold;color:#000;">醒目：${escapeHtml(activeHighlight)}</span>`
      : '';

    return `
      <div class="sch-print-page sch-print-master" style="font-family:'Microsoft JhengHei','Noto Sans TC',sans-serif;">
        <div style="height:7mm;display:flex;align-items:flex-end;justify-content:space-between;gap:8px;padding-bottom:1mm;box-sizing:border-box;white-space:nowrap;">
          <div style="font-size:14.5px;font-weight:bold;line-height:1.15;color:#000;white-space:nowrap;display:flex;align-items:center;">
            <span>${escapeHtml(title)}</span>${hlBadge}
          </div>
          <div style="font-size:9.5px;line-height:1.15;color:#333;white-space:nowrap;">版本：${escapeHtml(verText)}</div>
        </div>
        <table style="width:100%;height:${TABLE_HEIGHT_MM}mm;border-collapse:collapse;table-layout:fixed;border:1.5px solid #000;">
          <thead>
            <tr style="height:5.5mm;font-size:11px;font-weight:bold;color:#000;">
              <th style="border:1px solid #000;width:6%;padding:0.5px;">節次</th>
              <th style="border:1px solid #000;width:18.8%;padding:0.5px;">週一</th>
              <th style="border:1px solid #000;width:18.8%;padding:0.5px;">週二</th>
              <th style="border:1px solid #000;width:18.8%;padding:0.5px;">週三</th>
              <th style="border:1px solid #000;width:18.8%;padding:0.5px;">週四</th>
              <th style="border:1px solid #000;width:18.8%;padding:0.5px;">週五</th>
            </tr>
          </thead>
          <tbody>${tbodyHtml}</tbody>
        </table>
        ${masterFooter.html}
      </div>
    `;
  }

  // 2. 教師課表列印（第 1～7 節等高）
  function buildTeacherPrintPageHtml(sheetKey) {
    const key = sheetKey || '未指定';
    const isItinerantSheet = (key === ITINERANT_KEY);
    const teacherGroups = groups.filter(g => getTeacherSheetKey(g) === key);
    const totalPlacedPeriods = teacherGroups.reduce((sum, g) => sum + (g._codes ? g._codes.length : 0), 0);

    let headerTeacherHtml = `教師姓名：<b style="font-size:18px;">${escapeHtml(key)}</b>　<span style="font-size:15.5px;font-weight:bold;">（共 ${totalPlacedPeriods} 節）</span>`;
    if (isItinerantSheet) {
      const itTeachers = [...new Set(teacherGroups.map(g => String(g.teacher || '').trim()).filter(Boolean))];
      const joinedNames = itTeachers.length ? itTeachers.join('、') : ITINERANT_KEY;
      headerTeacherHtml = `巡迴輔導教師：<b style="font-size:17px;">${escapeHtml(joinedNames)}</b>　<span style="font-size:15px;font-weight:bold;">（共 ${totalPlacedPeriods} 節）</span>`;
    }

    const teacherFooter = buildCompactA0FooterHtml(['教師'], 11);
    const rowHeightMm = (Math.max(220, 250 - teacherFooter.heightMm) / PERIODS.length).toFixed(2);
    let tbodyHtml = '';
    PERIODS.forEach(p => {
      let rowCells = `<td style="border:1px solid #000;text-align:center;vertical-align:middle;width:10%;padding:2px;color:#000;">
        <div style="font-size:13.5px;font-weight:bold;line-height:1.25;white-space:nowrap;margin-bottom:2px;">${p.label}</div>
        ${buildThreeLineTimeHtml(p.time, '10.5px', '1.12')}
      </td>`;

      for (let d = 1; d <= 5; d++) {
        const code = `${d}${p.id}`;
        const cellGroups = teacherGroups.filter(g => g._codes.includes(code));
        const itemsHtml = cellGroups.map((g, gIdx) => {
          const rm = resolveGroupLocationChar(g);
          const stuHtml = buildPrintStudentsVerticalCenteredHtml(g.students, code);
          const itTeacherLine = isItinerantSheet
            ? `<div style="font-size:12.5px;font-weight:bold;line-height:1.25;color:#1e293b;text-align:center;white-space:nowrap;margin-top:1px;">（${escapeHtml(fullTeacher(g.teacher))}）</div>`
            : '';
          return `<div style="text-align:center;${gIdx > 0 ? 'margin-top:5px;padding-top:4px;border-top:0.5px dashed #64748b;' : ''}">
            <div style="display:flex;align-items:baseline;justify-content:center;gap:4px;white-space:nowrap;font-size:14.8px;font-weight:bold;line-height:1.3;color:#000;">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(g.name)}</span>
              ${rm ? `<span style="font-size:12.5px;font-weight:bold;flex-shrink:0;">(${escapeHtml(rm)})</span>` : ''}
            </div>
            ${itTeacherLine}
            ${stuHtml}
          </div>`;
        }).join('');

        rowCells += `<td style="border:1px solid #000;text-align:center;vertical-align:middle;width:18%;padding:4px 5px;overflow:hidden;">${itemsHtml}</td>`;
      }
      tbodyHtml += `<tr style="height:${rowHeightMm}mm;">${rowCells}</tr>`;
    });

    const verText = getEffectiveVersion();
    const mainTitle = `${getSchoolName()} ${getSemesterText()} 異想教室教師課表`;
    return `
      <div class="sch-print-page sch-print-spacious" style="font-family:'Microsoft JhengHei','Noto Sans TC',sans-serif;">
        <div style="display:flex;flex-direction:column;gap:1.5mm;margin-bottom:2mm;box-sizing:border-box;">
          <div style="font-size:19.5px;font-weight:bold;line-height:1.2;text-align:center;white-space:nowrap;color:#000;letter-spacing:0.5px;">
            ${escapeHtml(mainTitle)}
          </div>
          <div style="display:flex;align-items:baseline;justify-content:space-between;font-size:15.5px;line-height:1.25;color:#000;white-space:nowrap;">
            <span>${headerTeacherHtml}</span>
            <span style="font-size:11.5px;color:#333;">版本：${escapeHtml(verText)}</span>
          </div>
        </div>
        <table style="width:100%;border-collapse:collapse;table-layout:fixed;border:1.5px solid #000;">
          <thead>
            <tr style="height:8.5mm;font-size:14px;font-weight:bold;color:#000;">
              <th style="border:1px solid #000;width:10%;padding:2px;">節次</th>
              <th style="border:1px solid #000;width:18%;padding:2px;">週一</th>
              <th style="border:1px solid #000;width:18%;padding:2px;">週二</th>
              <th style="border:1px solid #000;width:18%;padding:2px;">週三</th>
              <th style="border:1px solid #000;width:18%;padding:2px;">週四</th>
              <th style="border:1px solid #000;width:18%;padding:2px;">週五</th>
            </tr>
          </thead>
          <tbody>${tbodyHtml}</tbody>
        </table>
        ${teacherFooter.html}
      </div>
    `;
  }

  // 3. 教室課表列印（第 1～7 節、無學生姓名）
  function buildRoomPrintPageHtml(roomName) {
    const rName = roomName || '未指定';
    const roomGroups = groups.filter(g => g.room === roomName);
    const totalPlacedPeriods = roomGroups.reduce((sum, g) => sum + (g._codes ? g._codes.length : 0), 0);
    const roomFooter = buildCompactA0FooterHtml(['教室'], 11);
    const rowHeightMm = (Math.max(220, 250 - roomFooter.heightMm) / PERIODS.length).toFixed(2);

    let tbodyHtml = '';
    PERIODS.forEach(p => {
      let rowCells = `<td style="border:1px solid #000;text-align:center;vertical-align:middle;width:10%;padding:2px;color:#000;">
        <div style="font-size:13.5px;font-weight:bold;line-height:1.25;white-space:nowrap;margin-bottom:2px;">${p.label}</div>
        ${buildThreeLineTimeHtml(p.time, '10.5px', '1.12')}
      </td>`;

      for (let d = 1; d <= 5; d++) {
        const code = `${d}${p.id}`;
        const cellGroups = roomGroups.filter(g => g._codes.includes(code));
        const itemsHtml = cellGroups.map((g, gIdx) => `
          <div style="text-align:center;${gIdx > 0 ? 'margin-top:6px;padding-top:5px;border-top:0.5px dashed #64748b;' : ''}">
            <div style="font-size:15.5px;font-weight:bold;line-height:1.35;color:#000;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(g.name)}</div>
            <div style="font-size:13.5px;line-height:1.35;color:#111;margin-top:2.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(fullTeacher(g.teacher))}</div>
          </div>
        `).join('');

        rowCells += `<td style="border:1px solid #000;text-align:center;vertical-align:middle;width:18%;padding:4px 6px;overflow:hidden;">${itemsHtml}</td>`;
      }
      tbodyHtml += `<tr style="height:${rowHeightMm}mm;">${rowCells}</tr>`;
    });

    const verText = getEffectiveVersion();
    const mainTitle = `${getSchoolName()} ${getSemesterText()} 異想教室教室課表`;
    return `
      <div class="sch-print-page sch-print-spacious" style="font-family:'Microsoft JhengHei','Noto Sans TC',sans-serif;">
        <div style="display:flex;flex-direction:column;gap:1.5mm;margin-bottom:2mm;box-sizing:border-box;">
          <div style="font-size:19.5px;font-weight:bold;line-height:1.2;text-align:center;white-space:nowrap;color:#000;letter-spacing:0.5px;">
            ${escapeHtml(mainTitle)}
          </div>
          <div style="display:flex;align-items:baseline;justify-content:space-between;font-size:15.5px;line-height:1.25;color:#000;white-space:nowrap;">
            <span>教室名稱：<b style="font-size:18px;">${escapeHtml(rName)}</b>　<span style="font-size:15.5px;font-weight:bold;">（共 ${totalPlacedPeriods} 節）</span></span>
            <span style="font-size:11.5px;color:#333;">版本：${escapeHtml(verText)}</span>
          </div>
        </div>
        <table style="width:100%;border-collapse:collapse;table-layout:fixed;border:1.5px solid #000;">
          <thead>
            <tr style="height:8.5mm;font-size:14px;font-weight:bold;color:#000;">
              <th style="border:1px solid #000;width:10%;padding:2px;">節次</th>
              <th style="border:1px solid #000;width:18%;padding:2px;">週一</th>
              <th style="border:1px solid #000;width:18%;padding:2px;">週二</th>
              <th style="border:1px solid #000;width:18%;padding:2px;">週三</th>
              <th style="border:1px solid #000;width:18%;padding:2px;">週四</th>
              <th style="border:1px solid #000;width:18%;padding:2px;">週五</th>
            </tr>
          </thead>
          <tbody>${tbodyHtml}</tbody>
        </table>
        ${roomFooter.html}
      </div>
    `;
  }

  // 4. 出缺席點名表列印（復刻 table-check.html，第 1～7 節，含學生名單＋出缺席空列＋圖例）
  function buildAttendanceCheckPageHtml(sheetKey, week) {
    const key = sheetKey || '未指定';
    const isItinerant = (key === ITINERANT_KEY);
    const targetGroups = groups.filter(g => getTeacherSheetKey(g) === key);
    const dates = week ? week.dates.map(formatMonthDay) : ['', '', '', '', ''];
    const weekNum = week ? String(week.number) : '';

    const tbodyHtml = PERIODS.map(p => {
      const courseCells = Array.from({ length: 5 }, (_, dIdx) => {
        const code = `${dIdx + 1}${p.id}`;
        const cellGs = targetGroups.filter(g => g._codes.includes(code));
        if (!cellGs.length) return `<td><span style="color:transparent;">－</span></td>`;
        const inner = cellGs.map((g, gIdx) => {
          const color = getCheckGroupColor(g.name);
          const teaLine = isItinerant
            ? `<div style="margin-top:1px;font-size:11px;font-weight:400;line-height:1.05;color:${color};">（${escapeHtml(fullTeacher(g.teacher))}）</div>`
            : '';
          const stus = (g.students || []).filter(Boolean);
          const stuHtml = stus.length
            ? stus.map(st => `<div style="white-space:nowrap;">${escapeHtml(st)}</div>`).join('')
            : `<div style="white-space:nowrap;">（無學生資料）</div>`;
          return `<div style="width:100%;text-align:center;${gIdx > 0 ? 'margin-top:2px;padding-top:1px;' : ''}">
            <div style="font-size:14.5px;font-weight:700;line-height:1.05;color:${color};">${escapeHtml(g.name)}</div>
            ${teaLine}
            <div style="margin-top:2px;font-size:12.5px;font-weight:700;line-height:1.05;color:${color};">${stuHtml}</div>
          </div>`;
        }).join('');
        return `<td>${inner}</td>`;
      }).join('');

      const absCells = Array.from({ length: 5 }, () => `<td style="background:#fff;text-align:left;">&nbsp;</td>`).join('');
      return `
        <tr class="sch-check-course-row">
          <td class="sch-att-period-cell">
            <div>${p.cnLabel}</div>
            <div class="sch-att-period-time">${p.start}<br>${p.end}</div>
          </td>
          ${courseCells}
        </tr>
        <tr class="sch-att-abs-row">
          <td class="sch-att-abs-label">出缺席</td>
          ${absCells}
        </tr>
      `;
    }).join('');

    return `
      <div class="sch-print-page sch-print-sheet sch-official-doc">
        <div>
          <div class="sch-att-title">${escapeHtml(getSchoolName())}</div>
          <div class="sch-att-subtitle">${escapeHtml(getSemesterText())} 異想教室教師出缺席點名表</div>
          <div class="sch-att-meta">
            <div>教師：<span class="sch-att-meta-val">${escapeHtml(key)}</span></div>
            <div>第<span class="sch-att-week-val">${escapeHtml(weekNum)}</span>週</div>
          </div>
        </div>
        <div>
          <table class="sch-att-table">
            <thead>
              <tr><th style="width:15%;">日期</th>${dates.map(dt => `<th style="width:17%;">${escapeHtml(dt)}</th>`).join('')}</tr>
              <tr><th>星期</th>${WEEKDAYS_FULL.map(wd => `<th>${wd}</th>`).join('')}</tr>
            </thead>
            <tbody>${tbodyHtml}</tbody>
          </table>
        </div>
        <div class="sch-att-sig-row">
          <div style="white-space:nowrap;">任課教師簽章：<span style="display:inline-block;width:52mm;height:18px;vertical-align:bottom;"></span></div>
          <div style="font-size:14px;font-weight:400;white-space:nowrap;">（○全部出席　×缺席　班級姓名）</div>
        </div>
      </div>
    `;
  }

  // 5. 教室日誌列印（復刻 table-diary.html，第 1～7 節，僅課程名稱＋缺席空列＋三欄簽核）
  function buildClassroomDiaryPageHtml(sheetKey, week) {
    const key = sheetKey || '未指定';
    const targetGroups = groups.filter(g => getTeacherSheetKey(g) === key);
    const dates = week ? week.dates.map(formatMonthDay) : ['', '', '', '', ''];
    const weekNum = week ? String(week.number) : '';

    const tbodyHtml = PERIODS.map(p => {
      const courseCells = Array.from({ length: 5 }, (_, dIdx) => {
        const code = `${dIdx + 1}${p.id}`;
        const cellGs = targetGroups.filter(g => g._codes.includes(code));
        if (!cellGs.length) return `<td><span style="color:transparent;">－</span></td>`;
        const inner = cellGs.map((g, gIdx) => {
          const color = getCheckGroupColor(g.name);
          return `<div style="width:100%;text-align:center;${gIdx > 0 ? 'margin-top:2px;padding-top:1px;' : ''}">
            <div style="font-size:14.5px;font-weight:700;line-height:1.1;color:${color};">${escapeHtml(g.name)}</div>
          </div>`;
        }).join('');
        return `<td>${inner}</td>`;
      }).join('');

      const absCells = Array.from({ length: 5 }, () => `<td style="background:#fff;text-align:left;">&nbsp;</td>`).join('');
      return `
        <tr class="sch-diary-course-row">
          <td class="sch-att-period-cell">
            <div>${p.cnLabel}</div>
            <div class="sch-att-period-time">${p.start}<br>${p.end}</div>
          </td>
          ${courseCells}
        </tr>
        <tr class="sch-att-abs-row">
          <td class="sch-att-abs-label">缺席</td>
          ${absCells}
        </tr>
      `;
    }).join('');

    return `
      <div class="sch-print-page sch-print-diary sch-official-doc">
        <div class="sch-diary-title-row">
          <span class="sch-diary-title">異想教室日誌</span>
          <span>教師：<span class="sch-att-meta-val">${escapeHtml(key)}</span></span>
          <span>（第<span class="sch-att-week-val" style="min-width:36px;">${escapeHtml(weekNum)}</span>週）</span>
        </div>
        <div>
          <table class="sch-att-table">
            <thead>
              <tr><th style="width:15%;">日期</th>${dates.map(dt => `<th style="width:17%;">${escapeHtml(dt)}</th>`).join('')}</tr>
              <tr><th>星期</th>${WEEKDAYS_FULL.map(wd => `<th>${wd}</th>`).join('')}</tr>
            </thead>
            <tbody>${tbodyHtml}</tbody>
          </table>
        </div>
        <div class="sch-att-sig-row" style="margin-top:8px;">
          <div style="white-space:nowrap;">任課教師：<span style="display:inline-block;width:28mm;height:18px;vertical-align:bottom;"></span></div>
          <div style="white-space:nowrap;">輔導主任：<span style="display:inline-block;width:28mm;height:18px;vertical-align:bottom;"></span></div>
          <div style="white-space:nowrap;">教務主任：<span style="display:inline-block;width:28mm;height:18px;vertical-align:bottom;"></span></div>
        </div>
      </div>
    `;
  }

  // 6. 班級版（給導師）：復刻 table-class.html（早自習＋第 1～8 節）
  function buildClassNoticePageHtml(classCode, isPreview) {
    const cls = normalizeClassCode(classCode);
    const allStudents = getAllStudentsCatalog();
    const classStudents = allStudents.filter(s => normalizeClassCode(s.class) === cls);

    const a4Cls = getA4ClassOrig(cls);
    const tutorName = (a4Cls && a4Cls.tutor) || (classStudents.find(s => s.tutor) || {}).tutor || '未填寫';
    const studentNamesStr = classStudents.map(s => s.name).filter(Boolean).join(' ');
    const displayClassName = formatClassLabel(cls) || '未指定班級';

    let origSource = (a4Cls && a4Cls.orig && Object.keys(a4Cls.orig).length > 0) ? a4Cls : null;
    if (!origSource) {
      origSource = classStudents.find(s => s.orig && Object.keys(s.orig).length > 0) || classStudents[0] || null;
    }

    let tableRowsHtml = `
      <tr>
        <td style="background-color:#fdfdfd !important;font-weight:bold;height:33px;font-size:16.5px;">早自習</td>
        <td style="font-weight:bold;font-size:16px;">朝會</td>
        <td style="font-weight:bold;font-size:16px;">晨讀</td>
        <td style="font-weight:bold;font-size:16px;">晨讀</td>
        <td style="font-weight:bold;font-size:16px;">晨讀</td>
        <td style="font-weight:bold;font-size:16px;">英聽</td>
      </tr>
    `;

    PERIODS_8.forEach(p => {
      let rowHtml = `<tr>
        <td class="sch-time-cell">
          <div class="sch-period-title">${p.cnLabel}</div>
          <div class="sch-time-digit">${p.start}</div>
          <div class="sch-time-digit">${p.end}</div>
        </td>`;

      for (let d = 1; d <= 5; d++) {
        const code = `${d}${p.id}`;
        const origRaw = (origSource && origSource.orig && origSource.orig[code]) ? origSource.orig[code] : '';
        const parsedOrig = parseCourseDetail(origRaw);
        const origFont = parsedOrig.subject.length > 4 ? 'font-size:12px;' : 'font-size:15.5px;';

        const extractedBadges = [];
        classStudents.forEach(stu => {
          groups.forEach(g => {
            if (!g._codes.includes(code)) return;
            if (!doesGroupIncludeStudent(g, stu)) return;
            extractedBadges.push({
              studentShort: getShortStudentName(stu.name),
              subjectShort: getClassDisplaySpecialName(g.name),
              loc: resolveGroupLocationChar(g),
              dotColor: getClassDotColor(g.name)
            });
          });
        });

        const visibleBadges = extractedBadges.slice(0, 3);
        const listHtml = visibleBadges.map(b => `
          <div class="sch-ext-item">
            <span class="sch-ext-bullet" style="color:${b.dotColor};">●</span>
            <span class="sch-ext-text">${escapeHtml(b.studentShort)}(${escapeHtml(b.subjectShort)})${b.loc ? `<span class="sch-ext-loc">${escapeHtml(b.loc)}</span>` : ''}</span>
          </div>
        `).join('');

        rowHtml += `
          <td>
            <div class="sch-class-cell-wrap">
              <div class="sch-orig-subj" style="${origFont}">${parsedOrig.subject ? escapeHtml(parsedOrig.subject) : '&nbsp;'}</div>
              <div class="sch-orig-tea">${parsedOrig.teacher ? escapeHtml(parsedOrig.teacher) : '&nbsp;'}</div>
              <div class="sch-ext-list items-${visibleBadges.length}">${listHtml}</div>
            </div>
          </td>
        `;
      }
      rowHtml += `</tr>`;
      tableRowsHtml += rowHtml;
    });

    const pageCls = isPreview
      ? 'sch-official-doc sch-preview-paper'
      : 'sch-print-page sch-print-doc sch-official-doc';

    return `
      <div class="${pageCls}">
        <div class="sch-doc-receipt-stamp">
          聯單用途：<br>
          □ 導師留存<br>
          □ 點名簿留存
        </div>
        <div>
          <div class="sch-doc-title">${escapeHtml(getSchoolName())}</div>
          <div class="sch-doc-subtitle">${escapeHtml(getSemesterText())} 異想教室排課通知單</div>
          <div class="sch-student-info-line">
            <div class="sch-info-class-students">班級/學生：${escapeHtml(displayClassName)} &nbsp; ${escapeHtml(studentNamesStr)}</div>
            <div class="sch-info-tutor">導師：${escapeHtml(tutorName)}</div>
          </div>
          <table class="sch-official-table">
            <thead>
              <tr>
                <th style="width:16.5%;">節次與時間</th>
                <th style="width:16.7%;">星期一</th>
                <th style="width:16.7%;">星期二</th>
                <th style="width:16.7%;">星期三</th>
                <th style="width:16.7%;">星期四</th>
                <th style="width:16.7%;">星期五</th>
              </tr>
            </thead>
            <tbody>${tableRowsHtml}</tbody>
          </table>
        </div>
        ${buildOfficialFooterHtml(['班級'])}
      </div>
    `;
  }

  // 7. 學生版（個人）列印：復刻 table-student.html（早自習＋第 1～8 節、乾淨印章僅顯示課名與單字地點）
  function buildStudentPrintPageHtml(studentObj) {
    const stu = studentObj || { class: '', name: '未指定', label: '', tutor: '', counselor: '', orig: {} };
    const displayClass = formatClassLabel(stu.class) || '未填班級';
    const displayName = stu.name || '未知姓名';
    const tutor = stu.tutor || '未填寫';
    const counselor = stu.counselor || '未填寫';

    let tableRowsHtml = `
      <tr>
        <td style="background-color:#fdfdfd !important;font-weight:bold;height:34px;font-size:16.5px;">早自習</td>
        <td style="font-weight:bold;font-size:16px;">朝會</td>
        <td style="font-weight:bold;font-size:16px;">晨讀</td>
        <td style="font-weight:bold;font-size:16px;">晨讀</td>
        <td style="font-weight:bold;font-size:16px;">晨讀</td>
        <td style="font-weight:bold;font-size:16px;">英聽</td>
      </tr>
    `;

    PERIODS_8.forEach(p => {
      let rowHtml = `<tr>
        <td class="sch-time-cell">
          <div class="sch-period-title">${p.cnLabel}</div>
          <div class="sch-time-digit">${p.start}</div>
          <div class="sch-time-digit">${p.end}</div>
        </td>`;

      for (let d = 1; d <= 5; d++) {
        const code = `${d}${p.id}`;
        const origRaw = (stu.orig && stu.orig[code]) ? stu.orig[code] : '';
        const parsedOrig = parseCourseDetail(origRaw);
        const extracted = groups.filter(g => g._codes.includes(code) && doesGroupIncludeStudent(g, stu));
        const activeGroup = extracted.length ? extracted[extracted.length - 1] : null;

        let track3 = `<div style="height:26px;width:100%;">&nbsp;</div>`;
        let origFont = parsedOrig.subject.length > 4 ? 'font-size:13px;' : 'font-size:16px;';
        if (activeGroup) {
          origFont = parsedOrig.subject.length > 4 ? 'font-size:12px;' : 'font-size:15px;';
          const stampText = getStudentStampCourseName(activeGroup.name);
          const loc = resolveGroupLocationChar(activeGroup);
          const stampStyle = getStudentStampStyle(activeGroup.name);
          track3 = `<span class="sch-stu-stamp" style="${stampStyle}">${escapeHtml(stampText)}${loc ? `<span style="margin-left:2px;font-size:11px;letter-spacing:0;font-weight:800;">(${escapeHtml(loc)})</span>` : ''}</span>`;
        }

        rowHtml += `
          <td>
            <div class="sch-stu-cell-wrap">
              <div class="sch-orig-subj" style="${origFont}">${parsedOrig.subject ? escapeHtml(parsedOrig.subject) : '&nbsp;'}</div>
              <div class="sch-orig-tea">${parsedOrig.teacher ? escapeHtml(parsedOrig.teacher) : '&nbsp;'}</div>
              ${track3}
            </div>
          </td>
        `;
      }
      rowHtml += `</tr>`;
      tableRowsHtml += rowHtml;
    });

    return `
      <div class="sch-print-page sch-print-doc sch-official-doc">
        <div>
          <div class="sch-doc-title" style="padding:0;">${escapeHtml(getSchoolName())}</div>
          <div class="sch-doc-subtitle">${escapeHtml(getSemesterText())} 異想教室個別學生課表</div>
          <div class="sch-student-info-line" style="justify-content:space-between;padding-right:10px;">
            <div>班級/學生：${escapeHtml(displayClass)} ${escapeHtml(displayName)}</div>
            <div>導師：${escapeHtml(tutor)}</div>
            <div>輔導教師：${escapeHtml(counselor)}</div>
          </div>
          <table class="sch-official-table">
            <thead>
              <tr>
                <th style="width:16.5%;">節次與時間</th>
                <th style="width:16.7%;">星期一</th>
                <th style="width:16.7%;">星期二</th>
                <th style="width:16.7%;">星期三</th>
                <th style="width:16.7%;">星期四</th>
                <th style="width:16.7%;">星期五</th>
              </tr>
            </thead>
            <tbody>${tableRowsHtml}</tbody>
          </table>
        </div>
        ${buildOfficialFooterHtml(['學生'])}
      </div>
    `;
  }

  function triggerInPlacePrint(pagesHtml, printDocTitle) {
    let root = document.getElementById('schPrintRoot');
    if (!root) {
      root = document.createElement('div');
      root.id = 'schPrintRoot';
      document.body.appendChild(root);
    }
    const prevTitle = document.title;
    if (printDocTitle) document.title = printDocTitle;

    root.innerHTML = pagesHtml;
    document.body.classList.add('sch-printing');

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      document.body.classList.remove('sch-printing');
      if (root) root.innerHTML = '';
      document.title = prevTitle;
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);

    setTimeout(() => {
      window.print();
      setTimeout(cleanup, 1800);
    }, 80);
  }

  // 建立卡片上的可點擊地點縮寫按鈕（點擊直接跳出地點切換選單，不觸發卡片移動）
  function buildClickableRoomBadge(groupIdx, g, extraCls) {
    const rm = shortRoom(g.room);
    const hasRoom = Boolean(rm);
    const label = hasRoom ? rm : '未';
    const title = hasRoom ? `目前地點：${g.room}（點擊快速更換教室）` : '未填地點（點擊快速指定教室）';
    const cls = hasRoom
      ? `no-print inline-flex items-center justify-center text-[10px] font-bold px-1 rounded bg-white/90 hover:bg-indigo-100 border border-current/25 hover:border-indigo-400 text-slate-800 cursor-pointer shrink-0 transition ${extraCls || ''}`
      : `no-print inline-flex items-center justify-center text-[10px] font-medium px-1 rounded bg-white/60 hover:bg-indigo-100 border border-dashed border-slate-400/70 text-slate-400 hover:text-indigo-700 cursor-pointer shrink-0 transition ${extraCls || ''}`;
    return `<button type="button" title="${escapeHtml(title)}" onclick="SchApp.openRoomPicker(event, ${groupIdx})" class="${cls}">${escapeHtml(label)}</button>`;
  }

  window.SchApp = {
    hideToast() {
      const el = document.getElementById('toast');
      if (el) el.classList.add('hidden');
    },

    toggleSidebar(section) {
      if (sidebarOpen && sidebarSection === section) {
        sidebarOpen = false;
      } else {
        sidebarOpen = true;
        sidebarSection = section || 'all';
      }
      applySidebarVisibility();
      if (sidebarOpen) {
        const targetEl = section === 'conflicts'
          ? document.getElementById('conflictList')
          : document.getElementById('unplacedPool');
        if (targetEl && targetEl.scrollIntoView) {
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }
    },

    toggleOrigSubjectHint(checked) {
      showOrigSubjectHint = Boolean(checked);
      if (showOrigSubjectHint && a4State.status !== 'loaded') {
        showToast('info', '尚未載入 A4 原班課表', '請確認 Code.gs 已補上 getA4BaseTimetable() 並更新部署。');
      }
      this.render();
    },

    setHighlightTeacher(val) {
      highlightTarget = val || '';
      if (viewMode === 'all') {
        const sel = document.getElementById('filterSelect');
        if (sel) sel.value = highlightTarget;
      }
      styleFilterSelectForMode();
      this.render();
    },

    // 快速更換地點彈窗
    openRoomPicker(e, groupIdx) {
      if (e) { e.stopPropagation(); e.preventDefault(); }
      const g = groups[groupIdx];
      const pop = document.getElementById('schRoomPopover');
      if (!g || !pop) return;

      const currentRoom = String(g.room || '').trim();
      const roomOpts = getAllRoomOptions();
      const rows = [
        { val: '', label: '未指定' },
        ...roomOpts.map(r => ({ val: r, label: r }))
      ];

      pop.innerHTML = `
        <div class="px-2.5 py-1 text-[10px] font-bold text-slate-400 border-b border-slate-100 truncate">
          ${escapeHtml(g.name)} 換教室
        </div>
        <div class="max-h-56 overflow-y-auto py-0.5">
          ${rows.map(opt => {
            const active = opt.val === currentRoom;
            const shortTag = opt.val ? `<span class="text-[10px] px-1 rounded bg-slate-100 text-slate-600 font-bold">${escapeHtml(shortRoom(opt.val))}</span>` : '';
            return `<button type="button" onclick="SchApp.setGroupRoom(${groupIdx}, '${escapeHtml(opt.val).replace(/'/g, '&#39;')}')" class="w-full text-left px-2.5 py-1.5 hover:bg-indigo-50 flex items-center justify-between gap-1 ${active ? 'bg-indigo-50/80 text-indigo-700 font-bold' : 'text-slate-700'}">
              <span class="truncate">${active ? '✓ ' : ''}${escapeHtml(opt.label)}</span>
              ${shortTag}
            </button>`;
          }).join('')}
        </div>
      `;

      pop.classList.remove('hidden');
      const rect = e.currentTarget.getBoundingClientRect();
      const popW = pop.offsetWidth || 144;
      const popH = pop.offsetHeight || 220;
      let left = rect.left;
      let top = rect.bottom + 4;
      if (left + popW > window.innerWidth - 8) left = window.innerWidth - popW - 8;
      if (left < 8) left = 8;
      if (top + popH > window.innerHeight - 8) top = Math.max(8, rect.top - popH - 4);
      pop.style.left = `${left}px`;
      pop.style.top = `${top}px`;
    },

    setGroupRoom(groupIdx, newRoom) {
      const g = groups[groupIdx];
      closeRoomPopover();
      if (!g) return;
      const cleaned = String(newRoom || '').trim();
      if (String(g.room || '').trim() === cleaned) return;
      pushUndo();
      g.room = cleaned;
      markDirty();
      this.render();
      showToast('success', '已更新地點', `${g.name} → ${cleaned || '未指定'}（已重算衝堂）`);
    },

    togglePrintMenu(e) {
      if (e) e.stopPropagation();
      closeRoomPopover();
      const menu = document.getElementById('schPrintMenu');
      if (menu) menu.classList.toggle('hidden');
    },

    closePrintMenu() {
      const menu = document.getElementById('schPrintMenu');
      if (menu) menu.classList.add('hidden');
    },

    // 點名表 / 教室日誌 列印設定小視窗
    openSheetPrintModal(type) {
      this.closePrintMenu();
      activeSheetModalType = type === 'diary' ? 'diary' : 'check';
      const modal = document.getElementById('schSheetPrintModal');
      const titleEl = document.getElementById('schSheetModalTitle');
      const singleSel = document.getElementById('schSheetSingleSelect');
      const allLabel = document.getElementById('schSheetAllLabel');
      if (!modal || !titleEl || !singleSel) return;

      const keys = getOrderedTeacherSheetKeys();
      if (!keys.length) {
        showToast('info', '尚無教師排課資料', '');
        return;
      }

      titleEl.textContent = activeSheetModalType === 'diary' ? '🖨️ 列印教室日誌' : '🖨️ 列印出缺席點名表';
      if (allLabel) {
        allLabel.textContent = `全部 ${keys.length} 份（常態教師＋支持性服務＋巡迴輔導）`;
      }
      singleSel.innerHTML = keys.map(k => `<option value="${escapeHtml(k)}">${escapeHtml(k)}</option>`).join('');

      const scopeRadios = modal.querySelectorAll('input[name="schSheetScope"]');
      if (viewMode === 'teacher' && filterValue && keys.includes(filterValue)) {
        singleSel.value = filterValue;
        scopeRadios.forEach(r => { r.checked = (r.value === 'single'); });
      } else {
        singleSel.value = keys[0];
        scopeRadios.forEach(r => { r.checked = (r.value === 'all6'); });
      }

      const dateRadios = modal.querySelectorAll('input[name="schSheetDateMode"]');
      dateRadios.forEach(r => { r.checked = (r.value === 'blank'); });

      this.onSheetScopeChange();
      this.onSheetDateModeChange();

      modal.classList.remove('hidden');
      modal.classList.add('flex');
    },

    closeSheetPrintModal() {
      const modal = document.getElementById('schSheetPrintModal');
      if (!modal) return;
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    },

    onSheetScopeChange() {
      const scope = document.querySelector('input[name="schSheetScope"]:checked')?.value || 'all6';
      const sel = document.getElementById('schSheetSingleSelect');
      if (sel) sel.disabled = (scope !== 'single');
    },

    onSheetDateModeChange() {
      const mode = document.querySelector('input[name="schSheetDateMode"]:checked')?.value || 'blank';
      const dateInput = document.getElementById('schSheetStartDate');
      if (dateInput) dateInput.disabled = (mode !== 'auto');
    },

    confirmSheetPrint() {
      const scope = document.querySelector('input[name="schSheetScope"]:checked')?.value || 'all6';
      const singleKey = document.getElementById('schSheetSingleSelect')?.value || '';
      const dateMode = document.querySelector('input[name="schSheetDateMode"]:checked')?.value || 'blank';
      const startDate = document.getElementById('schSheetStartDate')?.value || DEFAULT_START_DATE;

      const allKeys = getOrderedTeacherSheetKeys();
      const targets = (scope === 'single' && singleKey) ? [singleKey] : allKeys;
      if (!targets.length) return showToast('info', '沒有可列印的對象', '');

      const weeks = dateMode === 'auto' ? generate21Weeks(startDate) : [null];
      const pages = targets.flatMap(t =>
        weeks.map(w => activeSheetModalType === 'diary'
          ? buildClassroomDiaryPageHtml(t, w)
          : buildAttendanceCheckPageHtml(t, w))
      ).join('');

      const term = getTermCode();
      const prefix = activeSheetModalType === 'diary' ? `${term}_教室日誌` : `${term}_出缺席點名表`;
      const scopeTxt = scope === 'single' ? singleKey : `全部${targets.length}份`;
      const dateTxt = dateMode === 'auto' ? '_21週' : '_空白';
      const docTitle = `${prefix}_${scopeTxt}${dateTxt}`;

      this.closeSheetPrintModal();
      triggerInPlacePrint(pages, docTitle);
    },

    runPrintAction(mode) {
      this.closePrintMenu();
      if (mode === 'masterBundle7') return this.printMasterBundle7();
      if (mode === 'all') return this.printMasterAll(highlightTarget);
      if (mode === 'allHighlightedMasters') return this.printAllHighlightedMasters();
      if (mode === 'allTeachers') return this.printAllTeachers();
      if (mode === 'allRooms') return this.printAllRooms();
      if (mode === 'allClasses') return this.printAllClasses();
      if (mode === 'allStudents') return this.printAllStudents();
      return this.printCurrentView();
    },

    loadA0Settings(onDone) {
      if (!window.google || !google.script || !google.script.run) {
        if (typeof onDone === 'function') onDone(false);
        return;
      }
      try {
        const runner = google.script.run
          .withSuccessHandler(rows => {
            parseA0SheetRows(rows);
            if (a0State.currentVersion) versionCode = a0State.currentVersion;
            this.render();
            if (typeof onDone === 'function') onDone(true);
          })
          .withFailureHandler(() => {
            if (typeof onDone === 'function') onDone(false);
          });
        if (typeof runner.getSheetRows === 'function') {
          runner.getSheetRows(detectedSheets.a0);
        } else if (typeof onDone === 'function') {
          onDone(false);
        }
      } catch (_) {
        if (typeof onDone === 'function') onDone(false);
      }
    },

    openVersionLoadModal() {
      const modal = document.getElementById('schVersionLoadModal');
      const listEl = document.getElementById('schVersionList');
      if (!modal || !listEl) return this.loadData(true);

      modal.classList.remove('hidden');
      modal.classList.add('flex');

      const renderVersionItems = (backendItems) => {
        const items = [];
        // 1. A0設定 E:G 時間版本快照
        (a0State.versions || []).forEach((v, vIdx) => {
          items.push({
            source: 'a0',
            idx: vIdx,
            label: v.name || '未命名版本',
            time: v.savedAt || ''
          });
        });
        // 2. 舊版雲端備份（若有）
        (backendItems || []).forEach(v => {
          items.push({
            source: 'backend',
            id: v.id || v.sheetName || v.versionId || '',
            label: v.note || v.label || v.name || v.id || '歷史備份',
            time: v.savedAt || v.time || ''
          });
        });
        // 3. 本次工作階段尚未同步至 A0 的暫存快照
        localSnapshots.forEach((snap, sIdx) => {
          const dupInA0 = (a0State.versions || []).some(v => v.name === snap.note && v.savedAt === snap.savedAt);
          if (dupInA0) return;
          items.push({
            source: 'local',
            idx: sIdx,
            label: snap.note,
            time: snap.savedAt
          });
        });

        if (!items.length) {
          listEl.innerHTML = '<div class="text-slate-400 text-center py-4 bg-slate-50 rounded-lg border border-dashed border-slate-200">尚無歷史時間版本紀錄<br><span class="text-[11px]">按「💾 存檔」輸入備註（如方案A）後即可在此切換比對</span></div>';
          return;
        }
        listEl.innerHTML = items.map(it => {
          const badge = it.source === 'a0'
            ? '<span class="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold shrink-0">A0 版本</span>'
            : (it.source === 'local'
              ? '<span class="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold shrink-0">本次存檔</span>'
              : '<span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 font-bold shrink-0">雲端備份</span>');
          const handler = it.source === 'a0'
            ? `SchApp.loadA0VersionSnapshot(${it.idx})`
            : (it.source === 'local'
              ? `SchApp.loadLocalSnapshot(${it.idx})`
              : `SchApp.loadBackendVersion('${escapeHtml(it.id).replace(/'/g, '&#39;')}')`);
          return `<button type="button" onclick="${handler}" class="w-full text-left px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 hover:border-indigo-300 transition flex items-center justify-between gap-2">
            <div class="min-w-0">
              <div class="font-bold text-slate-800 truncate">${escapeHtml(it.label)}</div>
              ${it.time ? `<div class="text-[10px] text-slate-500">${escapeHtml(it.time)}</div>` : ''}
            </div>
            ${badge}
          </button>`;
        }).join('');
      };

      listEl.innerHTML = '<div class="text-slate-400 text-center py-3">讀取 A0設定 版本清單中...</div>';
      this.loadA0Settings(() => {
        if ((a0State.versions || []).length > 0) {
          renderVersionItems([]);
          return;
        }
        if (window.google && google.script && google.script.run) {
          try {
            const runner = google.script.run
              .withSuccessHandler(arr => renderVersionItems(Array.isArray(arr) ? arr : []))
              .withFailureHandler(() => renderVersionItems([]));
            if (typeof runner.getScheduleVersions === 'function') {
              runner.getScheduleVersions();
              return;
            }
          } catch (_) {}
        }
        renderVersionItems([]);
      });
    },

    closeVersionLoadModal() {
      const modal = document.getElementById('schVersionLoadModal');
      if (!modal) return;
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    },

    loadA0VersionSnapshot(idx) {
      const v = (a0State.versions || [])[idx];
      if (!v) return;
      if (isDirty && !confirm(`尚有未儲存變更，確定切換到「${v.name}」嗎？`)) return;

      let parsed = null;
      try {
        parsed = (typeof v.snapshotRaw === 'string') ? JSON.parse(v.snapshotRaw) : v.snapshotRaw;
      } catch (err) {
        showToast('danger', '快照格式無法解析', 'A0設定 G 欄 JSON 格式異常，請檢查試算表內容。');
        return;
      }

      const snapList = Array.isArray(parsed)
        ? parsed
        : (parsed && Array.isArray(parsed.groups) ? parsed.groups : null);

      this.closeVersionLoadModal();
      pushUndo();

      if (snapList) {
        const byId = {};
        const byNameTea = {};
        const byName = {};
        snapList.forEach(item => {
          if (!item || typeof item !== 'object') return;
          if (item.id) byId[String(item.id)] = item;
          const nt = `${item.name || ''}|${item.teacher || ''}`;
          if (item.name) {
            byNameTea[nt] = item;
            if (!byName[item.name]) byName[item.name] = item;
          }
        });

        let matchedCount = 0;
        groups.forEach(g => {
          const hit = (g.id && byId[String(g.id)]) ||
            byNameTea[`${g.name || ''}|${g.teacher || ''}`] ||
            (g.name && byName[g.name]) || null;
          if (hit) {
            const tc = hit.timeCode !== undefined ? hit.timeCode : (hit.codes || '');
            g.timeCode = Array.isArray(tc) ? tc.join(',') : String(tc || '');
            g._codes = parseCodes(g.timeCode);
            g.timeText = codesToText(g._codes);
            if (hit.room !== undefined) g.room = hit.room;
            matchedCount++;
          }
        });

        if (matchedCount === 0 && snapList.length > 0 && snapList[0].name) {
          groups = snapList.map(item => ({
            ...item,
            _codes: parseCodes(item.timeCode || '')
          }));
        }
      } else if (parsed && typeof parsed === 'object') {
        // 支援 { [groupIdOrName]: "11,23" } 簡化字典格式
        groups.forEach(g => {
          const tc = parsed[g.id] ?? parsed[`${g.name}|${g.teacher}`] ?? parsed[g.name];
          if (tc !== undefined) {
            g.timeCode = Array.isArray(tc) ? tc.join(',') : String(tc || '');
            g._codes = parseCodes(g.timeCode);
            g.timeText = codesToText(g._codes);
          }
        });
      }

      versionCode = v.name;
      a0State.currentVersion = v.name;
      selectedBlock = null;
      markDirty();
      this.refreshFilterOptions();
      this.render();
      showToast('success', '已載入 A0 時間版本', `已套用「${v.name}」（記得按「💾 存檔」才會寫回 A3）。`);
    },

    loadLocalSnapshot(idx) {
      const snap = localSnapshots[idx];
      if (!snap) return;
      if (isDirty && !confirm(`尚有未儲存變更，確定切換到「${snap.note}」嗎？`)) return;
      this.closeVersionLoadModal();
      pushUndo();
      groups = clone(snap.groups);
      versionCode = snap.versionCode || snap.note;
      a0State.currentVersion = snap.note;
      selectedBlock = null;
      markDirty();
      this.refreshFilterOptions();
      this.render();
      showToast('success', '已載入時間方案', `已切換至「${snap.note}」（記得按「💾 存檔」才會寫回 A3）。`);
    },

    loadBackendVersion(versionId) {
      if (!versionId) return;
      if (isDirty && !confirm('尚有未儲存變更，確定要載入此歷史備份版本嗎？')) return;
      this.closeVersionLoadModal();
      setStatus('讀取歷史版本中...', 'loading');
      try {
        google.script.run
          .withSuccessHandler(data => {
            const list = Array.isArray(data) ? data : (data && data.groups) || [];
            pushUndo();
            groups = list.map(g => ({ ...g, _codes: parseCodes(g.timeCode) }));
            versionCode = (data && data.versionCode) || versionId;
            a0State.currentVersion = versionCode;
            selectedBlock = null;
            markDirty();
            this.refreshFilterOptions();
            this.render();
            showToast('success', '已載入歷史版本', `已載入「${versionId}」（按「💾 存檔」即可覆蓋 A3）。`);
          })
          .withFailureHandler(err => {
            setStatus('讀取失敗', 'dirty');
            showToast('danger', '讀取版本失敗', err.message || String(err));
          })
          .loadScheduleVersion(versionId);
      } catch (err) {
        setStatus('讀取失敗', 'dirty');
        showToast('info', '後端尚未支援', 'Code.gs 尚未新增 loadScheduleVersion()');
      }
    },

    undoLast() {
      if (undoStack.length === 0) return showToast('info', '沒有可復原的動作', '');
      groups = undoStack.pop();
      selectedBlock = null;
      markDirty();
      this.render();
      showToast('info', '已返回上一步', '');
    },

    loadA4Base(showFeedback) {
      if (!window.google || !google.script || !google.script.run) {
        a4State = { ...a4State, status: 'error', errorMsg: '非 GAS 連線環境' };
        renderA4NoticeBar();
        return;
      }
      a4State.status = 'loading';
      renderA4NoticeBar();

      const onSuccess = rawObj => {
        a4State = normalizeA4Data(rawObj);
        if (a4State.version && !versionCode && !a0State.currentVersion) versionCode = a4State.version;
        if (viewMode === 'class' || viewMode === 'student') this.refreshFilterOptions();
        this.render();
        if (showFeedback) {
          if (a4State.status === 'loaded') {
            const clsCount = Object.keys(a4State.classes || {}).length;
            const stuCount = (a4State.students || []).length;
            const desc = clsCount ? `已載入 ${clsCount} 個班級原班課表。` : `已載入 ${stuCount} 位學生原班課表。`;
            showToast('success', 'A4 原班課表已同步', desc);
          } else {
            showToast('info', 'A4 暫無資料', '已連線，但未讀取到原班課表資料列。');
          }
        }
      };

      const onFail = err => {
        a4State = {
          ...a4State,
          status: 'error',
          errorMsg: (err && err.message) ? err.message : String(err || '讀取失敗')
        };
        this.render();
        if (showFeedback) showToast('info', 'A4 尚未就緒', a4State.errorMsg);
      };

      try {
        const runner = google.script.run
          .withSuccessHandler(res => {
            if (res && res.sheets) {
              const unified = buildUnifiedScheduleDataFromAllSheets(res);
              onSuccess(unified.a4RawObj);
            } else {
              onSuccess(res);
            }
          })
          .withFailureHandler(onFail);

        if (typeof runner.getAllSheetsData === 'function') {
          runner.getAllSheetsData();
        } else if (typeof runner.getA4BaseTimetable === 'function') {
          runner.getA4BaseTimetable();
        } else {
          onFail(new Error('Code.gs 尚未部署 getAllSheetsData()'));
        }
      } catch (err) {
        onFail(new Error('Code.gs 尚未部署 getAllSheetsData()'));
      }
    },

    loadData(askConfirm) {
      if (askConfirm && isDirty && !confirm('尚有未儲存的變更，確定要重新讀取並覆蓋嗎？')) return;
      setStatus('讀取試算表中...', 'loading');

      const onDone = (parsedGroups, a4Obj, updatedAt) => {
        groups = parsedGroups;
        if (!a0State.currentVersion) {
          versionCode = updatedAt || formatVersionNow('已同步');
        }
        if (a4Obj) {
          a4State = normalizeA4Data(a4Obj);
        }
        selectedBlock = null;
        isDirty = false;
        undoStack = [];
        setStatus('已同步', 'ok');
        this.refreshFilterOptions();
        this.render();
        showToast('success', '讀取完成', `共 ${groups.length} 個組別。`);
      };

      const onFail = err => {
        setStatus('讀取失敗', 'dirty');
        showToast('danger', '讀取失敗', (err && err.message) || String(err));
      };

      const runner = google.script.run
        .withSuccessHandler(res => {
          if (res && res.sheets) {
            const unified = buildUnifiedScheduleDataFromAllSheets(res);
            onDone(unified.groups, unified.a4RawObj, unified.updatedAt);
            a3Signature = a3SignatureOf((res.raw || {})[detectedSheets.a3]);
          } else {
            if (res && res.a0Rows) parseA0SheetRows(res.a0Rows);
            const legacyGroups = ((res && res.groups) || []).map(g => ({
              ...g,
              _codes: parseCodes(g.timeCode)
            }));
            onDone(legacyGroups, res && (res.a4Base || res.baseTimetable), res && res.updatedAt);
            if (a4State.status !== 'loaded') this.loadA4Base(false);
          }
        })
        .withFailureHandler(onFail);

      if (typeof runner.getAllSheetsData === 'function') {
        runner.getAllSheetsData();
      } else if (typeof runner.getInitialData === 'function') {
        this.loadA0Settings();
        runner.getInitialData();
      } else {
        onFail(new Error('Code.gs 尚未部署 getAllSheetsData()'));
      }
    },

    saveToA3() {
      const defaultName = formatTodayDateStr();
      const rawNote = prompt('請輸入時間版本名稱（例如：方案A、方案B；留空自動以日期時間命名）：', defaultName);
      if (rawNote === null) return;
      const note = rawNote.trim() || formatVersionNow('');
      const btn = document.getElementById('btnSave');
      if (btn) { btn.disabled = true; btn.textContent = '存檔中...'; }
      setStatus('寫回 A3 中...', 'loading');

      const payload = groups.map(g => ({
        ...g,
        timeCode: g._codes.sort().join(','),
        timeText: codesToText(g._codes.sort())
      }));

      const snapshotJson = JSON.stringify(payload.map(g => ({
        id: g.id || '',
        name: g.name || '',
        teacher: g.teacher || '',
        room: g.room || '',
        timeCode: g.timeCode || ''
      })));

      const onOk = res => {
        if (btn) { btn.disabled = false; btn.textContent = '💾 存檔'; }
        isDirty = false;
        const savedAt = (res && res.savedAt) || formatVersionNow('');
        const verFull = `${savedAt} ${note}`.trim();
        versionCode = verFull;
        a0State.currentVersion = verFull;
        a0State.versions.unshift({
          savedAt,
          name: note,
          snapshotRaw: snapshotJson
        });
        localSnapshots.unshift({
          note,
          savedAt,
          versionCode: verFull,
          groups: clone(groups)
        });
        if (localSnapshots.length > 10) localSnapshots.pop();

        // 透過萬用薄殼同步更新 A0設定 的排課版本與 E:G 時間版本快照
        try {
          const rA0 = google.script.run.withFailureHandler(() => {});
          if (typeof rA0.updateSheetByHeader === 'function') {
            rA0.updateSheetByHeader(detectedSheets.a0, '項目', a0VersionKey, { '內容': verFull });
          }
          const rSnap = google.script.run.withFailureHandler(() => {});
          if (typeof rSnap.appendSheetValuesByHeader === 'function') {
            rSnap.appendSheetValuesByHeader(detectedSheets.a0, {
              '存檔時間': savedAt,
              '版本名稱': note,
              '時間代碼快照': snapshotJson
            });
          } else if (typeof rSnap.saveScheduleVersionToA0 === 'function') {
            rSnap.saveScheduleVersionToA0(note, savedAt, snapshotJson);
          }
        } catch (_) {}

        setStatus('A3 已存檔', 'ok');
        this.render();
        showToast('success', '存檔成功', `已備份「${note}」並安全寫回 ${(res && res.count) ?? payload.length} 列。`);
      };

      const onErr = err => {
        if (btn) { btn.disabled = false; btn.textContent = '💾 存檔'; }
        setStatus('存檔失敗', 'dirty');
        showToast('danger', '存檔失敗', (err && err.message) || String(err));
      };

      const runner = google.script.run.withSuccessHandler(onOk).withFailureHandler(onErr);
      if (typeof runner.replaceSheetColumnsByHeader === 'function') {
        const headers = ['特教教師', '分組', '節數', '上課地點', '時間代碼', '學生']; // 不寫「備註」與「時間」(公式)
        const rowObjects = payload.map(g => ({
          '特教教師': g.teacher || '',
          '分組': g.name || '',
          '節數': (g.periods === '' || g.periods === null || g.periods === undefined) ? '' : Number(g.periods),
          '上課地點': g.room || '',
          '時間代碼': g.timeCode || '',
          '學生': Array.isArray(g.students) ? g.students.join('、') : (g.students || '')
        }));
        writeA3IfUnchanged(headers, rowObjects, onOk, onErr);
      } else {
        runner.saveGroupsToA3(payload, note);
      }
    },

    setView(mode) {
      if (mode === 'room') mode = 'all';
      viewMode = mode;
      filterValue = '';
      selectedBlock = null;
      closeRoomPopover();
      ['all', 'teacher', 'class', 'student'].forEach(m => {
        const el = document.getElementById('btnView_' + m);
        if (!el) return;
        el.className = (m === mode)
          ? 'px-3 py-1.5 rounded-md font-bold bg-indigo-600 text-white shadow-sm whitespace-nowrap'
          : 'px-3 py-1.5 rounded-md font-medium text-slate-600 hover:bg-slate-200/70 whitespace-nowrap';
      });
      const hintToggleWrap = document.getElementById('schOrigHintToggleWrap');
      if (hintToggleWrap) {
        hintToggleWrap.classList.toggle('hidden', mode !== 'all' && mode !== 'teacher');
      }
      this.refreshFilterOptions();
      this.render();
    },

    refreshFilterOptions() {
      const sel = document.getElementById('filterSelect');
      if (!sel) return;
      sel.classList.remove('hidden');

      if (viewMode === 'all') {
        const opts = getHighlightOptions();
        if (highlightTarget && !opts.includes(highlightTarget)) highlightTarget = '';
        sel.innerHTML = `<option value="">總課表（無標示）</option>` +
          opts.map(t => `<option value="${escapeHtml(t)}">★ ${escapeHtml(t)}</option>`).join('');
        sel.value = highlightTarget;
        styleFilterSelectForMode();
        return;
      }

      if (viewMode === 'class') {
        const classes = getAllClassesCatalog();
        if (!classes.includes(filterValue)) filterValue = classes[0] || '';
        sel.innerHTML = classes.length
          ? classes.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(formatClassLabel(c))}</option>`).join('')
          : `<option value="">（尚無班級資料）</option>`;
        sel.value = filterValue;
        styleFilterSelectForMode();
        return;
      }

      if (viewMode === 'student') {
        const stus = getAllStudentsCatalog();
        const labels = stus.map(s => s.label);
        if (!labels.includes(filterValue)) filterValue = labels[0] || '';
        sel.innerHTML = stus.length
          ? stus.map(s => {
              const clsTxt = s.class ? `${formatClassLabel(s.class)} ` : '';
              return `<option value="${escapeHtml(s.label)}">${escapeHtml(clsTxt + s.name)}</option>`;
            }).join('')
          : `<option value="">（尚無學生資料）</option>`;
        sel.value = filterValue;
        styleFilterSelectForMode();
        return;
      }

      const items = getOrderedTeacherSheetKeys();
      if (!items.includes(filterValue)) filterValue = items[0] || '';
      sel.innerHTML = items.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
      sel.value = filterValue;
      styleFilterSelectForMode();
    },

    setFilter(val) {
      this.onFilterChange(val);
    },

    onFilterChange(val) {
      if (viewMode === 'all') {
        highlightTarget = val || '';
        styleFilterSelectForMode();
        this.render();
        return;
      }
      filterValue = val;
      selectedBlock = null;
      this.render();
    },

    moveCode(groupIdx, fromCode, toCode) {
      if (!fromCode || fromCode === toCode) return;
      const g = groups[groupIdx];
      if (!g) return;
      if (g._codes.includes(toCode)) {
        return showToast('info', '已在該節次', `${g.name} 已經在 ${DAYS[Number(toCode[0])]}第${toCode[1]}節`);
      }
      pushUndo();
      g._codes = g._codes.filter(c => c !== fromCode);
      g._codes.push(toCode);
      g._codes.sort();
      markDirty();
      this.render();
      showToast('success', '已移動', `${g.name}：${DAYS[Number(fromCode[0])]}${fromCode[1]} → ${DAYS[Number(toCode[0])]}${toCode[1]}`);
    },

    addCodeToGroup(groupIdx, toCode) {
      const g = groups[groupIdx];
      if (!g) return;
      if (g._codes.includes(toCode)) return;
      pushUndo();
      g._codes.push(toCode);
      g._codes.sort();
      markDirty();
      this.render();
      showToast('success', '已排入', `${g.name} → ${DAYS[Number(toCode[0])]}第${toCode[1]}節`);
    },

    removeCode(groupIdx, code) {
      const g = groups[groupIdx];
      if (!g || !code) return;
      pushUndo();
      g._codes = g._codes.filter(c => c !== code);
      if (selectedBlock && selectedBlock.groupIdx === groupIdx && selectedBlock.code === code) {
        selectedBlock = null;
      }
      markDirty();
      this.render();
      showToast('info', '已移回未排', `${g.name}（${DAYS[Number(code[0])]}第${code[1]}節）已移回未排池`);
    },

    returnSelectedToUnplaced() {
      if (selectedBlock && selectedBlock.code) {
        this.removeCode(selectedBlock.groupIdx, selectedBlock.code);
      }
    },

    executePrint() {
      this.runPrintAction('current');
    },

    printMasterAll(targetHl) {
      const title = `${getSchoolName()} ${getSemesterText()} 異想教室總課表`;
      const term = getTermCode();
      const fileTitle = targetHl
        ? `${term}_異想教室總課表_醒目_${targetHl}`
        : `${term}_異想教室總課表`;
      triggerInPlacePrint(buildMasterPrintPageHtml(title, targetHl || ''), fileTitle);
    },

    // 第 1 頁：無標示乾淨總課表；第 2～7 頁：常態教師、支持性服務、巡迴輔導各自淡黃底打亮（無星號）
    printMasterBundle7() {
      const title = `${getSchoolName()} ${getSemesterText()} 異想教室總課表`;
      const term = getTermCode();
      const targets = getOrderedTeacherSheetKeys();
      const pages = [
        buildMasterPrintPageHtml(title, ''),
        ...targets.map(t => buildMasterPrintPageHtml(title, t))
      ].join('');
      triggerInPlacePrint(pages, `${term}_異想教室總課表_含${targets.length}師醒目版`);
    },

    printAllHighlightedMasters() {
      this.printMasterBundle7();
    },

    printCurrentView() {
      const term = getTermCode();
      if (viewMode === 'all') return this.printMasterAll(highlightTarget);
      if (viewMode === 'teacher') {
        const key = filterValue || '未指定';
        return triggerInPlacePrint(buildTeacherPrintPageHtml(key), `${term}_教師課表_${key}`);
      }
      if (viewMode === 'class') {
        const cls = filterValue;
        if (!cls) return showToast('info', '尚無班級資料', '');
        return triggerInPlacePrint(buildClassNoticePageHtml(cls, false), `${term}_班級排課通知單_${formatClassLabel(cls)}`);
      }
      if (viewMode === 'student') {
        const stus = getAllStudentsCatalog();
        const target = stus.find(s => s.label === filterValue) || stus[0];
        if (!target) return showToast('info', '尚無學生資料', '');
        return triggerInPlacePrint(buildStudentPrintPageHtml(target), `${term}_學生個人課表_${target.label}`);
      }
    },

    printAllTeachers() {
      const teacherKeys = getOrderedTeacherSheetKeys();
      if (!teacherKeys.length) return showToast('info', '尚無教師資料', '');
      const pages = teacherKeys.map(k => buildTeacherPrintPageHtml(k)).join('');
      triggerInPlacePrint(pages, `${getTermCode()}_教師課表_全部教師`);
    },

    printAllRooms() {
      const rooms = [...new Set(groups.map(g => g.room).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
      if (!rooms.length) return showToast('info', '尚無教室資料', '');
      const pages = rooms.map(r => buildRoomPrintPageHtml(r)).join('');
      triggerInPlacePrint(pages, `${getTermCode()}_教室課表_全部教室`);
    },

    printAllClasses() {
      const classes = getAllClassesCatalog();
      if (!classes.length) return showToast('info', '尚無班級資料可列印', '');
      const pages = classes.map(cls => buildClassNoticePageHtml(cls, false)).join('');
      triggerInPlacePrint(pages, `${getTermCode()}_班級排課通知單_全部`);
    },

    printAllStudents() {
      const stus = getAllStudentsCatalog();
      if (!stus.length) return showToast('info', '尚無學生資料可列印', '');
      const pages = stus.map(s => buildStudentPrintPageHtml(s)).join('');
      triggerInPlacePrint(pages, `${getTermCode()}_學生個人課表_全部`);
    },

    render() {
      const { issues, conflictIdxSet } = findConflicts(groups);
      renderA4NoticeBar();

      const activeStudentObj = viewMode === 'student'
        ? (getAllStudentsCatalog().find(s => s.label === filterValue) || null)
        : null;

      renderScreenHeader(activeStudentObj);

      let unplacedCount = 0;
      groups.forEach(g => {
        if (viewMode === 'student' && activeStudentObj && !doesGroupIncludeStudent(g, activeStudentObj)) return;
        const target = Number(g.periods) || 0;
        if (g._codes.length < target) unplacedCount++;
      });

      const btnCon = document.getElementById('btnToggleConflicts');
      if (btnCon) {
        btnCon.textContent = `⚠️ 衝堂 (${issues.length})`;
        btnCon.className = 'px-2.5 py-1 rounded-lg border font-bold transition whitespace-nowrap ' +
          (issues.length ? 'bg-rose-50 border-rose-300 text-rose-700 hover:bg-rose-100' : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100');
      }
      const btnUnp = document.getElementById('btnToggleUnplaced');
      if (btnUnp) {
        btnUnp.textContent = `📌 未排 (${unplacedCount})`;
        btnUnp.className = 'px-2.5 py-1 rounded-lg border font-bold transition whitespace-nowrap ' +
          (unplacedCount ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100' : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-100');
      }
      const btnRet = document.getElementById('btnReturnUnplaced');
      const hintEl = document.getElementById('schSelectionHint');
      if (btnRet) {
        const canReturn = Boolean(selectedBlock && selectedBlock.code && viewMode !== 'class');
        btnRet.classList.toggle('hidden', !canReturn);
        if (canReturn) {
          const sg = groups[selectedBlock.groupIdx];
          btnRet.textContent = `↩ 移回未排（${sg ? sg.name : ''}）`;
        }
      }
      if (hintEl) {
        if (viewMode === 'class') {
          hintEl.textContent = '班級排課通知單即時同步 A3 排課（唯讀預覽）';
        } else if (selectedBlock && selectedBlock.code) {
          const sg = groups[selectedBlock.groupIdx];
          hintEl.textContent = `已選「${sg ? sg.name : ''}」→ 點目標節次移動，或點「移回未排」`;
        } else if (selectedBlock) {
          const sg = groups[selectedBlock.groupIdx];
          hintEl.textContent = `已選未排組別「${sg ? sg.name : ''}」→ 點課表節次排入`;
        } else if (viewMode === 'student') {
          hintEl.textContent = '灰底為原班課表（1～8 節）；可直接拖曳或點選抽離組別';
        } else {
          hintEl.textContent = '點卡片移動節次，點右側地點縮寫（如 C/M/E/L）快速換教室';
        }
      }

      const badge = document.getElementById('conflictBadge');
      const panel = document.getElementById('conflictList');
      if (badge) {
        badge.textContent = issues.length ? `衝堂 ${issues.length} 筆` : '✓ 無衝堂';
        badge.className = 'text-xs font-bold px-2.5 py-1 rounded-full ' + (issues.length ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700');
      }
      if (panel) {
        panel.innerHTML = issues.length
          ? issues.map(i => `<div class="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded px-2 py-1"><span class="font-bold">[${i.type}]</span> ${escapeHtml(i.msg)}</div>`).join('')
          : '<div class="text-xs text-emerald-700">目前所有教師、教室、學生皆無同時段衝堂。</div>';
      }

      // 左側未排池
      const unplacedWrap = document.getElementById('unplacedPool');
      if (unplacedWrap) {
        unplacedWrap.innerHTML = '';
        if (selectedBlock && selectedBlock.code && viewMode !== 'class') {
          unplacedWrap.classList.add('bg-amber-50/80', 'ring-2', 'ring-amber-300', 'cursor-pointer');
          const returnBanner = document.createElement('button');
          returnBanner.type = 'button';
          returnBanner.className = 'w-full mb-1.5 px-2 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold text-center shadow-sm';
          returnBanner.textContent = '↩ 點此將已選課程移回未排';
          returnBanner.onclick = e => {
            e.stopPropagation();
            this.removeCode(selectedBlock.groupIdx, selectedBlock.code);
          };
          unplacedWrap.appendChild(returnBanner);
        } else {
          unplacedWrap.classList.remove('bg-amber-50/80', 'ring-2', 'ring-amber-300', 'cursor-pointer');
        }

        groups.forEach((g, idx) => {
          if (viewMode === 'student' && activeStudentObj && !doesGroupIncludeStudent(g, activeStudentObj)) return;
          const target = Number(g.periods) || 0;
          const placed = g._codes.length;
          if (placed >= target) return;
          const pal = teacherPalette(g.teacher);
          const isHl = viewMode === 'all' && isGroupHighlighted(g, highlightTarget);
          const stuHtml = buildStudentRowsScreenHtml(g.students, '');
          const chip = document.createElement('div');
          const isSel = selectedBlock && selectedBlock.groupIdx === idx && selectedBlock.code === null;
          chip.className = `w-full text-left p-2 rounded-lg border text-xs cursor-pointer transition ${isHl ? 'sch-hl-screen shadow-sm' : pal.card} ` +
            (isSel ? 'ring-2 ring-indigo-600 bg-indigo-50 border-indigo-400' : 'hover:brightness-95');
          chip.innerHTML = `
            <div class="flex items-center justify-between gap-1">
              <div class="flex items-center gap-1 min-w-0">
                <span class="w-2 h-2 rounded-full shrink-0 ${pal.dot}"></span>
                <span class="font-bold text-slate-900 truncate">${escapeHtml(g.name)}(${escapeHtml(fullTeacher(g.teacher))})</span>
              </div>
              <div class="flex items-center gap-1 shrink-0">
                ${buildClickableRoomBadge(idx, g)}
                <span class="text-[10px] font-bold text-amber-800 bg-amber-100 px-1 rounded">${placed}/${target}</span>
              </div>
            </div>
            ${stuHtml ? `<div class="mt-1">${stuHtml}</div>` : ''}
          `;
          chip.draggable = true;
          chip.ondragstart = e => {
            e.dataTransfer.setData('text/plain', JSON.stringify({ groupIdx: idx, code: null }));
          };
          chip.onclick = e => {
            e.stopPropagation();
            selectedBlock = isSel ? null : { groupIdx: idx, code: null };
            this.render();
          };
          unplacedWrap.appendChild(chip);
        });

        if (unplacedCount === 0 && !(selectedBlock && selectedBlock.code)) {
          unplacedWrap.innerHTML = viewMode === 'student'
            ? '<div class="text-xs text-slate-400 text-center py-4">該生所屬組別皆已排滿節數</div>'
            : '<div class="text-xs text-slate-400 text-center py-4">全部組別都已排滿節數</div>';
        }
      }

      const tbody = document.getElementById('scheduleBody');
      if (!tbody) return;
      const scheduleTable = tbody.closest('table');
      const classWrap = document.getElementById('schClassPreviewWrap');

      if (viewMode === 'class') {
        if (scheduleTable) scheduleTable.classList.add('hidden');
        if (classWrap) {
          classWrap.classList.remove('hidden');
          if (!filterValue) {
            classWrap.innerHTML = '<div class="text-center text-sm text-slate-500 py-10">目前尚無班級資料可預覽，請先載入資料。</div>';
          } else {
            classWrap.innerHTML = buildClassNoticePageHtml(filterValue, true);
          }
        }
        return;
      }

      if (classWrap) {
        classWrap.classList.add('hidden');
        classWrap.innerHTML = '';
      }
      if (scheduleTable) {
        scheduleTable.classList.remove('hidden');
        scheduleTable.style.tableLayout = 'fixed';
        const ths = scheduleTable.querySelectorAll('thead th');
        if (ths.length === 6) {
          const pWidth = viewMode === 'all' ? '8%' : '10%';
          const dWidth = viewMode === 'all' ? '18.4%' : '18%';
          ths[0].style.width = pWidth;
          for (let i = 1; i <= 5; i++) ths[i].style.width = dWidth;
        }
      }

      // 學生版一律顯示第 1～8 節（補齊原班第 8 節輔導課）；總課表與教師版維持第 1～7 節
      const activePeriods = (viewMode === 'student') ? PERIODS_8 : PERIODS;

      tbody.innerHTML = '';
      activePeriods.forEach(p => {
        const isReadOnlyPeriod = p.id === 8;
        const tr = document.createElement('tr');
        const tdHead = document.createElement('td');
        tdHead.className = 'border border-slate-300 bg-slate-50 px-1 py-1.5 text-center align-middle shrink-0';
        tdHead.innerHTML = `
          <div class="font-bold text-sm text-slate-800 leading-tight mb-0.5">${p.label}</div>
          ${buildThreeLineTimeHtml(p.time, '', '', 'text-[11px] leading-tight text-slate-500 text-center font-medium')}
        `;
        tr.appendChild(tdHead);

        for (let d = 1; d <= 5; d++) {
          const code = `${d}${p.id}`;
          const td = document.createElement('td');
          const alignCls = (viewMode === 'teacher') ? 'align-middle' : 'align-top';
          const baseBg = (viewMode === 'student') ? (isReadOnlyPeriod ? 'bg-slate-100/70' : 'bg-slate-50/70') : 'bg-white';
          td.className = `border border-slate-300 px-2 py-1.5 ${alignCls} h-24 transition-colors ` +
            (!isReadOnlyPeriod && selectedBlock ? 'hover:bg-indigo-50 cursor-pointer ' + baseBg : baseBg);

          if (!isReadOnlyPeriod) {
            td.ondragover = e => { e.preventDefault(); td.classList.add('bg-indigo-100'); };
            td.ondragleave = () => td.classList.remove('bg-indigo-100');
            td.ondrop = e => {
              e.preventDefault();
              td.classList.remove('bg-indigo-100');
              try {
                const data = JSON.parse(e.dataTransfer.getData('text/plain'));
                if (data.code) this.moveCode(data.groupIdx, data.code, code);
                else this.addCodeToGroup(data.groupIdx, code);
              } catch (_) {}
            };
            td.onclick = () => {
              if (!selectedBlock) return;
              if (selectedBlock.code) this.moveCode(selectedBlock.groupIdx, selectedBlock.code, code);
              else this.addCodeToGroup(selectedBlock.groupIdx, code);
              selectedBlock = null;
            };
          }

          // 學生版：格子底部墊入灰色唯讀原班課表（原11～原58）
          if (viewMode === 'student' && activeStudentObj) {
            const origRaw = (activeStudentObj.orig && activeStudentObj.orig[code]) ? activeStudentObj.orig[code] : '';
            const parsedOrig = parseCourseDetail(origRaw);
            const origBox = document.createElement('div');
            origBox.className = 'mb-1 px-1.5 py-0.5 rounded bg-slate-200/60 border border-slate-200/80 text-center select-none pointer-events-none';
            origBox.innerHTML = parsedOrig.subject
              ? `<div class="text-xs font-bold text-slate-600 leading-tight truncate">${escapeHtml(parsedOrig.subject)}</div>
                 <div class="text-[10px] text-slate-500 leading-tight truncate">${escapeHtml(parsedOrig.teacher || '　')}</div>`
              : `<div class="text-[10px] text-slate-400 italic py-0.5">${isReadOnlyPeriod ? '（無第8節）' : '（原班無資料）'}</div>`;
            td.appendChild(origBox);
          }

          const stack = document.createElement('div');
          stack.className = 'flex flex-col gap-1';

          if (!isReadOnlyPeriod) {
            groups.forEach((g, idx) => {
              if (!g._codes.includes(code)) return;
              if (viewMode === 'teacher' && getTeacherSheetKey(g) !== filterValue) return;
              if (viewMode === 'student' && (!activeStudentObj || !doesGroupIncludeStudent(g, activeStudentObj))) return;

              const isSel = selectedBlock && selectedBlock.groupIdx === idx && selectedBlock.code === code;
              const isConflict = conflictIdxSet.has(idx + '_' + code);
              const isHl = viewMode === 'all' && isGroupHighlighted(g, highlightTarget);
              const pal = teacherPalette(g.teacher);
              const rm = resolveGroupLocationChar(g);

              const block = document.createElement('div');
              block.draggable = true;
              const colorCls = isConflict
                ? 'bg-rose-100 border-rose-500 text-rose-900 ring-1 ring-rose-400'
                : (isHl ? 'sch-hl-screen shadow-sm ring-1 ring-yellow-400' : pal.card);
              block.className = `group relative rounded border px-2 py-1 text-xs cursor-move select-none transition ${colorCls} ${isSel ? 'ring-2 ring-indigo-600 shadow-sm' : ''}`;

              if (viewMode === 'teacher') {
                // 教師版：組別＋可點擊地點縮寫（未填顯示「未」）、巡迴輔導加註教師、學生直排置中
                const stuVertHtml = buildStudentVerticalScreenHtml(g.students, code);
                const isItSheet = (filterValue === ITINERANT_KEY);
                block.innerHTML = `
                  <div class="text-center pr-3 pb-1 mb-1 border-b border-current/15">
                    <div class="flex items-center justify-center gap-1 whitespace-nowrap">
                      <span class="font-bold text-[14.5px] leading-snug truncate">${isConflict ? '⚠️' : ''}${escapeHtml(g.name)}</span>
                      ${buildClickableRoomBadge(idx, g)}
                    </div>
                    ${isItSheet ? `<div class="text-xs font-bold text-slate-700 leading-tight mt-0.5">（${escapeHtml(fullTeacher(g.teacher))}）</div>` : ''}
                  </div>
                  ${stuVertHtml ? `<div class="space-y-0.5">${stuVertHtml}</div>` : ''}
                `;
              } else if (viewMode === 'student') {
                // 學生版：清爽可拖曳卡片（移除多餘的「同組 X 人」字樣）
                block.innerHTML = `
                  <div class="flex items-center justify-between gap-1 pr-3.5">
                    <div class="flex items-center gap-1 min-w-0">
                      <span class="w-2 h-2 rounded-full shrink-0 ${isConflict ? 'bg-rose-600' : pal.dot}"></span>
                      <span class="font-bold text-[13px] leading-tight truncate">${isConflict ? '⚠️' : ''}${escapeHtml(g.name)}</span>
                    </div>
                    ${rm ? `<span class="text-[10px] font-bold px-1 rounded bg-white/90 border border-current/20 shrink-0">${escapeHtml(rm)}</span>` : ''}
                  </div>
                  <div class="text-[11px] opacity-85 truncate mt-0.5">${escapeHtml(fullTeacher(g.teacher))}</div>
                `;
              } else {
                // 總課表：色點＋組別(教師全名)＋可點擊地點縮寫（未填顯示「未」）；學生兩人一行置中留白
                const stuHtml = buildStudentRowsScreenHtml(g.students, code);
                block.innerHTML = `
                  <div class="flex items-center justify-between gap-1 pr-3.5">
                    <div class="flex items-center gap-1 min-w-0">
                      <span class="w-2 h-2 rounded-full shrink-0 ${isConflict ? 'bg-rose-600' : pal.dot}"></span>
                      <span class="font-bold leading-tight truncate">${isConflict ? '⚠️' : ''}${escapeHtml(g.name)}(${escapeHtml(fullTeacher(g.teacher))})</span>
                    </div>
                    ${buildClickableRoomBadge(idx, g)}
                  </div>
                  ${stuHtml ? `<div class="mt-0.5">${stuHtml}</div>` : ''}
                `;
              }

              const rmBtn = document.createElement('button');
              rmBtn.type = 'button';
              rmBtn.title = '移回未排';
              rmBtn.className = 'no-print absolute top-0.5 right-0.5 w-4 h-4 rounded flex items-center justify-center text-[11px] leading-none text-slate-400 hover:text-rose-700 hover:bg-rose-100/90 transition';
              rmBtn.textContent = '×';
              rmBtn.onclick = e => {
                e.stopPropagation();
                this.removeCode(idx, code);
              };
              block.appendChild(rmBtn);

              block.ondragstart = e => {
                e.stopPropagation();
                e.dataTransfer.setData('text/plain', JSON.stringify({ groupIdx: idx, code }));
              };
              block.onclick = e => {
                e.stopPropagation();
                selectedBlock = isSel ? null : { groupIdx: idx, code };
                this.render();
              };
              stack.appendChild(block);
            });
          }

          td.appendChild(stack);
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      });
    }
  };

  function mountBaseShellIfNeeded() {
    if (document.getElementById('scheduleBody')) return;
    document.body.className = 'bg-slate-100 text-slate-800 h-screen flex flex-col overflow-hidden text-sm';
    const host = document.getElementById('app') || document.getElementById('scheduleApp') || document.body;
    if (host !== document.body) {
      host.className = 'h-screen flex flex-col overflow-hidden';
    }
    host.innerHTML = `
      <header class="no-print bg-white border-b border-slate-200 px-3 sm:px-4 py-2 shrink-0 shadow-sm z-20">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            <span class="inline-block w-2 h-6 bg-indigo-600 rounded-sm shrink-0"></span>
            <h1 class="text-base sm:text-lg font-bold text-slate-900 truncate">異想教室智慧排課</h1>
            <span id="statusBadge" class="text-xs font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 shrink-0">讀取中...</span>
          </div>
          <div class="flex flex-wrap items-center gap-1.5 text-xs sm:text-sm">
            <div class="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
              <button id="btnView_all" type="button" onclick="SchApp.setView('all')" class="px-3 py-1.5 rounded-md font-bold bg-indigo-600 text-white shadow-sm whitespace-nowrap">總課表</button>
              <button id="btnView_teacher" type="button" onclick="SchApp.setView('teacher')" class="px-3 py-1.5 rounded-md font-medium text-slate-600 hover:bg-slate-200/70 whitespace-nowrap">教師課表</button>
              <button id="btnView_room" type="button" onclick="SchApp.setView('room')" class="hidden">教室版</button>
            </div>
            <select id="filterSelect" onchange="SchApp.onFilterChange(this.value)" class="border border-slate-300 bg-white rounded-lg px-2 py-1.5 text-xs sm:text-sm font-medium max-w-[148px] truncate"></select>
            <button type="button" onclick="SchApp.undoLast()" class="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium whitespace-nowrap">↺ 返回</button>
            <button type="button" onclick="SchApp.loadData(true)" class="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium whitespace-nowrap">🔄 讀取</button>
            <button id="btnSave" type="button" onclick="SchApp.saveToA3()" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-sm whitespace-nowrap">💾 存檔</button>
          </div>
        </div>
      </header>

      <div class="flex-1 flex overflow-hidden">
        <aside class="no-print w-56 sm:w-64 bg-white border-r border-slate-200 flex flex-col shrink-0 h-full overflow-hidden">
          <div class="p-2.5 border-b border-slate-200 bg-slate-50/70 shrink-0 max-h-[38%] flex flex-col overflow-hidden">
            <div class="flex items-center justify-between mb-1.5">
              <span class="text-xs font-bold text-slate-700">⚠️ 衝堂檢查</span>
              <span id="conflictBadge" class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">0</span>
            </div>
            <div id="conflictList" class="overflow-y-auto space-y-1 text-xs pr-0.5"></div>
          </div>
          <div class="flex-1 flex flex-col overflow-hidden p-2.5">
            <div class="text-xs font-bold text-slate-700 mb-1.5 shrink-0">📌 未排滿節數池（可拖曳／點選）</div>
            <div id="unplacedPool" class="flex-1 overflow-y-auto space-y-1.5 pr-0.5 rounded-lg transition"></div>
          </div>
        </aside>

        <main class="flex-1 overflow-auto p-2.5 sm:p-3">
          <table class="w-full border-collapse bg-white border border-slate-300 shadow-sm min-w-[680px]">
            <thead>
              <tr class="bg-slate-100 text-slate-800 text-xs sm:text-sm">
                <th class="border border-slate-300 py-2 px-1 text-center w-[6%]">節次</th>
                <th class="border border-slate-300 py-2 px-1 text-center w-[18.8%]">週一</th>
                <th class="border border-slate-300 py-2 px-1 text-center w-[18.8%]">週二</th>
                <th class="border border-slate-300 py-2 px-1 text-center w-[18.8%]">週三</th>
                <th class="border border-slate-300 py-2 px-1 text-center w-[18.8%]">週四</th>
                <th class="border border-slate-300 py-2 px-1 text-center w-[18.8%]">週五</th>
              </tr>
            </thead>
            <tbody id="scheduleBody"></tbody>
          </table>
        </main>
      </div>

      <div id="toast" class="no-print fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-sm z-50 hidden">
        <div id="toastBox" class="rounded-xl shadow-lg border px-4 py-3 text-sm flex items-start gap-2.5">
          <span id="toastIcon" class="text-lg leading-none mt-0.5">✅</span>
          <div class="flex-1">
            <div id="toastTitle" class="font-bold"></div>
            <div id="toastMsg" class="mt-0.5 leading-relaxed"></div>
          </div>
          <button type="button" onclick="SchApp.hideToast()" class="text-slate-400 hover:text-slate-600 text-xl leading-none">&times;</button>
        </div>
      </div>
    `;
  }

  function boot() {
    mountBaseShellIfNeeded();
    injectEnhancedUI();
    SchApp.loadData(false);
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
