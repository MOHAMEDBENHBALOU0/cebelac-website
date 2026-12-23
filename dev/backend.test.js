// node --test dev/backend.test.js
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { createBackend } = require("./server.js");
const { demoRows } = require("../demo.js");

// Monday 4 January 2027, 09:00 UTC.
const now = () => new Date("2027-01-04T09:00:00Z");
const booking = (o = {}) => ({ fullName: "Test", phoneNumber: "+212 6 00 00 00 00", services: "Brushing luxe", date: "2027-01-06", time: "10:00", ...o });

test("saves a reservation, computes the total and sends a mail", () => {
  const b = createBackend({ now });
  const saved = b.post(booking({ services: "Brushing luxe, Gel sculpté" }));
  assert.ok(saved.success && saved.id);
  assert.equal(saved.total, 440);
  assert.equal(b.rows.length, 2);
  assert.equal(b.mails.length, 1);
});

test("refuses closed days, closed hours, past times and invalid data", () => {
  const b = createBackend({ now });
  const code = (o) => b.post(booking(o)).code;
  assert.equal(code({ date: "2027-01-05" }), "CLOSED");
  assert.equal(code({ time: "03:00" }), "CLOSED");
  assert.equal(code({ time: "20:00" }), "CLOSED");
  assert.equal(code({ time: "10:07" }), "CLOSED");
  assert.equal(code({ date: "2027-01-04", time: "08:00" }), "CLOSED");
  assert.equal(code({ date: "2027-02-31" }), "INVALID");
  assert.equal(code({ services: "Autre" }), "INVALID");
  assert.equal(code({ phoneNumber: "123" }), "INVALID");
  assert.equal(b.rows.length, 0);
});

test("a taken slot blocks only its own category, for its whole duration", () => {
  const b = createBackend({ now });
  assert.ok(b.post(booking({ services: "Rituel duo" })).success);
  assert.equal(b.post(booking({ services: "Gommage velours", time: "11:00", phoneNumber: "0611111111" })).code, "SLOT_TAKEN");
  assert.ok(b.post(booking({ services: "Gommage velours", time: "12:00", phoneNumber: "0611111111" })).success);
  assert.ok(b.post(booking({ phoneNumber: "0622222222" })).success);
});

test("availability shows no personal data", () => {
  const b = createBackend({ now });
  b.post(booking());
  assert.deepEqual(b.get({ action: "availability", date: "2027-01-06" }).busy, [{ category: "Coiffure", start: 600, end: 660 }]);
});

test("admin: password, refusal frees the slot, conflict when restoring", () => {
  const b = createBackend({ now });
  b.post(booking());
  assert.equal(b.post({ action: "list", password: "no" }).code, "WRONG_PASSWORD");
  const [r] = b.post({ action: "list", password: "test" }).reservations;
  assert.ok(b.post({ action: "setStatus", password: "test", id: r.id, status: "Refusée" }).success);
  assert.ok(b.post(booking({ phoneNumber: "0611111111" })).success);
  assert.equal(b.post({ action: "setStatus", password: "test", id: r.id, status: "Confirmée" }).code, "SLOT_TAKEN");
  for (let i = 0; i < 10; i++) b.post({ action: "list", password: "no" });
  assert.equal(b.post({ action: "list", password: "test" }).code, "LOCKED");
});

test("client link: view, move and cancel only her own reservation", () => {
  const b = createBackend({ now });
  const { id } = b.post(booking());
  b.post(booking({ time: "14:00", phoneNumber: "0611111111" }));
  const seen = b.post({ action: "view", id });
  assert.equal(seen.time, "10:00");
  assert.ok(!("phone" in seen) && !("fullName" in seen));
  for (const bad of ["", undefined, "x"]) assert.equal(b.post({ action: "cancel", id: bad }).code, "NOT_FOUND");
  assert.equal(b.post({ action: "move", id, date: "2027-01-06", time: "14:00" }).code, "SLOT_TAKEN");
  assert.equal(b.post({ action: "move", id, date: "2027-01-05", time: "10:00" }).code, "CLOSED");
  assert.equal(b.get({ action: "availability", date: "2027-01-06", id }).busy.length, 1);
  b.post({ action: "setStatus", password: "test", id, status: "Confirmée" });
  assert.ok(b.post({ action: "move", id, date: "2027-01-06", time: "11:00" }).success);
  assert.equal(b.post({ action: "view", id }).status, "En attente");
  assert.ok(b.post({ action: "cancel", id }).success);
  assert.equal(b.post({ action: "cancel", id }).code, "NOT_EDITABLE");
  assert.ok(b.post(booking({ time: "11:00", phoneNumber: "0622222222" })).success);
  assert.equal(b.mails.length, 5);
});

