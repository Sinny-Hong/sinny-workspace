(function () {
  const DAYS = ['', '週一', '週二', '週三', '週四', '週五'];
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

  let groups = [];
  let viewMode = 'all'; // all | teacher | room | class | student
  let filterValue = '';
  let highlightTarget = ''; // '' = 不標示, or teacher full name / '巡迴輔導' / '支持性服務'
  let showOrigSubjectHint = false; // 總課表／教師版括號顯示學生原班科目開關
  let selectedBlock = null; // { groupIdx, code } (code === null means from unplaced pool)
  let isDirty = false;
  let undoStack = [];
  let toastTimer = null;
  let versionCode = '';
  let sidebarOpen = window.innerWidth >= 768;
  let sidebarSection = 'all'; // all | conflicts | unplaced
  let sidebarEl = null;

  // A5 原班課表底圖（唯讀）
  let a5State = {
    status: 'idle', // idle | loading | loaded | empty | error
    errorMsg: '',
    version: '',
    specialTeamText: '',
    contactInfoText: '',
    groupsDict: {},
    students: [] // [{ class, name, label, tutor, counselor, orig: { '11': '科目\n教師', ... } }]
  };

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
    return t === SUPPORT_KEY || t.includes('支持') || g.subject === '訓練';
  }

  function getTeacherSheetKey(g) {
    if (isItinerantGroup(g)) return ITINERANT_KEY;
    return String(g.teacher || '').trim();
  }

  function getOrderedTeacherSheetKeys() {
    const regularSet = new Set();
    let hasItinerant = false;
    let hasSupport = false;

    groups.forEach(g => {
      if (isItinerantGroup(g)) {
        hasItinerant = true;
      } else {
        const t = String(g.teacher || '').trim();
        if (!t) return;
        if (t === SUPPORT_KEY) hasSupport = true;
        else regularSet.add(t);
      }
    });

    const list = [...regularSet].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
    if (hasItinerant) list.push(ITINERANT_KEY);
    if (hasSupport) list.push(SUPPORT_KEY);
    return list;
  }

  function getHighlightOptions() {
    const regularSet = new Set();
    groups.forEach(g => {
      if (isItinerantGroup(g) || isSupportGroup(g)) return;
      const t = String(g.teacher || '').trim();
      if (t) regularSet.add(t);
    });
    const list = [...regularSet].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
    list.push(ITINERANT_KEY);
    list.push(SUPPORT_KEY);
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
    const dict = a5State.groupsDict || {};
    const entries = dict[String(g.name || '').trim()] || [];
    if (entries.length && entries[0].location) return shortRoom(entries[0].location);
    return '';
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ---- A5 原班課表解析與比對工具 ----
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

  function normalizeA5Data(raw) {
    const emptyState = {
      status: 'empty',
      errorMsg: '',
      version: '',
      specialTeamText: '',
      contactInfoText: '',
      groupsDict: {},
      students: []
    };
    if (!raw) return emptyState;

    const rawList = Array.isArray(raw) ? raw : (raw.students || raw.rows || raw.data || []);
    const students = [];

    (rawList || []).forEach(item => {
      if (!item || typeof item !== 'object') return;
      const cls = normalizeClassCode(item.class || item.className || item['班級'] || (item._resolved_info && item._resolved_info.class) || '');
      const name = String(item.name || item.studentName || item['姓名'] || (item._resolved_info && item._resolved_info.name) || '').trim();
      if (!name || name === '姓名') return;
      const tutor = String(item.tutor || item.homeroomTeacher || item['導師'] || (item._resolved_info && item._resolved_info.tutor) || '').trim();
      const counselor = String(item.counselor || item.caseTeacher || item['輔導教師'] || item['個管'] || (item._resolved_info && item._resolved_info.counselor) || '').trim();
      const orig = {};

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

      const label = String(item.label || `${cls}${name}`).replace(/\s+/g, '').trim();
      students.push({ class: cls, name, label, tutor, counselor, orig });
    });

    const version = String((!Array.isArray(raw) && (raw.version || raw.versionString || raw.versionCode || raw['版本代號'])) || '').trim();
    const specialTeamText = String((!Array.isArray(raw) && (raw.specialTeamText || raw.specialTeam || raw['專團'])) || '').trim();
    const contactInfoText = String((!Array.isArray(raw) && (raw.contactInfoText || raw.contactInfo || raw['聯絡資訊'])) || '').trim();
    const groupsDict = (!Array.isArray(raw) && (raw.groupsDict || raw.specialEdGroupsDict)) || {};

    return {
      status: students.length ? 'loaded' : 'empty',
      errorMsg: '',
      version,
      specialTeamText,
      contactInfoText,
      groupsDict,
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

  function shortOrigSubject(subject) {
    const s = String(subject || '').trim();
    if (!s) return '';
    if (s.includes('國文') || s === '國語') return '國';
    if (s.includes('英語') || s.includes('英文')) return '英';
    if (s.includes('數學')) return '數';
    if (s.includes('歷史')) return '歷';
    if (s.includes('地理')) return '地';
    if (s.includes('公民')) return '公';
    if (s.includes('社會')) return '社';
    if (s.includes('理化')) return '理';
    if (s.includes('生物')) return '生';
    if (s.includes('地科') || s.includes('地球')) return '地科';
    if (s.includes('自然')) return '自';
    if (s.includes('體育')) return '體';
    if (s.includes('健體') || s.includes('健康')) return '健';
    if (s.includes('音樂')) return '音';
    if (s.includes('視覺') || s.includes('美術')) return '美';
    if (s.includes('表演')) return '表';
    if (s.includes('童軍')) return '童';
    if (s.includes('家政')) return '家';
    if (s.includes('輔導')) return '輔';
    if (s.includes('綜合')) return '綜';
    if (s.includes('班會')) return '班';
    if (s.includes('社團')) return '團';
    if (s.includes('資訊') || s.includes('科技') || s.includes('生科')) return '科';
    if (s.includes('本土') || s.includes('閩南') || s.includes('母語')) return '本';
    if (s.includes('彈性')) return '彈';
    return Array.from(s).slice(0, 2).join('');
  }

  function findA5StudentByLabel(label) {
    if (!label || !a5State.students.length) return null;
    const clean = String(label).replace(/\s+/g, '').trim();
    let hit = a5State.students.find(s => s.label === clean || `${s.class}${s.name}` === clean);
    if (hit) return hit;
    const parsed = parseStudentLabelFallback(clean);
    if (parsed.cls && parsed.name) {
      hit = a5State.students.find(s => s.class === parsed.cls && s.name === parsed.name);
      if (hit) return hit;
    }
    const byName = a5State.students.filter(s => s.name === (parsed.name || clean));
    return byName.length === 1 ? byName[0] : null;
  }

  // 取得所有學生清單（優先 A5，並補上僅出現在 A3 的學生，避免未接 A5 時完全空白）
  function getAllStudentsCatalog() {
    const map = new Map();
    a5State.students.forEach(s => {
      const key = s.label || `${s.class}${s.name}`;
      map.set(key, s);
    });
    groups.forEach(g => {
      (g.students || []).forEach(lbl => {
        const clean = String(lbl || '').replace(/\s+/g, '').trim();
        if (!clean) return;
        if (findA5StudentByLabel(clean) || map.has(clean)) return;
        const p = parseStudentLabelFallback(clean);
        map.set(p.label, {
          class: p.cls,
          name: p.name,
          label: p.label,
          tutor: '',
          counselor: '',
          orig: {}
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

  function getStudentOrigSubjectShort(label, code) {
    if (!code) return '';
    const stu = findA5StudentByLabel(label);
    if (!stu || !stu.orig || !stu.orig[code]) return '';
    const parsed = parseCourseDetail(stu.orig[code]);
    return shortOrigSubject(parsed.subject);
  }

  function formatStudentWithOptionalOrig(label, code) {
    if (!showOrigSubjectHint || !code) return label;
    const shortSubj = getStudentOrigSubjectShort(label, code);
    return shortSubj ? `${label}(${shortSubj})` : label;
  }

  // ---- table-class / table-student 專用配色與簡稱規則 ----
  function getClassDotColor(subject) {
    const s = String(subject || '');
    if (s.includes('國文') || s.includes('國')) return '#dc2626'; // 紅
    if (s.includes('英語') || s.includes('英文') || s.includes('英')) return '#1e40af'; // 藍
    if (s.includes('數學') || s.includes('數')) return '#15803d'; // 綠
    if (s.includes('生活') || s.includes('訓練') || s.includes('社交') || s.includes('自閉') || s.includes('溝通') || s.includes('生管') || s.includes('社巧')) {
      return '#6d28d9'; // 紫
    }
    return '#b45309'; // 琥珀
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

  // 節次時間統一轉為三行置中顯示（10:10 / ～ / 10:55）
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

  function buildStudentRowsScreenHtml(studentList, code) {
    const list = (studentList || []).filter(Boolean);
    if (!list.length) return '';
    return `<div class="w-[92%] mx-auto grid grid-cols-2 gap-x-1 gap-y-0 text-center text-[11px] leading-tight opacity-95">` +
      list.map(st => {
        const display = formatStudentWithOptionalOrig(st, code);
        return `<span class="truncate whitespace-nowrap">${escapeHtml(display)}</span>`;
      }).join('') +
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

  function injectEnhancedUI() {
    // 1. 動態注入 A4 純淨列印樣式 ＋ table-class / table-student 公文版面樣式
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

        /* 班級通知單與學生個人課表：嚴格復刻 table-class.html / table-student.html 公文風 */
        .sch-official-doc {
          font-family: "DFKai-SB", "標楷體", "BiauKai", "Noto Serif TC", serif !important;
          color: #000;
          line-height: 1.35;
          background: #fff;
          position: relative;
          box-sizing: border-box;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
        }
        .sch-preview-paper {
          width: 210mm;
          min-height: 296mm;
          padding: 12mm 15mm;
          margin: 12px auto;
          box-shadow: 0 6px 20px rgba(15, 23, 42, 0.14);
          border: 1px solid #cbd5e1;
        }
        .sch-doc-title {
          text-align: center;
          font-size: 27px;
          font-weight: bold;
          line-height: 1.1;
          letter-spacing: 2.5px;
          margin-bottom: 2px;
          padding: 0 54px;
        }
        .sch-doc-subtitle {
          text-align: center;
          font-size: 18.5px;
          line-height: 1.15;
          margin-bottom: 6px;
          font-weight: bold;
          letter-spacing: 1px;
        }
        .sch-doc-receipt-stamp {
          position: absolute;
          top: 12mm;
          right: 15mm;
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
          margin-bottom: 10px;
          font-size: 17px;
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
          margin-bottom: auto;
        }
        .sch-official-table th, .sch-official-table td {
          border: 2px solid #000;
          text-align: center;
          vertical-align: middle;
          box-sizing: border-box;
          padding: 0;
        }
        .sch-official-table th {
          height: 38px;
          background-color: #f8fafc !important;
          font-size: 16.5px;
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
        /* 班級版固定物理三軌：原班科目 25px / 原班教師 17px / 最多三列抽離清單 51px (總 93px) */
        .sch-class-cell-wrap {
          height: 93px;
          display: grid;
          grid-template-rows: 25px 17px 51px;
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
          height: 51px;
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
        .sch-ext-bullet {
          flex: 0 0 auto;
          font-size: 10px;
          line-height: 1;
        }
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
        .sch-ext-loc {
          font-size: 11px;
          letter-spacing: -0.25px;
        }
        /* 學生版固定三軌 84px（對應 table-student.html） */
        .sch-stu-cell-wrap {
          height: 84px;
          display: grid;
          grid-template-rows: 24px 18px 32px;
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
          font-size: 13.5px;
          line-height: 1.18;
          margin-top: 4px;
          text-align: left;
        }
        .sch-footer-ver {
          font-size: 14px;
          font-weight: bold;
          margin-bottom: 2px;
        }
        .sch-footer-line {
          width: 100%;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }
        .sch-footer-cont {
          box-sizing: border-box;
          padding-left: 5em;
        }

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
          header, aside, #schToolbarBar, #toast, .no-print { display: none !important; }
          .sch-print-page {
            width: 210mm;
            height: 296mm;
            overflow: hidden;
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            background: #fff;
            color: #000;
            page-break-after: always;
            break-after: page;
          }
          .sch-print-master {
            padding: 4mm;
          }
          .sch-print-spacious {
            padding: 10mm 12mm;
          }
          .sch-print-doc {
            padding: 11mm 14mm;
            justify-content: space-between;
          }
          .sch-print-doc .sch-doc-receipt-stamp {
            top: 11mm;
            right: 14mm;
          }
          .sch-print-page:last-child {
            page-break-after: auto;
            break-after: auto;
          }
        }
      `;
      document.head.appendChild(style);
    }

    // 2. 調整畫面上主課表表頭欄寬
    const scheduleBody = document.getElementById('scheduleBody');
    const scheduleTable = scheduleBody ? scheduleBody.closest('table') : null;
    if (scheduleTable) {
      scheduleTable.style.tableLayout = 'fixed';
      const ths = scheduleTable.querySelectorAll('thead th');
      if (ths.length === 6) {
        ths[0].style.width = '8%';
        for (let i = 1; i <= 5; i++) ths[i].style.width = '18.4%';
      }
      // 在主課表旁建立「班級版公文預覽」與「A5 狀態提醒列」容器
      if (!document.getElementById('schA5NoticeBar')) {
        const notice = document.createElement('div');
        notice.id = 'schA5NoticeBar';
        notice.className = 'no-print hidden mb-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 flex items-center justify-between gap-2';
        scheduleTable.parentElement.insertBefore(notice, scheduleTable);
      }
      if (!document.getElementById('schClassPreviewWrap')) {
        const wrap = document.createElement('div');
        wrap.id = 'schClassPreviewWrap';
        wrap.className = 'hidden w-full overflow-x-auto pb-6';
        scheduleTable.parentElement.insertBefore(wrap, scheduleTable.nextSibling);
      }
    }

    // 3. 正式啟用「班級版(導師)」與「學生版(個人)」視圖切換按鈕
    const btnRoom = document.getElementById('btnView_room');
    if (btnRoom && btnRoom.parentElement && !document.getElementById('btnView_class')) {
      const makeViewBtn = (id, mode, label) => {
        const b = document.createElement('button');
        b.id = id;
        b.type = 'button';
        b.textContent = label;
        b.className = 'px-3 py-1.5 rounded-md font-medium text-slate-600 hover:bg-slate-200/70 whitespace-nowrap';
        b.onclick = () => SchApp.setView(mode);
        return b;
      };
      btnRoom.parentElement.appendChild(makeViewBtn('btnView_class', 'class', '班級版(導師)'));
      btnRoom.parentElement.appendChild(makeViewBtn('btnView_student', 'student', '學生版(個人)'));
    }

    // 4. 尋找左側側邊欄容器（包含 unplacedPool 與 conflictList）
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

    // 5. 在 header 下方注入極簡單行控制列（衝堂/未排、原班科目括號開關、移回未排、單顆展開式列印按鈕）
    const header = document.querySelector('header');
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
          <label id="schOrigHintToggleWrap" class="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-medium cursor-pointer select-none whitespace-nowrap transition" title="在總課表與教師版的學生姓名後方括號顯示該節原班科目">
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
          <div id="schPrintMenu" class="hidden absolute right-0 top-full mt-1 w-60 bg-white border border-slate-200 rounded-xl shadow-xl py-1 z-50 text-xs text-slate-800">
            <button type="button" onclick="SchApp.runPrintAction('current')" class="w-full text-left px-3 py-2 hover:bg-indigo-50 hover:text-indigo-700 font-medium">
              列印本頁（目前畫面）
            </button>
            <button type="button" onclick="SchApp.runPrintAction('all')" class="w-full text-left px-3 py-2 hover:bg-indigo-50 hover:text-indigo-700 font-medium">
              列印總課表（A4 直式 1 頁）
            </button>
            <button type="button" onclick="SchApp.runPrintAction('allHighlightedMasters')" class="w-full text-left px-3 py-2 hover:bg-amber-50 hover:text-amber-800 font-medium">
              列印所有教師醒目版總課表
            </button>
            <div class="my-1 border-t border-slate-100"></div>
            <button type="button" onclick="SchApp.runPrintAction('allTeachers')" class="w-full text-left px-3 py-2 hover:bg-indigo-50 hover:text-indigo-700 font-medium">
              列印所有教師（一人一頁）
            </button>
            <button type="button" onclick="SchApp.runPrintAction('allRooms')" class="w-full text-left px-3 py-2 hover:bg-indigo-50 hover:text-indigo-700 font-medium">
              列印所有教室（一間一頁）
            </button>
            <div class="my-1 border-t border-slate-100"></div>
            <button type="button" onclick="SchApp.runPrintAction('allClasses')" class="w-full text-left px-3 py-2 hover:bg-emerald-50 hover:text-emerald-700 font-medium">
              列印所有班級通知單（一班一頁）
            </button>
            <button type="button" onclick="SchApp.runPrintAction('allStudents')" class="w-full text-left px-3 py-2 hover:bg-emerald-50 hover:text-emerald-700 font-medium">
              列印所有學生個人課表（一人一頁）
            </button>
          </div>
        </div>
      `;
      header.insertAdjacentElement('afterend', bar);

      document.addEventListener('click', (e) => {
        const wrap = document.getElementById('schPrintMenuWrap');
        const menu = document.getElementById('schPrintMenu');
        if (menu && !menu.classList.contains('hidden') && wrap && !wrap.contains(e.target)) {
          menu.classList.add('hidden');
        }
      });
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          const menu = document.getElementById('schPrintMenu');
          if (menu) menu.classList.add('hidden');
        }
      });
    }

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

  function renderA5NoticeBar() {
    const bar = document.getElementById('schA5NoticeBar');
    if (!bar) return;
    const needsA5 = (viewMode === 'class' || viewMode === 'student' || showOrigSubjectHint);
    if (!needsA5 || a5State.status === 'loaded') {
      bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');
    if (a5State.status === 'loading') {
      bar.innerHTML = `<span>⏳ 正在讀取 A5 原班課表底圖...</span>`;
    } else if (a5State.status === 'error') {
      bar.innerHTML = `<span>⚠️ 尚未接通 A5 原班課表（${escapeHtml(a5State.errorMsg || 'Code.gs 尚未新增 getA5BaseTimetable()')}），目前僅顯示特教抽離課程；不影響 A3 排課與儲存。</span>
        <button type="button" onclick="SchApp.loadA5Base(true)" class="px-2 py-0.5 rounded bg-amber-200 hover:bg-amber-300 text-amber-900 font-bold shrink-0">重試讀取 A5</button>`;
    } else {
      bar.innerHTML = `<span>ℹ️ A5 分頁目前暫無原班課表資料（原11～原58），目前僅顯示特教抽離課程。</span>
        <button type="button" onclick="SchApp.loadA5Base(true)" class="px-2 py-0.5 rounded bg-amber-200 hover:bg-amber-300 text-amber-900 font-bold shrink-0">重新讀取 A5</button>`;
    }
  }

  // ---- 共用列印頁尾（A5 版本代號＋專團＋聯絡資訊） ----
  function buildOfficialFooterHtml() {
    const ver = a5State.version || versionCode || formatVersionNow('');
    const lines = [a5State.specialTeamText, a5State.contactInfoText].filter(Boolean);
    return `
      <div class="sch-doc-footer">
        <div class="sch-footer-ver">版本代號：${escapeHtml(ver)}</div>
        ${lines.map(line => {
          const parts = String(line).replace(/\r\n?/g, '\n').split('\n');
          return `<div class="sch-footer-line">${parts.map((part, idx) => `<div${idx ? ' class="sch-footer-cont"' : ''}>${escapeHtml(part)}</div>`).join('')}</div>`;
        }).join('')}
      </div>
    `;
  }

  function buildPrintStudentsGridHtml(studentList, fontSizePx, lineHeightPx, code) {
    const list = (studentList || []).filter(Boolean);
    if (!list.length) return '';
    return `<div style="width:92%;margin:0 auto;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:3px;row-gap:0;text-align:center;font-size:${fontSizePx}px;line-height:${lineHeightPx}px;color:#000;">` +
      list.map(st => {
        const display = formatStudentWithOptionalOrig(st, code);
        return `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%;">${escapeHtml(display)}</span>`;
      }).join('') +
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

  // 1. 總課表（all）：A4 直式 1 頁、節次欄 8%（週一～五各 18.4%）、時間三行置中、教師全名、淡黃螢光筆打亮（無星號）
  function buildMasterPrintPageHtml(title, activeHighlight) {
    const AVAILABLE_BODY_MM = 269.5;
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
      let rowCells = `<td style="border:1px solid #000;text-align:center;vertical-align:middle;width:8%;padding:1px;font-weight:bold;color:#000;">
        <div style="font-size:11.5px;line-height:1.2;white-space:nowrap;margin-bottom:1.5px;">${p.label}</div>
        ${buildThreeLineTimeHtml(p.time, '9.5px', '1.08')}
      </td>`;

      for (let d = 1; d <= 5; d++) {
        const code = `${d}${p.id}`;
        const cellGroups = groups.filter(g => g._codes.includes(code));
        const itemsHtml = cellGroups.map((g, gIdx) => {
          const pal = teacherPalette(g.teacher);
          const rm = resolveGroupLocationChar(g);
          const isHl = isGroupHighlighted(g, activeHighlight);
          const stuHtml = buildPrintStudentsGridHtml(g.students, 10, 11.5, code);
          const hlClass = isHl ? 'sch-hl-print' : '';
          const hlStyle = isHl
            ? 'background-color:#fff7ae !important;-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important;padding:1px 2.5px;margin-left:-2px;margin-right:-2px;border-radius:2px;'
            : '';
          const sepStyle = gIdx > 0 ? 'margin-top:2px;padding-top:1.5px;border-top:0.5px dotted #94a3b8;' : '';

          return `<div class="${hlClass}" style="${sepStyle}${hlStyle}">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:2px;font-size:10.5px;line-height:12px;font-weight:bold;color:#000;white-space:nowrap;">
              <span style="display:flex;align-items:center;gap:2.5px;min-width:0;overflow:hidden;">
                <span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:${pal.printDot};flex-shrink:0;"></span>
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(g.name)}(${escapeHtml(fullTeacher(g.teacher))})</span>
              </span>
              ${rm ? `<span style="font-size:10px;line-height:11px;font-weight:bold;flex-shrink:0;margin-left:2px;">${escapeHtml(rm)}</span>` : ''}
            </div>
            ${stuHtml}
          </div>`;
        }).join('');

        rowCells += `<td style="border:1px solid #000;vertical-align:top;width:18.4%;padding:1.5px 4.5px;overflow:hidden;">${itemsHtml}</td>`;
      }
      tbodyHtml += `<tr style="height:${hMm}mm;">${rowCells}</tr>`;
    });

    const verText = a5State.version || versionCode || formatVersionNow('');
    const hlBadge = activeHighlight
      ? `<span class="sch-hl-print" style="background-color:#fff7ae !important;border:1px solid #ca8a04;border-radius:3px;padding:0.5px 6px;margin-left:8px;font-size:12px;font-weight:bold;color:#000;">醒目：${escapeHtml(activeHighlight)}</span>`
      : '';

    return `
      <div class="sch-print-page sch-print-master" style="font-family:'Microsoft JhengHei','Noto Sans TC',sans-serif;">
        <div style="height:10mm;display:flex;align-items:flex-end;justify-content:space-between;gap:8px;padding-bottom:1.5mm;box-sizing:border-box;white-space:nowrap;">
          <div style="font-size:15px;font-weight:bold;line-height:1.2;color:#000;white-space:nowrap;display:flex;align-items:center;">
            <span>${escapeHtml(title)}</span>${hlBadge}
          </div>
          <div style="font-size:9.5px;line-height:1.2;color:#333;white-space:nowrap;">版本：${escapeHtml(verText)}</div>
        </div>
        <table style="width:100%;height:277mm;border-collapse:collapse;table-layout:fixed;border:1.5px solid #000;">
          <thead>
            <tr style="height:7.5mm;font-size:12px;font-weight:bold;color:#000;">
              <th style="border:1px solid #000;width:8%;padding:1px;">節次</th>
              <th style="border:1px solid #000;width:18.4%;padding:1px;">週一</th>
              <th style="border:1px solid #000;width:18.4%;padding:1px;">週二</th>
              <th style="border:1px solid #000;width:18.4%;padding:1px;">週三</th>
              <th style="border:1px solid #000;width:18.4%;padding:1px;">週四</th>
              <th style="border:1px solid #000;width:18.4%;padding:1px;">週五</th>
            </tr>
          </thead>
          <tbody>${tbodyHtml}</tbody>
        </table>
      </div>
    `;
  }

  // 2. 教師版（teacher）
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

    const rowHeightMm = (245.5 / PERIODS.length).toFixed(2);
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

    const verText = a5State.version || versionCode || formatVersionNow('');
    const mainTitle = '臺南市立新市國民中學 115學年度第一學期 異想教室教師課表';
    return `
      <div class="sch-print-page sch-print-spacious" style="font-family:'Microsoft JhengHei','Noto Sans TC',sans-serif;">
        <div style="height:19.5mm;display:flex;flex-direction:column;justify-content:space-between;padding-bottom:2.5mm;box-sizing:border-box;">
          <div style="font-size:19.5px;font-weight:bold;line-height:1.25;text-align:center;white-space:nowrap;color:#000;letter-spacing:0.5px;">
            ${escapeHtml(mainTitle)}
          </div>
          <div style="display:flex;align-items:baseline;justify-content:space-between;font-size:15.5px;line-height:1.35;color:#000;white-space:nowrap;">
            <span>${headerTeacherHtml}</span>
            <span style="font-size:11.5px;color:#333;">版本：${escapeHtml(verText)}</span>
          </div>
        </div>
        <table style="width:100%;border-collapse:collapse;table-layout:fixed;border:1.5px solid #000;">
          <thead>
            <tr style="height:9.5mm;font-size:14px;font-weight:bold;color:#000;">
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
      </div>
    `;
  }

  // 3. 教室版（room）
  function buildRoomPrintPageHtml(roomName) {
    const rName = roomName || '未指定';
    const roomGroups = groups.filter(g => g.room === roomName);
    const totalPlacedPeriods = roomGroups.reduce((sum, g) => sum + (g._codes ? g._codes.length : 0), 0);
    const rowHeightMm = (245.5 / PERIODS.length).toFixed(2);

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

    const verText = a5State.version || versionCode || formatVersionNow('');
    const mainTitle = '臺南市立新市國民中學 115學年度第一學期 異想教室教室課表';
    return `
      <div class="sch-print-page sch-print-spacious" style="font-family:'Microsoft JhengHei','Noto Sans TC',sans-serif;">
        <div style="height:19.5mm;display:flex;flex-direction:column;justify-content:space-between;padding-bottom:2.5mm;box-sizing:border-box;">
          <div style="font-size:19.5px;font-weight:bold;line-height:1.25;text-align:center;white-space:nowrap;color:#000;letter-spacing:0.5px;">
            ${escapeHtml(mainTitle)}
          </div>
          <div style="display:flex;align-items:baseline;justify-content:space-between;font-size:15.5px;line-height:1.35;color:#000;white-space:nowrap;">
            <span>教室名稱：<b style="font-size:18px;">${escapeHtml(rName)}</b>　<span style="font-size:15.5px;font-weight:bold;">（共 ${totalPlacedPeriods} 節）</span></span>
            <span style="font-size:11.5px;color:#333;">版本：${escapeHtml(verText)}</span>
          </div>
        </div>
        <table style="width:100%;border-collapse:collapse;table-layout:fixed;border:1.5px solid #000;">
          <thead>
            <tr style="height:9.5mm;font-size:14px;font-weight:bold;color:#000;">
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
      </div>
    `;
  }

  // 4. 班級版（給導師）：完全復刻 table-class.html 公文風（標楷體、右上虛線雙聯鋼印、雙欄班級/學生與導師、固定三軌 93px、黃底標籤＋色圓點、A5 頁尾）
  function buildClassNoticePageHtml(classCode, isPreview) {
    const cls = normalizeClassCode(classCode);
    const allStudents = getAllStudentsCatalog();
    const classStudents = allStudents.filter(s => normalizeClassCode(s.class) === cls);

    const tutorName = (classStudents.find(s => s.tutor) || {}).tutor || '未填寫';
    const studentNamesStr = classStudents.map(s => s.name).filter(Boolean).join(' ');
    const displayClassName = formatClassLabel(cls) || '未指定班級';

    // 找原班課表來源（比照 table-class.html，若為 303 可優先查 903，否則找本班任一有原班課表的學生）
    let origSource = null;
    if (cls === '303') {
      origSource = allStudents.find(s => normalizeClassCode(s.class) === '903' && s.orig && Object.keys(s.orig).length > 0);
    }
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

        // 掃描本班所有特教生在此節次被抽離的即時組別（來自目前 groups）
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
          <div class="sch-doc-title">臺南市立新市國民中學</div>
          <div class="sch-doc-subtitle">115學年度第一學期 異想教室排課通知單</div>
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
        ${buildOfficialFooterHtml()}
      </div>
    `;
  }

  // 5. 學生版（個人）列印：完全復刻 table-student.html 公文風（固定三軌 84px＋彩色框印章＋A5 頁尾）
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
          <div class="sch-doc-title" style="padding:0;">臺南市立新市國民中學</div>
          <div class="sch-doc-subtitle" style="margin-bottom:10px;">115學年度第一學期 異想教室個別學生課表</div>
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
        ${buildOfficialFooterHtml()}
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
      if (showOrigSubjectHint && a5State.status !== 'loaded') {
        showToast('info', '尚未載入 A5 原班課表', '請確認 Code.gs 已補上 getA5BaseTimetable() 並更新部署。');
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

    togglePrintMenu(e) {
      if (e) e.stopPropagation();
      const menu = document.getElementById('schPrintMenu');
      if (menu) menu.classList.toggle('hidden');
    },

    closePrintMenu() {
      const menu = document.getElementById('schPrintMenu');
      if (menu) menu.classList.add('hidden');
    },

    runPrintAction(mode) {
      this.closePrintMenu();
      if (mode === 'all') return this.printMasterAll(highlightTarget);
      if (mode === 'allHighlightedMasters') return this.printAllHighlightedMasters();
      if (mode === 'allTeachers') return this.printAllTeachers();
      if (mode === 'allRooms') return this.printAllRooms();
      if (mode === 'allClasses') return this.printAllClasses();
      if (mode === 'allStudents') return this.printAllStudents();
      return this.printCurrentView();
    },

    undoLast() {
      if (undoStack.length === 0) return showToast('info', '沒有可復原的動作', '');
      groups = undoStack.pop();
      selectedBlock = null;
      markDirty();
      this.render();
      showToast('info', '已復原上一步', '');
    },

    loadA5Base(showFeedback) {
      if (!window.google || !google.script || !google.script.run) {
        a5State = { ...a5State, status: 'error', errorMsg: '非 GAS 連線環境' };
        renderA5NoticeBar();
        return;
      }
      a5State.status = 'loading';
      renderA5NoticeBar();
      try {
        google.script.run
          .withSuccessHandler(raw => {
            a5State = normalizeA5Data(raw);
            if (a5State.version && !versionCode) versionCode = a5State.version;
            if (viewMode === 'class' || viewMode === 'student') this.refreshFilterOptions();
            this.render();
            if (showFeedback) {
              if (a5State.status === 'loaded') {
                showToast('success', 'A5 底圖已同步', `已載入 ${a5State.students.length} 位學生原班課表。`);
              } else {
                showToast('info', 'A5 暫無資料', '已連線，但未讀取到原班課表學生列。');
              }
            }
          })
          .withFailureHandler(err => {
            a5State = {
              ...a5State,
              status: 'error',
              errorMsg: (err && err.message) ? err.message : String(err || '讀取失敗')
            };
            this.render();
            if (showFeedback) showToast('info', 'A5 尚未就緒', a5State.errorMsg);
          })
          .getA5BaseTimetable();
      } catch (err) {
        a5State = {
          ...a5State,
          status: 'error',
          errorMsg: 'Code.gs 尚未新增 getA5BaseTimetable()'
        };
        this.render();
      }
    },

    loadData(askConfirm) {
      if (askConfirm && isDirty && !confirm('尚有未儲存的變更，確定要重新讀取並覆蓋嗎？')) return;
      setStatus('讀取 A3授課中...', 'loading');
      google.script.run
        .withSuccessHandler(data => {
          groups = (data.groups || []).map(g => ({
            ...g,
            _codes: parseCodes(g.timeCode)
          }));
          versionCode = data.updatedAt || formatVersionNow('已同步');
          // 若後端已在 getInitialData 夾帶 a5Base，順手先載入
          if (data.a5Base || data.baseTimetable) {
            a5State = normalizeA5Data(data.a5Base || data.baseTimetable);
          }
          selectedBlock = null;
          isDirty = false;
          undoStack = [];
          setStatus('已同步', 'ok');
          this.refreshFilterOptions();
          this.render();
          showToast('success', '讀取完成', `共 ${groups.length} 個組別。`);
          // 同步背景唯讀載入 A5 原班課表底圖（絕不影響主排課流程）
          if (a5State.status !== 'loaded') {
            this.loadA5Base(false);
          }
        })
        .withFailureHandler(err => {
          setStatus('讀取失敗', 'dirty');
          showToast('danger', '讀取失敗', err.message || String(err));
        })
        .getInitialData();
    },

    saveToA3() {
      const note = prompt('請輸入這次排課儲存的版本備註：', '排課調整');
      if (note === null) return;
      const btn = document.getElementById('btnSave');
      if (btn) { btn.disabled = true; btn.textContent = '儲存中...'; }
      setStatus('寫回 A3 中...', 'loading');

      const payload = groups.map(g => ({
        ...g,
        timeCode: g._codes.sort().join(','),
        timeText: codesToText(g._codes.sort())
      }));

      google.script.run
        .withSuccessHandler(res => {
          if (btn) { btn.disabled = false; btn.textContent = '💾 儲存寫回 A3'; }
          isDirty = false;
          versionCode = formatVersionNow(note);
          setStatus('A3 已儲存', 'ok');
          showToast('success', '儲存成功', `已備份並寫回 ${res.count} 列。`);
        })
        .withFailureHandler(err => {
          if (btn) { btn.disabled = false; btn.textContent = '💾 儲存寫回 A3'; }
          setStatus('儲存失敗', 'dirty');
          showToast('danger', '儲存失敗', err.message || String(err));
        })
        .saveGroupsToA3(payload, note);
    },

    setView(mode) {
      viewMode = mode;
      filterValue = '';
      selectedBlock = null;
      ['all', 'teacher', 'room', 'class', 'student'].forEach(m => {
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
        sel.innerHTML = `<option value="">醒目標示：不標示</option>` +
          opts.map(t => `<option value="${escapeHtml(t)}">醒目標示：${escapeHtml(t)}</option>`).join('');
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

      let items = [];
      if (viewMode === 'teacher') {
        items = getOrderedTeacherSheetKeys();
      } else {
        items = [...new Set(groups.map(g => g.room).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
      }
      if (!items.includes(filterValue)) filterValue = items[0] || '';
      sel.innerHTML = items.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
      sel.value = filterValue;
      styleFilterSelectForMode();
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
      const title = '臺南市立新市國民中學 115學年度第一學期 異想教室總課表';
      const fileTitle = targetHl
        ? `115-1異想教室總課表_醒目_${targetHl}`
        : '115-1異想教室總課表';
      triggerInPlacePrint(buildMasterPrintPageHtml(title, targetHl || ''), fileTitle);
    },

    printAllHighlightedMasters() {
      const title = '臺南市立新市國民中學 115學年度第一學期 異想教室總課表';
      const targets = getHighlightOptions().filter(t =>
        groups.some(g => g._codes.length > 0 && isGroupHighlighted(g, t))
      );
      if (!targets.length) return showToast('info', '尚無已排課教師可列印', '');
      const pages = targets.map(t => buildMasterPrintPageHtml(title, t)).join('');
      triggerInPlacePrint(pages, '115-1異想教室總課表_所有教師醒目版');
    },

    printCurrentView() {
      if (viewMode === 'all') return this.printMasterAll(highlightTarget);
      if (viewMode === 'teacher') {
        const key = filterValue || '未指定';
        return triggerInPlacePrint(buildTeacherPrintPageHtml(key), `115-1異想教室教師課表_${key}`);
      }
      if (viewMode === 'room') {
        const rm = filterValue || '未指定';
        return triggerInPlacePrint(buildRoomPrintPageHtml(rm), `115-1異想教室教室課表_${rm}`);
      }
      if (viewMode === 'class') {
        const cls = filterValue;
        if (!cls) return showToast('info', '尚無班級資料', '');
        return triggerInPlacePrint(buildClassNoticePageHtml(cls, false), `115-1_班級排課通知單_${formatClassLabel(cls)}`);
      }
      if (viewMode === 'student') {
        const stus = getAllStudentsCatalog();
        const target = stus.find(s => s.label === filterValue) || stus[0];
        if (!target) return showToast('info', '尚無學生資料', '');
        return triggerInPlacePrint(buildStudentPrintPageHtml(target), `115-1_學生個人課表_${target.label}`);
      }
    },

    printAllTeachers() {
      const teacherKeys = getOrderedTeacherSheetKeys();
      if (!teacherKeys.length) return showToast('info', '尚無教師資料', '');
      const pages = teacherKeys.map(k => buildTeacherPrintPageHtml(k)).join('');
      triggerInPlacePrint(pages, '115-1異想教室教師課表_全部教師');
    },

    printAllRooms() {
      const rooms = [...new Set(groups.map(g => g.room).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
      if (!rooms.length) return showToast('info', '尚無教室資料', '');
      const pages = rooms.map(r => buildRoomPrintPageHtml(r)).join('');
      triggerInPlacePrint(pages, '115-1異想教室教室課表_全部教室');
    },

    printAllClasses() {
      const classes = getAllClassesCatalog();
      if (!classes.length) return showToast('info', '尚無班級資料可列印', '');
      const pages = classes.map(cls => buildClassNoticePageHtml(cls, false)).join('');
      triggerInPlacePrint(pages, '115-1_班級排課通知單_全部');
    },

    printAllStudents() {
      const stus = getAllStudentsCatalog();
      if (!stus.length) return showToast('info', '尚無學生資料可列印', '');
      const pages = stus.map(s => buildStudentPrintPageHtml(s)).join('');
      triggerInPlacePrint(pages, '115-1_學生個人課表_全部');
    },

    render() {
      const { issues, conflictIdxSet } = findConflicts(groups);
      renderA5NoticeBar();

      const activeStudentObj = viewMode === 'student'
        ? (getAllStudentsCatalog().find(s => s.label === filterValue) || null)
        : null;

      // 統計未排滿組別數（學生版時僅計該生相關組別）
      let unplacedCount = 0;
      groups.forEach(g => {
        if (viewMode === 'student' && activeStudentObj && !doesGroupIncludeStudent(g, activeStudentObj)) return;
        const target = Number(g.periods) || 0;
        if (g._codes.length < target) unplacedCount++;
      });

      // 更新頂部控制列按鈕狀態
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
          hintEl.textContent = '班級排課通知單即時同步 A3 排課結果（唯讀預覽，點右上角列印）';
        } else if (selectedBlock && selectedBlock.code) {
          const sg = groups[selectedBlock.groupIdx];
          hintEl.textContent = `已選「${sg ? sg.name : ''}」→ 點目標節次移動，或點「移回未排」`;
        } else if (selectedBlock) {
          const sg = groups[selectedBlock.groupIdx];
          hintEl.textContent = `已選未排組別「${sg ? sg.name : ''}」→ 點課表節次排入`;
        } else if (viewMode === 'student') {
          hintEl.textContent = '灰底為原班課表；可直接拖曳或點選抽離組別（同組學生同步連動）';
        } else {
          hintEl.textContent = '可拖曳卡片，或點卡片→點目標節次移動';
        }
      }

      // 衝堂摘要列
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
          const rm = resolveGroupLocationChar(g);
          const isHl = viewMode === 'all' && isGroupHighlighted(g, highlightTarget);
          const stuHtml = buildStudentRowsScreenHtml(g.students, '');
          const chip = document.createElement('button');
          chip.type = 'button';
          const isSel = selectedBlock && selectedBlock.groupIdx === idx && selectedBlock.code === null;
          chip.className = `w-full text-left p-2 rounded-lg border text-xs transition ${isHl ? 'sch-hl-screen shadow-sm' : pal.card} ` +
            (isSel ? 'ring-2 ring-indigo-600 bg-indigo-50 border-indigo-400' : 'hover:brightness-95');
          chip.innerHTML = `
            <div class="flex items-center justify-between gap-1">
              <div class="flex items-center gap-1 min-w-0">
                <span class="w-2 h-2 rounded-full shrink-0 ${pal.dot}"></span>
                <span class="font-bold text-slate-900 truncate">${escapeHtml(g.name)}(${escapeHtml(fullTeacher(g.teacher))})</span>
              </div>
              <div class="flex items-center gap-1 shrink-0">
                ${rm ? `<span class="text-[10px] font-bold px-1 rounded bg-white/80 border border-current/20">${escapeHtml(rm)}</span>` : ''}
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

      // 主區域切換：班級版顯示 A4 公文預覽；其餘模式顯示互動排課表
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

      // 學生版支援顯示第 1～7 節互動格（若 A5 有第 8 節則附掛第 8 節唯讀原班列）
      const activePeriods = (viewMode === 'student' && activeStudentObj && activeStudentObj.orig &&
        ['18', '28', '38', '48', '58'].some(c => activeStudentObj.orig[c]))
        ? PERIODS_8
        : PERIODS;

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
          const alignCls = (viewMode === 'teacher' || viewMode === 'room') ? 'align-middle' : 'align-top';
          const baseBg = (viewMode === 'student') ? 'bg-slate-50/70' : 'bg-white';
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

          // 學生版：在格子底部墊入灰色唯讀「原班課表底圖」（原11～原58）
          if (viewMode === 'student' && activeStudentObj) {
            const origRaw = (activeStudentObj.orig && activeStudentObj.orig[code]) ? activeStudentObj.orig[code] : '';
            const parsedOrig = parseCourseDetail(origRaw);
            const origBox = document.createElement('div');
            origBox.className = 'mb-1 px-1.5 py-0.5 rounded bg-slate-200/60 border border-slate-200/80 text-center select-none pointer-events-none';
            origBox.innerHTML = parsedOrig.subject
              ? `<div class="text-xs font-bold text-slate-600 leading-tight truncate">${escapeHtml(parsedOrig.subject)}</div>
                 <div class="text-[10px] text-slate-500 leading-tight truncate">${escapeHtml(parsedOrig.teacher || '　')}</div>`
              : `<div class="text-[10px] text-slate-400 italic py-0.5">（原班無資料）</div>`;
            td.appendChild(origBox);
          }

          const stack = document.createElement('div');
          stack.className = 'flex flex-col gap-1';

          if (!isReadOnlyPeriod) {
            groups.forEach((g, idx) => {
              if (!g._codes.includes(code)) return;
              if (viewMode === 'teacher' && getTeacherSheetKey(g) !== filterValue) return;
              if (viewMode === 'room' && g.room !== filterValue) return;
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

              if (viewMode === 'room') {
                block.innerHTML = `
                  <div class="text-center py-1 px-2">
                    <div class="font-bold text-[15px] leading-snug truncate">${isConflict ? '⚠️' : ''}${escapeHtml(g.name)}</div>
                    <div class="text-[13px] opacity-90 truncate mt-0.5">${escapeHtml(fullTeacher(g.teacher))}</div>
                  </div>
                `;
              } else if (viewMode === 'teacher') {
                const stuVertHtml = buildStudentVerticalScreenHtml(g.students, code);
                const isItSheet = (filterValue === ITINERANT_KEY);
                block.innerHTML = `
                  <div class="text-center pr-3 pb-1 mb-1 border-b border-current/15">
                    <div class="flex items-baseline justify-center gap-1 whitespace-nowrap">
                      <span class="font-bold text-[14.5px] leading-snug truncate">${isConflict ? '⚠️' : ''}${escapeHtml(g.name)}</span>
                      ${rm ? `<span class="text-xs font-bold opacity-80 shrink-0">(${escapeHtml(rm)})</span>` : ''}
                    </div>
                    ${isItSheet ? `<div class="text-xs font-bold text-slate-700 leading-tight mt-0.5">（${escapeHtml(fullTeacher(g.teacher))}）</div>` : ''}
                  </div>
                  ${stuVertHtml ? `<div class="space-y-0.5">${stuVertHtml}</div>` : ''}
                `;
              } else if (viewMode === 'student') {
                // 學生版：疊在原班課表底圖上方的可拖曳抽離組別方塊
                const peersCount = (g.students || []).length;
                block.innerHTML = `
                  <div class="flex items-center justify-between gap-1 pr-3.5">
                    <div class="flex items-center gap-1 min-w-0">
                      <span class="w-2 h-2 rounded-full shrink-0 ${isConflict ? 'bg-rose-600' : pal.dot}"></span>
                      <span class="font-bold text-[13px] leading-tight truncate">${isConflict ? '⚠️' : ''}${escapeHtml(g.name)}</span>
                    </div>
                    ${rm ? `<span class="text-[10px] font-bold px-1 rounded bg-white/90 border border-current/20 shrink-0">${escapeHtml(rm)}</span>` : ''}
                  </div>
                  <div class="text-[11px] opacity-85 truncate mt-0.5 flex items-center justify-between gap-1">
                    <span>${escapeHtml(fullTeacher(g.teacher))}</span>
                    ${peersCount > 1 ? `<span class="text-[10px] opacity-75">同組${peersCount}人</span>` : ''}
                  </div>
                `;
              } else {
                const stuHtml = buildStudentRowsScreenHtml(g.students, code);
                block.innerHTML = `
                  <div class="flex items-center justify-between gap-1 pr-3.5">
                    <div class="flex items-center gap-1 min-w-0">
                      <span class="w-2 h-2 rounded-full shrink-0 ${isConflict ? 'bg-rose-600' : pal.dot}"></span>
                      <span class="font-bold leading-tight truncate">${isConflict ? '⚠️' : ''}${escapeHtml(g.name)}(${escapeHtml(fullTeacher(g.teacher))})</span>
                    </div>
                    ${rm ? `<span class="text-[10px] font-bold px-1 rounded bg-white/80 border border-current/20 shrink-0">${escapeHtml(rm)}</span>` : ''}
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

  window.addEventListener('DOMContentLoaded', () => {
    injectEnhancedUI();
    SchApp.loadData(false);
  });
})();
