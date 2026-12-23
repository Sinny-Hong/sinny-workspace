/**
 * 異想教室｜輔助工具檔（Tools.gs）
 * 獨立放置 .docx 匯出與 AI 清洗功能，保持主薄殼 Code.gs 極簡乾淨。
 * 安全性：API 金鑰一律從「專案設定 → 指令碼屬性（PropertiesService）」讀取，絕不寫死在程式碼中。
 */

/**
 * 產生真 Word (.docx) 並自動將暫存 Google 文件丟入垃圾桶
 * @param {string} filename 下載檔名（不含副檔名）
 * @param {Array<{heading?: string, rows?: Array<Array<string>>, footerNote?: string}>} pagesData
 */
function exportRealDocx(filename, pagesData) {
  const safeName = String(filename || '異想教室報表').replace(/[\\/:*?"<>|]/g, '_');
  const doc = DocumentApp.create('_temp_' + safeName + '_' + Date.now());
  const docId = doc.getId();
  const body = doc.getBody();
  body.setPageWidth(595.28)
      .setPageHeight(841.89)
      .setMarginTop(28)
      .setMarginBottom(28)
      .setMarginLeft(28)
      .setMarginRight(28);

  (pagesData || []).forEach(function (pg, idx) {
    if (idx > 0) body.appendPageBreak();
    if (pg.heading) {
      const p = body.appendParagraph(String(pg.heading));
      p.setAlignment(DocumentApp.HorizontalAlignment.CENTER);
      p.editAsText().setFontFamily('Microsoft JhengHei').setFontSize(13).setBold(true);
    }
    if (pg.rows && pg.rows.length) {
      const tbl = body.appendTable(pg.rows.map(function (r) {
        return r.map(function (c) { return String(c == null ? '' : c); });
      }));
      for (let r = 0; r < tbl.getNumRows(); r++) {
        const tr = tbl.getRow(r);
        for (let c = 0; c < tr.getNumCells(); c++) {
          const cell = tr.getCell(c);
          cell.setPaddingTop(3).setPaddingBottom(3).setPaddingLeft(4).setPaddingRight(4);
          cell.editAsText().setFontFamily('Microsoft JhengHei').setFontSize(9).setBold(r === 0);
          if (r === 0) cell.setBackgroundColor('#e2e8f0');
        }
      }
    }
    if (pg.footerNote) {
      const f = body.appendParagraph(String(pg.footerNote));
      f.editAsText().setFontFamily('Microsoft JhengHei').setFontSize(9);
    }
  });

  doc.saveAndClose();
  const url = 'https://docs.google.com/feeds/download/documents/export/Export?id=' + docId + '&exportFormat=docx';
  const resp = UrlFetchApp.fetch(url, {
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }
  });
  const base64 = Utilities.base64Encode(resp.getBlob().getBytes());
  DriveApp.getFileById(docId).setTrashed(true);
  return { filename: safeName + '.docx', base64: base64 };
}

/**
 * 透過 Gemini API 清洗批次貼上或口語輸入的分組文字
 * 需先於 Apps Script「專案設定 → 指令碼屬性」新增 GEMINI_API_KEY
 */
function cleanPasteWithAI(rawText, knownStudents, defaultTeacher, defaultRoom) {
  const apiKey = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  if (!apiKey) {
    throw new Error('尚未在「專案設定 → 指令碼屬性」設定 GEMINI_API_KEY。');
  }

  const prompt = [
    '請將以下特教分組文字整理為 JSON 陣列，每筆物件格式：',
    '{"teacher":"教師","name":"組別名稱","periods":數字或null,"room":"地點","students":["班級姓名"]}',
    '預設教師：' + (defaultTeacher || '未定') + '；預設地點：' + (defaultRoom || ''),
    '已知學生名單（請優先對齊）：' + (knownStudents || []).join('、'),
    '原始文字：\n' + rawText
  ].join('\n');

  const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=' + encodeURIComponent(apiKey);
  const res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json' }
    })
  });
  const data = JSON.parse(res.getContentText());
  const txt = data.candidates[0].content.parts[0].text;
  return JSON.parse(txt);
}