test("a past reservation cannot be changed", () => {
  let current = now();
  const b = createBackend({ now: () => current });
  const { id } = b.post(booking());
  current = new Date("2027-01-07T09:00:00Z");
  assert.equal(b.post({ action: "cancel", id }).code, "NOT_EDITABLE");
});

test("admin: phone booking, closed days and reminders need the password", () => {
  const b = createBackend({ now });
  const admin = (o) => b.post({ password: "test", ...o });
  for (const action of ["list", "setStatus", "add", "remind", "setClosed", "setSalon"]) {
    assert.equal(b.post({ ...booking(), action }).code, "WRONG_PASSWORD", action);
  }
  const { id } = admin({ ...booking(), action: "add" });
  assert.ok(admin({ action: "remind", id }).success);
  const [r] = admin({ action: "list" }).reservations;
  assert.deepEqual([r.status, r.reminded], ["Confirmée", true]);
  assert.equal(admin({ action: "setClosed", date: "2027-01-06", closed: "1" }).booked, 1);
  assert.equal(b.post(booking({ time: "15:00" })).code, "CLOSED");
  admin({ action: "setClosed", date: "2027-01-06", closed: "0" });
});

const setSalon = (b, salon) => b.post({ password: "test", action: "setSalon", salon: JSON.stringify(salon) });
const catalogWith = (b, category, list) => {
  const { catalog } = b.get({ action: "settings" }).salon;
  const full = Object.fromEntries(Object.entries(catalog).map(([c, items]) => [c, items.map(([n, p, m, a = ""]) => [n, p, m, a])]));
  return { catalog: { ...full, [category]: list } };
};

test("salon settings: a renamed treatment keeps the slots already booked", () => {
  const b = createBackend({ now });
  const { id } = b.post(booking({ services: "Rituel duo" }));
  assert.ok(setSalon(b, catalogWith(b, "Spa", [["Duo royal", 900, 120, "ديو ملكي"]])).success);
  assert.equal(b.post(booking({ services: "Rituel duo", time: "15:00" })).code, "INVALID");
  assert.equal(b.post(booking({ services: "Duo royal", time: "11:00" })).code, "SLOT_TAKEN");
  assert.equal(b.post(booking({ services: "Duo royal", time: "12:00" })).total, 900);
  assert.ok(b.post({ action: "move", id, date: "2027-01-06", time: "08:00" }).success);
  // Added again: no longer in the removed list.
  assert.ok(setSalon(b, catalogWith(b, "Spa", [["Rituel duo", 800, 90, ""]])).success);
  assert.ok(!b.get({ action: "settings" }).salon.removed.some((x) => x[0] === "Rituel duo"));
});

test("salon settings: hours and places", () => {
  const b = createBackend({ now });
  b.post(booking({ time: "18:00" }));
  const day = [600, 1080];
  assert.equal(setSalon(b, { hours: [null, day, day, day, day, day, day] }).outside, 1);
  assert.equal(b.post(booking({ time: "09:00" })).code, "CLOSED");
  assert.ok(b.post(booking({ date: "2027-01-05" })).success);
  const { capacity } = b.get({ action: "settings" }).salon;
  assert.ok(setSalon(b, { capacity: { ...capacity, Coiffure: 2 } }).success);
  assert.ok(b.post(booking({ date: "2027-01-05", phoneNumber: "0611111111" })).success);
  assert.equal(b.post(booking({ date: "2027-01-05", phoneNumber: "0622222222" })).code, "SLOT_TAKEN");
});

