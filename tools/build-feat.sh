#!/bin/sh
# Builds tools/feat.c and puts it into web/feat.js as text. Needs clang and wasm-ld (18 was used).
cd "$(dirname "$0")" && clang --target=wasm32 -O3 -msimd128 -mbulk-memory -ffast-math -nostdlib -Wl,--no-entry -Wl,--strip-all -Wl,-z,stack-size=16384 -o /tmp/feat.wasm feat.c && node -e '
const fs = require("fs"), f = "../web/feat.js", b = fs.readFileSync("/tmp/feat.wasm").toString("base64"); fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(/const WASM = "[^"]*"/, () => `const WASM = "${b}"`)); console.log("web/feat.js:", b.length, "characters of wasm");'
