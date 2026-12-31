# Wawa เช็กราคา

แอป Android: ถ่ายรูปของหลายชิ้นในรูปเดียว แอปตีกรอบให้ทีละชิ้น ค้นทุกชิ้นพร้อมกันด้วยรูป แล้วแสดงตารางราคาที่ขายได้ในญี่ปุ่น

**ดาวน์โหลด (ไฟล์ล่าสุดเสมอ):** https://github.com/tuwattan19/wawa-price.apk/releases/latest/download/wawa-price.apk

ต้องมี SerpApi key ของตัวเอง (ฟรี 250 ครั้งต่อเดือน: ค้นรูปชิ้นละ 1 ครั้ง ค้นประวัติสินค้าอีก 1 ครั้งเฉพาะชิ้นที่กดเลือก) ใส่ครั้งเดียวในหน้าตั้งค่า key เก็บไว้ในเครื่องเท่านั้น

## How it works

| File in `web/` | Job |
|---|---|
| `boot.js` | Starts the app from the bundled files, or from a newer checked copy fetched from GitHub Pages |
| `worker.js`, `vendor/seg.onnx` | Finds the items in the photo, on the phone |
| `feat.js` | Compares two pictures (is this listing the same item?) |
| `sources.js` | Mercari, Yahoo! Auctions / Flea Market, Google Lens through SerpApi. **A site changed? Fix it here only** |
| `match.js`, `engine.js` | Titles to search words, choosing the price to show |
| `app.js`, `style.css` | Screens |

## Updating

Push to `main`. GitHub Actions builds and signs the APK (release `latest`) and publishes `web/` to GitHub Pages.
Phones that already have the app fetch the new `web/` files by themselves the next time they open it, so a fix inside
`web/` needs no reinstall. Files are checked against `version.json`; a copy that fails to start is dropped and the
bundled one is used. Only changes under `android/`, `capacitor.config.json` or `web/vendor/` need a new APK.

`emu-test` branch: pushing there runs the APK on Android 14, 15 and 16 emulators (`test/emulator.mjs`).

## Credits and licence

