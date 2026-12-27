/** @OnlyCurrentDoc ใช้ได้เฉพาะชีตนี้เท่านั้น */
// รุ่น 3: รับชิ้นที่ติ๊ก "เก็บลงตาราง" จากแอป Wawa เช็กราคา มาต่อแถวในชีตนี้ใบเดียว
// ลำดับช่อง ความกว้าง สี และช่องที่ซ่อน แอปเป็นคนส่งมา จะปรับหน้าตาทีหลังได้โดยไม่ต้องแก้โค้ดนี้อีก
// รุ่น 3 เพิ่ม: ให้แอปอ่านของที่เคยส่องกลับไปใช้ได้ ข้อมูลส่วนนี้อยู่ในแท็บที่ซ่อนไว้ (DATA) อย่าลบแท็บนี้
const TAB = 'ของที่เก็บ', ID = 'รหัส', PIC = 'รูป', DATA = 'ข้อมูลแอป', PRICE = 'ราคาที่ตั้งขายจริง', PAGE = 800;

function doGet(e) {
  try {
    const q = (e && e.parameter) || {}, ss = SpreadsheetApp.getActiveSpreadsheet(), o = { ok: true, app: 'wawa-sheet', ver: 3, name: ss.getName() }, s = ss.getSheetByName(DATA), n = s ? s.getLastRow() : 0;
    if (q.from !== undefined) { // ลายนิ้วมือของรูป ส่งเฉพาะบรรทัดที่แอปยังไม่มี ทีละหน้า ตารางยาวแค่ไหนก็ไม่ต้องส่งใหม่ทั้งหมด
      const from = Math.max(0, Number(q.from) || 0), k = Math.min(PAGE, n - from); o.total = n; o.rows = k > 0 ? s.getRange(from + 1, 1, k, 2).getValues() : [];
    }
    if (q.id !== undefined) { // ชิ้นเดียวที่แอปเทียบรูปแล้วว่าตรง ถ้าเจ้าของลบแถวไปแล้วก็ไม่ส่ง
      const at = n ? column(s, 1, 1, n).lastIndexOf(q.id) : -1, t = ss.getSheetByName(TAB), row = at >= 0 && t ? lineOf(t, q.id) : 0; o.one = null;
      if (row) { const head = t.getRange(1, 1, 1, t.getLastColumn()).getValues()[0].map(String), v = s.getRange(at + 1, 1, 1, 4).getValues()[0], x = head.indexOf(PRICE) + 1; o.one = { id: q.id, pic: v[2], data: v[3], own: x ? t.getRange(row, x).getValues()[0][0] : '' }; }
    }
    return reply(o);
  } catch (err) { return reply({ ok: false, msg: String(err).slice(0, 200) }); }
}
const column = (s, y, x, n) => (n > 0 ? s.getRange(y, x, n, 1).getValues().map((r) => String(r[0])) : []);
function lineOf(t, id) { const x = t.getRange(1, 1, 1, t.getLastColumn()).getValues()[0].map(String).indexOf(ID) + 1, at = x ? column(t, 2, x, t.getLastRow() - 1).indexOf(id) : -1; return at < 0 ? 0 : at + 2; }

