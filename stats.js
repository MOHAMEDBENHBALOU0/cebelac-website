// Pure calculations for the admin page, tested in dev/stats.test.js.
function shiftDate(date, days) {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

// Clients are recognised by the last 9 digits of their phone number.
const clientKey = (r) => r.phone.replace(/\D/g, "").slice(-9);
const sum = (list, value) => list.reduce((total, x) => total + value(x), 0);

function periodFigures(reservations, from, to) {
  const all = reservations.filter((r) => r.date >= from && r.date <= to);
  const confirmed = all.filter((r) => r.status === "Confirmée");
  const lost = all.filter((r) => r.status === "Refusée" || r.status === "Annulée");
  const visits = new Map();
  confirmed.forEach((r) => visits.set(clientKey(r), (visits.get(clientKey(r)) || 0) + 1));
  return {
    confirmed,
    count: confirmed.length,
    revenue: sum(confirmed, (r) => r.total),
    lostRate: all.length ? lost.length / all.length : null,
    clients: visits.size,
    returning: [...visits.values()].filter((n) => n > 1).length
  };
}

// 30 days: one bar per day. 90 days: per week. 12 months: per month.
function timeBuckets(confirmed, today, days) {
  if (days === 365) {
    const [year, month] = today.split("-").map(Number);
    return Array.from({ length: 12 }, (_, i) => {
      const key = new Date(Date.UTC(year, month - 12 + i, 1)).toISOString().slice(0, 7);
      return { from: `${key}-01`, unit: "month", value: confirmed.filter((r) => r.date.startsWith(key)).length };
    });
  }
  const size = days === 30 ? 1 : 7;
  const count = Math.ceil(days / size);
  return Array.from({ length: count }, (_, i) => {
    const from = shiftDate(today, 1 - size * (count - i));
    const to = shiftDate(from, size - 1);
    return { from, to, unit: size === 1 ? "day" : "week", value: confirmed.filter((r) => r.date >= from && r.date <= to).length };
  });
}

function periodStart(today, days) {
  return days === 365 ? timeBuckets([], today, 365)[0].from : timeBuckets([], today, days)[0].from;
}

function serviceCounts(confirmed) {
  const counts = {};
  confirmed.forEach((r) => r.services.split(", ").forEach((name) => { counts[name] = (counts[name] || 0) + 1; }));
  return Object.entries(counts).map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
}

// counts[weekday][hour], weekday 0 = Sunday.
function hourCounts(confirmed) {
  const counts = Array.from({ length: 7 }, () => ({}));
  confirmed.forEach((r) => {
    const day = counts[new Date(`${r.date}T12:00:00Z`).getUTCDay()];
    const hour = Number(r.time.slice(0, 2));
    day[hour] = (day[hour] || 0) + 1;
  });
  return counts;
}

function clientList(reservations, today) {
  const clients = new Map();
  [...reservations].sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`)).forEach((r) => {
    const key = clientKey(r);
    const client = clients.get(key) || { phone: r.phone, visits: 0, spent: 0, last: "", next: "", confirmed: [] };
    client.fullName = r.fullName;
    if (r.status === "Confirmée" && r.date <= today) {
      client.visits += 1;
      client.spent += r.total;
      client.last = r.date;
      client.confirmed.push(r);
    } else if (r.date > today && (r.status === "Confirmée" || r.status === "En attente") && !client.next) {
      client.next = r.date;
    }
    clients.set(key, client);
  });
  return [...clients.values()].map(({ confirmed, ...client }) => ({ ...client, favourite: serviceCounts(confirmed)[0]?.name || "" }))
    .sort((a, b) => b.visits - a.visits || a.fullName.localeCompare(b.fullName));
}
