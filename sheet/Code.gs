/** @OnlyCurrentDoc ใช้ได้เฉพาะชีตนี้เท่านั้น */
// รุ่น 5: สีบอกความหมาย แดง = แพง เขียว = ถูก เหลือง = ต้องดูเอง ราคาสำคัญตัวหนา ตารางของแอป Wawa เช็กราคา เหลือช่องที่ใช้จริง 14 ช่อง กดเรียงจากหัวช่องไหนก็ได้
// ครั้งแรกที่แอปส่งของมาหลังวางโค้ดนี้ ตารางเดิมจะถูกจัดเป็นแบบใหม่เองหนึ่งครั้ง ช่องที่ไม่ใช้แล้วถูกซ่อน ข้อมูลไม่หาย
// แท็บที่ซ่อนไว้ชื่อ "ข้อมูลแอป" ใช้ให้แอปจำของที่เคยส่อง อย่าลบแท็บนี้
const VER = 5, TAB = 'ของที่เก็บ', ID = 'รหัส', PIC = 'รูป', DATA = 'ข้อมูลแอป', TIME = 'เวลาที่ส่อง', PAGE = 500;
const PRICE = 'ราคาเปิดที่เคยตั้ง', DATE = 'วันที่', LEVEL = 'ระดับ', TOP = 'ขายแล้ว แพงสุด', LAST = 'ขายล่าสุด', COUNT = 'ขายแล้ว กี่ชิ้น', LOW = 'ยังขายอยู่ ถูกสุด', HIGH = 'ยังขายอยู่ แพงสุด', SURE = 'ยืนยันแล้วหรือยัง', PHONE = 'ส่องจากเครื่องไหน';
const SHOWN = [PIC, DATE, 'ของแบบไหน', LEVEL, TOP, LAST, COUNT, LOW, HIGH, SURE, PRICE, 'ชื่อสินค้า', 'ลิงก์สำหรับมือถือ', PHONE];
const WIDE = [110, 90, 130, 120, 130, 190, 190, 130, 130, 110, 110, 260, 200, 110];
const RENAMED = { 'ราคาที่ตั้งขายจริง': PRICE, 'ยังขายอยู่ ถูกสุด ¥': LOW }, UNSET = 'ยังไม่ตั้งราคา', TALL = 112;
// ช่องของแอปรุ่นก่อน ซ่อนไว้ทั้งหมด ช่องอื่นนอกจากนี้ถือว่าเจ้าของเพิ่มเอง ไม่แตะ
const HIDDEN = ['เก็บเพราะอะไร', 'ราคากลาง ¥', 'ราคากลาง ฿', 'ช่วงราคา ¥', 'ยังขายอยู่ กี่ชิ้น', 'หลักฐาน', 'ส่องซ้ำไหม', 'ประกาศ 1', 'ประกาศ 2', 'ประกาศ 3', 'สภาพตามประกาศ', 'ประวัติ', 'ส่องใน Mercari', 'ส่องใน Yahoo', 'ราคากลาง ¥ (฿)', ID, TIME];
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

