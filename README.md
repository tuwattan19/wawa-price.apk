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

- ชิ้นที่ติ๊ก "เก็บลงตาราง" จะเก็บในมือถือก่อน แล้วส่งเข้าชีตเอง ไม่มีเน็ตก็รอส่งทีหลัง ตั้งแต่รุ่น 28 แอปเก็บทุกชิ้นที่ส่องให้เอง (ยกเว้นชิ้นที่ค้นไม่สำเร็จ) เอาออกได้
- รุ่น 27: ก่อนใช้โควตา แอปหาชิ้นนั้นในตารางก่อน (`known` ใน `web/app.js`) โดยเทียบลายนิ้วมือของรูป (`sign`, `twins` ใน `web/feat.js` ราว 2 KB ต่อชิ้น) ถ้าตรงชัดก็แสดงผลเดิมจากตาราง บอกวันที่ และไม่ถามราคาใหม่จากเว็บ มีปุ่มให้ค้นใหม่เอง ต้องใช้โค้ดชีตรุ่น 3 ขึ้นไปถึงจะอ่านจากชีตได้ โค้ดชีตรุ่นเก่ายังส่งของเข้าได้เหมือนเดิม และแอปจำของที่ติ๊กในเครื่องตัวเองได้
- แท็บที่ซ่อนไว้ชื่อ "ข้อมูลแอป" เก็บ [รหัส, ลายนิ้วมือ, รูปเล็ก, ผลที่ค้นได้] ต่อท้ายอย่างเดียว ห้ามลบบรรทัด เพราะมือถือถามต่อจากบรรทัดที่มีแล้ว
- โค้ดฝั่งชีตอยู่ที่ `sheet/Code.gs` (วางใน Extensions > Apps Script แล้ว Deploy เป็น Web app: Execute as Me, access Anyone) ลำดับช่อง ความกว้าง และบรรทัดคั่นวันส่งมาจากแอป (`HEAD`, `LOOK` ใน `web/app.js`) จึงปรับได้โดยไม่ต้องแก้ชีต
- ลิงก์ `/exec` ใช้เหมือนกุญแจ ใส่ในหน้าตั้งค่าของแอปเท่านั้น ห้ามใส่ใน repo
- ราคาในตารางมาจากประกาศของชิ้นนั้นเองเท่านั้น ไม่เจอตัวตรงช่องราคาจะว่าง และช่องประกาศเป็นลิงก์ของที่หน้าตาใกล้ที่สุด ช่อง "ช่วงราคา" คือต่ำสุดถึงสูงสุดที่เคยตั้งหรือขาย ไม่รวมประกาศขายพ่วง
- ช่อง "ระดับ" ใช้คำเดียวกับในแอป: แพง, ถูก, ต้องดูเอง เอียงไปทางแพง / เอียงไปทางถูก / ข้อมูลไม่พอ ตามด้วยวงเล็บบอกที่มา ช่อง "เก็บเพราะอะไร" บอกว่าแอปติ๊กให้หรือเจ้าของส่องเองแล้วเอามา ปุ่ม "เจอราคาสูง" ใต้ช่องติ๊กไม่บังคับกด
- ทดสอบ: `node test/sheet.mjs`

## ไม่เจอตัวตรง

- แอปไม่เดาราคาจากของชิ้นอื่น ขึ้น "ต้องดูเอง" พร้อมรูปที่หน้าตาใกล้ที่สุดจาก Google Lens ให้ติ๊ก "ตัวนี้แหละ" ราคา สถานะ และลิงก์ของตัวที่ติ๊กจะเป็นของชิ้นนั้นทันที ("ขายพ่วงชิ้นอื่น" กับช่องโน้ตใช้เมื่อประกาศมีของอื่นรวม) ดู `closest` และ `pin` ใน `web/engine.js`
- "ผลที่ส่องไว้แล้ว" เก็บ 30 ครั้งล่าสุดใน IndexedDB ของมือถือ เปิดซ้ำไม่เสียโควตา
- "ส่องชิ้นนี้ใน Google Lens บนมือถือ" ส่งรูปให้แอป Google (`PhoneLens.java`) ต้องลง APK รุ่น 24 ขึ้นไป

ราคามาจาก Mercari, Yahoo และ Rakuma (อ่านหน้าค้นหาธรรมดาของ fril.jp)

ปุ่ม "เอาแค่กรอบ ..." ลบกรอบอื่นทั้งหมดในครั้งเดียว ใช้เมื่อแอปตีกรอบมือหรือของข้างหลังมาด้วย
