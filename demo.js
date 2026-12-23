// Demonstration: index.html?demo and admin.html?demo. Invented reservations, kept only in the visitor's browser.
// It runs the real Apps Script file on a pretend sheet; dev/server.js and the tests use the same code.
function createBackend(source, { now = () => new Date(), rows = [], properties = {} } = {}) {
  const mails = [];
  const cache = {};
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
  const google = {
    Date: class extends Date { constructor(...a) { a.length ? super(...a) : super(now()); } },
    SpreadsheetApp: { flush() {}, getActiveSpreadsheet: () => ({ getSheetByName: () => sheet, getSpreadsheetTimeZone: () => "Africa/Casablanca" }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k] ?? null, put: (k, v) => { cache[k] = v; } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => properties[k] ?? null, setProperty: (k, v) => { properties[k] = v; } }) },
    Session: { getEffectiveUser: () => ({ getEmail: () => "" }) },
    MailApp: { sendEmail: (...a) => mails.push(a) },
    ContentService: { MimeType: {}, createTextOutput: (text) => ({ text, setMimeType() { return this; } }) },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate: (d, timeZone, format) => {
        const s = new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short", timeStyle: "short" }).format(d);
        return format === "HH:mm" ? s.slice(11) : format === "yyyy-MM-dd" ? s.slice(0, 10) : s;
      }
    }
  };
  const script = new Function(...Object.keys(google), `${source}\nreturn { doGet, doPost };`)(...Object.values(google));
  const call = (name) => (params) => JSON.parse(script[name]({ parameter: params }).text);
  return { get: call("doGet"), post: call("doPost"), rows, mails, properties };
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
  const clients = Array.from({ length: 70 }, (_, i) => [`${names[i % 20]} ${"BDEFHKLMRSTZ"[(i * 7) % 12]}.`, `0600000${String(i).padStart(3, "0")}`]);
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

if (typeof module !== "undefined") {
  module.exports = { createBackend, demoRows };
} else {
  const KEY = "cebele-demo";
  const day = new Date().toISOString().slice(0, 10);
  const source = fetch("google-apps-script-backend.gs").then((r) => {
    if (!r.ok) throw new Error("Demonstration script not found");
    return r.text();
  });

  // The site and the admin share the same saved state, so a booking made on one shows up in the other.
  window.demoApi = async (params, method) => {
    const code = await source;
    let state = JSON.parse(localStorage.getItem(KEY) || "null");
    if (state?.day !== day) state = { day, rows: demoRows(), properties: {} };
    state.properties.ADMIN_PASSWORD = "demo";
    const backend = createBackend(code, state);
    const result = method === "GET" ? backend.get(params) : backend.post(params);
    localStorage.setItem(KEY, JSON.stringify(state));
    return result;
  };

  document.querySelectorAll("a[href]").forEach((a) => {
    if (a.origin === location.origin && !a.getAttribute("href").startsWith("#")) a.href = withDemo(a.href);
  });

  const inAdmin = location.pathname.includes("admin");
  const bar = document.getElementById("demo") || document.body.appendChild(Object.assign(document.createElement("p"), { className: "demo-bar" }));
  const link = Object.assign(document.createElement("a"), { href: withDemo(inAdmin ? "index.html" : "admin.html"), textContent: inAdmin ? "Voir le site" : "Voir l’admin" });
  bar.hidden = false;
  bar.replaceChildren(inAdmin ? "Démonstration : ces réservations sont inventées. " : "Démo", link);
  if (inAdmin) {
    const reset = Object.assign(document.createElement("button"), { type: "button", textContent: "Tout remettre à zéro" });
    reset.addEventListener("click", () => { localStorage.removeItem(KEY); location.reload(); });
    bar.append(reset);
  }
}