function doGet(e) {
  try {
    const q = (e && e.parameter) || {}, ss = SpreadsheetApp.getActiveSpreadsheet(), o = { ok: true, app: 'wawa-sheet', ver: VER, name: ss.getName() }, s = ss.getSheetByName(DATA), n = s ? s.getLastRow() : 0; paint(ss.getSheetByName(TAB));
    if (q.from !== undefined) { // ลายนิ้วมือของรูป ส่งเฉพาะบรรทัดที่แอปยังไม่มี ทีละหน้า
      const from = Math.max(0, Number(q.from) || 0), k = Math.min(PAGE, n - from); o.total = n; o.rows = k > 0 ? s.getRange(from + 1, 1, k, 2).getValues() : [];
    }
    if (q.id !== undefined) { // ชิ้นเดียวที่แอปเทียบรูปแล้วว่าตรง ถ้าเจ้าของลบแถวไปแล้วก็ไม่ส่ง
      const at = n ? column(s, 1, 1, n).lastIndexOf(q.id) : -1, t = ss.getSheetByName(TAB), row = at >= 0 && t ? lineOf(t, q.id) : 0; o.one = null;
      if (at >= 0) {
        const v = s.getRange(at + 1, 1, 1, 5).getValues()[0], loose = v[4] === 'loose'; // loose = เคยส่องแล้ว แต่เจ้าของยังไม่ได้เลือกว่าเป็นตัวไหน จึงไม่มีแถวในตาราง
        if (row || loose) { const head = row ? heads(t) : [], x = Math.max(head.indexOf(PRICE), head.indexOf('ราคาที่ตั้งขายจริง')) + 1; o.one = { id: q.id, pic: v[2], data: v[3], own: x ? t.getRange(row, x).getValues()[0][0] : '', loose: !row }; }
      }
    }
    return reply(o);
  } catch (err) { return reply({ ok: false, msg: String(err).slice(0, 200) }); }
}
const heads = (t) => (t.getLastColumn() ? t.getRange(1, 1, 1, t.getLastColumn()).getValues()[0].map(String) : []);
const column = (s, y, x, n) => (n > 0 ? s.getRange(y, x, n, 1).getValues().map((r) => String(r[0])) : []);
function lineOf(t, id) { const x = heads(t).indexOf(ID) + 1, at = x ? column(t, 2, x, t.getLastRow() - 1).indexOf(id) : -1; return at < 0 ? 0 : at + 2; }

// แท็บข้อมูลของแอป: [รหัส, ลายนิ้วมือของรูป, รูปเล็ก, ผลที่ค้นได้, loose] ต่อท้ายอย่างเดียว ไม่ลบบรรทัด เพื่อให้แอปถามต่อจากบรรทัดเดิมได้
function store(ss, list, alive) {
  const s = ss.getSheetByName(DATA) || ss.insertSheet(DATA, ss.getNumSheets()); if (!s.isSheetHidden()) s.hideSheet();
  const n = s.getLastRow(), ids = column(s, 1, 1, n), fresh = [];
  list.forEach((r) => { const has = alive.indexOf(r.id) >= 0; if (!has && !r.loose) return; const v = [[r.id, String(r.sig), String(r.pic), String(r.data), has ? '' : 'loose']], at = ids.indexOf(r.id); if (at < 0) { fresh.push(v[0]); ids.push(r.id); } else if (at < n) s.getRange(at + 1, 1, 1, 5).setValues(v); });
  if (fresh.length) { const need = n + fresh.length - s.getMaxRows(); if (need > 0) s.insertRowsAfter(s.getMaxRows(), need + 200); s.getRange(n + 1, 1, fresh.length, 5).setValues(fresh); }
}

