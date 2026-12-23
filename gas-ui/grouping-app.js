(function () {
  const MAIN_SUBJECTS = ['國文', '英文', '數學', '生活', '社交'];
  const BOOL_FIELDS = ['國文', '英文', '數學', '生活', '社交', '巡迴', '訓練', '交通費', '教助員', '不入班'];
  const SUPPORT_FIELDS = ['交通費', '教助員', '不入班'];

  let currentTab = 'board';
  let viewMode = 'teacher';
  let poolOpen = window.innerWidth >= 640;
  let students = [];
  let groups = [];
  let teacherRoomMap = {};
  let selected = null;
  let isDirty = false;
  let undoStack = [];
  let previewRows = [];
  let toastTimer = null;

  // A0設定（統一讀取學期代碼、當前版本與報表頁尾備註）
  let a0State = {
    loaded: false,
    schoolName: '臺南市立新市國民中學',
    termCode: '115-1',
    semesterText: '115學年度第一學期',
    currentVersion: '',
    notes: []
  };

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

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

    let schoolName = a0State.schoolName || '臺南市立新市國民中學';
    let termCode = a0State.termCode || '115-1';
    let semesterText = a0State.semesterText || '115學年度第一學期';
    let currentVersion = '';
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
            semesterText = termCodeToSemester(termCode);
          } else {
            semesterText = termCodeToSemester(colB);
          }
        }
      } else if (colA.includes('分組版本') || colA.includes('當前版本') || colA === '版本代號' || colA === '版本') {
        if (colB) currentVersion = colB;
      } else if (colA.includes('排課版本')) {
        // 排課版本供排課系統使用，不列入分組表頁尾備註
      } else if (colA.includes('學校名稱') || colA === '學校') {
        if (colB) schoolName = colB;
      } else if (colB && colC) {
        notes.push({ key: colA, content: colB, applyTo: colC });
      }
    });

    a0State = { loaded: true, schoolName, termCode, semesterText, currentVersion, notes };
  }

  function getA0NotesFor(keywords) {
    const kws = Array.isArray(keywords) ? keywords : [keywords];
    return (a0State.notes || [])
      .filter(n => n.content && n.applyTo && (n.applyTo.includes('全部') || kws.some(k => k && n.applyTo.includes(k))))
      .map(n => n.content);
  }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function pushUndo() { undoStack.push(clone(groups)); if (undoStack.length > 15) undoStack.shift(); }

  function guessSubject(name, teacher) {
    const n = String(name || '');
    const t = String(teacher || '');
    if (!n && !t) return '其他';
    if (n.includes('巡迴')) return '巡迴';
    if (n.includes('訓練') || t.includes('支持')) return '訓練';
    if (n.includes('國')) return '國文';
    if (n.includes('英')) return '英文';
    if (n.includes('數')) return '數學';
    if (n.includes('生活')) return '生活';
    if (n.includes('社交')) return '社交';
    return '其他';
  }

  function isSupportOrItinerantGroup(g) {
    if (!g) return false;
    const sub = String(g.subject || '');
    const name = String(g.name || '');
    const teacher = String(g.teacher || '');
    if (sub === '訓練' || sub === '巡迴') return true;
    if (name.includes('訓練') || name.includes('巡迴')) return true;
    if (teacher.includes('支持')) return true;
    return !MAIN_SUBJECTS.includes(sub);
  }

  function getStudentCat(label) {
    const s = students.find(x => x.label === label);
    return (s && s.cat) ? s.cat.substring(0, 1) : '';
  }

  function isKnownStudent(label) {
    return students.some(s => s.label === label);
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

  let detectedSheets = {
    a0: 'A0設定',
    a1: 'A1個資',
    a2: 'A2配課',
    a3: 'A3授課',
    a4: 'A4原班',
    a5: 'A5簡介'
  };

  function findSheetName(allRes, codePrefix, keywords, fallback) {
    const names = (allRes && Array.isArray(allRes.sheetNames) && allRes.sheetNames.length)
      ? allRes.sheetNames
      : Object.keys((allRes && allRes.sheets) || {});
    const exactPrefix = names.find(n => n.toUpperCase().startsWith(codePrefix));
    if (exactPrefix) return exactPrefix;
    const byKw = names.find(n => (keywords || []).some(k => n.includes(k)));
    return byKw || fallback;
  }

  function inferGrade(cls) {
    const ch = String(cls || '').trim().replace(/班$/, '').charAt(0);
    if (ch === '7' || ch === '1') return '1';
    if (ch === '8' || ch === '2') return '2';
    if (ch === '9' || ch === '3') return '3';
    return ch;
  }

  function classAliases(cls) {
    const c = String(cls || '').trim().replace(/班$/, '');
    if (!c) return [];
    const out = [c];
    if (/^[789]\d{2}$/.test(c)) out.push(String(Number(c[0]) - 6) + c.slice(1));
    else if (/^[123]\d{2}$/.test(c)) out.push(String(Number(c[0]) + 6) + c.slice(1));
    return out;
  }

  function parseA4ClassesFromRaw(rawRows) {
    const classes = {};
    const vals = Array.isArray(rawRows) ? rawRows : [];
    if (!vals.length) return classes;
    let headerIdx = vals.findIndex(r => Array.isArray(r) && String(r[0] || '').trim() === '班級');
    if (headerIdx < 0) headerIdx = 2;
    for (let r = headerIdx + 1; r < vals.length; r++) {
      const row = vals[r] || [];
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
      classAliases(rawCls).forEach(code => { classes[code] = { class: code, orig }; });
    }
    return classes;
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

  function adaptAllSheetsPayload(res) {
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

    if (raw[detectedSheets.a0]) parseA0SheetRows(raw[detectedSheets.a0]);

    const a4Classes = parseA4ClassesFromRaw(raw[detectedSheets.a4]);

    // 1. A1個資 -> 基礎學生清單
    const stuList = [];
    const stuMap = {};
    (sheets[detectedSheets.a1] || []).forEach(r => {
      const cls = String(r['班級'] || '').trim().replace(/班$/, '');
      const name = String(r['姓名'] || r['學生'] || '').trim();
      if (!cls && !name) return;
      const label = String(r['班級姓名'] || (cls + name)).trim();
      const hitA4 = classAliases(cls).map(k => a4Classes[k]).find(Boolean);
      const stu = {
        id: label,
        class: cls,
        grade: inferGrade(cls),
        seatNo: String(r['座號'] || '').trim(),
        name,
        label,
        cat: String(r['身心障礙類別'] || r['障礙類別'] || '').trim(),
        counselor: String(r['輔導教師'] || '').trim(),
        tutor: String(r['導師'] || '').trim(),
        flags: {},
        teamText: '',
        specialNote: '',
        orig: hitA4 ? hitA4.orig : {}
      };
      stuList.push(stu);
      stuMap[cls + name] = stu;
      stuMap[label] = stu;
    });

    // 2. 合併 A2配課
    (sheets[detectedSheets.a2] || []).forEach(r => {
      const cls = String(r['班級'] || '').trim().replace(/班$/, '');
      const name = String(r['學生'] || r['姓名'] || '').trim();
      if (!cls && !name) return;
      let stu = stuMap[cls + name] || stuList.find(s => s.name === name && (!cls || classAliases(s.class).includes(cls)));
      if (!stu) {
        const hitA4 = classAliases(cls).map(k => a4Classes[k]).find(Boolean);
        stu = { id: cls + name, class: cls, grade: inferGrade(cls), seatNo: '', name, label: cls + name, cat: '', counselor: '', tutor: '', flags: {}, teamText: '', specialNote: '', orig: hitA4 ? hitA4.orig : {} };
        stuList.push(stu);
        stuMap[cls + name] = stu;
      }
      BOOL_FIELDS.forEach(f => {
        if (r[f] !== undefined) {
          const v = String(r[f]).trim().toUpperCase();
          stu.flags[f] = (v === 'TRUE' || v === '✓' || v === 'V' || v === '1' || v === '是');
        }
      });
      if (r['專團'] !== undefined) stu.teamText = String(r['專團'] || '').trim();
    });

    // 3. 合併 A5簡介（特殊狀況）
    (sheets[detectedSheets.a5] || []).forEach(r => {
      const cls = String(r['班級'] || '').trim().replace(/班$/, '');
      const name = String(r['學生'] || r['姓名'] || '').trim();
      const note = String(r['特殊狀況'] || '').trim();
      if (!name || !note) return;
      const stu = stuMap[cls + name] || stuList.find(s => s.name === name && (!cls || classAliases(s.class).includes(cls)));
      if (stu) stu.specialNote = note;
    });

    // 4. 解析 A3授課（前端判斷科目與推導教師預設教室）
    const grpList = [];
    const roomMap = {};
    (sheets[detectedSheets.a3] || []).forEach((r, idx) => {
      const name = String(r['分組'] || '').trim();
      const teacher = String(r['特教教師'] || '').trim();
      if (!name && !teacher) return;
      const room = String(r['上課地點'] || '').trim();
      const rawP = String(r['節數'] || '').trim();
      const stuStr = String(r['學生'] || '').trim();
      if (teacher && room && !roomMap[teacher]) roomMap[teacher] = room;
      grpList.push({
        id: 'G_' + (idx + 1),
        note: String(r['備註'] || '').trim(),
        teacher,
        name,
        subject: guessSubject(name, teacher),
        periods: rawP === '' ? '' : Number(rawP),
        room,
        timeCode: String(r['時間代碼'] || '').trim(),
        timeText: String(r['時間'] || '').trim(),
        students: stuStr ? stuStr.split(/[、,，\n]+/).map(s => s.trim()).filter(Boolean) : []
      });
    });

    return { students: stuList, groups: grpList, teacherRoomMap: roomMap };
  }

  window.App = {
    hideToast() { document.getElementById('toast').classList.add('hidden'); },

    undoLast() {
      if (undoStack.length === 0) return showToast('info', '沒有可復原的動作', '');
      groups = undoStack.pop();
      markDirty();
      this.renderAll();
      showToast('info', '已復原上一步', '');
    },

    loadData(askConfirm) {
      if (askConfirm && isDirty && !confirm('尚有未儲存的變更，確定要重新讀取並覆蓋嗎？')) return;
      setStatus('讀取試算表中...', 'loading');

      const onApply = (parsed) => {
        students = (parsed.students || []).map(s => ({ ...s, flags: s.flags || {} }));
        groups = parsed.groups || [];
        teacherRoomMap = parsed.teacherRoomMap || {};
        selected = null;
        isDirty = false;
        undoStack = [];
        setStatus('已同步', 'ok');
        this.renderAll();
        showToast('success', '讀取完成', '共 ' + students.length + ' 位學生、' + groups.length + ' 個組別。');
      };

      const onFail = (err) => {
        setStatus('讀取失敗', 'dirty');
        showToast('danger', '讀取失敗', (err && err.message) || String(err));
      };

      const runner = google.script.run
        .withSuccessHandler(res => {
          if (res && res.sheets) {
            onApply(adaptAllSheetsPayload(res));
            a3Signature = a3SignatureOf((res.raw || {})[detectedSheets.a3]);
          } else {
            if (res && res.a0Rows) parseA0SheetRows(res.a0Rows);
            onApply(res || {});
          }
        })
        .withFailureHandler(onFail);

      if (typeof runner.getAllSheetsData === 'function') {
        runner.getAllSheetsData();
      } else if (typeof runner.getInitialData === 'function') {
        runner.getInitialData();
      } else {
        onFail(new Error('Code.gs 尚未部署 getAllSheetsData()'));
      }
    },

    saveCurrentTab() {
      const btn = document.getElementById('btnSave');
      btn.disabled = true; btn.textContent = '儲存中...';
      setStatus('寫入中...', 'loading');

      if (currentTab === 'needs') {
        const onOk = () => {
          btn.disabled = false; btn.textContent = '💾 儲存';
          isDirty = false; setStatus('A2 已儲存', 'ok');
          showToast('success', 'A2 需求已儲存', '僅更新勾選格與專團欄，不動到右側統計公式。');
        };
        const onErr = (err) => {
          btn.disabled = false; btn.textContent = '💾 儲存';
          setStatus('儲存失敗', 'dirty');
          showToast('danger', '儲存失敗', (err && err.message) || String(err));
        };
        const runner = google.script.run.withSuccessHandler(onOk).withFailureHandler(onErr);
        if (typeof runner.batchUpdateSheetByHeader === 'function') {
          const items = students.map(s => {
            const updates = { '專團': s.teamText || '' };
            BOOL_FIELDS.forEach(f => { updates[f] = Boolean(s.flags && s.flags[f]); });
            return { key: [s.class || '', s.name || ''], updates };
          });
          runner.batchUpdateSheetByHeader(detectedSheets.a2, ['班級', '學生'], items);
        } else {
          runner.saveNeedsToA2(students);
        }
      } else {
        const note = prompt('請輸入這次儲存的版本備註：', '分組調整');
        if (note === null) { btn.disabled = false; btn.textContent = '💾 儲存'; setStatus(isDirty ? '有未儲存變更' : '已同步', isDirty ? 'dirty' : 'ok'); return; }
        const onOk = (res) => {
          btn.disabled = false; btn.textContent = '💾 儲存';
          isDirty = false; setStatus('A3 已儲存', 'ok');
          const cnt = (res && res.count !== undefined) ? res.count : groups.length;
          const over = cnt > 52;
          // 若 A0設定 存在「分組版本」，同步更新
          try {
            const r2 = google.script.run.withFailureHandler(() => {});
            if (typeof r2.updateSheetByHeader === 'function') {
              const verTxt = `${(res && res.savedAt) || ''} ${note}`.trim();
              r2.updateSheetByHeader(detectedSheets.a0, '項目', '分組版本', { '內容': verTxt });
              a0State.currentVersion = verTxt;
            }
          } catch (_) {}
          showToast('success', '儲存成功', '已安全寫回 ' + detectedSheets.a3 + ' 共 ' + cnt + ' 列' + (over ? '（超過52組）' : ''));
        };
        const onErr = (err) => {
          btn.disabled = false; btn.textContent = '💾 儲存';
          setStatus('儲存失敗', 'dirty');
          showToast('danger', '儲存失敗', (err && err.message) || String(err));
        };
        const runner = google.script.run.withSuccessHandler(onOk).withFailureHandler(onErr);
        if (typeof runner.replaceSheetColumnsByHeader === 'function') {
          const headers = ['特教教師', '分組', '節數', '上課地點', '時間代碼', '學生']; // 不寫「備註」與「時間」(公式)
          const rowObjects = groups.map(g => ({
            '特教教師': g.teacher || '',
            '分組': g.name || '',
            '節數': (g.periods === '' || g.periods === null || g.periods === undefined) ? '' : Number(g.periods),
            '上課地點': g.room || '',
            '時間代碼': g.timeCode || '',
            '學生': Array.isArray(g.students) ? g.students.join('、') : (g.students || '')
          }));
          writeA3IfUnchanged(headers, rowObjects, onOk, onErr);
        } else {
          runner.saveGroupsToA3(groups, note);
        }
      }
    },

    switchTab(tab) {
      currentTab = tab;
      ['needs', 'groups', 'board'].forEach(t => {
        document.getElementById('panel' + t.charAt(0).toUpperCase() + t.slice(1)).classList.toggle('hidden', t !== tab);
        document.getElementById('tab' + t.charAt(0).toUpperCase() + t.slice(1)).className = (t === tab)
          ? 'px-3 py-1.5 rounded-md font-bold whitespace-nowrap bg-indigo-600 text-white shadow-sm'
          : 'px-3 py-1.5 rounded-md font-medium whitespace-nowrap text-slate-600 hover:bg-slate-200/70';
      });
      this.renderAll();
    },

    renderAll() {
      if (currentTab === 'needs') this.renderNeedsTab();
      if (currentTab === 'groups') this.renderGroupsTab();
      if (currentTab === 'board') this.renderBoardTab();
    },

    renderNeedsTab() {
      const fGrade = document.getElementById('needsGradeFilter').value;
      const list = students.filter(s => fGrade === 'ALL' || s.grade === fGrade);
      const cols = BOOL_FIELDS.map(f => `<th class="py-2.5 px-1.5 text-center whitespace-nowrap">${f}</th>`).join('');
      const rows = list.map(s => {
        const checks = BOOL_FIELDS.map(f => `<td class="py-2 px-1.5 text-center"><input type="checkbox" ${s.flags && s.flags[f] ? 'checked' : ''} onchange="App.toggleNeed('${s.id}','${f}',this.checked)" class="w-4 h-4 rounded border-slate-300 text-indigo-600" /></td>`).join('');
        return `<tr class="hover:bg-slate-50">
          <td class="py-2 px-3 font-bold whitespace-nowrap text-sm">${s.label}</td>
          <td class="py-2 px-2 text-center text-slate-500 whitespace-nowrap text-sm">${s.cat || ''}</td>
          ${checks}
          <td class="py-2 px-2 min-w-[120px]"><input value="${s.teamText || ''}" onchange="App.updateTeamText('${s.id}',this.value)" placeholder="文字" class="w-full border border-slate-200 rounded px-2 py-1 text-xs" /></td>
        </tr>`;
      }).join('');
      document.getElementById('needsTableWrap').innerHTML = `<table class="w-full text-sm text-left border-collapse min-w-[860px]"><thead><tr class="bg-slate-50 border-b border-slate-200 text-slate-700"><th class="py-2.5 px-3">班級姓名</th><th class="py-2.5 px-2 text-center">障礙類別</th>${cols}<th class="py-2.5 px-2">專團(文字)</th></tr></thead><tbody class="divide-y divide-slate-100">${rows}</tbody></table>`;
    },

    toggleNeed(id, field, val) {
      const s = students.find(x => x.id === id);
      if (s) { s.flags = s.flags || {}; s.flags[field] = val; markDirty(); }
    },
    updateTeamText(id, val) {
      const s = students.find(x => x.id === id);
      if (s) { s.teamText = val; markDirty(); }
    },

    togglePasteBox() { document.getElementById('pasteBox').classList.toggle('hidden'); },
    cancelPreview() { previewRows = []; document.getElementById('previewBox').classList.add('hidden'); },

    splitStickyStudents(str) {
      if (!str) return [];
      const clean = str.replace(/[、,，\s]+/g, '');
      const matches = clean.match(/\d{3}[^0-9]+/g);
      if (matches && matches.length > 0) return matches.map(m => m.replace(/\(.*?\)|（.*?）/g, '').trim()).filter(Boolean);
      return str.split(/[、,，\s]+/).map(s => s.replace(/\(.*?\)|（.*?）/g, '').trim()).filter(Boolean);
    },

    parseLocalToPreview() {
      const raw = document.getElementById('pasteTextarea').value.trim();
      if (!raw) return showToast('info', '請先貼上文字', '');
      const defTea = document.getElementById('pasteDefaultTeacher').value.trim() || '未定';
      const defRoom = document.getElementById('pasteDefaultRoom').value.trim();
      previewRows = [];
      raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean).forEach(line => {
        const parts = line.includes('\t') ? line.split('\t').map(p => p.trim()) : line.split(/[,，]/).map(p => p.trim());
        if (!parts[0]) return;
        let teacher = defTea, name = '', periods = '', room = defRoom, stuList = [];
        if (parts.length >= 2 && /^\d+$/.test(parts[1])) {
          name = parts[0]; periods = Number(parts[1]); stuList = this.splitStickyStudents(parts[2] || '');
        } else {
          teacher = parts[0] || defTea;
          name = parts[1] || '';
          periods = (parts[2] !== undefined && parts[2] !== '' && !isNaN(Number(parts[2]))) ? Number(parts[2]) : '';
          room = parts[3] || defRoom || teacherRoomMap[teacher] || '';
        }
        previewRows.push({ teacher, name, periods, room, students: stuList });
      });
      this.renderPreview();
    },

    parseWithAiToPreview() {
      const raw = document.getElementById('pasteTextarea').value.trim();
      if (!raw) return showToast('info', '請先貼上或口述文字', '');
      const btn = document.getElementById('btnAiClean');
      btn.disabled = true; btn.textContent = 'AI 清洗中...';
      const defTea = document.getElementById('pasteDefaultTeacher').value.trim() || '未定';
      const defRoom = document.getElementById('pasteDefaultRoom').value.trim();
      google.script.run
        .withSuccessHandler(arr => {
          btn.disabled = false; btn.textContent = '✨ AI 清洗並預覽';
          previewRows = (arr || []).map(x => ({
            teacher: x.teacher || defTea,
            name: x.name || '',
            periods: (x.periods === null || x.periods === undefined || x.periods === '') ? '' : Number(x.periods),
            room: x.room || defRoom || teacherRoomMap[x.teacher] || '',
            students: Array.isArray(x.students) ? x.students : []
          }));
          this.renderPreview();
        })
        .withFailureHandler(err => {
          btn.disabled = false; btn.textContent = '✨ AI 清洗並預覽';
          showToast('danger', 'AI 清洗失敗', err.message || String(err));
        })
        .cleanPasteWithAI(raw, students.map(s => s.label), defTea, defRoom);
    },

    renderPreview() {
      document.getElementById('previewBox').classList.remove('hidden');
      document.getElementById('previewCount').textContent = '共解析出 ' + previewRows.length + ' 組';
      const rowsHtml = previewRows.map(r => {
        const badP = (r.periods === '' || r.periods === null || isNaN(r.periods));
        const stuHtml = (r.students || []).map(st => {
          const ok = isKnownStudent(st);
          return `<span class="inline-block px-1.5 py-0.5 rounded mr-1 mb-0.5 ${ok ? 'bg-slate-100 text-slate-700' : 'bg-rose-100 text-rose-700 font-bold'}">${st}${ok ? '' : '?'}</span>`;
        }).join('');
        return `<tr class="border-b border-slate-100"><td class="p-2">${r.teacher}</td><td class="p-2 font-bold">${r.name || '<span class="text-rose-600">缺組名</span>'}</td><td class="p-2 text-center ${badP ? 'bg-rose-100 text-rose-700 font-bold' : ''}">${badP ? '缺節數' : r.periods}</td><td class="p-2">${r.room || ''}</td><td class="p-2">${stuHtml}</td></tr>`;
      }).join('');
      document.getElementById('previewTableWrap').innerHTML = `<table class="w-full text-xs text-left border-collapse"><thead><tr class="bg-slate-50 border-b"><th class="p-2">教師</th><th class="p-2">組名</th><th class="p-2 text-center">節數</th><th class="p-2">地點</th><th class="p-2">學生</th></tr></thead><tbody>${rowsHtml}</tbody></table>`;
    },

    commitPreview(replaceAll) {
      if (previewRows.length === 0) return;
      if (replaceAll && !confirm('確定清空舊組別並換成預覽內容？')) return;
      pushUndo();
      const mapped = previewRows.map((r, i) => ({
        id: 'G_' + Date.now() + '_' + i,
        note: '', teacher: r.teacher, name: r.name, subject: guessSubject(r.name, r.teacher),
        periods: r.periods, room: r.room || teacherRoomMap[r.teacher] || '',
        timeCode: '', timeText: '', students: r.students || []
      }));
      groups = replaceAll ? mapped : groups.concat(mapped);
      this.cancelPreview();
      document.getElementById('pasteTextarea').value = '';
      markDirty(); this.renderGroupsTab();
      showToast('success', '已匯入 ' + mapped.length + ' 組', '請記得按右上角「儲存」。');
    },

    renderGroupsTab() {
      document.getElementById('limitWarning').classList.toggle('hidden', groups.length <= 52);
      document.getElementById('groupsTableBody').innerHTML = groups.map((g, idx) => `
        <tr class="hover:bg-slate-50">
          <td class="py-2 px-1 text-center whitespace-nowrap">
            <button onclick="App.moveGroup(${idx},-1)" ${idx === 0 ? 'disabled' : ''} class="text-xs px-1 hover:bg-slate-200 disabled:opacity-25">▲</button>
            <button onclick="App.moveGroup(${idx},1)" ${idx === groups.length - 1 ? 'disabled' : ''} class="text-xs px-1 hover:bg-slate-200 disabled:opacity-25">▼</button>
          </td>
          <td class="py-2 px-1.5"><input value="${g.subject || ''}" onchange="App.updateGroupField(${idx},'subject',this.value)" class="w-full border border-slate-200 rounded px-2 py-1 text-sm bg-white" /></td>
          <td class="py-2 px-1.5"><input value="${g.name || ''}" onchange="App.updateGroupField(${idx},'name',this.value)" class="w-full border border-slate-200 rounded px-2 py-1 text-sm font-medium" /></td>
          <td class="py-2 px-1.5"><input value="${g.teacher || ''}" onchange="App.updateGroupField(${idx},'teacher',this.value)" class="w-full border border-slate-200 rounded px-2 py-1 text-sm bg-white" /></td>
          <td class="py-2 px-1.5"><input type="number" min="0" value="${g.periods === '' ? '' : g.periods}" onchange="App.updateGroupField(${idx},'periods',this.value===''?'':Number(this.value))" class="w-full border border-slate-200 rounded px-1 py-1 text-sm text-center ${g.periods===''?'bg-rose-50 border-rose-300':''}" /></td>
          <td class="py-2 px-1.5"><input value="${g.room || ''}" onchange="App.updateGroupField(${idx},'room',this.value)" class="w-full border border-slate-200 rounded px-1 py-1 text-sm text-center" /></td>
          <td class="py-2 px-1 text-center"><button onclick="App.deleteGroup(${idx})" class="text-slate-400 hover:text-rose-600 text-lg leading-none">×</button></td>
        </tr>
      `).join('');
    },

    updateGroupField(idx, field, val) {
      pushUndo(); groups[idx][field] = val;
      if (field === 'teacher' && !groups[idx].room && teacherRoomMap[val]) { groups[idx].room = teacherRoomMap[val]; this.renderGroupsTab(); }
      markDirty();
    },
    moveGroup(idx, delta) {
      const t = idx + delta;
      if (t < 0 || t >= groups.length) return;
      pushUndo(); const [item] = groups.splice(idx, 1); groups.splice(t, 0, item); markDirty(); this.renderGroupsTab();
    },
    quickAddGroup(subject) {
      pushUndo(); groups.push({ id: 'G_' + Date.now(), note: '', teacher: '', name: subject + '新組', subject, periods: '', room: '', timeCode: '', timeText: '', students: [] });
      markDirty(); this.renderGroupsTab();
    },
    deleteGroup(idx) {
      if (!confirm('確定刪除「' + groups[idx].name + '」嗎？')) return;
      pushUndo(); groups.splice(idx, 1); markDirty(); this.renderAll();
    },

    togglePool() {
      poolOpen = !poolOpen;
      document.getElementById('poolDrawer').classList.toggle('hidden', !poolOpen);
      document.getElementById('poolToggleIcon').textContent = poolOpen ? '🙈' : '👥';
      document.getElementById('poolToggleText').textContent = poolOpen ? '收起名單' : '展開名單';
    },
    setView(m) { viewMode = m; this.renderBoardTab(); },
    clearSelection() { selected = null; },
    isStudentInSubject(label, sub) { return groups.some(g => (sub === 'ALL' || g.subject === sub) && (g.students || []).includes(label)); },

    renderBoardTab() {
      document.getElementById('poolDrawer').classList.toggle('hidden', !poolOpen);
      document.getElementById('poolToggleIcon').textContent = poolOpen ? '🙈' : '👥';
      document.getElementById('poolToggleText').textContent = poolOpen ? '收起名單' : '展開名單';
      ['Teacher', 'Subject'].forEach(k => {
        document.getElementById('btnView' + k).className = viewMode === k.toLowerCase()
          ? 'px-2.5 py-1 rounded font-bold bg-indigo-600 text-white shadow-sm'
          : 'px-2.5 py-1 rounded font-medium text-slate-600 hover:bg-slate-200/70';
      });
      this.renderPool();
      this.renderBoard();
    },

    renderPool() {
      const fSub = document.getElementById('boardFilterSubject').value;
      const showAll = document.getElementById('showAllStudents').checked;
      const showCat = document.getElementById('showCat').checked;

      const filtered = students.filter(s => {
        if (fSub !== 'ALL') {
          if (!showAll && !(s.flags && s.flags[fSub])) return false;
          if (!showAll && this.isStudentInSubject(s.label, fSub)) return false;
        } else if (!showAll) {
          const hasUn = ['國文','英文','數學','生活','社交','巡迴','訓練'].some(n => s.flags && s.flags[n] && !this.isStudentInSubject(s.label, n));
          if (!hasUn) return false;
        }
        return true;
      });

      document.getElementById('poolTitle').textContent = showAll ? '全部名單' : (fSub === 'ALL' ? '未分組' : fSub);
      document.getElementById('poolCount').textContent = filtered.length;
      const drawer = document.getElementById('poolDrawer');
      const hint = document.getElementById('selectionHint');
      if (selected && selected.fromGroupIdx !== null) {
        drawer.classList.add('pool-return-ready'); hint.textContent = '點此吸回';
      } else if (selected) {
        drawer.classList.remove('pool-return-ready'); hint.textContent = '已選 ' + selected.label;
      } else {
        drawer.classList.remove('pool-return-ready'); hint.textContent = '點人→點組';
      }

      const wrap = document.getElementById('studentPool');
      wrap.innerHTML = '';
      if (filtered.length === 0) {
        wrap.innerHTML = '<div class="text-xs text-slate-400 italic py-3 text-center">已分完</div>';
        return;
      }
      filtered.forEach(s => {
        const isSel = selected && selected.label === s.label && selected.fromGroupIdx === null;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'w-full text-left px-1.5 py-1 rounded text-[13px] font-medium border truncate transition ' + (isSel ? 'selected-chip' : 'bg-slate-50 border-slate-200 hover:bg-indigo-50');
        btn.textContent = s.label + (showCat && s.cat ? '(' + s.cat.substring(0, 1) + ')' : '');
        btn.onclick = e => {
          e.stopPropagation();
          selected = isSel ? null : { label: s.label, fromGroupIdx: null };
          this.renderBoardTab();
        };
        wrap.appendChild(btn);
      });
    },

    renderBoard() {
      const fSub = document.getElementById('boardFilterSubject').value;
      const showCat = document.getElementById('showCat').checked;
      const indexed = groups.map((g, idx) => ({ ...g, _idx: idx })).filter(g => fSub === 'ALL' || g.subject === fSub);
      const container = document.getElementById('boardContainer');
      container.innerHTML = '';
      if (indexed.length === 0) {
        container.innerHTML = '<div class="w-full text-center text-base text-slate-400 py-10">目前篩選沒有組別</div>';
        return;
      }

      const keyField = viewMode === 'teacher' ? 'teacher' : 'subject';
      const keys = [...new Set(indexed.map(g => g[keyField] || '未指定'))];

      keys.forEach(k => {
        const gs = indexed.filter(g => (g[keyField] || '未指定') === k);
        const totalP = gs.reduce((sum, g) => sum + Number(g.periods || 0), 0);

        const colEl = document.createElement('section');
        colEl.className = 'w-48 sm:w-52 shrink-0 flex flex-col bg-slate-200/70 border border-slate-300 rounded-xl overflow-hidden shadow-sm';
        colEl.innerHTML = `
          <div class="px-2.5 py-2 bg-slate-800 text-white flex items-baseline justify-between gap-1">
            <h3 class="font-bold text-base truncate">${k}</h3>
            <span class="text-xs text-slate-300 shrink-0">${totalP}節</span>
          </div>
          <div class="p-1.5 space-y-1.5" data-col></div>
        `;

        const colWrap = colEl.querySelector('[data-col]');
        gs.forEach(g => {
          const members = g.students || [];
          const canReceive = selected && selected.fromGroupIdx !== g._idx;
          const card = document.createElement('div');
          card.className = 'bg-white border-2 border-slate-200 rounded-lg p-1.5 transition ' + (canReceive ? 'drop-ready' : '');
          card.onclick = e => {
            e.stopPropagation();
            if (selected && selected.fromGroupIdx !== g._idx) {
              this.moveStudent(selected.label, selected.fromGroupIdx, g._idx);
              selected = null;
              this.renderBoardTab();
            }
          };

          const metaText = viewMode === 'subject'
            ? `${g.teacher || '未定'} · ${g.periods === '' ? '?' : g.periods}節`
            : `${g.periods === '' ? '?' : g.periods}節`;

          card.innerHTML = `
            <div class="flex items-baseline justify-between gap-1 mb-1 pb-1 border-b border-slate-100">
              <div class="font-bold text-sm text-slate-900 truncate">${g.name}</div>
              <div class="text-xs text-slate-500 shrink-0">${metaText}</div>
            </div>
            <div class="grid grid-cols-2 gap-1 min-h-[22px]" data-members></div>
          `;

          const mWrap = card.querySelector('[data-members]');
          if (members.length === 0) {
            mWrap.innerHTML = `<span class="col-span-2 text-xs text-slate-400 italic text-center py-0.5">${canReceive ? '點此吸入' : '空'}</span>`;
          } else {
            members.forEach(label => {
              const isSel = selected && selected.label === label && selected.fromGroupIdx === g._idx;
              const c = showCat ? getStudentCat(label) : '';
              const chip = document.createElement('button');
              chip.type = 'button';
              chip.className = 'text-left px-1 py-0.5 rounded text-[13px] font-medium border truncate transition ' + (isSel ? 'selected-chip' : 'bg-slate-50 border-slate-200 hover:bg-indigo-50');
              chip.textContent = label + (c ? '(' + c + ')' : '');
              chip.onclick = e => {
                e.stopPropagation();
                selected = isSel ? null : { label: label, fromGroupIdx: g._idx };
                this.renderBoardTab();
              };
              mWrap.appendChild(chip);
            });
          }
          colWrap.appendChild(card);
        });
        container.appendChild(colEl);
      });
    },

    moveStudent(label, fromIdx, toIdx) {
      const target = groups[toIdx];
      if (!target) return;
      target.students = target.students || [];
      if (target.students.includes(label)) return showToast('info', '已在組內', label + ' 已在「' + target.name + '」');
      pushUndo();
      if (fromIdx !== null && groups[fromIdx] && groups[fromIdx].subject === target.subject) {
        groups[fromIdx].students = (groups[fromIdx].students || []).filter(s => s !== label);
      }
      target.students.push(label);
      markDirty();
      showToast('success', '已加入組別', label + ' → ' + target.name);
    },

    handlePoolBackgroundClick() {
      if (selected && selected.fromGroupIdx !== null) {
        pushUndo();
        const g = groups[selected.fromGroupIdx];
        g.students = (g.students || []).filter(s => s !== selected.label);
        markDirty(); selected = null; this.renderBoardTab();
        showToast('info', '已移回名單池', '誤按可點上方 ↩ 復原');
      }
    },
    handleBoardBackgroundClick(e) {
      if (e.target.id === 'boardContainer' || e.target.tagName === 'MAIN') this.handlePoolBackgroundClick();
    },

    togglePrintMenu(e) {
      if (e && e.stopPropagation) e.stopPropagation();
      const dd = document.getElementById('grpPrintDropdown');
      if (dd) dd.classList.toggle('hidden');
    },
    closePrintMenu() {
      const dd = document.getElementById('grpPrintDropdown');
      if (dd) dd.classList.add('hidden');
    },
    openExportModal() { this.togglePrintMenu(); },
    closeExportModal() { this.closePrintMenu(); },

    runPrintAction(action) {
      this.closePrintMenu();
      if (action === 'docx') {
        this.doRealDocx();
        return;
      }
      let target = action;
      if (target === 'current') {
        if (currentTab === 'needs') {
          target = 'needs';
        } else if (currentTab === 'board') {
          const fSubEl = document.getElementById('boardFilterSubject');
          const fSub = fSubEl ? fSubEl.value : 'ALL';
          target = (fSub === '巡迴' || fSub === '訓練') ? 'support' : 'grouping';
        } else {
          target = 'grouping';
        }
      }
      this.doPrint(target);
    },

    formatStuListHtml(list) {
      const items = (list || []).filter(Boolean);
      if (!items.length) return '';
      return `<div class="grp-stu-grid">` +
        items.map(st => `<span class="grp-stu-item">${escapeHtml(st)}</span>`).join('') +
        `</div>`;
    },
    formatStuListPlain(list) {
      const items = (list || []).filter(Boolean);
      const lines = [];
      for (let i = 0; i < items.length; i += 2) lines.push(items.slice(i, i + 2).join('　'));
      return lines.join('\n');
    },
    buildGroupMatrix(targetGroups) {
      const teachers = [...new Set(targetGroups.map(g => g.teacher || '未定'))];
      const byT = {}; let maxR = 0;
      teachers.forEach(t => {
        const gs = targetGroups.filter(g => (g.teacher || '未定') === t);
        const total = gs.reduce((s, g) => s + Number(g.periods || 0), 0);
        byT[t] = { gs, total };
        if (gs.length > maxR) maxR = gs.length;
      });
      return { teachers, byT, maxR };
    },
    getGroupingFooterLines(fallbackPrinciples) {
      const a0Notes = getA0NotesFor(['分組', '分組表']);
      if (a0Notes.length) return a0Notes;
      return fallbackPrinciples
        ? ['排課原則：1.以國英數為主，社會及輔導課不抽。2.三年級不抽輔導課。3.特殊抽課請依個別需求協調。']
        : [];
    },
    buildFooterHtml(lines) {
      if (!lines || !lines.length) return '';
      return `<div class="grp-print-footer">` + lines.map(line => {
        const parts = String(line).replace(/\r\n?/g, '\n').split('\n').map(s => s.trim()).filter(Boolean);
        return parts.map(p => `<div class="grp-print-footer-line">${escapeHtml(p)}</div>`).join('');
      }).join('') + `</div>`;
    },
    buildNeedsPageHtml(sem) {
      const count = Math.max(1, students.length);
      const verLine = a0State.currentVersion
        ? `<div class="grp-print-ver">版本：${escapeHtml(a0State.currentVersion)}</div>`
        : '';
      // A4 296mm - 上下安全邊界 13mm - 標題/版本 - 表頭 6.5mm - 底部緩衝 2mm，動態壓縮為剛好 1 頁
      const headerMm = verLine ? 12.5 : 9;
      const availBodyMm = Math.max(180, 296 - 13 - headerMm - 6.5 - 2);
      const rowHMm = Math.min(6.4, availBodyMm / count).toFixed(2);
      const fontPt = count <= 36 ? 9 : (count <= 44 ? 8.2 : (count <= 54 ? 7.5 : 6.9));
      const thFontPt = count <= 44 ? 8.3 : 7.6;

      const th = `<tr style="height:6.5mm;font-size:${thFontPt}pt;">` +
        `<th style="width:12.5%;">班級姓名</th>` +
        `<th style="width:12.5%;">障礙類別</th>` +
        BOOL_FIELDS.map(f => `<th style="width:5.6%;">${escapeHtml(f)}</th>`).join('') +
        `<th style="width:19%;">專團</th>` +
        `</tr>`;

      const tb = students.map(s =>
        `<tr style="height:${rowHMm}mm;">` +
        `<td class="grp-needs-left">${escapeHtml(s.label)}</td>` +
        `<td class="grp-needs-left">${escapeHtml(s.cat || '')}</td>` +
        BOOL_FIELDS.map(f => `<td class="grp-needs-chk">${s.flags && s.flags[f] ? '✓' : ''}</td>`).join('') +
        `<td class="grp-needs-left">${escapeHtml(s.teamText || '')}</td>` +
        `</tr>`
      ).join('');

      return `<div class="grp-print-page grp-print-needs">` +
        `<h2 class="grp-print-title">${escapeHtml(sem)} 學生需求與特教服務總表</h2>` +
        verLine +
        `<table class="grp-print-table grp-needs-table" style="font-size:${fontPt}pt;">` +
        `<thead>${th}</thead><tbody>${tb}</tbody>` +
        `</table>` +
        `</div>`;
    },
    buildGroupMatrixHtml(title, targetGroups, includePrinciples, compact) {
      const { teachers, byT, maxR } = this.buildGroupMatrix(targetGroups);
      const verLine = a0State.currentVersion
        ? `<div class="grp-print-ver">版本：${escapeHtml(a0State.currentVersion)}</div>`
        : '';
      if (teachers.length === 0) {
        return `<h2 class="grp-print-title">${escapeHtml(title)}</h2>${verLine}<div style="text-align:center;font-size:10pt;color:#555;padding:12px 0;">（目前無組別資料）</div>`;
      }
      const tWidth = (100 / teachers.length).toFixed(2);
      const head = '<tr>' + teachers.map(t =>
        `<th style="width:${tWidth}%;">${escapeHtml(t)}（${byT[t].total}節）</th>`
      ).join('') + '</tr>';
      let body = '';
      for (let r = 0; r < maxR; r++) {
        body += '<tr>' + teachers.map(t => {
          const g = byT[t].gs[r];
          if (!g) return '<td></td>';
          return `<td class="grp-matrix-cell">` +
            `<div class="grp-cell-head"><b>${escapeHtml(g.name)}</b>（${g.periods || 0}節）</div>` +
            `${this.formatStuListHtml(g.students)}` +
            `</td>`;
        }).join('') + '</tr>';
      }
      const footLines = includePrinciples ? this.getGroupingFooterLines(true) : [];
      const tblCls = compact ? 'grp-print-table grp-matrix-table grp-matrix-compact' : 'grp-print-table grp-matrix-table';
      return `<h2 class="grp-print-title">${escapeHtml(title)}</h2>${verLine}<table class="${tblCls}"><thead>${head}</thead><tbody>${body}</tbody></table>${this.buildFooterHtml(footLines)}`;
    },
    buildSupportSummaryHtml() {
      const rows = SUPPORT_FIELDS.map(f => {
        const list = students.filter(s => s.flags && s.flags[f]).map(s => s.label);
        return `<tr><th style="width:18%;">${escapeHtml(f)}</th><td>${list.length ? this.formatStuListHtml(list) : '（無）'}</td></tr>`;
      }).join('');
      const teamList = students.filter(s => s.teamText).map(s => `${s.label}(${s.teamText})`);
      const teamRow = `<tr><th style="width:18%;">專業團隊</th><td>${teamList.length ? this.formatStuListHtml(teamList) : '（無）'}</td></tr>`;
      return `<h3 class="grp-print-sub">支持性服務名單彙整</h3><table class="grp-print-table grp-support-table"><tbody>${rows}${teamRow}</tbody></table>`;
    },
    buildGroupingPageHtml(sem) {
      const mainGroups = groups.filter(g => !isSupportOrItinerantGroup(g));
      return `<div class="grp-print-page grp-print-grouping">${this.buildGroupMatrixHtml(`${sem} 異想教室課程分組表`, mainGroups, true, false)}</div>`;
    },
    buildSupportPageHtml(sem) {
      const supportGroups = groups.filter(g => isSupportOrItinerantGroup(g));
      const p3Foot = this.buildFooterHtml(this.getGroupingFooterLines(false));
      return `<div class="grp-print-page grp-print-support">${this.buildGroupMatrixHtml(`${sem} 支持服務與巡迴輔導表`, supportGroups, false, true)}${this.buildSupportSummaryHtml()}${p3Foot}</div>`;
    },

    triggerInPlacePrint(pagesHtml, printDocTitle) {
      let root = document.getElementById('grpPrintRoot');
      if (!root) {
        root = document.createElement('div');
        root.id = 'grpPrintRoot';
        document.body.appendChild(root);
      }
      const prevTitle = document.title;
      if (printDocTitle) document.title = printDocTitle;
      root.innerHTML = pagesHtml;
      document.body.classList.add('grp-printing');

      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        document.body.classList.remove('grp-printing');
        root.innerHTML = '';
        document.title = prevTitle;
        window.removeEventListener('afterprint', cleanup);
      };
      window.addEventListener('afterprint', cleanup);
      setTimeout(() => {
        window.print();
        setTimeout(cleanup, 1200);
      }, 120);
    },

    doPrint(mode) {
      const term = a0State.termCode || '115-1';
      const sem = a0State.semesterText || termCodeToSemester(term);
      let html = '';
      let docTitle = `${term}_異想教室分組與需求總表`;

      if (mode === 'needs') {
        html = this.buildNeedsPageHtml(sem);
        docTitle = `${term}_學生需求總表`;
      } else if (mode === 'grouping') {
        html = this.buildGroupingPageHtml(sem);
        docTitle = `${term}_異想教室課程分組表`;
      } else if (mode === 'support') {
        html = this.buildSupportPageHtml(sem);
        docTitle = `${term}_支持服務與巡迴輔導表`;
      } else {
        html = this.buildNeedsPageHtml(sem) + this.buildGroupingPageHtml(sem) + this.buildSupportPageHtml(sem);
      }

      this.triggerInPlacePrint(html, docTitle);
    },

    doRealDocx() {
      const term = a0State.termCode || '115-1';
      const sem = a0State.semesterText || termCodeToSemester(term);
      const verSuffix = a0State.currentVersion ? `\n版本：${a0State.currentVersion}` : '';
      const pagesData = [];

      // 第 1 頁：學生需求與特教服務總表
      const needsRows = [['班級姓名', '障礙類別', ...BOOL_FIELDS, '專團']];
      students.forEach(s => needsRows.push([
        s.label, s.cat || '',
        ...BOOL_FIELDS.map(f => s.flags && s.flags[f] ? '✓' : ''),
        s.teamText || ''
      ]));
      pagesData.push({
        heading: `${sem} 學生需求與特教服務總表`,
        rows: needsRows,
        footerNote: a0State.currentVersion ? `版本：${a0State.currentVersion}` : ''
      });

      const addGroupPage = (title, gs, foot) => {
        const { teachers, byT, maxR } = this.buildGroupMatrix(gs);
        if (teachers.length === 0) return null;
        const rows = [teachers.map(t => `${t}（${byT[t].total}節）`)];
        for (let r = 0; r < maxR; r++) {
          rows.push(teachers.map(t => {
            const g = byT[t].gs[r];
            return g ? `${g.name}（${g.periods || 0}節）\n${this.formatStuListPlain(g.students)}` : '';
          }));
        }
        return { heading: title, rows, footerNote: foot };
      };

      // 第 2 頁：異想教室課程分組表（僅國英數、生活管理、社交技巧）
      const mainGroups = groups.filter(g => !isSupportOrItinerantGroup(g));
      const p2Foot = (this.getGroupingFooterLines(true).join('\n') + verSuffix).trim();
      const pg2 = addGroupPage(`${sem} 異想教室課程分組表`, mainGroups, p2Foot);
      if (pg2) pagesData.push(pg2);

      // 第 3 頁：支持服務（含生活訓練、社交訓練）與巡迴輔導 ＋ 支持性服務名單彙整
      const supportGroups = groups.filter(g => isSupportOrItinerantGroup(g));
      const pg3 = addGroupPage(`${sem} 支持服務與巡迴輔導表`, supportGroups, '');
      if (pg3) pagesData.push(pg3);

      const sRows = [['支持性服務項目', '學生名單']];
      SUPPORT_FIELDS.forEach(f => {
        const list = students.filter(s => s.flags && s.flags[f]).map(s => s.label);
        sRows.push([f, list.length ? this.formatStuListPlain(list) : '（無）']);
      });
      const teamList = students.filter(s => s.teamText).map(s => `${s.label}(${s.teamText})`);
      sRows.push(['專業團隊', teamList.length ? this.formatStuListPlain(teamList) : '（無）']);
      const p3Foot = (this.getGroupingFooterLines(false).join('\n') + verSuffix).trim();
      pagesData.push({ heading: `${sem} 支持性服務名單彙整`, rows: sRows, footerNote: p3Foot });

      const btn = document.getElementById('btnDocx');
      if (btn) { btn.disabled = true; btn.textContent = '⏳ 產生 Word 檔中...'; }
      showToast('info', '正在產生 Word 檔', '請稍候數秒...');
      google.script.run
        .withSuccessHandler(res => {
          if (btn) { btn.disabled = false; btn.textContent = '📄 下載 Word 檔'; }
          const link = document.createElement('a');
          link.href = 'data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,' + res.base64;
          link.download = res.filename;
          document.body.appendChild(link); link.click(); document.body.removeChild(link);
          showToast('success', '已下載 Word 檔', '暫存 Google 文件已自動丟垃圾桶。');
        })
        .withFailureHandler(err => {
          if (btn) { btn.disabled = false; btn.textContent = '📄 下載 Word 檔'; }
          showToast('danger', '產生失敗', (err && err.message) || String(err));
        })
        .exportRealDocx(`${term}_異想教室分組與需求總表`, pagesData);
    }
  };

  function mountShellIfNeeded() {
    if (!document.getElementById('groupingAppStyle')) {
      const style = document.createElement('style');
      style.id = 'groupingAppStyle';
      style.textContent = `
        body { font-family: "Noto Sans TC", "Microsoft JhengHei", system-ui, sans-serif; -webkit-tap-highlight-color: transparent; }
        .selected-chip { outline: 2.5px solid #4f46e5; outline-offset: 1px; background-color: #eef2ff !important; color: #312e81 !important; }
        .drop-ready { border-color: #6366f1 !important; background-color: #f5f3ff !important; cursor: pointer; }
        .pool-return-ready { background-color: #fef3c7 !important; border-color: #f59e0b !important; cursor: pointer; }
        .scrollbar-thin::-webkit-scrollbar { width: 5px; height: 5px; }
        .scrollbar-thin::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 9999px; }

        #grpPrintRoot { display: none; }
        .grp-print-page {
          width: 210mm;
          box-sizing: border-box;
          padding: 6.5mm 7mm;
          background: #fff;
          color: #000;
          font-family: "Microsoft JhengHei", "Noto Sans TC", sans-serif;
          display: flex;
          flex-direction: column;
          justify-content: flex-start;
          page-break-after: always;
          break-after: page;
        }
        .grp-print-page:last-child { page-break-after: auto; break-after: auto; }
        .grp-print-needs { height: 296mm; overflow: hidden; }
        .grp-print-title { text-align: center; font-size: 14pt; font-weight: 700; line-height: 1.2; margin: 0 0 2px 0; color: #000; }
        .grp-print-sub { font-size: 11pt; font-weight: 700; line-height: 1.2; margin: 8px 0 3px 0; color: #000; }
        .grp-print-ver { text-align: right; font-size: 8.5pt; line-height: 1.2; color: #333; margin-bottom: 2.5px; }
        .grp-print-table { width: 100%; border-collapse: collapse; table-layout: fixed; border: 1.5px solid #000; }
        .grp-print-table th, .grp-print-table td { border: 1px solid #000; box-sizing: border-box; color: #000; }
        .grp-print-table th { background: #e2e8f0 !important; font-weight: 700; text-align: center; padding: 2px 3px; line-height: 1.15; }
        .grp-needs-table td { padding: 0 2px; line-height: 1.08; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; vertical-align: middle; }
        .grp-needs-left { text-align: left; }
        .grp-needs-chk { text-align: center; font-weight: 700; }
        .grp-matrix-table { font-size: 9.2pt; line-height: 1.25; }
        .grp-matrix-compact { font-size: 8.5pt; line-height: 1.18; }
        .grp-matrix-cell { vertical-align: top; padding: 3px 4px; }
        .grp-matrix-compact .grp-matrix-cell { padding: 2px 3.5px; }
        .grp-cell-head { margin-bottom: 1.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .grp-stu-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 4px; row-gap: 0.5px; }
        .grp-stu-item { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .grp-support-table { font-size: 8.8pt; line-height: 1.22; }
        .grp-support-table th { background: #f1f5f9 !important; text-align: center; padding: 3px 4px; }
        .grp-support-table td { padding: 3px 5px; vertical-align: middle; }
        .grp-print-footer { margin-top: 4px; font-size: 8.8pt; line-height: 1.3; color: #111; text-align: left; }
        .grp-print-footer-line { text-align: left; padding-left: 0; margin-bottom: 1px; }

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
          body.grp-printing > *:not(#grpPrintRoot) { display: none !important; }
          body.grp-printing > #grpPrintRoot { display: block !important; }
        }
      `;
      document.head.appendChild(style);
    }

    if (!window._grpPrintOutsideBound) {
      window._grpPrintOutsideBound = true;
      document.addEventListener('click', (e) => {
        const wrap = document.getElementById('grpPrintMenuWrap');
        if (wrap && !wrap.contains(e.target)) App.closePrintMenu();
      });
    }

    const buildPrintMenuHtml = () => `
      <div id="grpPrintMenuWrap" class="relative inline-block">
        <button id="btnGrpPrintMenu" type="button" onclick="App.togglePrintMenu(event)" class="px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold whitespace-nowrap">🖨️ 列印 ▾</button>
        <div id="grpPrintDropdown" class="hidden absolute right-0 mt-1.5 w-48 bg-white border border-slate-200 rounded-xl shadow-lg py-1.5 z-50 text-sm text-slate-800">
          <button type="button" onclick="App.runPrintAction('current')" class="w-full text-left px-3.5 py-2 hover:bg-indigo-50 hover:text-indigo-700 font-medium flex items-center gap-2">🖨️ 列印本頁</button>
          <div class="my-1 border-t border-slate-100"></div>
          <button type="button" onclick="App.runPrintAction('needs')" class="w-full text-left px-3.5 py-2 hover:bg-indigo-50 hover:text-indigo-700 font-medium flex items-center gap-2">📋 列印需求總表</button>
          <button type="button" onclick="App.runPrintAction('grouping')" class="w-full text-left px-3.5 py-2 hover:bg-indigo-50 hover:text-indigo-700 font-medium flex items-center gap-2">👥 列印分組表</button>
          <button type="button" onclick="App.runPrintAction('support')" class="w-full text-left px-3.5 py-2 hover:bg-indigo-50 hover:text-indigo-700 font-medium flex items-center gap-2">🧩 列印支持服務表</button>
          <div class="my-1 border-t border-slate-100"></div>
          <button id="btnDocx" type="button" onclick="App.runPrintAction('docx')" class="w-full text-left px-3.5 py-2 hover:bg-blue-50 hover:text-blue-700 font-semibold text-blue-700 flex items-center gap-2">📄 下載 Word 檔</button>
        </div>
      </div>
    `;

    if (document.getElementById('panelBoard')) {
      const oldModal = document.getElementById('exportModal');
      if (oldModal) oldModal.remove();
      if (!document.getElementById('grpPrintMenuWrap')) {
        const oldBtn = document.querySelector('button[onclick*="openExportModal"]');
        if (oldBtn) {
          const tmp = document.createElement('div');
          tmp.innerHTML = buildPrintMenuHtml().trim();
          oldBtn.replaceWith(tmp.firstElementChild);
        }
      }
      return;
    }

    document.body.className = 'bg-slate-100 text-slate-800 h-screen flex flex-col overflow-hidden text-sm';
    const host = document.getElementById('app') || document.getElementById('groupingApp') || document.body;
    if (host !== document.body) {
      host.className = 'h-screen flex flex-col overflow-hidden';
    }
    host.innerHTML = `
      <header class="bg-white border-b border-slate-200 px-3 sm:px-4 py-2 shrink-0 shadow-sm z-20">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            <span class="inline-block w-2 h-6 bg-indigo-600 rounded-sm shrink-0"></span>
            <h1 class="text-base sm:text-lg font-bold text-slate-900 truncate">異想教室分組與需求</h1>
            <span id="statusBadge" class="text-xs font-semibold px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 shrink-0">讀取中...</span>
          </div>
          <div class="flex flex-wrap items-center gap-1.5 text-sm">
            <div class="flex items-center gap-0.5 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
              <button id="tabNeeds" onclick="App.switchTab('needs')" class="px-3 py-1.5 rounded-md font-medium whitespace-nowrap">1. 學生需求</button>
              <button id="tabGroups" onclick="App.switchTab('groups')" class="px-3 py-1.5 rounded-md font-medium whitespace-nowrap">2. 組別表</button>
              <button id="tabBoard" onclick="App.switchTab('board')" class="px-3 py-1.5 rounded-md font-medium whitespace-nowrap">3. 分組配對</button>
            </div>
            <button onclick="App.undoLast()" class="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700" title="復原上一步">↩</button>
            <button onclick="App.loadData(true)" class="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700">🔄</button>
            <button id="btnSave" onclick="App.saveCurrentTab()" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-sm">💾 儲存</button>
            ${buildPrintMenuHtml()}
          </div>
        </div>
      </header>

      <section id="panelNeeds" class="flex-1 overflow-y-auto p-3 sm:p-4 hidden scrollbar-thin">
        <div class="max-w-6xl mx-auto space-y-3">
          <div class="bg-white rounded-xl border border-slate-200 p-3 shadow-sm flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="font-bold text-slate-900 text-base">A2 學生需求與特教服務</h2>
              <p class="text-xs text-slate-500">儲存時僅依表頭寫入勾選欄與「專團」文字欄，不動到公式與統計區。</p>
            </div>
            <select id="needsGradeFilter" onchange="App.renderNeedsTab()" class="text-sm border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white">
              <option value="ALL">全部年級</option>
              <option value="3">三年級</option>
              <option value="2">二年級</option>
              <option value="1">一年級</option>
            </select>
          </div>
          <div id="needsTableWrap" class="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto"></div>
        </div>
      </section>

      <section id="panelGroups" class="flex-1 overflow-y-auto p-3 sm:p-4 hidden scrollbar-thin">
        <div class="max-w-5xl mx-auto space-y-3">
          <div id="limitWarning" class="hidden bg-rose-50 border border-rose-300 text-rose-800 text-sm rounded-xl px-3 py-2 font-medium">
            ⚠️ 目前組別數量超過 52 組，請確認統計公式範圍！
          </div>
          <div class="bg-white rounded-xl border border-slate-200 p-3 shadow-sm space-y-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 class="font-bold text-slate-900 text-base">組別表（教師 / 組名 / 節數為必填）</h2>
                <p class="text-xs text-slate-500">新增組別的教室自動帶入老師預設地點，時間代碼預設留空。</p>
              </div>
              <button onclick="App.togglePasteBox()" class="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-sm font-bold">📋 貼上 / 口語 / AI 匯入</button>
            </div>
            <div id="pasteBox" class="hidden pt-2 border-t border-slate-100 space-y-2">
              <div class="flex flex-wrap items-center gap-2 text-sm">
                <span class="text-slate-600">預設教師：</span>
                <input id="pasteDefaultTeacher" value="未定" class="w-28 border border-slate-300 rounded px-2 py-1" />
                <span class="text-slate-600">預設地點：</span>
                <input id="pasteDefaultRoom" value="" placeholder="留空自動帶入" class="w-32 border border-slate-300 rounded px-2 py-1" />
              </div>
              <textarea id="pasteTextarea" rows="4" placeholder="貼上 Word 分組表、試算表文字，或用手機語音輸入" class="w-full text-sm border border-slate-300 rounded-lg p-2 font-mono"></textarea>
              <div class="flex flex-wrap justify-end gap-2">
                <button onclick="App.parseLocalToPreview()" class="px-3 py-1.5 text-sm rounded-lg bg-slate-700 hover:bg-slate-800 text-white font-medium">🔍 一般解析並預覽</button>
                <button id="btnAiClean" onclick="App.parseWithAiToPreview()" class="px-3 py-1.5 text-sm rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold">✨ AI 清洗並預覽</button>
              </div>
              <div id="previewBox" class="hidden mt-2 p-2.5 rounded-lg bg-amber-50/70 border border-amber-200 space-y-2">
                <div class="flex items-center justify-between">
                  <span class="text-sm font-bold text-amber-900">匯入前預覽（缺節數或 A1 找不到的人會標紅）</span>
                  <span id="previewCount" class="text-xs text-amber-800"></span>
                </div>
                <div id="previewTableWrap" class="overflow-x-auto bg-white rounded border border-amber-200"></div>
                <div class="flex justify-end gap-2">
                  <button onclick="App.cancelPreview()" class="px-3 py-1 text-sm text-slate-600">取消</button>
                  <button onclick="App.commitPreview(false)" class="px-3 py-1 text-sm rounded bg-emerald-600 text-white font-bold">確認附加匯入</button>
                  <button onclick="App.commitPreview(true)" class="px-3 py-1 text-sm rounded bg-rose-600 text-white font-bold">清空舊表並匯入</button>
                </div>
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-1.5 text-sm pt-1 border-t border-slate-100">
              <span class="text-slate-500 mr-1">快速加一組：</span>
              <button onclick="App.quickAddGroup('國文')" class="px-2.5 py-1 rounded bg-rose-50 text-rose-700 border border-rose-200">＋國文</button>
              <button onclick="App.quickAddGroup('英文')" class="px-2.5 py-1 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">＋英文</button>
              <button onclick="App.quickAddGroup('數學')" class="px-2.5 py-1 rounded bg-blue-50 text-blue-700 border border-blue-200">＋數學</button>
              <button onclick="App.quickAddGroup('生活')" class="px-2.5 py-1 rounded bg-amber-50 text-amber-700 border border-amber-200">＋生活</button>
              <button onclick="App.quickAddGroup('社交')" class="px-2.5 py-1 rounded bg-teal-50 text-teal-700 border border-teal-200">＋社交</button>
              <button onclick="App.quickAddGroup('巡迴')" class="px-2.5 py-1 rounded bg-sky-50 text-sky-700 border border-sky-200">＋巡迴</button>
              <button onclick="App.quickAddGroup('訓練')" class="px-2.5 py-1 rounded bg-slate-100 text-slate-700 border border-slate-300">＋訓練</button>
            </div>
          </div>
          <div class="bg-white rounded-xl border border-slate-200 shadow-sm overflow-x-auto">
            <table class="w-full text-sm text-left border-collapse min-w-[540px]">
              <thead>
                <tr class="bg-slate-50 border-b border-slate-200 text-slate-700">
                  <th class="py-2 px-1.5 w-14 text-center">排序</th>
                  <th class="py-2 px-2 w-24">科目</th>
                  <th class="py-2 px-2">組別名稱</th>
                  <th class="py-2 px-2 w-28">特教教師</th>
                  <th class="py-2 px-1.5 w-16 text-center">節數</th>
                  <th class="py-2 px-1.5 w-24 text-center">地點</th>
                  <th class="py-2 px-1.5 w-10 text-center">刪</th>
                </tr>
              </thead>
              <tbody id="groupsTableBody" class="divide-y divide-slate-100"></tbody>
            </table>
          </div>
        </div>
      </section>

      <section id="panelBoard" class="flex-1 flex flex-col overflow-hidden">
        <div class="bg-white border-b border-slate-200 px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div class="flex flex-wrap items-center gap-1.5 text-sm">
            <button id="btnTogglePool" onclick="App.togglePool()" class="px-2.5 py-1 rounded-lg border font-medium flex items-center gap-1 bg-indigo-50 border-indigo-200 text-indigo-700">
              <span id="poolToggleIcon">👥</span>
              <span id="poolToggleText">展開名單</span>
            </button>
            <select id="boardFilterSubject" onchange="App.clearSelection(); App.renderBoardTab();" class="border border-indigo-300 bg-indigo-50/50 text-indigo-900 font-semibold rounded-lg px-2 py-1">
              <option value="ALL">全部科目</option>
              <option value="國文">國文</option>
              <option value="英文">英文</option>
              <option value="數學">數學</option>
              <option value="生活">生活</option>
              <option value="社交">社交</option>
              <option value="巡迴">巡迴</option>
              <option value="訓練">訓練</option>
            </select>
            <div class="inline-flex rounded-lg border border-slate-300 bg-slate-50 p-0.5 text-xs">
              <button id="btnViewTeacher" onclick="App.setView('teacher')" class="px-2.5 py-1 rounded font-medium">依老師</button>
              <button id="btnViewSubject" onclick="App.setView('subject')" class="px-2.5 py-1 rounded font-medium">依科目</button>
            </div>
          </div>
          <div class="flex items-center gap-3 text-sm">
            <label class="flex items-center gap-1 text-slate-600 cursor-pointer select-none">
              <input id="showCat" type="checkbox" onchange="App.renderBoardTab()" class="rounded border-slate-300 text-indigo-600" />
              障礙類別
            </label>
            <label class="flex items-center gap-1 text-slate-600 cursor-pointer select-none">
              <input id="showAllStudents" type="checkbox" onchange="App.renderPool()" class="rounded border-slate-300 text-indigo-600" />
              顯示已入組
            </label>
          </div>
        </div>
        <div class="flex-1 flex overflow-hidden">
          <aside id="poolDrawer" onclick="App.handlePoolBackgroundClick()" class="w-28 sm:w-32 bg-white border-r-2 border-slate-200 flex flex-col shrink-0 h-full">
            <div class="p-2 border-b border-slate-100 bg-slate-50/80 shrink-0">
              <div class="flex items-center justify-between gap-1">
                <span class="text-xs font-bold text-slate-800 truncate" id="poolTitle">未分組</span>
                <span id="poolCount" class="text-[11px] bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded-full font-semibold">0</span>
              </div>
              <p id="selectionHint" class="text-[11px] text-slate-500 mt-0.5 leading-tight">點人→點組</p>
            </div>
            <div id="studentPool" class="flex-1 overflow-y-auto p-1.5 flex flex-col gap-1 scrollbar-thin"></div>
          </aside>
          <main class="flex-1 overflow-auto p-3 scrollbar-thin" onclick="App.handleBoardBackgroundClick(event)">
            <div id="boardContainer" class="flex gap-3 items-start min-h-full"></div>
          </main>
        </div>
      </section>

      <div id="toast" class="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-sm z-50 hidden">
        <div id="toastBox" class="rounded-xl shadow-lg border px-4 py-3 text-sm flex items-start gap-2.5">
          <span id="toastIcon" class="text-lg leading-none mt-0.5">✅</span>
          <div class="flex-1">
            <div id="toastTitle" class="font-bold"></div>
            <div id="toastMsg" class="mt-0.5 leading-relaxed"></div>
          </div>
          <button onclick="App.hideToast()" class="text-slate-400 hover:text-slate-600 text-xl leading-none">&times;</button>
        </div>
      </div>
    `;
  }

  function boot() {
    mountShellIfNeeded();
    App.switchTab('board');
    App.loadData(false);
  }

  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
