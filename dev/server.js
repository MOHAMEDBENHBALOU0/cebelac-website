// Local preview: `node dev/server.js`, then http://localhost:4173 (admin password: test).
// Runs the real Apps Script file against an in-memory sheet. Nothing is sent to Google.
const fs = require("fs");
const http = require("http");
const path = require("path");
const vm = require("vm");
const crypto = require("crypto");

const root = path.join(__dirname, "..");

function createBackend({ now = () => new Date(), rows = [] } = {}) {
  const mails = [];
  const cache = {};
  const properties = { ADMIN_PASSWORD: "test", NOTIFY_EMAIL: "salon@example.com" };
  const strip = (v) => (typeof v === "string" && v[0] === "'" ? v.slice(1) : v);
  const sheet = {
    getLastRow: () => rows.length,
    appendRow: (r) => rows.push(r.map(strip)),
    getRange: (row, col, h = 1, w = 1) => ({
      getValue: () => rows[row - 1]?.[col - 1] ?? "",
      setValue: (v) => { (rows[row - 1] ||= [])[col - 1] = strip(v); },
      getValues: () => Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => rows[row - 1 + y]?.[col - 1 + x] ?? "")),
      setValues: (vs) => vs.forEach((r, y) => r.forEach((v, x) => { (rows[row - 1 + y] ||= [])[col - 1 + x] = strip(v); }))
    })
  };
  class FakeDate extends Date { constructor(...a) { a.length ? super(...a) : super(now()); } }
  const context = vm.createContext({
    console, Date: FakeDate,
    SpreadsheetApp: { flush() {}, getActiveSpreadsheet: () => ({ getSheetByName: () => sheet, getSpreadsheetTimeZone: () => "Africa/Casablanca" }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] ?? null, put: (k, v) => { cache[k] = v; } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => properties[k] ?? null, setProperty: (k, v) => { properties[k] = v; } }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => "" }) },
    MailApp: { sendEmail: (...a) => mails.push(a) },
    ContentService: { MimeType: {}, createTextOutput: (t) => ({ text: t, setMimeType() { return this; } }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate: (d, timeZone, format) => {
        const s = new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short", timeStyle: "short" }).format(d);
        return format === "HH:mm" ? s.slice(11) : format === "yyyy-MM-dd" ? s.slice(0, 10) : s;
      }
    }
  });
  vm.runInContext(fs.readFileSync(path.join(root, "google-apps-script-backend.gs"), "utf8"), context);
  const call = (fn) => (params) => JSON.parse(context[fn]({ parameter: params }).text);
  return { get: call("doGet"), post: call("doPost"), rows, mails };
}

module.exports = { createBackend };

if (require.main === module) {
  const backend = createBackend();
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".mp4": "video/mp4", ".xml": "application/xml", ".txt": "text/plain" };
  http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/api") {
      let body = "";
      req.on("data", (c) => { body += c; }).on("end", () => {
        const params = Object.fromEntries(req.method === "POST" ? new URLSearchParams(body) : url.searchParams);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(req.method === "POST" ? backend.post(params) : backend.get(params)));
      });
      return;
    }
    const file = path.join(root, decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname));
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end("Not found");
    res.writeHead(200, { "Content-Type": `${types[path.extname(file)] || "application/octet-stream"}; charset=utf-8`, "Cache-Control": "no-store" });
    fs.createReadStream(file).pipe(res);
  }).listen(4173, "127.0.0.1", () => console.log("http://localhost:4173"));
}