// ---------- ค่าในช่อง: ข้อความธรรมดา หรือ {n: ตัวเลข, f: หน้าตา} หรือ {t: เวลา, f: หน้าตา} ตัวเลขจริงจึงเรียงได้ถูก แม้หน้าตาจะมีเงินบาทและเดือนต่อท้าย
const comma = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ','), quoted = (s) => '"' + String(s).replace(/"/g, '') + '"';
const money = (n, rate, tail) => ({ n: n, f: quoted('¥' + comma(n) + ' (฿' + comma(n * rate) + ')' + (tail ? ' ' + tail : '')) }), NONE = { n: 0, f: quoted('ไม่พบ') };
const timeOf = (id) => { const m = /^([0-9a-z]{7,9})-\d+$/.exec(id); return m ? parseInt(m[1], 36) : 0; };
const day = (t) => { const d = new Date(t + 7 * 3600e3); return { t: t, f: quoted(d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + String(d.getUTCFullYear()).slice(2)) }; };
const yens = (v) => (String(v).match(/¥\s?[\d,]+/g) || []).map((x) => Number(x.replace(/[^\d]/g, ''))).filter((x) => x > 0);
/** แถวที่แอปรุ่นก่อนเขียนไว้หรือยังส่งมา แปลงเป็นช่องแบบใหม่จากข้อความเดิม */
function modern(old, id, rate) {
  const c = {}, at = timeOf(id), level = String(old[LEVEL] || ''), base = (/\(([^)]*)\)\s*$/.exec(level) || [])[1] || '', sold = String(old[COUNT] || ''), low = yens(old['ยังขายอยู่ ถูกสุด ¥'] !== undefined ? old['ยังขายอยู่ ถูกสุด ¥'] : old[LOW])[0];
  if (at) c[DATE] = day(at);
  c[LEVEL] = level.replace(/\s*\([^)]*\)\s*$/, '').replace('ก้ำกึ่ง', 'ต้องดูเอง');
  c[SURE] = /เลือกเอง/.test(base) ? 'คุณเลือกเอง' : /ตัวตรง/.test(base) ? 'ตรงตัว' : /คนละสี/.test(base) ? 'ลายตรง คนละสี' : 'ยังไม่ยืนยัน';
  const p = yens(sold), seen = c[SURE] !== 'ยังไม่ยืนยัน'; c[TOP] = p.length ? money(Math.max.apply(null, p), rate) : seen ? NONE : ''; c[LAST] = ''; c[COUNT] = sold;
  if (p.length) { // ราคาแต่ละชิ้นพร้อมเดือนที่ขาย: อันที่ใหม่สุดคือขายล่าสุด
    const l = sold.split('\n').map((x) => { const y = yens(x), m = MONTHS.findIndex((k) => x.indexOf('(' + k) >= 0), z = /(\d{4})\)?\s*$/.exec(x); return y.length === 1 ? { p: y[0], m: m, w: m >= 0 && z ? Number(z[1]) * 12 + m : 0, z: z } : null; }).filter(Boolean), best = l.filter((x) => x.w).sort((a, b) => b.w - a.w)[0];
    if (best) c[LAST] = money(best.p, rate, MONTHS[best.m] + ' ' + best.z[1].slice(2)); else if (/^1 ชิ้น/.test(sold)) c[LAST] = money(p[0], rate);
    c[COUNT] = sold.replace(/¥\s?([\d,]+)/g, (x, n) => x + ' (฿' + comma(Number(n.replace(/,/g, '')) * rate) + ')').replace(/\) \(([^\d][^)]*)\)/g, ') $1');
  }
  c[LOW] = low ? money(low, rate) : seen ? NONE : ''; c[HIGH] = Number(old['ยังขายอยู่ กี่ชิ้น']) === 1 && low ? money(low, rate) : !low && seen ? NONE : '';
  return c;
}

