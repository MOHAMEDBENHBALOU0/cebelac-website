// node --test dev/stats.test.js
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const s = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(__dirname, "../stats.js"), "utf8"), s);
const plain = (x) => JSON.parse(JSON.stringify(x));
const today = "2026-12-23";
const r = (date, o = {}) => ({ date, time: "10:00", fullName: "A", phone: "0600000001", services: "Brushing luxe", total: 100, status: "Confirmée", ...o });

test("only confirmed visits count, the same client is recognised with +212", () => {
  const f = s.periodFigures([r("2026-12-01"), r("2026-12-02", { phone: "+212 600000001" }), r("2026-12-03", { status: "Annulée" }), r("2026-12-04", { status: "En attente" }), r("2025-01-01")], "2026-11-24", today);
  assert.deepEqual([f.count, f.revenue, f.lostRate, f.clients, f.returning], [2, 200, 0.25, 1, 1]);
  assert.equal(s.periodFigures([], "2026-11-24", today).lostRate, null);
});

test("bars cover the whole period and add up to the total", () => {
  for (const days of [30, 90, 365]) {
    const from = s.periodStart(today, days);
    const list = [r(from), r("2026-12-10"), r(today)];
    const buckets = plain(s.timeBuckets(list, today, days));
    assert.equal(buckets.reduce((n, b) => n + b.value, 0), 3, String(days));
    assert.equal(buckets.at(-1).value >= 1, true);
  }
  assert.equal(s.periodStart(today, 30), "2026-11-24");
  assert.equal(s.periodStart(today, 365), "2026-01-01");
});

test("services, hours and clients", () => {
  const list = [r("2026-12-21", { services: "Brushing luxe, Gel sculpté" }), r("2026-12-20"), r("2026-12-25", { status: "En attente" })];
  assert.deepEqual(plain(s.serviceCounts(list.slice(0, 2))), [{ name: "Brushing luxe", value: 2 }, { name: "Gel sculpté", value: 1 }]);
  assert.equal(s.hourCounts(list)[1][10], 1);
  const [client] = plain(s.clientList(list, today));
  assert.deepEqual([client.visits, client.last, client.next, client.favourite], [2, "2026-12-21", "2026-12-25", "Brushing luxe"]);
});
