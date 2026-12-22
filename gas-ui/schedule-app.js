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
    'bg-emerald-50 border-emerald-300 text-emerald-950',
    'bg-sky-50 border-sky-300 text-sky-950',
    'bg-rose-50 border-rose-300 text-rose-950',
    'bg-amber-50 border-amber-300 text-amber-950',
    'bg-purple-50 border-purple-300 text-purple-950',
    'bg-teal-50 border-teal-300 text-teal-950',
    'bg-indigo-50 border-indigo-300 text-indigo-950'
  ];

  let groups = [];
  let viewMode = 'all'; // all | teacher | room
  let filterValue = '';
  let selectedBlock = null; // { groupIdx, code }
  let isDirty = false;
  let undoStack = [];
  let toastTimer = null;

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function pushUndo() { undoStack.push(clone(groups)); if (undoStack.length > 20) undoStack.shift(); }

  function parseCodes(str) {
    if (!str) return [];
    return [...new Set(String(str).split(/[\s,，、]+/).map(c => c.trim()).filter(c => /^[1-5][1-7]$/.test(c)))];
  }

  function codesToText(codes) {
    return codes.map(c => `${DAYS[Number(c[0])]}(${c[1]})`).join('、');
  }

  function teacherColor(name) {
    if (!name) return COLORS[0];
    let h = 0;
    for (let i = 0; i < name.length; i++) h = name.charCodeAt(i) + ((h << 5) - h);
    return COLORS[Math.abs(h) % COLORS.length];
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
        const { g, idx } = item;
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

  window.SchApp = {
    hideToast() { document.getElementById('toast').classList.add('hidden'); },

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
      btn.disabled = true; btn.textContent = '儲存中...';
      setStatus('寫回 A3 中...', 'loading');

      const payload = groups.map(g => ({
        ...g,
        timeCode: g._codes.sort().join(','),
        timeText: codesToText(g._codes.sort())
      }));

      google.script.run
        .withSuccessHandler(res => {
          btn.disabled = false; btn.textContent = '💾 儲存寫回 A3';
          isDirty = false; setStatus('A3 已儲存', 'ok');
          showToast('success', '儲存成功', `已備份並寫回 ${res.count} 列。`);
        })
        .withFailureHandler(err => {
          btn.disabled = false; btn.textContent = '💾 儲存寫回 A3';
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
        el.className = (m === mode)
          ? 'px-3 py-1.5 rounded-md font-bold bg-indigo-600 text-white shadow-sm'
          : 'px-3 py-1.5 rounded-md font-medium text-slate-600 hover:bg-slate-200/70';
      });
      this.refreshFilterOptions();
      this.render();
    },

    refreshFilterOptions() {
      const sel = document.getElementById('filterSelect');
      if (viewMode === 'all') {
        sel.classList.add('hidden');
        return;
      }
      sel.classList.remove('hidden');
      const key = viewMode === 'teacher' ? 'teacher' : 'room';
      const items = [...new Set(groups.map(g => g[key]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
      if (!items.includes(filterValue)) filterValue = items[0] || '';
      sel.innerHTML = items.map(v => `<option value="${v}">${v}</option>`).join('');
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

    render() {
      const { issues, conflictIdxSet } = findConflicts(groups);

      // 衝堂摘要列
      const badge = document.getElementById('conflictBadge');
      const panel = document.getElementById('conflictList');
      badge.textContent = issues.length ? `衝堂 ${issues.length} 筆` : '✓ 無衝堂';
      badge.className = 'text-xs font-bold px-2.5 py-1 rounded-full ' + (issues.length ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700');
      panel.innerHTML = issues.length
        ? issues.map(i => `<div class="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded px-2 py-1"><span class="font-bold">[${i.type}]</span> ${i.msg}</div>`).join('')
        : '<div class="text-xs text-emerald-700">目前所有教師、教室、學生皆無同時段衝堂。</div>';

      // 未排滿節數的組別（放左側池）
      const unplacedWrap = document.getElementById('unplacedPool');
      unplacedWrap.innerHTML = '';
      groups.forEach((g, idx) => {
        const target = Number(g.periods) || 0;
        const placed = g._codes.length;
        if (placed >= target) return;
        const chip = document.createElement('button');
        chip.type = 'button';
        const isSel = selectedBlock && selectedBlock.groupIdx === idx && selectedBlock.code === null;
        chip.className = 'w-full text-left p-2 rounded-lg border text-xs transition ' +
          (isSel ? 'ring-2 ring-indigo-600 bg-indigo-50 border-indigo-400' : 'bg-amber-50 border-amber-200 hover:bg-amber-100');
        chip.innerHTML = `<div class="font-bold text-slate-900 truncate">${g.name}</div><div class="text-[11px] text-slate-600">${g.teacher || '未定'} · 已排 ${placed}/${target} 節</div>`;
        chip.draggable = true;
        chip.ondragstart = e => {
          e.dataTransfer.setData('text/plain', JSON.stringify({ groupIdx: idx, code: null }));
        };
        chip.onclick = () => {
          selectedBlock = isSel ? null : { groupIdx: idx, code: null };
          this.render();
        };
        unplacedWrap.appendChild(chip);
      });
      if (!unplacedWrap.children.length) {
        unplacedWrap.innerHTML = '<div class="text-xs text-slate-400 text-center py-4">全部組別都已排滿節數</div>';
      }

      // 主課表網格
      const tbody = document.getElementById('scheduleBody');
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

            const block = document.createElement('div');
            block.draggable = true;
            block.className = `rounded border px-1.5 py-1 text-xs cursor-move select-none transition ${isConflict ? 'bg-rose-100 border-rose-500 text-rose-900 ring-1 ring-rose-400' : teacherColor(g.teacher)} ${isSel ? 'ring-2 ring-indigo-600' : ''}`;
            block.innerHTML = `<div class="font-bold leading-tight truncate">${isConflict ? '⚠️' : ''}${g.name}</div><div class="text-[10px] opacity-80 truncate">${g.teacher || ''}${g.room ? ' · ' + g.room : ''}</div>`;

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
    SchApp.loadData(false);
  });
})();
