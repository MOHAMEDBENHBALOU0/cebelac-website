// Script properties (Project settings > Script properties):
//   ADMIN_PASSWORD  required for admin.html
//   NOTIFY_EMAIL    optional, defaults to the Google account that owns the script

const SHEET_NAME = "Reservations";
const TIME_ZONE = "Africa/Casablanca";
const HEADERS = ["Timestamp", "Full Name", "Phone", "Services", "Date", "Time", "Total", "Status", "ID", "Reminded"];
const PENDING = "En attente";
const CONFIRMED = "Confirmée";
const REFUSED = "Refusée";
const CANCELLED = "Annulée";
const isActive_ = (r) => r.status !== REFUSED && r.status !== CANCELLED;
const SLOT_MINUTES = 60;

// Starting values, same as config.js. What the salon changes in admin.html is kept in the SALON script property.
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

let savedSalon = null;

function doGet(e) {
  return respond_(() => {
    const p = e.parameter;
    if (p.action === "settings") return { success: true, salon: salon_(), closed: closedDays_() };
    if (p.action === "availability") {
      const date = clean_(p.date, 10);
      if (!isDate_(date)) return fail_("INVALID");
      // A client moving her own reservation must not be blocked by it.
      const rows = readRows_(getSheet_()).filter((r) => !p.id || r.id !== p.id);
      return { success: true, capacity: salon_().capacity, busy: busyOn_(rows, date) };
    }
    return { success: true };
  });
}

function doPost(e) {
  return respond_(() => {
    const p = e.parameter;
    const client = { view: view_, cancel: cancel_, move: move_ };
    const admin = { list: listReservations_, setStatus: setStatus_, add: (q) => book_(q, true), remind: remind_, setClosed: setClosed_, setSalon: setSalon_ };
    if (Object.keys(client).includes(p.action)) return client[p.action](p);
    if (Object.keys(admin).includes(p.action)) return requireAdmin_(p) || admin[p.action](p);
    return book_(p, false);
  });
}

function book_(p, byAdmin) {
  // Hidden field: only bots fill it. Pretend it worked.
  if (p.website) return { success: true };

  const fullName = clean_(p.fullName, 80);
  const phone = clean_(p.phoneNumber, 25);
  const names = clean_(p.services, 400).split(", ").filter(Boolean);
  const date = clean_(p.date, 10);
  const time = clean_(p.time, 5);
  const items = names.map(findTreatment_);

  if (!fullName || !/^\+?\d{9,15}$/.test(phone.replace(/[\s().-]/g, "")) || !names.length ||
      items.some((item) => !item) || new Set(names).size !== names.length) {
    return fail_("INVALID");
  }
  const problem = checkTime_(names, date, time);
  if (problem) return fail_(problem);

  const total = items.reduce((sum, item) => sum + item.price, 0);
  const id = Utilities.getUuid();
  const refused = withLock_(() => {
    if (!byAdmin && bump_("bookings", 600) > 40) return fail_("BUSY");
    const sheet = getSheet_();
    const rows = readRows_(sheet);
    const pending = rows.filter((r) => digits_(r.phone) === digits_(phone) && r.status === PENDING && r.date >= now_().slice(0, 10));
    if (!byAdmin && pending.length >= 3) return fail_("TOO_MANY");
    if (hasConflict_(rows, names, date, toMinutes_(time))) return fail_("SLOT_TAKEN");
    sheet.appendRow([new Date(), text_(fullName), text_(phone), text_(names.join(", ")), text_(date), text_(time), total, byAdmin ? CONFIRMED : PENDING, id, ""]);
    return null;
  });
  if (refused) return refused;

  if (!byAdmin) notify_("Nouvelle réservation", { fullName, phone, services: names.join(", "), date, time });
  return { success: true, total: total, id: id };
}

// The reservation ID is a random secret: whoever has the link can manage that reservation.
function view_(p) {
  const r = findReservation_(readRows_(getSheet_()), p.id);
  return r ? { success: true, services: r.services, date: r.date, time: r.time, status: r.status, past: isPast_(r) } : fail_("NOT_FOUND");
}

function cancel_(p) {
  return changeByClient_(p, "Réservation annulée par la cliente", (sheet, rows, r) => {
    sheet.getRange(r.row, 8).setValue(CANCELLED);
    return null;
  });
}

function move_(p) {
  const date = clean_(p.date, 10);
  const time = clean_(p.time, 5);
  return changeByClient_(p, "Réservation déplacée par la cliente, à confirmer", (sheet, rows, r) => {
    const names = r.services.split(", ");
    const problem = checkTime_(names, date, time);
    if (problem) return fail_(problem);
    if (hasConflict_(rows.filter((x) => x.row !== r.row), names, date, toMinutes_(time))) return fail_("SLOT_TAKEN");
    sheet.getRange(r.row, 5).setValue(text_(date));
    sheet.getRange(r.row, 6).setValue(text_(time));
    sheet.getRange(r.row, 8).setValue(PENDING);
    sheet.getRange(r.row, 10).setValue("");
    r.date = date;
    r.time = time;
    return null;
  });
}

