// Writes web/version.json: the version number and a fingerprint of every file the app may update by itself.
import fs from "fs"; import { createHash } from "crypto";
const src = fs.readFileSync("web/boot.js", "utf8"), files = JSON.parse(src.match(/const FILES = (\[.*?\])/)[1]);
const v = Number(process.argv[2]) || JSON.parse(fs.readFileSync("web/version.json", "utf8")).v;
fs.writeFileSync("web/version.json", JSON.stringify({ v, sha: Object.fromEntries(files.map((f) => [f, createHash("sha256").update(fs.readFileSync("web/" + f)).digest("hex")])) }, null, 1) + "\n");
