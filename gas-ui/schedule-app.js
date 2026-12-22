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

  function shortTeacher(name) {
    if (!name) return '未';
    const s = String(name).trim();
    if (s.length >= 3) return s.slice(1); // 例：陳秋錡 -> 秋錡
    return s;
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

  function buildStudentRowsHtml(studentList, isPrint) {
    const list = (studentList || []).filter(Boolean);
    if (!list.length) return '';
    const rows = [];
    for (let i = 0; i < list.length; i += 2) {
      const pair = list.slice(i, i + 2);
      if (isPrint) {
        rows.push(
          `<div style="display:flex;gap:4px;white-space:nowrap;line-height:1.25;">` +
          pair.map(st => `<span style="white-space:nowrap;">${escapeHtml(st)}</span>`).join('') +
          `</div>`
        );
      } else {
        rows.push(
          `<div class="flex items-center gap-1.5 whitespace-nowrap leading-tight text-[11px] opacity-90">` +
          pair.map(st => `<span class="whitespace-nowrap">${escapeHtml(st)}</span>`).join('') +
          `</div>`
        );
      }
    }
    return rows.join('');
  }

  function buildStudentVerticalScreenHtml(studentList) {
    const list = (studentList || []).filter(Boolean);
    if (!list.length) return '';
    return list
      .map(st => `<div class="whitespace-nowrap truncate text-xs leading-snug text-slate-800">${escapeHtml(st)}</div>`)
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
        if (g.teacher) { (tMap[g.teacher] = tMap[g.teacher] || []).push(item); }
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
    // 1. 動態注入 A4 純淨列印樣式（總課表與教師/教室版各自擁有獨立邊界與版面）
    if (!document.getElementById('schAppExtraStyle')) {
      const style = document.createElement('style');
      style.id = 'schAppExtraStyle';
      style.textContent = `
        #schPrintRoot { display: none; }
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

    // 2. 在視圖切換列預留「班級版（給導師）」與「學生版（個人）」按鈕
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

    // 3. 尋找左側側邊欄容器（包含 unplacedPool 與 conflictList）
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

    // 4. 在 header 下方注入緊湊控制列（衝堂/未排收合鈕、移回未排鈕、統一列印下拉選單＋列印鈕）
    const header = document.querySelector('header');
    if (header && !document.getElementById('schToolbarBar')) {
      const bar = document.createElement('div');
      bar.id = 'schToolbarBar';
      bar.className = 'no-print bg-slate-50 border-b border-slate-200 px-3 sm:px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 shrink-0 text-xs';
      bar.innerHTML = `
        <div class="flex flex-wrap items-center gap-1.5">
          <button id="btnToggleConflicts" type="button" onclick="SchApp.toggleSidebar('conflicts')" class="px-2.5 py-1 rounded-lg border font-bold bg-white border-slate-300 text-slate-700 hover:bg-slate-100 transition">
            ⚠️ 衝堂 (0)
          </button>
          <button id="btnToggleUnplaced" type="button" onclick="SchApp.toggleSidebar('unplaced')" class="px-2.5 py-1 rounded-lg border font-bold bg-white border-slate-300 text-slate-700 hover:bg-slate-100 transition">
            📌 未排 (0)
          </button>
          <button id="btnReturnUnplaced" type="button" onclick="SchApp.returnSelectedToUnplaced()" class="hidden px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-bold shadow-sm transition">
            ↩ 移回未排
          </button>
          <span id="schSelectionHint" class="text-slate-500 hidden sm:inline"></span>
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          <select id="schPrintSelect" class="border border-slate-300 bg-white text-slate-800 rounded-lg px-2 py-1 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-400">
            <option value="current">列印本頁（目前畫面）</option>
            <option value="all">列印總課表（A4 直式 1 頁）</option>
            <option value="allTeachers">列印所有教師（一人一頁）</option>
            <option value="allRooms">列印所有教室（一間一頁）</option>
            <option value="allClasses" disabled>列印所有班級（即將開放）</option>
            <option value="allStudents" disabled>列印所有學生（即將開放）</option>
          </select>
          <button type="button" onclick="SchApp.executePrint()" class="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-bold shadow-sm transition">
            🖨️ 列印
          </button>
        </div>
      `;
      header.insertAdjacentElement('afterend', bar);
    }

    applySidebarVisibility();
  }

  function applySidebarVisibility() {
    if (!sidebarEl) return;
    sidebarEl.classList.toggle('hidden', !sidebarOpen);
  }

  function buildPrintStudentsGridHtml(studentList, fontSizePx, lineHeightPx) {
    const list = (studentList || []).filter(Boolean);
    if (!list.length) return '';
    return `<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:2px;row-gap:0;font-size:${fontSizePx}px;line-height:${lineHeightPx}px;color:#000;">` +
      list.map(st => `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(st)}</span>`).join('') +
      `</div>`;
  }

  function buildPrintStudentsVerticalHtml(studentList) {
    const list = (studentList || []).filter(Boolean);
    if (!list.length) return '';
    return `<div style="display:flex;flex-direction:column;gap:1.5px;font-size:12.5px;line-height:1.38;color:#000;">` +
      list.map(st => `<div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(st)}</div>`).join('') +
      `</div>`;
  }

  // 1. 總課表（all）：極致緊湊單頁（padding: 4mm，兩人一行，動態列高死守 1 頁）
  function buildMasterPrintPageHtml(title) {
    const AVAILABLE_BODY_MM = 270;
    const rowWeights = PERIODS.map(p => {
      let maxLines = 2;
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
      let rowCells = `<td style="border:1px solid #000;text-align:center;vertical-align:middle;width:13mm;padding:1px;font-weight:bold;color:#000;">
        <div style="font-size:10.5px;line-height:12px;white-space:nowrap;">${p.label}</div>
        <div style="font-size:8px;line-height:10px;font-weight:normal;white-space:nowrap;">${p.time}</div>
      </td>`;

      for (let d = 1; d <= 5; d++) {
        const code = `${d}${p.id}`;
        const cellGroups = groups.filter(g => g._codes.includes(code));
        const itemsHtml = cellGroups.map((g, gIdx) => {
          const pal = teacherPalette(g.teacher);
          const rm = shortRoom(g.room);
          const stuHtml = buildPrintStudentsGridHtml(g.students, 10, 11.5);
          return `<div style="${gIdx > 0 ? 'margin-top:2px;padding-top:1.5px;border-top:0.5px dotted #94a3b8;' : ''}">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:2px;font-size:10.5px;line-height:12px;font-weight:bold;color:#000;white-space:nowrap;">
              <span style="display:flex;align-items:center;gap:2.5px;min-width:0;overflow:hidden;">
                <span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:${pal.printDot};flex-shrink:0;"></span>
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(g.name)}(${escapeHtml(shortTeacher(g.teacher))})</span>
              </span>
              ${rm ? `<span style="font-size:10px;line-height:11px;font-weight:bold;flex-shrink:0;">${escapeHtml(rm)}</span>` : ''}
            </div>
            ${stuHtml}
          </div>`;
        }).join('');

        rowCells += `<td style="border:1px solid #000;vertical-align:top;padding:1.5px 2px;overflow:hidden;">${itemsHtml}</td>`;
      }
      tbodyHtml += `<tr style="height:${hMm}mm;">${rowCells}</tr>`;
    });

    const verText = versionCode || formatVersionNow('');
    return `
      <div class="sch-print-page sch-print-master" style="font-family:'Microsoft JhengHei','Noto Sans TC',sans-serif;">
        <div style="height:10mm;display:flex;align-items:flex-end;justify-content:space-between;gap:8px;padding-bottom:1.5mm;box-sizing:border-box;white-space:nowrap;">
          <div style="font-size:15px;font-weight:bold;line-height:1.2;color:#000;white-space:nowrap;">${escapeHtml(title)}</div>
          <div style="font-size:9.5px;line-height:1.2;color:#333;white-space:nowrap;">版本：${escapeHtml(verText)}</div>
        </div>
        <table style="width:100%;height:277mm;border-collapse:collapse;table-layout:fixed;border:1.5px solid #000;">
          <thead>
            <tr style="height:7mm;font-size:11px;font-weight:bold;color:#000;">
              <th style="border:1px solid #000;width:13mm;padding:1px;">節次</th>
              <th style="border:1px solid #000;padding:1px;">週一</th>
              <th style="border:1px solid #000;padding:1px;">週二</th>
              <th style="border:1px solid #000;padding:1px;">週三</th>
              <th style="border:1px solid #000;padding:1px;">週四</th>
              <th style="border:1px solid #000;padding:1px;">週五</th>
            </tr>
          </thead>
          <tbody>${tbodyHtml}</tbody>
        </table>
      </div>
    `;
  }

  // 2. 教師版（teacher）：寬鬆公文風（padding: 10mm 12mm，標題強制單行，學生直排一列一人，底部預留備註欄）
  function buildTeacherPrintPageHtml(teacherName) {
    const tName = teacherName || '未指定';
    const teacherGroups = groups.filter(g => g.teacher === teacherName);
    const totalPlacedPeriods = teacherGroups.reduce((sum, g) => sum + (g._codes ? g._codes.length : 0), 0);

    // 可用總高度 276mm (296 - 20)：標題與資訊列 17.5mm + 表格表頭 8.5mm + 表格內容 227.5mm + 底部備註區 21mm (含間距) = 274.5mm
    const AVAILABLE_BODY_MM = 227.5;
    const rowWeights = PERIODS.map(p => {
      let maxWeight = 4.2; // 寬鬆保底高度，確保單組 1~3 人時版面依然勻稱舒適
      for (let d = 1; d <= 5; d++) {
        const code = `${d}${p.id}`;
        const cellGroups = teacherGroups.filter(g => g._codes.includes(code));
        if (!cellGroups.length) continue;
        let w = 0;
        cellGroups.forEach(g => {
          const stCount = (g.students || []).filter(Boolean).length;
          w += 1.3 + stCount + 0.3;
        });
        if (w > maxWeight) maxWeight = w;
      }
      return maxWeight;
    });
    const totalWeight = rowWeights.reduce((a, b) => a + b, 0) || 1;
    const rowHeightsMm = rowWeights.map(w => (w / totalWeight) * AVAILABLE_BODY_MM);

    let tbodyHtml = '';
    PERIODS.forEach((p, idx) => {
      const hMm = rowHeightsMm[idx].toFixed(2);
      let rowCells = `<td style="border:1px solid #000;text-align:center;vertical-align:middle;width:19mm;padding:3px 2px;color:#000;">
        <div style="font-size:13px;font-weight:bold;line-height:1.35;white-space:nowrap;">${p.label}</div>
        <div style="font-size:9.5px;line-height:1.25;color:#222;white-space:nowrap;margin-top:1px;">${p.time}</div>
      </td>`;

      for (let d = 1; d <= 5; d++) {
        const code = `${d}${p.id}`;
        const cellGroups = teacherGroups.filter(g => g._codes.includes(code));
        const itemsHtml = cellGroups.map((g, gIdx) => {
          const rm = shortRoom(g.room);
          const stuHtml = buildPrintStudentsVerticalHtml(g.students);
          return `<div style="${gIdx > 0 ? 'margin-top:5px;padding-top:4px;border-top:0.5px dashed #64748b;' : ''}">
            <div style="display:flex;align-items:baseline;justify-content:space-between;gap:4px;white-space:nowrap;font-size:13px;font-weight:bold;line-height:1.35;color:#000;padding-bottom:2px;margin-bottom:2.5px;border-bottom:0.5px solid #cbd5e1;">
              <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(g.name)}</span>
              ${rm ? `<span style="font-size:12px;font-weight:bold;flex-shrink:0;">${escapeHtml(rm)}</span>` : ''}
            </div>
            ${stuHtml}
          </div>`;
        }).join('');

        rowCells += `<td style="border:1px solid #000;vertical-align:top;padding:4px 6px;overflow:hidden;">${itemsHtml}</td>`;
      }
      tbodyHtml += `<tr style="height:${hMm}mm;">${rowCells}</tr>`;
    });

    const verText = versionCode || formatVersionNow('');
    const mainTitle = '臺南市立新市國民中學 115學年度第一學期 異想教室教師課表';
    return `
      <div class="sch-print-page sch-print-spacious" style="font-family:'Microsoft JhengHei','Noto Sans TC',sans-serif;">
        <div style="height:17.5mm;display:flex;flex-direction:column;justify-content:space-between;padding-bottom:2mm;box-sizing:border-box;">
          <div style="font-size:19px;font-weight:bold;line-height:1.3;text-align:center;white-space:nowrap;color:#000;letter-spacing:0.5px;">
            ${escapeHtml(mainTitle)}
          </div>
          <div style="display:flex;align-items:baseline;justify-content:space-between;font-size:13px;line-height:1.35;color:#000;white-space:nowrap;">
            <span>教師姓名：<b>${escapeHtml(tName)}</b>（共 ${totalPlacedPeriods} 節）</span>
            <span style="font-size:11px;color:#333;">版本：${escapeHtml(verText)}</span>
          </div>
        </div>
        <table style="width:100%;border-collapse:collapse;table-layout:fixed;border:1.5px solid #000;">
          <thead>
            <tr style="height:8.5mm;font-size:13px;font-weight:bold;color:#000;">
              <th style="border:1px solid #000;width:19mm;padding:2px;">節次</th>
              <th style="border:1px solid #000;padding:2px;">週一</th>
              <th style="border:1px solid #000;padding:2px;">週二</th>
              <th style="border:1px solid #000;padding:2px;">週三</th>
              <th style="border:1px solid #000;padding:2px;">週四</th>
              <th style="border:1px solid #000;padding:2px;">週五</th>
            </tr>
          </thead>
          <tbody>${tbodyHtml}</tbody>
        </table>
        <div style="margin-top:2.5mm;height:18.5mm;border:1px solid #000;padding:2mm 3mm;box-sizing:border-box;font-size:12.5px;line-height:1.4;color:#000;">
          <span style="font-weight:bold;">備註：</span>
        </div>
      </div>
    `;
  }

  // 3. 教室版（room）：比照教師版寬鬆公文風（padding: 10mm 12mm，標題單行，僅組別與教師置中放大、無學生姓名，底部預留備註欄）
  function buildRoomPrintPageHtml(roomName) {
    const rName = roomName || '未指定';
    const roomGroups = groups.filter(g => g.room === roomName);
    const totalPlacedPeriods = roomGroups.reduce((sum, g) => sum + (g._codes ? g._codes.length : 0), 0);
    const rowHeightMm = (227.5 / PERIODS.length).toFixed(2);

    let tbodyHtml = '';
    PERIODS.forEach(p => {
      let rowCells = `<td style="border:1px solid #000;text-align:center;vertical-align:middle;width:19mm;padding:3px 2px;color:#000;">
        <div style="font-size:13px;font-weight:bold;line-height:1.35;white-space:nowrap;">${p.label}</div>
        <div style="font-size:9.5px;line-height:1.25;color:#222;white-space:nowrap;margin-top:1px;">${p.time}</div>
      </td>`;

      for (let d = 1; d <= 5; d++) {
        const code = `${d}${p.id}`;
        const cellGroups = roomGroups.filter(g => g._codes.includes(code));
        const itemsHtml = cellGroups.map((g, gIdx) => `
          <div style="text-align:center;${gIdx > 0 ? 'margin-top:6px;padding-top:5px;border-top:0.5px dashed #64748b;' : ''}">
            <div style="font-size:15px;font-weight:bold;line-height:1.4;color:#000;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(g.name)}</div>
            <div style="font-size:13px;line-height:1.35;color:#111;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(g.teacher || '未定')}</div>
          </div>
        `).join('');

        rowCells += `<td style="border:1px solid #000;vertical-align:middle;padding:4px 6px;overflow:hidden;">${itemsHtml}</td>`;
      }
      tbodyHtml += `<tr style="height:${rowHeightMm}mm;">${rowCells}</tr>`;
    });

    const verText = versionCode || formatVersionNow('');
    const mainTitle = '臺南市立新市國民中學 115學年度第一學期 異想教室教室課表';
    return `
      <div class="sch-print-page sch-print-spacious" style="font-family:'Microsoft JhengHei','Noto Sans TC',sans-serif;">
        <div style="height:17.5mm;display:flex;flex-direction:column;justify-content:space-between;padding-bottom:2mm;box-sizing:border-box;">
          <div style="font-size:19px;font-weight:bold;line-height:1.3;text-align:center;white-space:nowrap;color:#000;letter-spacing:0.5px;">
            ${escapeHtml(mainTitle)}
          </div>
          <div style="display:flex;align-items:baseline;justify-content:space-between;font-size:13px;line-height:1.35;color:#000;white-space:nowrap;">
            <span>教室名稱：<b>${escapeHtml(rName)}</b>（共 ${totalPlacedPeriods} 節）</span>
            <span style="font-size:11px;color:#333;">版本：${escapeHtml(verText)}</span>
          </div>
        </div>
        <table style="width:100%;border-collapse:collapse;table-layout:fixed;border:1.5px solid #000;">
          <thead>
            <tr style="height:8.5mm;font-size:13px;font-weight:bold;color:#000;">
              <th style="border:1px solid #000;width:19mm;padding:2px;">節次</th>
              <th style="border:1px solid #000;padding:2px;">週一</th>
              <th style="border:1px solid #000;padding:2px;">週二</th>
              <th style="border:1px solid #000;padding:2px;">週三</th>
              <th style="border:1px solid #000;padding:2px;">週四</th>
              <th style="border:1px solid #000;padding:2px;">週五</th>
            </tr>
          </thead>
          <tbody>${tbodyHtml}</tbody>
        </table>
        <div style="margin-top:2.5mm;height:18.5mm;border:1px solid #000;padding:2mm 3mm;box-sizing:border-box;font-size:12.5px;line-height:1.4;color:#000;">
          <span style="font-weight:bold;">備註：</span>
        </div>
      </div>
    `;
  }

  function triggerInPlacePrint(pagesHtml) {
    let root = document.getElementById('schPrintRoot');
    if (!root) {
      root = document.createElement('div');
      root.id = 'schPrintRoot';
      document.body.appendChild(root);
    }
    root.innerHTML = pagesHtml;
    document.body.classList.add('sch-printing');

    const cleanup = () => {
      document.body.classList.remove('sch-printing');
      if (root) root.innerHTML = '';
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);

    setTimeout(() => {
      window.print();
      // 部分瀏覽器不觸發 afterprint 的保險復原
      setTimeout(cleanup, 1500);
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
      if (viewMode === 'all') {
        sel.classList.add('hidden');
        return;
      }
      sel.classList.remove('hidden');
      const key = viewMode === 'teacher' ? 'teacher' : 'room';
      const items = [...new Set(groups.map(g => g[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
      if (!items.includes(filterValue)) filterValue = items[0] || '';
      sel.innerHTML = items.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
      sel.value = filterValue;
    },

    onFilterChange(val) {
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
      const sel = document.getElementById('schPrintSelect');
      const mode = sel ? sel.value : 'current';
      if (mode === 'all') return this.printMasterAll();
      if (mode === 'allTeachers') return this.printAllTeachers();
      if (mode === 'allRooms') return this.printAllRooms();
      return this.printCurrentView();
    },

    printMasterAll() {
      const title = '臺南市立新市國民中學 115學年度第一學期 異想教室總課表';
      triggerInPlacePrint(buildMasterPrintPageHtml(title));
    },

    printCurrentView() {
      if (viewMode === 'all') return this.printMasterAll();
      if (viewMode === 'teacher') {
        return triggerInPlacePrint(buildTeacherPrintPageHtml(filterValue));
      }
      if (viewMode === 'room') {
        return triggerInPlacePrint(buildRoomPrintPageHtml(filterValue));
      }
    },

    printAllTeachers() {
      const teachers = [...new Set(groups.map(g => g.teacher).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
      if (!teachers.length) return showToast('info', '尚無教師資料', '');
      const pages = teachers.map(t => buildTeacherPrintPageHtml(t)).join('');
      triggerInPlacePrint(pages);
    },

    printAllRooms() {
      const rooms = [...new Set(groups.map(g => g.room).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
      if (!rooms.length) return showToast('info', '尚無教室資料', '');
      const pages = rooms.map(r => buildRoomPrintPageHtml(r)).join('');
      triggerInPlacePrint(pages);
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

      // 未排滿節數的組別（放左側池，預設顯示學生姓名兩人一行）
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
          const stuHtml = buildStudentRowsHtml(g.students, false);
          const chip = document.createElement('button');
          chip.type = 'button';
          const isSel = selectedBlock && selectedBlock.groupIdx === idx && selectedBlock.code === null;
          chip.className = 'w-full text-left p-2 rounded-lg border text-xs transition ' +
            (isSel ? 'ring-2 ring-indigo-600 bg-indigo-50 border-indigo-400' : `${pal.card} hover:brightness-95`);
          chip.innerHTML = `
            <div class="flex items-center justify-between gap-1">
              <div class="flex items-center gap-1 min-w-0">
                <span class="w-2 h-2 rounded-full shrink-0 ${pal.dot}"></span>
                <span class="font-bold text-slate-900 truncate">${escapeHtml(g.name)}(${escapeHtml(shortTeacher(g.teacher))})</span>
              </div>
              <div class="flex items-center gap-1 shrink-0">
                ${rm ? `<span class="text-[10px] font-bold px-1 rounded bg-white/80 border border-current/20">${escapeHtml(rm)}</span>` : ''}
                <span class="text-[10px] font-bold text-amber-800 bg-amber-100 px-1 rounded">${placed}/${target}</span>
              </div>
            </div>
            ${stuHtml ? `<div class="mt-1 space-y-0.5">${stuHtml}</div>` : ''}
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

      // 主課表網格
      const tbody = document.getElementById('scheduleBody');
      if (!tbody) return;
      tbody.innerHTML = '';
      PERIODS.forEach(p => {
        const tr = document.createElement('tr');
        const tdHead = document.createElement('td');
        tdHead.className = 'border border-slate-300 bg-slate-50 p-1.5 text-center align-middle w-20 shrink-0';
        tdHead.innerHTML = `<div class="font-bold text-sm text-slate-800">${p.label}</div><div class="text-[10px] text-slate-500">${p.time}</div>`;
        tr.appendChild(tdHead);

        for (let d = 1; d <= 5; d++) {
          const code = `${d}${p.id}`;
          const td = document.createElement('td');
          td.className = 'border border-slate-300 p-1 align-top h-24 transition-colors ' + (selectedBlock ? 'hover:bg-indigo-50 cursor-pointer' : 'bg-white');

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
            if (viewMode === 'teacher' && g.teacher !== filterValue) return;
            if (viewMode === 'room' && g.room !== filterValue) return;

            const isSel = selectedBlock && selectedBlock.groupIdx === idx && selectedBlock.code === code;
            const isConflict = conflictIdxSet.has(idx + '_' + code);
            const pal = teacherPalette(g.teacher);
            const rm = shortRoom(g.room);

            const block = document.createElement('div');
            block.draggable = true;
            block.className = `group relative rounded border px-1.5 py-1 text-xs cursor-move select-none transition ${isConflict ? 'bg-rose-100 border-rose-500 text-rose-900 ring-1 ring-rose-400' : pal.card} ${isSel ? 'ring-2 ring-indigo-600 shadow-sm' : ''}`;

            if (viewMode === 'room') {
              // 教室版：不顯示學生姓名，僅置中顯示組別名稱與教師姓名
              block.innerHTML = `
                <div class="text-center py-1 px-2">
                  <div class="font-bold text-sm leading-snug truncate">${isConflict ? '⚠️' : ''}${escapeHtml(g.name)}</div>
                  <div class="text-xs opacity-90 truncate mt-0.5">${escapeHtml(g.teacher || '未定')}</div>
                </div>
              `;
            } else if (viewMode === 'teacher') {
              // 教師版：第一行組別名稱＋單字地點（同一行不亂斷行），下方學生一直排（一列一人）
              const stuVertHtml = buildStudentVerticalScreenHtml(g.students);
              block.innerHTML = `
                <div class="flex items-center justify-between gap-1.5 pr-4 pb-1 mb-1 border-b border-current/15 whitespace-nowrap">
                  <div class="flex items-center gap-1 min-w-0">
                    <span class="w-2 h-2 rounded-full shrink-0 ${isConflict ? 'bg-rose-600' : pal.dot}"></span>
                    <span class="font-bold text-[13px] leading-snug truncate">${isConflict ? '⚠️' : ''}${escapeHtml(g.name)}</span>
                  </div>
                  ${rm ? `<span class="text-[11px] font-bold px-1 rounded bg-white/85 border border-current/20 shrink-0">${escapeHtml(rm)}</span>` : ''}
                </div>
                ${stuVertHtml ? `<div class="space-y-0.5">${stuVertHtml}</div>` : ''}
              `;
            } else {
              // 總課表：第 1 行色點+組別(老師簡稱)+單字地點；第 2 行起學生兩人一行緊湊排列
              const stuHtml = buildStudentRowsHtml(g.students, false);
              block.innerHTML = `
                <div class="flex items-center justify-between gap-1 pr-4">
                  <div class="flex items-center gap-1 min-w-0">
                    <span class="w-2 h-2 rounded-full shrink-0 ${isConflict ? 'bg-rose-600' : pal.dot}"></span>
                    <span class="font-bold leading-tight truncate">${isConflict ? '⚠️' : ''}${escapeHtml(g.name)}(${escapeHtml(shortTeacher(g.teacher))})</span>
                  </div>
                  ${rm ? `<span class="text-[10px] font-bold px-1 rounded bg-white/80 border border-current/20 shrink-0">${escapeHtml(rm)}</span>` : ''}
                </div>
                ${stuHtml ? `<div class="mt-0.5 space-y-0.5">${stuHtml}</div>` : ''}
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
