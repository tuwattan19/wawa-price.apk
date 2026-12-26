/** @OnlyCurrentDoc ใช้ได้เฉพาะชีตนี้เท่านั้น */
// รับชิ้นที่ติ๊ก "เก็บลงตาราง" จากแอป Wawa เช็กราคา มาต่อแถวในชีตนี้ใบเดียว
const TAB = 'ของที่เก็บ', ID = 'รหัส', PIC = 'รูป';

function doGet() { return reply({ ok: true, app: 'wawa-sheet', ver: 1 }); }

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
    const d = JSON.parse(e.postData.contents), ss = SpreadsheetApp.getActiveSpreadsheet();
    const s = ss.getSheetByName(TAB) || ss.insertSheet(TAB, 0);
    // หัวตาราง: เพิ่มช่องใหม่ต่อท้าย ไม่ยุ่งกับช่องที่เจ้าของเพิ่มเอง
    const head = s.getLastColumn() ? s.getRange(1, 1, 1, s.getLastColumn()).getValues()[0].map(String) : [];
    (d.head || []).forEach((h) => { if (head.indexOf(h) < 0) { head.push(h); s.getRange(1, head.length).setValue(h).setFontWeight('bold').setWrap(true); } });
    if (head.indexOf(ID) < 0) { head.push(ID); s.getRange(1, head.length).setValue(ID); }
    s.setFrozenRows(1);
    const idCol = head.indexOf(ID) + 1, n = s.getLastRow() - 1;
    const ids = n > 0 ? s.getRange(2, idCol, n, 1).getValues().map((r) => String(r[0])) : [];
    (d.rows || []).forEach((r) => {
      let at = ids.indexOf(r.id); if (at < 0) { ids.push(r.id); at = ids.length - 1; }
      const y = at + 2; s.getRange(y, idCol).setValue(r.id);
      Object.keys(r.cells).forEach((h) => { const x = head.indexOf(h) + 1; if (x && h !== ID && h !== PIC) s.getRange(y, x).setValue(r.cells[h]).setWrap(true).setVerticalAlignment('middle'); });
      const p = head.indexOf(PIC) + 1;
      if (p && r.pic) { try { s.getRange(y, p).setValue(SpreadsheetApp.newCellImage().setSourceUrl(r.pic).build()); s.setRowHeight(y, 90); } catch (err) { /* ไม่มีรูปก็ยังใช้ตารางได้ */ } }
    });
    // เอาติ๊กออก = ลบแถว ยกเว้นแถวที่เจ้าของกรอกอะไรไว้เองแล้ว
    (d.del || []).forEach((id) => {
      const at = ids.indexOf(id); if (at < 0) return;
      const row = s.getRange(at + 2, 1, 1, head.length).getValues()[0], own = (d.own || []).concat(head.filter((h) => (d.head || []).indexOf(h) < 0 && h !== ID));
      if (own.some((h) => head.indexOf(h) >= 0 && row[head.indexOf(h)] !== '')) return;
      s.deleteRow(at + 2); ids.splice(at, 1);
    });
    return reply({ ok: true, n: ids.length });
  } catch (err) { return reply({ ok: false, msg: String(err).slice(0, 200) }); } finally { lock.releaseLock(); }
}

function reply(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
