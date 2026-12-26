/** @OnlyCurrentDoc ใช้ได้เฉพาะชีตนี้เท่านั้น */
// รุ่น 2: รับชิ้นที่ติ๊ก "เก็บลงตาราง" จากแอป Wawa เช็กราคา มาต่อแถวในชีตนี้ใบเดียว
// ลำดับช่อง ความกว้าง สี และช่องที่ซ่อน แอปเป็นคนส่งมา จะปรับหน้าตาทีหลังได้โดยไม่ต้องแก้โค้ดนี้อีก
const TAB = 'ของที่เก็บ', ID = 'รหัส', PIC = 'รูป';

function doGet() { return reply({ ok: true, app: 'wawa-sheet', ver: 2 }); }

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
    const d = JSON.parse(e.postData.contents), look = d.look || {}, blank = d.blank || {}, ss = SpreadsheetApp.getActiveSpreadsheet(), notes = [];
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
    });
    return reply({ ok: true, n: ids.length, ver: 2, notes: notes.slice(0, 5) });
  } catch (err) { return reply({ ok: false, msg: String(err).slice(0, 200) }); } finally { lock.releaseLock(); }
}

function reply(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
