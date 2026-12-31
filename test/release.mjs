// The published, signed APK on a clean phone: installs, opens, reaches the sites. Drives it only through the screen.
import fs from "fs"; import { execSync } from "child_process"; const sh = (c) => execSync("adb " + c, { encoding: "utf8" }), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dump = () => { for (let i = 0; i < 6; i++) try { sh("shell uiautomator dump /sdcard/u.xml"); return sh("shell cat /sdcard/u.xml"); } catch {} return ""; };
const tap = async (re) => { for (let i = 0; i < 12; i++) { const e = dump().match(/<node [^>]*>/g)?.find((x) => re.test(x)); if (e) { const b = e.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/).slice(1).map(Number); sh(`shell input tap ${(b[0] + b[2]) >> 1} ${(b[1] + b[3]) >> 1}`); await sleep(2500); return true; } await sleep(1000); } console.log("not on screen", String(re)); return false; };
sh("shell settings put global hide_error_dialogs 1"); // the emulator's own launcher freezes and its message covers the app
await sleep(20000); console.log(sh("install -r wawa-price.apk").trim()); sh("shell am start -n com.wawashop.pricecheck/.MainActivity"); await sleep(8000);
for (let i = 0; i < 5 && /responding/.test(dump()); i++) { await tap(/text="Close app"/); await sleep(5000); sh("shell am start -n com.wawashop.pricecheck/.MainActivity"); await sleep(6000); }
for (let i = 0; i < 4 && !/package="com\.wawashop/.test(dump()); i++) { console.log("not in front, opening again"); sh("shell am start -n com.wawashop.pricecheck/.MainActivity"); await sleep(9000); } // the launcher restarted over it; a crash still shows in the log below
const words = () => [...dump().matchAll(/text="([^"]+)"/g)].map((m) => m[1]).join(" | "); console.log("open:", words());
const down = async () => { sh("shell input swipe 500 1300 500 300 300"); await sleep(1500); }; await down(); await tap(/text="ตรวจระบบ/); await down(); await tap(/text="ตรวจทุกเว็บตอนนี้"/); await sleep(12000); const w = words(); console.log("check:", w);
fs.mkdirSync("shots", { recursive: true }); execSync("adb exec-out screencap -p > shots/release.png");
const ok = /Mercari ใช้ได้/.test(w) && /Yahoo Japan ใช้ได้/.test(w); console.log(ok ? "ALL PASS" : "FAIL release smoke"); console.log(sh("logcat -d -b crash").slice(0, 800)); process.exit(ok ? 0 : 1);
