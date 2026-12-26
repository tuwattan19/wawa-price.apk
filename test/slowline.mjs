// A proxy that shares one slow line between everything the phone asks for (the emulator's own speed setting all but stops the line).
import net from "net"; import http from "http";
export function slowLine(port, kbps, delay = 90) {
  let free = 0, bytes = 0; const by = {}; const drip = (from, to, h) => { from.on("data", (d) => { bytes += d.length; by[h] = (by[h] || 0) + d.length; free = Math.max(Date.now(), free) + d.length * 8 / kbps; from.pause(); setTimeout(() => { if (!to.destroyed) to.write(d); from.resume(); }, free - Date.now()); }); from.on("end", () => setTimeout(() => to.end(), Math.max(0, free - Date.now()) + 5)); };
  const s = http.createServer((q, a) => { const u = new URL(q.url, "http://" + q.headers.host), r = http.request({ host: u.hostname === "10.0.2.2" ? "127.0.0.1" : u.hostname, port: u.port || 80, path: u.pathname + u.search, method: q.method, headers: q.headers }, (x) => { a.writeHead(x.statusCode, x.headers); drip(x, a, u.hostname); }); r.on("error", () => a.destroy()); q.pipe(r); });
  s.on("connect", (q, c, head) => { const [h, p] = q.url.split(":"); if (/googleapis|gvt1|gstatic|google\.com|android\.com/.test(h)) return c.destroy(); // the phone's own updates are not part of the test
    setTimeout(() => { const r = net.connect({ host: h, port: Number(p) || 443, highWaterMark: 16384 }, () => { c.write("HTTP/1.1 200 OK\r\n\r\n"); if (head.length) r.write(head); c.pipe(r); drip(r, c, h); }); r.on("error", () => c.destroy()); c.on("error", () => r.destroy()); c.on("close", () => r.destroy()); }, delay); });
  s.listen(port); return { get hosts() { return Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([h, n]) => `${h} ${Math.round(n / 1024)}`).join(", "); }, get kb() { return Math.round(bytes / 1024); } };
}
