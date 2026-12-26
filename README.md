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

- ชิ้นที่ติ๊ก "เก็บลงตาราง" จะเก็บในมือถือก่อน แล้วส่งเข้าชีตเอง ไม่มีเน็ตก็รอส่งทีหลัง ชิ้นที่น่าจะแพงแอปติ๊กให้ ชิ้นก้ำกึ่งและชิ้นถูกเจ้าของติ๊กเอง
- โค้ดฝั่งชีตอยู่ที่ `sheet/Code.gs` (วางใน Extensions > Apps Script แล้ว Deploy เป็น Web app: Execute as Me, access Anyone) ลำดับช่อง ความกว้าง และบรรทัดคั่นวันส่งมาจากแอป (`HEAD`, `LOOK` ใน `web/app.js`) จึงปรับได้โดยไม่ต้องแก้ชีต
- ลิงก์ `/exec` ใช้เหมือนกุญแจ ใส่ในหน้าตั้งค่าของแอปเท่านั้น ห้ามใส่ใน repo
- ช่อง "ระดับ" บอกว่าก้ำกึ่งไปทางแพงหรือถูกตอนที่ส่อง ช่อง "เก็บเพราะอะไร" บอกว่าแอปติ๊กให้หรือเจ้าของส่องเองแล้วเอามา ปุ่ม "เจอราคาสูง" ใต้ช่องติ๊กไม่บังคับกด
- ทดสอบ: `node test/sheet.mjs`

ราคามาจาก Mercari, Yahoo และ Rakuma (อ่านหน้าค้นหาธรรมดาของ fril.jp)

ปุ่ม "เอาแค่กรอบ ..." ลบกรอบอื่นทั้งหมดในครั้งเดียว ใช้เมื่อแอปตีกรอบมือหรือของข้างหลังมาด้วย
