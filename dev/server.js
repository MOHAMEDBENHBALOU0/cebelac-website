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

// Invented reservations, so that the agenda and the statistics have something to show.
function demoRows() {
  let seed = 42;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const pick = (list) => list[Math.floor(random() ** 1.4 * list.length)];
  const services = {
    Coiffure: ["Brushing luxe", "Coupe signature", "Color gloss"], Onglerie: ["Manucure clean", "Gel sculpté", "Nail art chic"],
    Spa: ["Gommage velours", "Massage signature", "Rituel duo"], Maquillage: ["Maquillage soirée", "Soft glam", "Bridal look"], "Soins du visage": ["Hydra glow", "Éclat profond", "Rituel peau neuve"]
  };
  const prices = { "Brushing luxe": 180, "Coupe signature": 250, "Color gloss": 420, "Manucure clean": 140, "Gel sculpté": 260, "Nail art chic": 90, "Gommage velours": 320, "Massage signature": 480, "Rituel duo": 790, "Maquillage soirée": 380, "Soft glam": 300, "Bridal look": 650, "Hydra glow": 350, "Éclat profond": 420, "Rituel peau neuve": 520 };
  const names = ["Amina", "Salma", "Nadia", "Imane", "Hajar", "Khadija", "Sara", "Meryem", "Zineb", "Fatima", "Houda", "Laila", "Rim", "Asmae", "Ghita", "Sanaa", "Yasmine", "Loubna", "Samira", "Dounia"];
  const clients = Array.from({ length: 70 }, (_, i) => [`${names[i % 20]} Test ${i + 1}`, `0600000${String(i).padStart(3, "0")}`]);
  const rows = [["Timestamp", "Full Name", "Phone", "Services", "Date", "Time", "Total", "Status", "ID", "Reminded"]];
  for (let offset = -400; offset <= 12; offset++) {
    const day = new Date(Date.now() + offset * 864e5);
    const weekday = day.getUTCDay();
    if (weekday === 2) continue;
    const growth = 1 + (offset + 400) / 300;
    const count = Math.round((weekday === 6 || weekday === 5 ? 4 : 2) * growth * (offset > 1 ? 0.5 : 1) * (0.5 + random()));
    const used = new Set();
    for (let i = 0; i < count; i++) {
      const category = pick(Object.keys(services));
      const hour = Math.min(18, 9 + Math.floor((random() + random()) * 5));
      if ([hour - 1, hour, hour + 1].some((h) => used.has(category + h))) continue;
      used.add(category + hour);
      const service = pick(services[category]);
      const [name, phone] = pick(clients);
      const chance = random();
      const status = offset > 0 && chance > 0.6 ? "En attente" : chance < 0.05 ? "Refusée" : chance < 0.13 ? "Annulée" : "Confirmée";
      rows.push([day, name, phone, service, day.toISOString().slice(0, 10), `${String(hour).padStart(2, "0")}:00`, prices[service], status, crypto.randomUUID(), ""]);
    }
  }
  return rows;
}

module.exports = { createBackend };

if (require.main === module) {
  const backend = createBackend({ rows: demoRows() });
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".mp4": "video/mp4", ".xml": "application/xml", ".txt": "text/plain" };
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
