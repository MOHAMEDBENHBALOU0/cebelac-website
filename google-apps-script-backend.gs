// Script properties (Project settings > Script properties):
//   ADMIN_PASSWORD  required for admin.html
//   NOTIFY_EMAIL    optional, defaults to the Google account that owns the script

const SHEET_NAME = "Reservations";
const TIME_ZONE = "Africa/Casablanca";
const HEADERS = ["Timestamp", "Full Name", "Phone", "Services", "Date", "Time", "Total", "Status", "ID"];
const STATUSES = ["En attente", "Confirmée", "Refusée"];
const SLOT_MINUTES = 60;

// Same values as config.js.
const HOURS = [[480, 1260], [480, 1230], null, [480, 1230], [480, 1230], [480, 1260], [480, 1260]];
const CATALOG = {
  "Spa": [["Massage signature", 480, 60], ["Rituel duo", 790, 90], ["Gommage velours", 320, 45]],
  "Coiffure": [["Brushing luxe", 180, 60], ["Coupe signature", 250, 60], ["Color gloss", 420, 60]],
  "Onglerie": [["Manucure clean", 140, 60], ["Gel sculpté", 260, 60], ["Nail art chic", 90, 60]],
  "Maquillage": [["Soft glam", 300, 60], ["Maquillage soirée", 380, 60], ["Bridal look", 650, 60]],
  "Soins du visage": [["Hydra glow", 350, 60], ["Éclat profond", 420, 60], ["Rituel peau neuve", 520, 60]]
};

// How many clients each category can receive at the same time.
const CAPACITY = { "Spa": 1, "Coiffure": 1, "Onglerie": 1, "Maquillage": 1, "Soins du visage": 1 };

function doGet(e) {
  return respond_(() => {
    const date = clean_(e.parameter.date, 10);
    if (e.parameter.action !== "availability") return { success: true };
    if (!isDate_(date)) return fail_("INVALID");
    return { success: true, capacity: CAPACITY, busy: busyOn_(readRows_(getSheet_()), date) };
  });
}

function doPost(e) {
  return respond_(() => {
    const p = e.parameter;
    if (p.action === "list") return requireAdmin_(p) || listReservations_();
    if (p.action === "setStatus") return requireAdmin_(p) || setStatus_(p);
    return book_(p);
  });
}

function book_(p) {
  // Hidden field: only bots fill it. Pretend it worked.
  if (p.website) return { success: true };

  const fullName = clean_(p.fullName, 80);
  const phone = clean_(p.phoneNumber, 25);
  const names = clean_(p.services, 400).split(", ").filter(Boolean);
  const date = clean_(p.date, 10);
  const time = clean_(p.time, 5);
  const items = names.map(findTreatment_);

  if (!fullName || !/^\+?\d{9,15}$/.test(phone.replace(/[\s().-]/g, "")) || !names.length ||
      items.some((item) => !item) || new Set(names).size !== names.length ||
      !isDate_(date) || !/^\d{2}:\d{2}$/.test(time)) {
    return fail_("INVALID");
  }

  const start = toMinutes_(time);
  const hours = HOURS[new Date(date + "T12:00:00Z").getUTCDay()];
  const end = start + items.reduce((sum, item) => sum + item.minutes, 0);
  const now = Utilities.formatDate(new Date(), TIME_ZONE, "yyyy-MM-dd HH:mm");
  if (!hours || start < hours[0] || end > hours[1] || (start - hours[0]) % SLOT_MINUTES || `${date} ${time}` <= now) {
    return fail_("CLOSED");
  }

  const total = items.reduce((sum, item) => sum + item.price, 0);
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    if (bump_("bookings", 600) > 40) return fail_("BUSY");
    const sheet = getSheet_();
    const rows = readRows_(sheet);
    const pending = rows.filter((r) => digits_(r.phone) === digits_(phone) && r.status === STATUSES[0] && r.date >= now.slice(0, 10));
    if (pending.length >= 3) return fail_("TOO_MANY");
    if (hasConflict_(rows, names, date, start)) return fail_("SLOT_TAKEN");

    sheet.appendRow([new Date(), text_(fullName), text_(phone), text_(names.join(", ")), text_(date), text_(time), total, STATUSES[0], Utilities.getUuid()]);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  notify_(`${fullName}\n${phone}\n${names.join(", ")}\n${date} à ${time}\nTotal : à partir de ${total} MAD`, date, time);
  return { success: true, total: total };
}

function notify_(body, date, time) {
  // The reservation is already saved: a mail problem must not make it look failed.
  try {
    const to = property_("NOTIFY_EMAIL") || Session.getEffectiveUser().getEmail();
    MailApp.sendEmail(to, `Nouvelle réservation : ${date} à ${time}`, body);
  } catch (error) {
    console.error(error);
  }
}