/** จัดตารางเดิมเป็นแบบใหม่ ทำครั้งเดียว ถ้าหลุดกลางทางครั้งหน้าทำต่อได้ ช่องเวลาใส่เป็นอย่างสุดท้ายเพื่อบอกว่าจบแล้ว */
function upgrade(s, rate) {
  const soft = (fn) => { try { fn(); } catch (err) { /* แต่งหน้าตาไม่ได้ ข้อมูลก็ต้องเข้า */ } };
  const f = s.getFilter(); if (f) f.remove(); s.setFrozenColumns(0);
  let head = heads(s); Object.keys(RENAMED).forEach((h) => { const x = head.indexOf(h); if (x >= 0 && head.indexOf(RENAMED[h]) < 0) s.getRange(1, x + 1).setValue(RENAMED[h]); });
  head = heads(s); const need = SHOWN.concat(ID).filter((h) => head.indexOf(h) < 0), room = head.length + need.length + 1 - s.getMaxColumns(); if (room > 0) s.insertColumnsAfter(s.getMaxColumns(), room);
  need.forEach((h, k) => s.getRange(1, head.length + k + 1).setValue(h)); head = heads(s);
  // บรรทัดกั้นวันเอาออก เพราะทำให้เรียงไม่ได้ บรรทัดที่เจ้าของเขียนอะไรไว้เองจะไม่ลบ
  const bands = column(s, 2, head.indexOf(ID) + 1, s.getLastRow() - 1); for (let k = bands.length - 1; k >= 0; k--) if (/^day-/.test(bands[k])) { const r = s.getRange(k + 2, 1, 1, head.length).getValues()[0]; if (!r.some((v, x) => v !== '' && v !== UNSET && [PIC, DATE, ID].indexOf(head[x]) < 0)) s.deleteRow(k + 2); }
  SHOWN.forEach((h, k) => { const now = heads(s).indexOf(h); if (now !== k) s.moveColumns(s.getRange(1, now + 1, s.getMaxRows(), 1), k + 1); }); head = heads(s);
  const n = s.getLastRow() - 1, ids = column(s, 2, head.indexOf(ID) + 1, n);
  if (n > 0) {
    const all = s.getRange(2, 1, n, head.length).getValues(), made = s.getRange(2, 1, n, head.length).getFormulas(), rows = all.map((r, k) => { if (!timeOf(ids[k])) return null; const old = {}; head.forEach((h, x) => (old[h] = r[x])); return /^(ตรงตัว|คุณเลือกเอง|ลายตรง คนละสี|ยังไม่)/.test(old[SURE]) ? null : modern(old, ids[k], rate); }); // แถวที่แปลงแล้วไม่แปลงซ้ำ
    [DATE, LEVEL, TOP, LAST, COUNT, LOW, HIGH, SURE].forEach((h) => { const x = head.indexOf(h), v = [], m = [], g = s.getRange(2, x + 1, n, 1), was = g.getNumberFormats(); rows.forEach((c, k) => { const q = c && c[h] !== undefined ? flat(c[h]) : [made[k][x] || all[k][x], was[k][0]]; v.push([q[0]]); m.push([q[1]]); }); g.setValues(v); soft(() => g.setNumberFormats(m)); });
    const px = head.indexOf(PRICE) + 1; const own = s.getRange(2, px, n, 1); own.setValues(own.getValues().map((r) => [r[0] === UNSET ? '' : r[0]]));
    soft(() => { s.getRange(2, 1, n, SHOWN.length).setWrap(true).setVerticalAlignment('middle').setHorizontalAlignment('left'); looks(s, 2, n); }); soft(() => s.setRowHeights(2, n, TALL));
  }
  soft(() => s.getRange(1, 1, 1, SHOWN.length).setFontWeight('bold').setWrap(true).setVerticalAlignment('middle').setHorizontalAlignment('center').setBackground('#eeeeee'));
  SHOWN.forEach((h, k) => soft(() => { s.showColumns(k + 1); s.setColumnWidth(k + 1, WIDE[k]); })); head.forEach((h, x) => { if (HIDDEN.indexOf(h) >= 0) soft(() => s.hideColumns(x + 1)); });
  soft(() => { s.setFrozenRows(1); s.setFrozenColumns(1); });
  const x = head.length + 1; s.getRange(1, x).setValue(TIME); if (n > 0) s.getRange(2, x, n, 1).setValues(ids.map((id) => [timeOf(id) || ''])); soft(() => s.hideColumns(x));
  soft(() => s.getRange(1, 1, s.getMaxRows(), SHOWN.length).createFilter());
}
const flat = (v) => (v && typeof v === 'object' ? [v.t !== undefined ? new Date(v.t) : v.n, v.f || 'General'] : [v === undefined || v === null ? '' : v, 'General']);
/** สีเป็นกฎของทั้งช่อง แถวเก่า แถวใหม่ และหลังกดเรียงจึงมีสีเอง ใส่ครั้งเดียวแล้วจดไว้ที่หัวช่องเวลา เปลี่ยนสีเองได้ที่ รูปแบบ > การจัดรูปแบบตามเงื่อนไข */
function paint(s) {
  try {
    const head = s ? heads(s) : [], x = head.indexOf(TIME) + 1; if (!x || s.getRange(1, x).getNote() === 'สี 1') return;
    const col = (h) => s.getRange(2, head.indexOf(h) + 1, s.getMaxRows() - 1, 1), rule = () => SpreadsheetApp.newConditionalFormatRule(), rules = s.getConditionalFormatRules();
    [['แพง', '#f4b6b0', '#7a1410'], ['ถูก', '#b7e1bd', '#0f4a1f'], ['ต้องดูเอง', '#ffe999', '#4d3a00']].forEach((c) => rules.push(rule().whenTextStartsWith(c[0]).setBackground(c[1]).setFontColor(c[2]).setRanges([col(LEVEL)]).build()));
    [[[TOP, HIGH], '#b3261e'], [[LOW], '#187535'], [[LAST], '#000000']].forEach((c) => rules.push(rule().whenNumberGreaterThan(0).setBold(true).setFontColor(c[1]).setRanges(c[0].map(col)).build()));
    s.setConditionalFormatRules(rules); s.getRange(1, x).setNote('สี 1');
  } catch (err) { /* ใส่สีไม่ได้ ข้อมูลก็ต้องเข้า ครั้งหน้าลองใหม่ */ }
}
/** หน้าตาของช่องในแถวที่เพิ่งลง */
function looks(s, y, n) {
  s.getRange(y, SHOWN.indexOf(DATE) + 1, n, 1).setHorizontalAlignment('center'); s.getRange(y, SHOWN.indexOf(LEVEL) + 1, n, 1).setHorizontalAlignment('center').setFontWeight('bold'); s.getRange(y, SHOWN.indexOf(SURE) + 1, n, 1).setHorizontalAlignment('center');
  s.getRange(y, SHOWN.indexOf(COUNT) + 1, n, 1).setFontSize(9); s.getRange(y, SHOWN.indexOf(PRICE) + 1, n, 1).setHorizontalAlignment('center').setNumberFormat('"฿"#,##0');
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(25000);
    const d = JSON.parse(e.postData.contents), ss = SpreadsheetApp.getActiveSpreadsheet(), notes = [], rate = Number(d.rate) || 0.23;
    if (d.store) { const t = ss.getSheetByName(TAB), x = t ? heads(t).indexOf(ID) + 1 : 0; store(ss, d.store, x ? column(t, 2, x, t.getLastRow() - 1) : []); return reply({ ok: true, ver: VER }); }
    const nice = (what, fn) => { try { fn(); } catch (err) { notes.push(what + ': ' + String(err).slice(0, 80)); } }; // แต่งหน้าตาไม่ได้ ข้อมูลก็ต้องเข้า
    const s = ss.getSheetByName(TAB) || ss.insertSheet(TAB, 0); if (heads(s).indexOf(TIME) < 0) upgrade(s, rate); paint(s);

    // ช่องเสริมที่แอปส่งมาแต่ตารางยังไม่มี ต่อท้ายแบบซ่อน
    const head = heads(s), extra = []; (d.rows || []).forEach((r) => Object.keys(r.cells || {}).forEach((h) => { if (HIDDEN.indexOf(h) >= 0 && head.indexOf(h) < 0 && extra.indexOf(h) < 0) extra.push(h); }));
    if (extra.length) { const room = head.length + extra.length - s.getMaxColumns(); if (room > 0) s.insertColumnsAfter(s.getMaxColumns(), room); extra.forEach((h) => { head.push(h); s.getRange(1, head.length).setValue(h); nice('hide', () => s.hideColumns(head.length)); }); }
    const idCol = head.indexOf(ID) + 1, timeCol = head.indexOf(TIME) + 1, list = () => column(s, 2, idCol, s.getLastRow() - 1); let ids = list();
    (d.rows || []).forEach((r) => {
      if (r.band || !r.cells) return; // แอปรุ่นก่อนยังส่งบรรทัดกั้นวันมา ไม่ใช้แล้ว
      const t = Number(r.t) || timeOf(r.id); let at = ids.indexOf(r.id);
      if (at >= 0 && String(s.getRange(at + 2, idCol).getValues()[0][0]) !== r.id) { ids = list(); at = ids.indexOf(r.id); } // เจ้าของกดเรียงตารางระหว่างนี้พอดี หาแถวใหม่ก่อนเขียน
      if (at >= 0 && Number(s.getRange(at + 2, timeCol).getValues()[0][0]) > t) return; // ในตารางเป็นราคาที่ส่องทีหลังกว่า ไม่เอาของเก่าไปทับ
      if (at < 0 && r.only) return; // แก้เฉพาะแถวที่ยังอยู่ เจ้าของลบไปแล้วไม่เอากลับมา
      const y = at >= 0 ? at + 2 : Math.max(s.getLastRow(), 1) + 1, isNew = at < 0; if (isNew) { ids[y - 2] = r.id; if (y >= s.getMaxRows()) s.insertRowsBefore(s.getMaxRows(), 200); } // แทรกก่อนบรรทัดสุดท้าย ให้ปุ่มเรียงครอบถึงเสมอ
      const c = d.v === 4 ? r.cells : Object.assign({}, r.cells, modern(r.cells, r.id, rate)), put = [];
      Object.keys(c).forEach((h) => { const x = head.indexOf(h) + 1; if (x && h !== PIC && h !== PRICE && !RENAMED[h] && (SHOWN.indexOf(h) >= 0 || HIDDEN.indexOf(h) >= 0)) put.push([x].concat(flat(c[h]))); });
      put.push([idCol, r.id, 'General'], [timeCol, t, 'General']); put.sort((a, b) => a[0] - b[0]);
      for (let a = 0; a < put.length;) { let b = a; while (b + 1 < put.length && put[b + 1][0] === put[b][0] + 1) b++; const g = put.slice(a, b + 1), z = s.getRange(y, g[0][0], 1, g.length); z.setValues([g.map((q) => q[1])]); nice('format', () => z.setNumberFormats([g.map((q) => q[2])])); a = b + 1; } // ช่องที่ติดกันเขียนทีเดียว
      if (isNew) nice('look', () => { s.getRange(y, 1, 1, SHOWN.length).setWrap(true).setVerticalAlignment('middle').setHorizontalAlignment('left'); looks(s, y, 1); s.setRowHeight(y, TALL); });
      if (r.pic) nice('pic', () => s.getRange(y, head.indexOf(PIC) + 1).setValue(SpreadsheetApp.newCellImage().setSourceUrl(r.pic).build()));
    });

    // เอาออก = ลบแถว ยกเว้นแถวที่เจ้าของกรอกอะไรไว้เองแล้ว
    (d.del || []).forEach((id) => {
      ids = list(); const at = ids.indexOf(id); if (at < 0) return;
      const row = s.getRange(at + 2, 1, 1, head.length).getValues()[0]; if (head.some((h, x) => (h === PRICE || (SHOWN.indexOf(h) < 0 && HIDDEN.indexOf(h) < 0)) && row[x] !== '')) return;
      s.deleteRow(at + 2);
      nice('data', () => { const z = ss.getSheetByName(DATA), k = z ? column(z, 1, 1, z.getLastRow()).indexOf(id) : -1; if (k >= 0) z.getRange(k + 1, 1, 1, 5).setValues([['-', '', '', '', '']]); });
    });
    return reply({ ok: true, n: s.getLastRow() - 1, ver: VER, notes: notes.slice(0, 5) });
  } catch (err) { return reply({ ok: false, msg: String(err).slice(0, 200) }); } finally { lock.releaseLock(); }
}

function reply(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