test("salon settings: refuses invalid values and changes nothing", () => {
  const b = createBackend({ now });
  const before = b.get({ action: "settings" });
  const spa = (...list) => catalogWith(b, "Spa", list);
  const bad = [spa(["A, B", 100, 60, ""]), spa(["=1+1", 100, 60, ""]), spa(["<b>", 100, 60, ""]), spa(["Massage", 0, 60, ""]), spa(["Massage", 100, 2, ""]),
    spa(["Brushing LUXE", 100, 60, ""]), spa(["coiffure", 100, 60, ""]), spa(["Massage", 100, 60]), { catalog: { Spa: [] } },
    { hours: [null] }, { hours: Array(7).fill([600, 500]) }, { capacity: { Spa: 0 } }];
  for (const salon of bad) assert.equal(setSalon(b, salon).code, "INVALID", JSON.stringify(salon));
  assert.equal(setSalon(b, spa(...Array.from({ length: 200 }, (_, i) => [`Massage relaxant aux huiles ${i}`, 100, 60, ""]))).code, "TOO_LONG");
  assert.deepEqual(b.get({ action: "settings" }), before);
});

test("demonstration data is accepted by the admin", () => {
  const { reservations } = createBackend({ rows: demoRows() }).post({ action: "list", password: "test" });
  assert.ok(reservations.length > 500);
  assert.ok(reservations.every((r) => r.id && r.total > 0 && r.phone.startsWith("0600000")));
});

test("spam: hidden field and pending limit", () => {
  const b = createBackend({ now });
  assert.ok(b.post(booking({ website: "x" })).success);
  assert.equal(b.rows.length, 0);
  for (const time of ["08:00", "09:00", "10:00"]) assert.ok(b.post(booking({ time })).success);
  assert.equal(b.post(booking({ time: "11:00" })).code, "TOO_MANY");
});

test("reads rows saved by the previous version", () => {
  const rows = [["Timestamp", "Full Name", "Phone", "Services", "Date", "Time"],
    [now(), "Ancienne", 600000000, "Coiffure", new Date("2027-01-06T09:00:00Z"), "10:00"]];
  const b = createBackend({ now, rows });
  assert.equal(b.post(booking()).code, "SLOT_TAKEN");
  const [r] = b.post({ action: "list", password: "test" }).reservations;
  assert.equal(r.date, "2027-01-06");
  assert.ok(r.id);
});

test("formulas are stored as text", () => {
  const source = fs.readFileSync(path.join(__dirname, "../google-apps-script-backend.gs"), "utf8");
  assert.equal(vm.runInNewContext(`${source}; text_("=1+1")`), "'=1+1");
});

test("config.js and the backend share the same catalog and hours", () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  const pick = (f) => vm.runInNewContext(`${read(f)}; JSON.stringify([CATALOG, HOURS, SLOT_MINUTES])`, { location: { hostname: "x", search: "" }, URLSearchParams });
  assert.equal(pick("config.js"), pick("google-apps-script-backend.gs"));
});

test("prices shown on the page match the catalog, and every text has an Arabic version", () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  const html = read("index.html");
  const catalog = vm.runInNewContext(`${read("config.js")}; CATALOG`, { location: { hostname: "x", search: "" }, URLSearchParams });
  for (const [name, price] of Object.values(catalog).flat()) {
    assert.match(html, new RegExp(`<h3>${name}</h3><p[^>]*>[^<]*dès ${price} MAD</p>`));
  }
  const source = read("i18n.js");
  const ar = vm.runInNewContext(`${source.slice(0, source.indexOf("const LANG"))}; AR`);
  const rdv = read("rdv.html");
  const body = (html.slice(html.indexOf("<body>")) + rdv.slice(rdv.indexOf("<body"))).replace(/<script.*?<\/script>|<svg.*?<\/svg>/gs, "");
  const texts = [...body.matchAll(/>([^<]+)</g), ...body.matchAll(/(?:alt|aria-label|placeholder|title)="([^"]+)"/g), ...(read("script.js") + read("slots.js") + read("rdv.js")).matchAll(/"([^"\n]*(?:\.|…| \?))"/g)].map((m) => m[1].trim());
  const missing = [...new Set(texts)].filter((x) => /[a-zà-ÿ]{3}/i.test(x) && !/^(\d+ min · )?dès \d+ MAD$|^Maison Cebele$|^\./.test(x) && !(x in ar));
  assert.deepEqual(missing, []);
});