function changeByClient_(p, subject, change) {
  let target = null;
  const refused = withLock_(() => {
    const sheet = getSheet_();
    const rows = readRows_(sheet);
    target = findReservation_(rows, p.id);
    if (!target) return fail_("NOT_FOUND");
    if (!isActive_(target) || isPast_(target)) return fail_("NOT_EDITABLE");
    if (bump_("changes" + target.id, 3600) > 10) return fail_("BUSY");
    return change(sheet, rows, target);
  });
  if (refused) return refused;
  notify_(subject, target);
  return { success: true };
}

function findReservation_(rows, id) {
  return id ? rows.find((r) => r.id === id) : undefined;
}

function isPast_(r) {
  return `${r.date} ${r.time}` <= now_();
}

// Returns an error code, or null when the salon is open for the whole visit.
function checkTime_(names, date, time) {
  if (!isDate_(date) || !/^\d{2}:\d{2}$/.test(time)) return "INVALID";
  const start = toMinutes_(time);
  const hours = hoursOn_(date);
  const blocks = plan_(names, start);
  if (!blocks.length) return "INVALID";
  const end = blocks[blocks.length - 1].end;
  if (!hours || closedDays_().includes(date) || start < hours[0] || end > hours[1] ||
      (start - hours[0]) % SLOT_MINUTES || `${date} ${time}` <= now_()) {
    return "CLOSED";
  }
  return null;
}

