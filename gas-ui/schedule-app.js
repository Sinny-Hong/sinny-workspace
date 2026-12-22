(function () {
  const DAYS = ['', '週一', '週二', '週三', '週四', '週五'];
  const PERIODS = [
    { id: 1, label: '第1節', time: '08:20-09:05' },
    { id: 2, label: '第2節', time: '09:15-10:00' },
    { id: 3, label: '第3節', time: '10:10-10:55' },
    { id: 4, label: '第4節', time: '11:05-11:50' },
    { id: 5, label: '第5節', time: '13:15-14:00' },
    { id: 6, label: '第6節', time: '14:10-14:55' },
    { id: 7, label: '第7節', time: '15:05-15:50' }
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
  let viewMode = 'all'; // all | teacher | room
  let filterValue = '';
  let highlightTarget = ''; // '' = 不標示, or teacher full name / '巡迴輔導' / '支持性服務'
  let selectedBlock = null; // { groupIdx, code } (code === null means from unplaced pool)
  let isDirty = false;
  let undoStack = [];
  let toastTimer = null;
  let versionCode = '';
  let sidebarOpen = window.innerWidth >= 768;
  let sidebarSection = 'all'; // all | conflicts | unplaced
  let sidebarEl = null;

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

  // 教師姓名一律維持完整全名（不截斷）
  function fullTeacher(name) {
    const s = String(name || '').trim();
    return s || '未定';
  }

  // 判斷是否為巡迴輔導課程（組別名稱、科目、備註或地點含「巡迴」）
  function isItinerantGroup(g) {
    if (!g) return false;
    const combined = `${g.name || ''} ${g.subject || ''} ${g.note || ''} ${g.room || ''}`;
    return combined.includes('巡迴');
  }

  // 判斷是否為支持性服務課程
  function isSupportGroup(g) {
    if (!g) return false;
    const t = String(g.teacher || '').trim();
    return t === SUPPORT_KEY || t.includes('支持') || g.subject === '訓練';
  }

  // 教師版歸屬鍵值：凡巡迴課程統一歸入「巡迴輔導」同一張課表
  function getTeacherSheetKey(g) {
    if (isItinerantGroup(g)) return ITINERANT_KEY;
    return String(g.teacher || '').trim();
  }

  // 整理所有教師版選項（常態特教教師 -> 巡迴輔導 -> 支持性服務）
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

  // 整理「⭐ 醒目標示教師」選項（常態特教教師、巡迴輔導、支持性服務）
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

  // 判斷組別是否符合目前醒目標示對象
  function isGroupHighlighted(g, target) {
    if (!target || !g) return false;
    if (target === ITINERANT_KEY) return isItinerantGroup(g);
    if (target === SUPPORT_KEY) return isSupportGroup(g);
    return String(g.teacher || '').trim() === target;
  }

  function shortRoom(room) {
    if (!room) return '';
    const r = String(room).trim();
    const upper = r.toUpperCase();
    const letterMatch = upper.match(/[A-Z]/);
    if (letterMatch) return letterMatch[0];
    for (const ch of ['合', '校', '直', '巡', '原']) {
      if (r.includes(ch)) return ch;
    }
    const stripped = r.replace(/^異想/, '').replace(/教室$/, '').trim();
    return stripped ? stripped.slice(0, 1) : r.slice(0, 1);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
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

  function buildStudentRowsScreenHtml(studentList) {
    const list = (studentList || []).filter(Boolean);
    if (!list.length) return '';
    return `<div class="w-[92%] mx-auto grid grid-cols-2 gap-x-1 gap-y-0 text-center text-[11px] leading-tight opacity-95">` +
      list.map(st => `<span class="truncate whitespace-nowrap">${escapeHtml(st)}</span>`).join('') +
      `</div>`;
  }

  function buildStudentVerticalScreenHtml(studentList) {
    const list = (studentList || []).filter(Boolean);
    if (!list.length) return '';
    return list
      .map(st => `<div class="whitespace-nowrap truncate text-[13px] leading-snug text-center text-slate-900">${escapeHtml(st)}</div>`)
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
    // 1. 動態注入 A4 純淨列印樣式（含螢光筆強制印色、總課表與教師/教室版獨立邊界）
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
          .sch-print-page:last-child {
            page-break-after: auto;
            break-after: auto;
          }
        }
      `;
      document.head.appendChild(style);
    }

    // 2. 調整畫面上主課表表頭欄寬（總課表節次欄緊湊、週一～五等寬）
    const scheduleBody = document.getElementById('scheduleBody');
    const scheduleTable = scheduleBody ? scheduleBody.closest('table') : null;
    if (scheduleTable) {
      scheduleTable.style.tableLayout = 'fixed';
      const ths = scheduleTable.querySelectorAll('thead th');
      if (ths.length === 6) {
        ths[0].style.width = '8%';
        for (let i = 1; i <= 5; i++) ths[i].style.width = '18.4%';
      }
    }

    // 3. 在視圖切換列預留「班級版（給導師）」與「學生版（個人）」按鈕
    const btnRoom = document.getElementById('btnView_room');
    if (btnRoom && btnRoom.parentElement && !document.getElementById('btnView_class')) {
      const makeComingSoonBtn = (id, label, tip) => {
        const b = document.createElement('button');
        b.id = id;
        b.type = 'button';
        b.disabled = true;
        b.title = tip;
        b.className = 'px-2.5 py-1.5 rounded-md font-medium text-slate-400 bg-slate-100/80 cursor-not-allowed flex items-center gap-1 whitespace-nowrap';
        b.innerHTML = `<span>${label}</span><span class="text-[10px] px-1 py-0.2 rounded bg-slate-200 text-slate-500">即將開放</span>`;
        return b;
      };
      btnRoom.parentElement.appendChild(
        makeComingSoonBtn('btnView_class', '班級版(導師)', '即將開放：串接 A5 原班課表後，顯示同班多位特教生抽離彙整課表')
      );
      btnRoom.parentElement.appendChild(
        makeComingSoonBtn('btnView_student', '學生版(個人)', '即將開放：串接 A5 原班課表後，顯示原班課表底圖與抽離原班科目括號提示')
      );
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

    // 5. 在 header 下方注入極簡單行控制列（衝堂/未排、移回未排、單顆展開式列印按鈕；醒目標示已整合至頂部 filterSelect）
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
          <button id="btnReturnUnplaced" type="button" onclick="SchApp.returnSelectedToUnplaced()" class="hidden px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold shadow-sm transition whitespace-nowrap">
            ↩ 移回未排
          </button>
          <span id="schSelectionHint" class="text-slate-500 hidden lg:inline truncate"></span>
        </div>
        <div class="relative shrink-0" id="schPrintMenuWrap">
          <button id="btnPrintMenu" type="button" onclick="SchApp.togglePrintMenu(event)" class="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-bold shadow-sm transition whitespace-nowrap flex items-center gap-1">
            <span>🖨️ 列印</span><span class="text-[10px] opacity-80">▾</span>
          </button>
          <div id="schPrintMenu" class="hidden absolute right-0 top-full mt-1 w-56 bg-white border border-slate-200 rounded-xl shadow-xl py-1 z-50 text-xs text-slate-800">
            <button type="button" onclick="SchApp.runPrintAction('current')" class="w-full text-left px-3 py-2 hover:bg-indigo-50 hover:text-indigo-700 font-medium flex items-center justify-between">
              <span>列印本頁（目前畫面）</span>
            </button>
            <button type="button" onclick="SchApp.runPrintAction('all')" class="w-full text-left px-3 py-2 hover:bg-indigo-50 hover:text-indigo-700 font-medium flex items-center justify-between">
              <span>列印總課表（A4 直式 1 頁）</span>
            </button>
            <button type="button" onclick="SchApp.runPrintAction('allHighlightedMasters')" class="w-full text-left px-3 py-2 hover:bg-amber-50 hover:text-amber-800 font-medium flex items-center justify-between">
              <span>列印所有教師醒目版總課表</span>
            </button>
            <div class="my-1 border-t border-slate-100"></div>
            <button type="button" onclick="SchApp.runPrintAction('allTeachers')" class="w-full text-left px-3 py-2 hover:bg-indigo-50 hover:text-indigo-700 font-medium flex items-center justify-between">
              <span>列印所有教師（一人一頁）</span>
            </button>
            <button type="button" onclick="SchApp.runPrintAction('allRooms')" class="w-full text-left px-3 py-2 hover:bg-indigo-50 hover:text-indigo-700 font-medium flex items-center justify-between">
              <span>列印所有教室（一間一頁）</span>
            </button>
            <div class="my-1 border-t border-slate-100"></div>
            <button type="button" disabled class="w-full text-left px-3 py-1.5 text-slate-400 cursor-not-allowed flex items-center justify-between">
              <span>列印所有班級</span><span class="text-[10px] bg-slate-100 px-1 rounded">即將開放</span>
            </button>
            <button type="button" disabled class="w-full text-left px-3 py-1.5 text-slate-400 cursor-not-allowed flex items-center justify-between">
              <span>列印所有學生</span><span class="text-[10px] bg-slate-100 px-1 rounded">即將開放</span>
            </button>
          </div>
        </div>
      `;
      header.insertAdjacentElement('afterend', bar);

      // 點擊外部或按 Esc 自動收合列印選單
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

  function buildPrintStudentsGridHtml(studentList, fontSizePx, lineHeightPx) {
    const list = (studentList || []).filter(Boolean);
    if (!list.length) return '';
    return `<div style="width:92%;margin:0 auto;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:3px;row-gap:0;text-align:center;font-size:${fontSizePx}px;line-height:${lineHeightPx}px;color:#000;">` +
      list.map(st => `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%;">${escapeHtml(st)}</span>`).join('') +
      `</div>`;
  }

  function buildPrintStudentsVerticalCenteredHtml(studentList) {
    const list = (studentList || []).filter(Boolean);
    if (!list.length) return '';
    return `<div style="display:flex;flex-direction:column;align-items:center;gap:1px;margin-top:2px;font-size:13.2px;line-height:1.35;color:#000;">` +
      list.map(st => `<div style="white-space:nowrap;text-align:center;">${escapeHtml(st)}</div>`).join('') +
      `</div>`;
  }

  // 1. 總課表（all）：A4 直式 1 頁、節次欄 8%（週一～五各 18.4%）、時間三行置中、教師全名、淡黃螢光筆打亮（無星號）與學生名單微調置中留白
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
          const rm = shortRoom(g.room);
          const isHl = isGroupHighlighted(g, activeHighlight);
          const stuHtml = buildPrintStudentsGridHtml(g.students, 10, 11.5);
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

    const verText = versionCode || formatVersionNow('');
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

  // 2. 教師版（teacher）：週一～五等寬、第 1～7 節等高、內容左右置中、無底部備註欄、放大教師姓名與公文比例字級、巡迴輔導合併同一張
  function buildTeacherPrintPageHtml(sheetKey) {
    const key = sheetKey || '未指定';
    const isItinerantSheet = (key === ITINERANT_KEY);
    const teacherGroups = groups.filter(g => getTeacherSheetKey(g) === key);
    const totalPlacedPeriods = teacherGroups.reduce((sum, g) => sum + (g._codes ? g._codes.length : 0), 0);

    // 巡迴輔導並列顯示三位巡迴老師全名
    let headerTeacherHtml = `教師姓名：<b style="font-size:18px;">${escapeHtml(key)}</b>　<span style="font-size:15.5px;font-weight:bold;">（共 ${totalPlacedPeriods} 節）</span>`;
    if (isItinerantSheet) {
      const itTeachers = [...new Set(teacherGroups.map(g => String(g.teacher || '').trim()).filter(Boolean))];
      const joinedNames = itTeachers.length ? itTeachers.join('、') : ITINERANT_KEY;
      headerTeacherHtml = `巡迴輔導教師：<b style="font-size:17px;">${escapeHtml(joinedNames)}</b>　<span style="font-size:15px;font-weight:bold;">（共 ${totalPlacedPeriods} 節）</span>`;
    }

    // 固定 7 節等高：可用高度 276mm - 19.5mm(標題+資訊列) - 9.5mm(表頭) = 247mm -> 每節固定 35.05mm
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
          const rm = shortRoom(g.room);
          const stuHtml = buildPrintStudentsVerticalCenteredHtml(g.students);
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

    const verText = versionCode || formatVersionNow('');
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

  // 3. 教室版（room）：週一～五等寬、第 1～7 節等高、內容左右置中、無底部備註欄、不顯示學生姓名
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

    const verText = versionCode || formatVersionNow('');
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
          selectedBlock = null;
          isDirty = false;
          undoStack = [];
          setStatus('已同步', 'ok');
          this.refreshFilterOptions();
          this.render();
          showToast('success', '讀取完成', `共 ${groups.length} 個組別。`);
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
      ['all', 'teacher', 'room'].forEach(m => {
        const el = document.getElementById('btnView_' + m);
        if (!el) return;
        el.className = (m === mode)
          ? 'px-3 py-1.5 rounded-md font-bold bg-indigo-600 text-white shadow-sm'
          : 'px-3 py-1.5 rounded-md font-medium text-slate-600 hover:bg-slate-200/70';
      });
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

    render() {
      const { issues, conflictIdxSet } = findConflicts(groups);

      // 統計未排滿組別數
      let unplacedCount = 0;
      groups.forEach(g => {
        const target = Number(g.periods) || 0;
        if (g._codes.length < target) unplacedCount++;
      });

      // 更新頂部控制列按鈕狀態
      const btnCon = document.getElementById('btnToggleConflicts');
      if (btnCon) {
        btnCon.textContent = `⚠️ 衝堂 (${issues.length})`;
        btnCon.className = 'px-2.5 py-1 rounded-lg border font-bold transition ' +
          (issues.length ? 'bg-rose-50 border-rose-300 text-rose-700 hover:bg-rose-100' : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100');
      }
      const btnUnp = document.getElementById('btnToggleUnplaced');
      if (btnUnp) {
        btnUnp.textContent = `📌 未排 (${unplacedCount})`;
        btnUnp.className = 'px-2.5 py-1 rounded-lg border font-bold transition ' +
          (unplacedCount ? 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100' : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-100');
      }
      const btnRet = document.getElementById('btnReturnUnplaced');
      const hintEl = document.getElementById('schSelectionHint');
      if (btnRet) {
        const canReturn = Boolean(selectedBlock && selectedBlock.code);
        btnRet.classList.toggle('hidden', !canReturn);
        if (canReturn) {
          const sg = groups[selectedBlock.groupIdx];
          btnRet.textContent = `↩ 移回未排（${sg ? sg.name : ''}）`;
        }
      }
      if (hintEl) {
        if (selectedBlock && selectedBlock.code) {
          const sg = groups[selectedBlock.groupIdx];
          hintEl.textContent = `已選「${sg ? sg.name : ''}」→ 點目標節次移動，或點「移回未排」`;
        } else if (selectedBlock) {
          const sg = groups[selectedBlock.groupIdx];
          hintEl.textContent = `已選未排組別「${sg ? sg.name : ''}」→ 點課表節次排入`;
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

      // 未排滿節數的組別（放左側池，完整顯示老師全名＋學生姓名兩人一行）
      const unplacedWrap = document.getElementById('unplacedPool');
      if (unplacedWrap) {
        unplacedWrap.innerHTML = '';
        if (selectedBlock && selectedBlock.code) {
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
          const target = Number(g.periods) || 0;
          const placed = g._codes.length;
          if (placed >= target) return;
          const pal = teacherPalette(g.teacher);
          const rm = shortRoom(g.room);
          const isHl = viewMode === 'all' && isGroupHighlighted(g, highlightTarget);
          const stuHtml = buildStudentRowsScreenHtml(g.students);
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
          unplacedWrap.innerHTML = '<div class="text-xs text-slate-400 text-center py-4">全部組別都已排滿節數</div>';
        }
      }

      // 主課表網格（同步表頭欄寬：總課表 8% / 18.4%，教師與教室版 10% / 18%）
      const tbody = document.getElementById('scheduleBody');
      if (!tbody) return;
      const scheduleTable = tbody.closest('table');
      if (scheduleTable) {
        scheduleTable.style.tableLayout = 'fixed';
        const ths = scheduleTable.querySelectorAll('thead th');
        if (ths.length === 6) {
          const pWidth = viewMode === 'all' ? '8%' : '10%';
          const dWidth = viewMode === 'all' ? '18.4%' : '18%';
          ths[0].style.width = pWidth;
          for (let i = 1; i <= 5; i++) ths[i].style.width = dWidth;
        }
      }

      tbody.innerHTML = '';
      PERIODS.forEach(p => {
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
          td.className = `border border-slate-300 px-2 py-1.5 ${alignCls} h-24 transition-colors ` + (selectedBlock ? 'hover:bg-indigo-50 cursor-pointer' : 'bg-white');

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

          const stack = document.createElement('div');
          stack.className = 'flex flex-col gap-1';

          groups.forEach((g, idx) => {
            if (!g._codes.includes(code)) return;
            if (viewMode === 'teacher' && getTeacherSheetKey(g) !== filterValue) return;
            if (viewMode === 'room' && g.room !== filterValue) return;

            const isSel = selectedBlock && selectedBlock.groupIdx === idx && selectedBlock.code === code;
            const isConflict = conflictIdxSet.has(idx + '_' + code);
            const isHl = viewMode === 'all' && isGroupHighlighted(g, highlightTarget);
            const pal = teacherPalette(g.teacher);
            const rm = shortRoom(g.room);

            const block = document.createElement('div');
            block.draggable = true;
            const colorCls = isConflict
              ? 'bg-rose-100 border-rose-500 text-rose-900 ring-1 ring-rose-400'
              : (isHl ? 'sch-hl-screen shadow-sm ring-1 ring-yellow-400' : pal.card);
            block.className = `group relative rounded border px-2 py-1 text-xs cursor-move select-none transition ${colorCls} ${isSel ? 'ring-2 ring-indigo-600 shadow-sm' : ''}`;

            if (viewMode === 'room') {
              // 教室版：不顯示學生姓名，僅置中顯示組別名稱與教師全名
              block.innerHTML = `
                <div class="text-center py-1 px-2">
                  <div class="font-bold text-[15px] leading-snug truncate">${isConflict ? '⚠️' : ''}${escapeHtml(g.name)}</div>
                  <div class="text-[13px] opacity-90 truncate mt-0.5">${escapeHtml(fullTeacher(g.teacher))}</div>
                </div>
              `;
            } else if (viewMode === 'teacher') {
              // 教師版：左右置中、組別名稱放大＋地點縮寫、巡迴輔導加註教師全名、學生一直排置中
              const stuVertHtml = buildStudentVerticalScreenHtml(g.students);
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
            } else {
              // 總課表：色點 + 組別(教師完整全名) + 單字地點；下方兩人一行且左右留白置中、醒目採純淡黃底色（無星號）
              const stuHtml = buildStudentRowsScreenHtml(g.students);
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

            // 卡片右上角「× 移回未排」按鈕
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