// แท็บข้อมูลของแอป: [รหัส, ลายนิ้วมือของรูป, รูปเล็ก, ผลที่ค้นได้] ต่อท้ายอย่างเดียว ไม่ลบบรรทัด เพื่อให้แอปถามต่อจากบรรทัดเดิมได้
function store(ss, list, alive) {
  const s = ss.getSheetByName(DATA) || ss.insertSheet(DATA, ss.getNumSheets()); if (!s.isSheetHidden()) s.hideSheet();
  const n = s.getLastRow(), ids = column(s, 1, 1, n), fresh = [];
  list.forEach((r) => { if (alive.indexOf(r.id) < 0) return; const v = [[r.id, String(r.sig), String(r.pic), String(r.data)]], at = ids.indexOf(r.id); if (at < 0) fresh.push(v[0]); else s.getRange(at + 1, 1, 1, 4).setValues(v); });
  if (fresh.length) { const need = n + fresh.length - s.getMaxRows(); if (need > 0) s.insertRowsAfter(s.getMaxRows(), need + 200); s.getRange(n + 1, 1, fresh.length, 4).setValues(fresh); }
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
    const d = JSON.parse(e.postData.contents), look = d.look || {}, blank = d.blank || {}, ss = SpreadsheetApp.getActiveSpreadsheet(), notes = [];
    if (d.store) { const t = ss.getSheetByName(TAB), x = t && t.getLastColumn() ? t.getRange(1, 1, 1, t.getLastColumn()).getValues()[0].map(String).indexOf(ID) + 1 : 0; store(ss, d.store, x ? column(t, 2, x, t.getLastRow() - 1) : []); return reply({ ok: true, ver: 3 }); }
    const nice = (what, fn) => { try { fn(); } catch (err) { notes.push(what + ': ' + String(err).slice(0, 80)); } }; // แต่งหน้าตาไม่ได้ ข้อมูลก็ต้องเข้า
    const s = ss.getSheetByName(TAB) || ss.insertSheet(TAB, 0);

    // หัวตาราง: เพิ่มช่องใหม่ต่อท้าย ไม่ยุ่งกับช่องที่เจ้าของเพิ่มหรือปรับเอง
    const head = s.getLastColumn() ? s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0].map(String) : [], added = [];
    (d.head || []).concat(ID).forEach((h) => { if (head.indexOf(h) < 0) { head.push(h); added.push(h); } });
    if (s.getMaxColumns() < head.length) s.insertColumnsAfter(s.getMaxColumns(), head.length - s.getMaxColumns());
    added.forEach((h) => s.getRange(1, head.indexOf(h) + 1).setValue(h));
    (look.again ? (d.head || []).concat(ID) : added).forEach((h) => { // again = แอปขอจัดหน้าตาใหม่ทั้งแถวหัว
      const x = head.indexOf(h) + 1;
      nice('head', () => {
        s.getRange(1, x).setFontWeight('bold').setWrap(true).setVerticalAlignment('middle').setHorizontalAlignment('center').setBackground(look.headFill || '#ece7db');
        if (look.width && look.width[h]) s.setColumnWidth(x, look.width[h]);
        if (h === ID || (look.hide || []).indexOf(h) >= 0) s.hideColumns(x);
      });
    });
    if (added.length || look.again) nice('freeze', () => { s.setFrozenRows(1); if (look.freeze) s.setFrozenColumns(look.freeze); });

    const idCol = head.indexOf(ID) + 1, n = s.getLastRow() - 1;
    const ids = n > 0 ? s.getRange(2, idCol, n, 1).getValues().map((r) => String(r[0])) : [];
    (d.rows || []).forEach((r) => {
      let at = ids.indexOf(r.id); if (at < 0) { ids.push(r.id); at = ids.length - 1; }
      const y = at + 2; if (y > s.getMaxRows()) s.insertRowsAfter(s.getMaxRows(), 50);
      s.getRange(y, idCol).setValue(r.id);
      if (r.band) { // บรรทัดกั้นวันใหม่
        s.getRange(y, 1).setValue(r.band);
        nice('band', () => { s.getRange(y, 1, 1, head.length).setBackground(r.fill || '#e0b02c').setFontWeight('bold').setFontSize(12).setWrap(false).setVerticalAlignment('middle').setHorizontalAlignment('left'); s.setRowHeight(y, 34); });
        return;
      }
      Object.keys(r.cells || {}).forEach((h) => {
        const x = head.indexOf(h) + 1; if (!x || h === ID || h === PIC) return;
        const c = s.getRange(y, x).setValue(r.cells[h]);
        nice('cell', () => { c.setWrap(true).setVerticalAlignment('middle'); if (look.format && look.format[h]) c.setNumberFormat(look.format[h]); if (look.align && look.align[h]) c.setHorizontalAlignment(look.align[h]); if (look.bold && look.bold.indexOf(h) >= 0) c.setFontWeight('bold'); if (r.fills) c.setBackground(r.fills[h] || null); });
      });
      // ช่องที่เจ้าของกรอกเอง: ใส่คำว่ายังไม่กรอกเฉพาะตอนช่องว่าง ไม่ทับของที่กรอกแล้ว
      Object.keys(blank).forEach((h) => { const x = head.indexOf(h) + 1; if (!x) return; const c = s.getRange(y, x); if (c.getValues()[0][0] === '') { c.setValue(blank[h]); nice('blank', () => { c.setWrap(true).setVerticalAlignment('middle').setHorizontalAlignment('center'); if (look.blankFill) c.setBackground(look.blankFill); if (look.format && look.format[h]) c.setNumberFormat(look.format[h]); }); } });
      const p = head.indexOf(PIC) + 1;
      if (p && r.pic) nice('pic', () => { s.setRowHeight(y, look.rowHeight || 90); s.getRange(y, p).setValue(SpreadsheetApp.newCellImage().setSourceUrl(r.pic).build()); });
    });

    // เอาติ๊กออก = ลบแถว ยกเว้นแถวที่เจ้าของกรอกอะไรไว้เองแล้ว
    (d.del || []).forEach((id) => {
      const at = ids.indexOf(id); if (at < 0) return;
      const row = s.getRange(at + 2, 1, 1, head.length).getValues()[0], own = (d.own || []).concat(head.filter((h) => (d.head || []).indexOf(h) < 0 && h !== ID && (d.old || []).indexOf(h) < 0));
      if (own.some((h) => head.indexOf(h) >= 0 && row[head.indexOf(h)] !== '' && row[head.indexOf(h)] !== blank[h])) return;
      s.deleteRow(at + 2); ids.splice(at, 1);
      nice('data', () => { const z = ss.getSheetByName(DATA), k = z ? column(z, 1, 1, z.getLastRow()).indexOf(id) : -1; if (k >= 0) z.getRange(k + 1, 1, 1, 4).setValues([['-', '', '', '']]); });
    });
    return reply({ ok: true, n: ids.length, ver: 3, notes: notes.slice(0, 5) });
  } catch (err) { return reply({ ok: false, msg: String(err).slice(0, 200) }); } finally { lock.releaseLock(); }
}

function reply(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