function notify_(subject, r) {
  // The change is already saved: a mail problem must not make it look failed.
  try {
    const to = property_("NOTIFY_EMAIL") || Session.getEffectiveUser().getEmail();
    MailApp.sendEmail(to, `${subject} : ${r.date} à ${r.time}`, `${r.fullName}\n${r.phone}\n${r.services}\n${r.date} à ${r.time}`);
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
  return { success: true, reservations: rows.slice(-5000) };
}

function setStatus_(p) {
  if (![PENDING, CONFIRMED, REFUSED].includes(p.status)) return fail_("INVALID");
  return withLock_(() => {
    const sheet = getSheet_();
    const rows = readRows_(sheet);
    const target = findReservation_(rows, p.id);
    if (!target) return fail_("NOT_FOUND");
    // Bringing back a refused or cancelled reservation: its slot may have been given away.
    if (!isActive_(target) && p.status !== REFUSED &&
        hasConflict_(rows, target.services.split(", "), target.date, toMinutes_(target.time))) {
      return fail_("SLOT_TAKEN");
    }
    sheet.getRange(target.row, 8).setValue(p.status);
    return { success: true };
  });
}

function remind_(p) {
  return withLock_(() => {
    const sheet = getSheet_();
    const target = findReservation_(readRows_(sheet), p.id);
    if (!target) return fail_("NOT_FOUND");
    sheet.getRange(target.row, 10).setValue("Oui");
    return { success: true };
  });
}

function setClosed_(p) {
  const date = clean_(p.date, 10);
  if (!isDate_(date)) return fail_("INVALID");
  return withLock_(() => {
    const days = closedDays_().filter((d) => d !== date);
    if (p.closed === "1") days.push(date);
    PropertiesService.getScriptProperties().setProperty("CLOSED_DAYS", JSON.stringify(days.sort()));
    const booked = readRows_(getSheet_()).filter((r) => r.date === date && isActive_(r)).length;
    return { success: true, closed: days, booked: booked };
  });
}

// Treatments, opening hours and places. Only the parts that are sent change.
function setSalon_(p) {
  const change = JSON.parse(p.salon);
  if (!change || (change.catalog && !isCatalog_(change.catalog)) || (change.hours && !isHours_(change.hours)) ||
      (change.capacity && !isCapacity_(change.capacity))) {
    return fail_("INVALID");
  }
  return withLock_(() => {
    const old = salon_();
    const next = {
      catalog: change.catalog || old.catalog,
      hours: change.hours || old.hours,
      capacity: change.capacity || old.capacity,
      removed: old.removed,
      edited: old.edited || Boolean(change.catalog)
    };
    if (change.catalog) {
      // Reservations already made for a removed or renamed treatment must keep their slot.
      const kept = Object.keys(next.catalog).reduce((all, c) => all.concat(next.catalog[c].map((x) => x[0])), []);
      const gone = Object.keys(old.catalog).reduce((all, c) => all.concat(old.catalog[c].map((x) => [x[0], c, x[2]])), []);
      const names = gone.map((x) => x[0]);
      next.removed = old.removed.filter((x) => !names.includes(x[0])).concat(gone).filter((x) => !kept.includes(x[0])).slice(-40);
    }
    // A script property holds 9 KB at most, so the removed treatments have their own.
    const main = JSON.stringify({ catalog: next.catalog, hours: next.hours, capacity: next.capacity, edited: next.edited });
    if (encodeURIComponent(main).replace(/%../g, "x").length > 8800) return fail_("TOO_LONG");
    const properties = PropertiesService.getScriptProperties();
    properties.setProperty("REMOVED", JSON.stringify(next.removed));
    properties.setProperty("SALON", main);
    savedSalon = next;

    const outside = !change.hours ? 0 : readRows_(getSheet_()).filter((r) => {
      if (!isActive_(r) || !isDate_(r.date) || isPast_(r)) return false;
      const hours = hoursOn_(r.date);
      const blocks = plan_(r.services.split(", "), toMinutes_(r.time));
      return !hours || toMinutes_(r.time) < hours[0] || (blocks.length && blocks[blocks.length - 1].end > hours[1]);
    }).length;
    return { success: true, salon: next, outside: outside };
  });
}

function salon_() {
  savedSalon = savedSalon || Object.assign(
    { catalog: CATALOG, hours: HOURS, capacity: CAPACITY, edited: false },
    JSON.parse(property_("SALON") || "{}"),
    { removed: JSON.parse(property_("REMOVED") || "[]") });
  return savedSalon;
}

function hoursOn_(date) {
  return salon_().hours[new Date(date + "T12:00:00Z").getUTCDay()];
}

const isWhole_ = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;
const hasCategories_ = (value) => Object.keys(value).sort().join() === Object.keys(CATALOG).sort().join();

// { category: [[name, price, minutes, Arabic name or ""]] }. A comma separates treatments in the sheet, so names have none.
function isCatalog_(catalog) {
  if (!hasCategories_(catalog)) return false;
  const lists = Object.keys(catalog).map((c) => catalog[c]);
  if (!lists.every(Array.isArray)) return false;
  const items = lists.reduce((all, list) => all.concat(list), []);
  const isName = (x) => typeof x === "string" && x === clean_(x, 50) && /^[\p{L}\d][^,<>"\\]*$/u.test(x);
  const names = items.map((x) => String(x[0]).toLowerCase());
  return items.length > 0 && new Set(names).size === names.length && !Object.keys(CATALOG).some((c) => names.includes(c.toLowerCase())) &&
    items.every((x) => x.length === 4 && isName(x[0]) && isWhole_(x[1], 1, 99999) && isWhole_(x[2], 5, 600) && (x[3] === "" || isName(x[3])));
}

// One entry per day, Sunday first: null, or [opening, closing] in minutes.
function isHours_(hours) {
  return Array.isArray(hours) && hours.length === 7 && hours.every((h) =>
    h === null || (Array.isArray(h) && h.length === 2 && isWhole_(h[0], 0, 1439) && isWhole_(h[1], h[0] + 60, 1439)));
}

function isCapacity_(capacity) {
  return hasCategories_(capacity) && Object.keys(capacity).every((c) => isWhole_(capacity[c], 1, 20));
}

function closedDays_() {
  const today = now_().slice(0, 10);
  return JSON.parse(property_("CLOSED_DAYS") || "[]").filter((d) => d >= today);
}

function withLock_(action) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    return action();
  } finally {
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}

function now_() {
  return Utilities.formatDate(new Date(), TIME_ZONE, "yyyy-MM-dd HH:mm");
}

// Treatments of one reservation follow each other, in the order given.
function plan_(names, start) {
  return names.map((name) => {
    const removed = salon_().removed.find((x) => x[0] === name);
    const item = findTreatment_(name) || (removed ? { category: removed[1], minutes: removed[2] } : null) ||
      (CATALOG[name] ? { category: name, minutes: 60 } : null);
    if (!item) return null;
    const block = { category: item.category, start: start, end: start + item.minutes };
    start = block.end;
    return block;
  }).filter(Boolean);
}

function busyOn_(rows, date) {
  return rows
    .filter((r) => r.date === date && isActive_(r) && /^\d{2}:\d{2}$/.test(r.time))
    .reduce((all, r) => all.concat(plan_(r.services.split(", "), toMinutes_(r.time))), []);
}

function hasConflict_(rows, names, date, start) {
  const busy = busyOn_(rows, date);
  return plan_(names, start).some((block) =>
    busy.filter((b) => b.category === block.category && b.start < block.end && block.start < b.end).length >= salon_().capacity[block.category]);
}

function findTreatment_(name) {
  const catalog = salon_().catalog;
  for (const category in catalog) {
    const found = catalog[category].find((t) => t[0] === name);
    if (found) return { category: category, price: found[1], minutes: found[2] };
  }
  return null;
}

function getSheet_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName(SHEET_NAME) || spreadsheet.insertSheet(SHEET_NAME);
  if (sheet.getRange(1, HEADERS.length).getValue() !== HEADERS[HEADERS.length - 1]) {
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
    status: String(v[7] || PENDING),
    id: String(v[8] || ""),
    reminded: Boolean(v[9])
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
  savedSalon = null;
  try {
    payload = action();
  } catch (error) {
    console.error(error);
    payload = fail_("ERROR");
  }
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}