Item detection uses [FastSAM](https://github.com/CASIA-IVA-Lab/FastSAM) (FastSAM-s, distributed with
[Ultralytics](https://github.com/ultralytics/ultralytics), AGPL-3.0), run with
[ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (MIT). Because of the model, this project is
offered under AGPL-3.0: https://www.gnu.org/licenses/agpl-3.0.html

## ตารางของที่เก็บ (Google Sheets ของเจ้าของเอง)

- เจอตัวตรง = ลงตารางเอง ไม่เจอ = เจ้าของแตะ "ตัวนี้แหละ" ก่อนแล้วค่อยลง หรือ "ไม่มีตัวไหนใช่" ลงแบบ "ยังไม่ยืนยัน" แอปจับผิดตัวก็แตะ "ไม่ใช่ตัวนี้" แล้วเลือกใหม่ เก็บในมือถือก่อนแล้วค่อยส่งเข้าชีต (`certain`, `keep`, `send` ใน `web/app.js`)
- ก่อนใช้โควตา แอปหาชิ้นนั้นในตารางก่อน (`known`) โดยเทียบลายนิ้วมือของรูป (`sign`, `twins` ใน `web/feat.js`) ถ้าตรงก็แสดงข้อมูลเก่าพร้อมวันที่ ส่องใหม่เมื่อเจ้าของกดเท่านั้น และเขียนทับแถวเดิม (ราคา วันที่ เครื่องที่ส่อง) ช่อง "ราคาเปิดที่เคยตั้ง" แอปไม่เขียนทับ
- ชิ้นที่ยังไม่เลือกไม่มีแถวในตาราง แต่จำไว้ในแท็บซ่อน (ช่องที่ 5 = `loose`) ส่องซ้ำจึงไม่เสียโควตา
- ปุ่ม "ยังไม่ได้เลือก" หน้าแรก (`openTodo`) รวมชิ้นที่ค้างของเครื่องนี้ เลือกต่อได้โดยไม่เสียโควตา ชิ้นที่ตอบ "ไม่มีตัวไหนใช่" เก็บรูป (`miss`) กับตัวที่แอปเสนอไว้ในแท็บซ่อน ใช้แก้แอป
- แตะ "ตัวนี้แหละ" แล้วแอปค้นชื่อกับรูปของประกาศนั้นใน Mercari, Yahoo, Rakuma (`gather`, `twins`) ไม่เสียโควตา นับเฉพาะประกาศที่รูปตรง
- ช่อง "ขายแล้ว กี่ชิ้น" (`soldText`) สูงไม่เกิน 7 บรรทัดตามความสูงแถว แก้คำในช่องของแถวเก่า = เพิ่มเลขใน `mark` ของ `send`
- แท็บที่ซ่อนไว้ชื่อ "ข้อมูลแอป" เก็บ [รหัส, ลายนิ้วมือ, รูปเล็ก, ผลที่ค้นได้] ต่อท้ายอย่างเดียว ห้ามลบบรรทัด เพราะมือถือถามต่อจากบรรทัดที่มีแล้ว
- ลิงก์ `/exec` ใช้เหมือนกุญแจ ใส่ในหน้าตั้งค่าของแอปเท่านั้น ห้ามใส่ใน repo
- โค้ดฝั่งชีตรุ่น 4 อยู่ที่ `sheet/Code.gs` (วางใน Extensions > Apps Script แล้ว Deploy เป็น Web app: Execute as Me, access Anyone ถ้าเคยมีแล้วใช้ Manage deployments > New version ลิงก์จะไม่เปลี่ยน) ช่องที่เห็น 14 ช่อง (`SHOWN`) ช่องของรุ่นก่อนถูกซ่อน ไม่ถูกลบ ตารางเดิมถูกแปลงเองครั้งเดียว (`upgrade`) แอปยังใช้กับโค้ดรุ่น 3 ได้ และแอปรุ่น 28 กับ 29 ใช้กับโค้ดรุ่น 4 ได้
- ราคาในชีตเป็นตัวเลขจริง รูปแบบ `"¥8,599 (฿1,978)"` มาจาก number format จึงเรียงตามราคาถูกต้อง ไม่พบ = 0 ที่แสดงว่า "ไม่พบ"
- ช่อง "ระดับ" ใช้คำเดียวกับในแอป: แพง, ถูก, ต้องดูเอง เอียงไปทางแพง / เอียงไปทางถูก / ข้อมูลไม่พอ ราคามาจากประกาศของชิ้นนั้นเองเท่านั้น
- ทดสอบ: `node test/sheet.mjs` (`test/code3.gs` คือโค้ดชีตรุ่น 3 ไว้ลองการแปลงตาราง)

## ไม่เจอตัวตรง

- แอปไม่เดาราคาจากของชิ้นอื่น ขึ้น "ต้องดูเอง" พร้อมรูปที่หน้าตาใกล้ที่สุดจาก Google Lens ให้ติ๊ก "ตัวนี้แหละ" ราคา สถานะ และลิงก์ของตัวที่ติ๊กจะเป็นของชิ้นนั้นทันที ("ขายพ่วงชิ้นอื่น" กับช่องโน้ตใช้เมื่อประกาศมีของอื่นรวม) ดู `closest` และ `pin` ใน `web/engine.js` ตัวแรกเรียงตาม Google Lens ยกเว้นหน้าร้านที่ชื่อไม่ตรงกับผลส่วนใหญ่ จะหลีกให้หน้าที่ชื่อตรง
- "ผลที่ส่องไว้แล้ว" เก็บ 30 ครั้งล่าสุดใน IndexedDB ของมือถือ เปิดซ้ำไม่เสียโควตา
- "ส่องชิ้นนี้ใน Google Lens บนมือถือ" ส่งรูปให้แอป Google (`PhoneLens.java`) ต้องลง APK รุ่น 24 ขึ้นไป

ราคามาจาก Mercari, Yahoo และ Rakuma (อ่านหน้าค้นหาธรรมดาของ fril.jp)

ปุ่ม "เอาแค่กรอบ ..." ลบกรอบอื่นทั้งหมดในครั้งเดียว ใช้เมื่อแอปตีกรอบมือหรือของข้างหลังมาด้วย