function requireAdmin_(p) {
  const password = property_("ADMIN_PASSWORD");
  if (!password) return fail_("NO_PASSWORD_SET");
  const cache = CacheService.getScriptCache();
  if (Number(cache.get("adminFailures") || 0) >= 10) return fail_("LOCKED");
  if (p.password === password) return null;
  bump_("adminFailures", 900);
  return fail_("WRONG_PASSWORD");
}

function listReservations_() {
  const sheet = getSheet_();
  const rows = readRows_(sheet);
  // Rows saved before this version have no ID.
  rows.filter((r) => !r.id).forEach((r) => {
    r.id = Utilities.getUuid();
    sheet.getRange(r.row, 9).setValue(r.id);
  });
  return { success: true, reservations: rows.slice(-1000) };
}

function setStatus_(p) {
  if (STATUSES.indexOf(p.status) < 0) return fail_("INVALID");
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const sheet = getSheet_();
    const rows = readRows_(sheet);
    const target = rows.find((r) => r.id && r.id === p.id);
    if (!target) return fail_("NOT_FOUND");
    // Bringing back a refused reservation: its slot may have been given away.
    if (target.status === STATUSES[2] && p.status !== STATUSES[2] &&
        hasConflict_(rows, target.services.split(", "), target.date, toMinutes_(target.time))) {
      return fail_("SLOT_TAKEN");
    }
    sheet.getRange(target.row, 8).setValue(p.status);
    SpreadsheetApp.flush();
    return { success: true };
  } finally {
    lock.releaseLock();
  }
}

// Treatments of one reservation follow each other, in the order given.
function plan_(names, start) {
  return names.map((name) => {
    const item = findTreatment_(name) || (CATALOG[name] ? { category: name, minutes: 60 } : null);
    if (!item) return null;
    const block = { category: item.category, start: start, end: start + item.minutes };
    start = block.end;
    return block;
  }).filter(Boolean);
}

function busyOn_(rows, date) {
  return rows
    .filter((r) => r.date === date && r.status !== STATUSES[2] && /^\d{2}:\d{2}$/.test(r.time))
    .reduce((all, r) => all.concat(plan_(r.services.split(", "), toMinutes_(r.time))), []);
}

function hasConflict_(rows, names, date, start) {
  const busy = busyOn_(rows, date);
  return plan_(names, start).some((block) =>
    busy.filter((b) => b.category === block.category && b.start < block.end && block.start < b.end).length >= CAPACITY[block.category]);
}

function findTreatment_(name) {
  for (const category in CATALOG) {
    const found = CATALOG[category].find((t) => t[0] === name);
    if (found) return { category: category, price: found[1], minutes: found[2] };
  }
  return null;
}

function getSheet_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName(SHEET_NAME) || spreadsheet.insertSheet(SHEET_NAME);
  if (sheet.getRange(1, HEADERS.length).getValue() !== "ID") {
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
  }
  return sheet;
}

function readRows_(sheet) {
  const last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, HEADERS.length).getValues().map((v, i) => ({
    row: i + 2,
    fullName: String(v[1]),
    phone: String(v[2]),
    services: String(v[3]),
    date: cell_(v[4], "yyyy-MM-dd"),
    time: cell_(v[5], "HH:mm"),
    total: Number(v[6]) || 0,
    status: String(v[7] || STATUSES[0]),
    id: String(v[8] || "")
  }));
}

// Older rows were converted by Sheets into real dates and times.
function cell_(value, format) {
  if (Object.prototype.toString.call(value) !== "[object Date]") return String(value);
  return Utilities.formatDate(value, SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone(), format);
}

// The leading apostrophe makes Sheets keep the value as text, so "=..." never runs as a formula.
function text_(value) {
  return "'" + value;
}

function clean_(value, max) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

function isDate_(value) {
  const d = new Date(value + "T12:00:00Z");
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(d) && d.toISOString().slice(0, 10) === value;
}

function digits_(value) {
  return value.replace(/\D/g, "").slice(-9);
}

function toMinutes_(time) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

function bump_(key, seconds) {
  const cache = CacheService.getScriptCache();
  const count = Number(cache.get(key) || 0) + 1;
  cache.put(key, String(count), seconds);
  return count;
}

function property_(name) {
  return PropertiesService.getScriptProperties().getProperty(name);
}

function fail_(code) {
  return { success: false, code: code };
}

function respond_(action) {
  let payload;
  try {
    payload = action();
  } catch (error) {
    console.error(error);
    payload = fail_("ERROR");
  }
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}
