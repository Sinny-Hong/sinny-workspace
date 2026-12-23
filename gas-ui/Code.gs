/**
 * 異想教室｜極簡萬用 GAS 薄殼（Code.gs）
 *
 * 設計原則：
 * 1. 不寫死分頁清單、不寫死商業邏輯（班級對照、科目判斷、資料合併全部交由前端處理）。
 * 2. getAllSheetsData() 自動掃描所有分頁，跳過 `_` 開頭的草稿／暫存分頁。
 * 3. 所有回寫皆以第 1 列「最左側中文表頭」定位，絕不覆蓋右側任何自訂公式統計區。
 * 4. 匯出 .docx 與 AI 清洗獨立放在 Tools.gs，保持主薄殼極簡。
 */

function doGet(e) {
  const rawPage = String((e && e.parameter && e.parameter.page) || 'grouping').trim();
  const safePage = rawPage.replace(/[^a-zA-Z0-9_-]/g, '') || 'grouping';
  const titles = {
    grouping: '異想教室｜分組與需求',
    schedule: '異想教室｜智慧排課',
    scores:   '異想教室｜成績比例與登錄',
    notice:   '異想教室｜特殊需求學生簡介'
  };

  let output;
  try {
    output = HtmlService.createHtmlOutputFromFile(safePage);
  } catch (_) {
    output = HtmlService.createHtmlOutputFromFile('grouping');
  }

  return output
    .setTitle(titles[safePage] || '異想教室系統')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/* ==================== 內部工具 ==================== */

function ss_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function nowStr_() {
  return Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy/MM/dd HH:mm');
}

/** 建立「中文表頭 -> 0-based 欄索引」對照表；若同名重複，一律以最左側欄為準 */
function buildLeftmostHeaderMap_(headerRow) {
  const map = {};
  (headerRow || []).forEach(function (cell, idx) {
    const key = String(cell || '').trim();
    if (key && map[key] === undefined) map[key] = idx;
  });
  return map;
}

/* ==================== 萬用讀取 ==================== */

/**
 * 自動掃描試算表內所有分頁並一次回傳：
 * - sheets[name]: 以第 1 列中文表頭為 Key 的 JSON 物件陣列（重複表頭取最左側；空白或僅表頭回傳 []）
 * - raw[name]:    完整 2D 純文字陣列（供多列複合表頭如 A4原班、或側欄文字如 A5簡介 E1:E6 使用）
 * - sheetNames:   實際讀入的分頁名稱清單（自動跳過 `_` 開頭的草稿／暫存分頁）
 */
function getAllSheetsData() {
  const ss = ss_();
  const sheets = {};
  const raw = {};
  const sheetNames = [];

  ss.getSheets().forEach(function (sh) {
    const name = sh.getName();
    if (!name || name.charAt(0) === '_') return; // 防呆 1：跳過 `_` 開頭暫存／草稿分頁

    sheetNames.push(name);
    const lastRow = sh.getLastRow();
    const lastCol = sh.getLastColumn();
    if (lastRow === 0 || lastCol === 0) {
      sheets[name] = [];
      raw[name] = [];
      return;
    }

    const displayVals = sh.getRange(1, 1, lastRow, lastCol).getDisplayValues();
    raw[name] = displayVals;

    // 防呆 2：空白或只有第 1 列（表頭）回傳 []
    if (displayVals.length <= 1) {
      sheets[name] = [];
      return;
    }

    const headerMap = buildLeftmostHeaderMap_(displayVals[0]);
    const headerEntries = Object.keys(headerMap).map(function (k) {
      return [k, headerMap[k]];
    });

    const records = [];
    for (let r = 1; r < displayVals.length; r++) {
      const row = displayVals[r];
      let hasAny = false;
      const obj = {};
      for (let i = 0; i < headerEntries.length; i++) {
        const key = headerEntries[i][0];
        const colIdx = headerEntries[i][1];
        const val = String(row[colIdx] || '').trim();
        obj[key] = val;
        if (val !== '') hasAny = true;
      }
      if (hasAny) records.push(obj);
    }
    sheets[name] = records;
  });

  return {
    updatedAt: nowStr_(),
    sheetNames: sheetNames,
    sheets: sheets,
    raw: raw
  };
}

/** 單一分頁讀取（回傳純文字 2D 陣列；相容舊呼叫） */
function getSheetRows(sheetName) {
  const sh = ss_().getSheetByName(sheetName);
  if (!sh || sh.getLastRow() === 0 || sh.getLastColumn() === 0) return [];
  return sh.getDataRange().getDisplayValues();
}

/* ==================== 萬用安全回寫（絕不動到右側公式統計區） ==================== */

/**
 * 單列安全回寫：依中文表頭比對主鍵並只寫回 updates 指定的欄位
 * @param {string} sheetName 分頁名稱
 * @param {string|string[]} keyHeader 主鍵表頭（可為單一欄位名如 '項目'，或複合主鍵陣列如 ['班級','學生']）
 * @param {string|string[]} keyValue 主鍵比對值（對應 keyHeader）
 * @param {Object} updates 要更新的 { 中文表頭: 新值 }
 */
function updateSheetByHeader(sheetName, keyHeader, keyValue, updates) {
  const sh = ss_().getSheetByName(sheetName);
  if (!sh) throw new Error('找不到分頁：' + sheetName);
  if (!updates || typeof updates !== 'object') return { ok: false, updated: 0 };

  const lastRow = sh.getLastRow();
  const lastCol = sh.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return { ok: false, updated: 0 };

  const displayVals = sh.getRange(1, 1, lastRow, lastCol).getDisplayValues();
  const hMap = buildLeftmostHeaderMap_(displayVals[0]);

  const keyHeaders = Array.isArray(keyHeader) ? keyHeader : [keyHeader];
  const keyValues = Array.isArray(keyValue) ? keyValue : [keyValue];
  const keyCols = keyHeaders.map(function (kh) { return hMap[String(kh || '').trim()]; });
  if (keyCols.some(function (c) { return c === undefined; })) {
    throw new Error('分頁「' + sheetName + '」找不到主鍵表頭：' + keyHeaders.join('、'));
  }

  const updateKeys = Object.keys(updates).filter(function (k) {
    return hMap[k] !== undefined;
  });
  if (!updateKeys.length) return { ok: false, updated: 0 };

  let updatedRows = 0;
  for (let r = 1; r < displayVals.length; r++) {
    let matched = true;
    for (let i = 0; i < keyCols.length; i++) {
      if (String(displayVals[r][keyCols[i]] || '').trim() !== String(keyValues[i] || '').trim()) {
        matched = false;
        break;
      }
    }
    if (!matched) continue;

    updateKeys.forEach(function (k) {
      sh.getRange(r + 1, hMap[k] + 1).setValue(updates[k]);
    });
    updatedRows++;
    break;
  }

  return { ok: updatedRows > 0, updated: updatedRows, savedAt: nowStr_() };
}

/**
 * 批次安全回寫：依中文表頭主鍵批次更新多列，且僅針對有修改的指定欄位整欄寫回，絕不動到其他欄或公式
 * @param {string} sheetName 分頁名稱
 * @param {string|string[]} keyHeader 主鍵表頭（單一欄位或複合欄位陣列）
 * @param {Array<{key: string|string[], updates: Object}>} items 欲更新清單
 */
function batchUpdateSheetByHeader(sheetName, keyHeader, items) {
  const sh = ss_().getSheetByName(sheetName);
  if (!sh) throw new Error('找不到分頁：' + sheetName);
  if (!Array.isArray(items) || !items.length) return { ok: true, updated: 0, savedAt: nowStr_() };

  const lastRow = sh.getLastRow();
  const lastCol = sh.getLastColumn();
  if (lastRow < 2 || lastCol < 1) return { ok: true, updated: 0, savedAt: nowStr_() };

  const rawVals = sh.getRange(1, 1, lastRow, lastCol).getValues();
  const displayVals = sh.getRange(1, 1, lastRow, lastCol).getDisplayValues();
  const hMap = buildLeftmostHeaderMap_(displayVals[0]);

  const keyHeaders = Array.isArray(keyHeader) ? keyHeader : [keyHeader];
  const keyCols = keyHeaders.map(function (kh) { return hMap[String(kh || '').trim()]; });
  if (keyCols.some(function (c) { return c === undefined; })) {
    throw new Error('分頁「' + sheetName + '」找不到主鍵表頭：' + keyHeaders.join('、'));
  }

  const byKey = {};
  const touchedHeaders = {};
  items.forEach(function (it) {
    if (!it || !it.updates) return;
    const kv = Array.isArray(it.key) ? it.key : [it.key];
    const composite = kv.map(function (x) { return String(x || '').trim(); }).join('\u0000');
    byKey[composite] = it.updates;
    Object.keys(it.updates).forEach(function (k) {
      if (hMap[k] !== undefined) touchedHeaders[k] = hMap[k];
    });
  });

  const targetHeaders = Object.keys(touchedHeaders);
  if (!targetHeaders.length) return { ok: true, updated: 0, savedAt: nowStr_() };

  let updatedCount = 0;
  for (let r = 1; r < rawVals.length; r++) {
    const composite = keyCols.map(function (c) {
      return String(displayVals[r][c] || '').trim();
    }).join('\u0000');
    const upd = byKey[composite];
    if (!upd) continue;
    targetHeaders.forEach(function (k) {
      if (Object.prototype.hasOwnProperty.call(upd, k)) {
        rawVals[r][hMap[k]] = upd[k];
      }
    });
    updatedCount++;
  }

  // 僅寫回被指定的欄位（每欄獨立 range，絕不覆蓋其他公式欄）
  targetHeaders.forEach(function (k) {
    const colIdx = hMap[k];
    const colValues = [];
    for (let r = 1; r < rawVals.length; r++) {
      colValues.push([rawVals[r][colIdx]]);
    }
    if (colValues.length) {
      sh.getRange(2, colIdx + 1, colValues.length, 1).setValues(colValues);
    }
  });

  return { ok: true, updated: updatedCount, savedAt: nowStr_() };
}

/**
 * 表格安全整批覆寫指定表頭欄位（適用可增刪排序的清單頁如 A3授課）
 * 只清空並寫回 headers 指定的最左側欄位，其餘未列出的欄位與右側公式原封不動
 * @param {string} sheetName 分頁名稱
 * @param {string[]} headers 要覆寫的中文表頭清單
 * @param {Array<Object>} rowObjects 每列的 { 中文表頭: 值 } 物件陣列
 */
function replaceSheetColumnsByHeader(sheetName, headers, rowObjects) {
  const sh = ss_().getSheetByName(sheetName);
  if (!sh) throw new Error('找不到分頁：' + sheetName);

  const lastCol = Math.max(sh.getLastColumn(), 1);
  const headerRow = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
  const hMap = buildLeftmostHeaderMap_(headerRow);

  const validHeaders = (headers || []).filter(function (k) {
    return hMap[k] !== undefined;
  });
  if (!validHeaders.length) {
    throw new Error('分頁「' + sheetName + '」找不到對應表頭');
  }

  const list = Array.isArray(rowObjects) ? rowObjects : [];
  const oldLastRow = Math.max(sh.getLastRow(), 2);

  validHeaders.forEach(function (k) {
    const col1Based = hMap[k] + 1;
    if (oldLastRow >= 2) {
      sh.getRange(2, col1Based, oldLastRow - 1, 1).clearContent();
    }
    if (list.length > 0) {
      const colData = list.map(function (obj) {
        const v = obj && Object.prototype.hasOwnProperty.call(obj, k) ? obj[k] : '';
        return [v === null || v === undefined ? '' : v];
      });
      sh.getRange(2, col1Based, colData.length, 1).setValues(colData);
    }
  });

  return { ok: true, count: list.length, savedAt: nowStr_() };
}

/**
 * 依中文表頭在指定欄位區附加一列（只掃描該組欄位的最後非空列，適用並排表如 A0設定 E:G 版本快照）
 * @param {string} sheetName 分頁名稱
 * @param {Object} rowObj { 中文表頭: 值 }
 */
function appendSheetValuesByHeader(sheetName, rowObj) {
  const sh = ss_().getSheetByName(sheetName);
  if (!sh) throw new Error('找不到分頁：' + sheetName);
  if (!rowObj || typeof rowObj !== 'object') return { ok: false };

  const lastCol = Math.max(sh.getLastColumn(), 1);
  const headerRow = sh.getRange(1, 1, 1, lastCol).getDisplayValues()[0];
  const hMap = buildLeftmostHeaderMap_(headerRow);

  const keys = Object.keys(rowObj).filter(function (k) { return hMap[k] !== undefined; });
  if (!keys.length) return { ok: false };

  const maxRow = Math.max(sh.getLastRow(), 2);
  let targetRow = 2;
  keys.forEach(function (k) {
    const vals = sh.getRange(2, hMap[k] + 1, maxRow - 1, 1).getDisplayValues();
    for (let i = vals.length - 1; i >= 0; i--) {
      if (String(vals[i][0] || '').trim() !== '') {
        if (i + 3 > targetRow) targetRow = i + 3;
        break;
      }
    }
  });

  keys.forEach(function (k) {
    sh.getRange(targetRow, hMap[k] + 1).setValue(rowObj[k]);
  });

  return { ok: true, row: targetRow, savedAt: nowStr_() };
}
