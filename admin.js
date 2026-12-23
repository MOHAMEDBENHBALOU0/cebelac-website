const $ = (id) => document.getElementById(id);
const KEY = "cebele-admin";
const TITLES = { home: "Aujourd’hui", agenda: "Agenda", bookings: "Réservations", clients: "Clientes", stats: "Statistiques", settings: "Réglages" };
const ERRORS = {
  WRONG_PASSWORD: "Mot de passe incorrect.",
  LOCKED: "Trop d’essais. Réessayez dans 15 minutes.",
  NO_PASSWORD_SET: "Ajoutez la propriété ADMIN_PASSWORD dans Google Apps Script.",
  SLOT_TAKEN: "Ce créneau est déjà pris par une autre cliente.",
  CLOSED: "Le salon est fermé à cette heure.",
  INVALID: "Certaines informations ne sont pas valides.",
  TOO_LONG: "La liste est trop longue. Supprimez des prestations ou raccourcissez les noms.",
  NOT_FOUND: "Cette réservation n’existe plus. Actualisez la page."
};

let reservations = [];
let currentTab = "home";
let addAvailability = null;
let addRequest = 0;
let toastTimer = 0;
let salon = null;
let catalogChanged = false;

const today = () => salonNow().slice(0, 10);
const tomorrow = () => shiftDate(today(), 1);
const money = (value) => `${value.toLocaleString("fr-FR")} MAD`;
const plural = (count, one, many = `${one}s`) => `${count.toLocaleString("fr-FR")} ${count > 1 ? many : one}`;
const shortDate = (date) => new Date(`${date}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
const DAYS = ["Dimanche", "Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi"];
const byTime = (a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`);
const isActive = (r) => r.status === "En attente" || r.status === "Confirmée";

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function say(text, isError = false) {
  clearTimeout(toastTimer);
  const inLogin = $("panel").hidden;
  $("loginMessage").textContent = inLogin ? text : "";
  $("addMessage").textContent = $("addDialog").open && isError ? text : "";
  $("message").textContent = inLogin || (isError && $("addDialog").open) ? "" : text;
  $("message").classList.toggle("error", isError);
  if (!isError) toastTimer = setTimeout(() => { $("message").textContent = ""; }, 5000);
}

async function request(params) {
  document.body.classList.add("busy");
  let result;
  try {
    result = await callApi({ ...params, password: IS_DEMO ? "demo" : sessionStorage.getItem(KEY) || "" });
  } catch (error) {
    console.error(error);
    result = { success: false };
  }
  document.body.classList.remove("busy");
  if (["WRONG_PASSWORD", "LOCKED"].includes(result.code)) logout();
  if (result.success) {
    say("");
  } else {
    say(ERRORS[result.code]
      || (result.message && "La nouvelle version du script Google n’est pas encore déployée.")
      || "Le serveur ne répond pas. Réessayez.", true);
  }
  return result;
}

async function load() {
  const [result, settings] = await Promise.all([request({ action: "list" }), loadSettings()]);
  if (!result.success) return false;
  salon = settings;
  reservations = result.reservations;
  $("loginPage").hidden = true;
  $("panel").hidden = false;
  renderClosed();
  renderAddServices();
  // Saving forms filled with the starting values would erase the salon's own settings.
  $("settingsMissing").hidden = Boolean(salon);
  $("settingsForms").hidden = !salon;
  if (salon) {
    renderHours();
    if (!catalogChanged) renderCatalog();
  }
  showTab(currentTab);
  return true;
}

function logout() {
  sessionStorage.removeItem(KEY);
  reservations = [];
  if ($("addDialog").open) $("addDialog").close();
  $("panel").hidden = true;
  $("loginPage").hidden = false;
}

const VIEWS = { home: renderHome, agenda: renderAgenda, bookings: renderBookings, clients: renderClients, stats: renderStats, settings() {} };

function showTab(name) {
  currentTab = name;
  $("tip").hidden = true;
  $("title").textContent = TITLES[name];
  document.querySelectorAll("[data-tab]").forEach((button) => {
    if (button.dataset.tab === name) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
    $(button.dataset.tab).hidden = button.dataset.tab !== name;
  });
  render();
}

function render() {
  const pending = reservations.filter(isUpcomingPending).length;
  $("pendingBadge").textContent = pending;
  $("pendingBadge").hidden = !pending;
  VIEWS[currentTab]();
}

const isUpcomingPending = (r) => r.status === "En attente" && r.date >= today();
const needsReminder = (r) => r.status === "Confirmée" && r.date === tomorrow() && !r.reminded;

function openBookings(filter, search = "") {
  $("filter").value = filter;
  $("search").value = search;
  showTab("bookings");
}

function tile(label, value, note = "", onclick = null) {
  return el(onclick ? "button" : "div", { className: "tile", ...(onclick ? { type: "button", onclick } : {}) },
    el("span", { textContent: label }), el("strong", { textContent: value }), el("small", { textContent: note }));
}

const empty = (text) => el("p", { className: "empty", textContent: text });

// Home

function renderHome() {
  const day = reservations.filter((r) => r.date === today() && isActive(r)).sort(byTime);
  const pending = reservations.filter(isUpcomingPending).sort(byTime);
  const reminders = reservations.filter(needsReminder).length;
  const confirmed = day.filter((r) => r.status === "Confirmée");
  const week = reservations.filter((r) => isActive(r) && r.date > today() && r.date <= shiftDate(today(), 7)).length;
  $("homeTiles").replaceChildren(
    tile("Rendez-vous aujourd’hui", String(day.length), `${money(sum(confirmed, (r) => r.total))} estimés`, () => { $("agendaDate").value = today(); showTab("agenda"); }),
    tile("À confirmer", String(pending.length), pending.length ? "Voir les demandes" : "Tout est à jour", () => openBookings("pending")),
    tile("Rappels pour demain", String(reminders), reminders ? "À envoyer sur WhatsApp" : "Rien à envoyer", () => openBookings("tomorrow")),
    tile("7 prochains jours", String(week), "rendez-vous prévus", () => openBookings("upcoming")));
  $("homePending").replaceChildren(...pending.slice(0, 5).map((r) => card(r, true)));
  if (!pending.length) $("homePending").append(empty("Aucune demande en attente."));
  $("homeToday").replaceChildren(...day.map((r) => card(r)));
  if (!day.length) $("homeToday").append(empty("Aucun rendez-vous aujourd’hui."));
}

// Reservations

function whatsAppLink(r, text) {
  let phone = r.phone.replace(/\D/g, "").replace(/^00/, "");
  if (/^0?[5-7]\d{8}$/.test(phone)) phone = `212${phone.slice(-9)}`;
  return whatsAppUrl(phone, text);
}

function statusMessage(r) {
  if (r.status === "Refusée") return `Bonjour ${r.fullName}, nous ne sommes malheureusement pas disponibles le ${formatDate(r.date)} à ${r.time}. Souhaitez-vous un autre créneau ? Maison Cebele`;
  return `Bonjour ${r.fullName}, votre rendez-vous du ${formatDate(r.date)} à ${r.time} (${r.services}) est confirmé. Pour le changer ou l’annuler : ${manageLink(r)}\nÀ bientôt, Maison Cebele`;
}

function reminderMessage(r) {
  return `Bonjour ${r.fullName}, nous vous rappelons votre rendez-vous de demain, ${formatDate(r.date)} à ${r.time} (${r.services}). Un empêchement ? ${manageLink(r)}\nMaison Cebele`;
}

function manageLink(r) {
  return new URL(withDemo(`rdv.html#${r.id}`), location.href).href;
}

function card(r, withDate = false) {
  const setStatus = async (status) => {
    const result = await request({ action: "setStatus", id: r.id, status });
    if (result.success) {
      r.status = status;
      say(status === "Confirmée" ? "Rendez-vous confirmé. Prévenez la cliente sur WhatsApp." : "Rendez-vous refusé. Le créneau est libre.");
    }
    render();
  };
  const link = (textContent, text, onclick) => el("a", { className: "action", href: whatsAppLink(r, text), target: "_blank", rel: "noreferrer", textContent, onclick });
  const actions = el("div", { className: "actions" });
  if (r.status !== "Confirmée") actions.append(el("button", { type: "button", className: "primary", textContent: "Confirmer", onclick: () => setStatus("Confirmée") }));
  if (r.status === "Confirmée" && r.date === tomorrow()) {
    actions.append(link(r.reminded ? "Rappeler de nouveau" : "Envoyer le rappel", reminderMessage(r), async () => {
      const result = await request({ action: "remind", id: r.id });
      if (result.success) r.reminded = true;
      render();
    }));
  }
  if (["Confirmée", "Refusée"].includes(r.status)) actions.append(link("Prévenir", statusMessage(r)));
  if (isActive(r)) actions.append(el("button", { type: "button", textContent: "Refuser", onclick: () => setStatus("Refusée") }));

  const status = el("span", { className: "status", textContent: r.status + (r.reminded ? ", rappel ouvert" : "") });
  status.dataset.status = r.status;
  return el("article", { className: "card" },
    el("div", { className: "time" }, el("strong", { textContent: r.time }), ...(withDate ? [el("span", { textContent: shortDate(r.date) })] : [])),
    el("div", { className: "who" },
      el("strong", { textContent: r.fullName }),
      el("span", { textContent: r.services }),
      el("span", { textContent: `${r.phone}${r.total ? `, dès ${money(r.total)}` : ""}` })),
    status, actions);
}

function shownBookings() {
  const filters = {
    upcoming: (r) => r.date >= today(),
    pending: isUpcomingPending,
    tomorrow: (r) => r.date === tomorrow() && r.status === "Confirmée",
    all: () => true
  };
  const query = $("search").value.trim().toLowerCase();
  const shown = reservations.filter(filters[$("filter").value])
    .filter((r) => `${r.fullName} ${r.phone} ${r.services}`.toLowerCase().includes(query))
    .sort(byTime);
  return $("filter").value === "all" ? shown.reverse() : shown;
}

function renderBookings() {
  const shown = shownBookings();
  $("list").replaceChildren();
  let day = "";
  for (const r of shown.slice(0, 200)) {
    if (r.date !== day) $("list").append(el("h2", { textContent: formatDate(r.date) }));
    day = r.date;
    $("list").append(card(r));
  }
  if (!shown.length) $("list").append(empty("Aucune réservation ne correspond."));
  if (shown.length > 200) $("list").append(empty(`Les 200 premières sur ${shown.length} sont affichées. Utilisez la recherche ou l’export.`));
}

function exportCsv() {
  // The apostrophe stops Excel from running text such as "=..." as a formula.
  const cell = (value) => `"${String(value).replace(/^(?=[=+\-@\t])/, "'").replaceAll('"', '""')}"`;
  const rows = [["Date", "Heure", "Nom", "Téléphone", "Prestations", "Total MAD", "Statut"],
    ...shownBookings().map((r) => [r.date, r.time, r.fullName, r.phone, r.services, r.total, r.status])];
  const url = URL.createObjectURL(new Blob(["\ufeff" + rows.map((row) => row.map(cell).join(";")).join("\r\n")], { type: "text/csv" }));
  el("a", { href: url, download: `reservations-${today()}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Agenda: one column per category, one block per treatment.

function renderAgenda() {
  if (!$("agendaDate").value) $("agendaDate").value = today();
  const date = $("agendaDate").value;
  const hours = HOURS[new Date(`${date}T12:00:00`).getDay()];
  $("agendaTitle").textContent = formatDate(date);
  const day = reservations.filter((r) => r.date === date && isActive(r));
  const grid = $("agendaGrid");
  grid.replaceChildren();
  if ((!hours || closedDays.includes(date)) && !day.length) {
    grid.className = "";
    grid.append(empty("Le salon est fermé ce jour-là."));
    return;
  }
  grid.className = "agenda";
  const minutesOf = (r) => Number(r.time.slice(0, 2)) * 60 + Number(r.time.slice(3));
  // Reservations made before a change of hours stay visible.
  const starts = day.map((r) => Math.floor(minutesOf(r) / 60) * 60);
  const ends = day.map((r) => minutesOf(r) + sum(findTreatments(r.services), (x) => x.minutes));
  const [opening, closing] = hours || [480, 1260];
  const open = Math.min(opening, ...starts);
  const close = Math.max(closing, ...ends);
  const height = 64;
  const y = (minutes) => ((minutes - open) / 60) * height;
  const lines = el("div", { className: "hours" }, el("b"));
  const hoursBody = el("div", { style: `height:${y(close)}px` });
  for (let m = open; m < close; m += 60) hoursBody.append(el("span", { textContent: toTime(m), style: `top:${y(m)}px` }));
  lines.append(hoursBody);
  grid.append(lines);

  for (const category of Object.keys(CATALOG)) {
    const body = el("div", { className: "lane", style: `height:${y(close)}px` });
    const blocks = [];
    for (const r of day) {
      let start = minutesOf(r);
      for (const item of findTreatments(r.services)) {
        if (item.category === category) blocks.push({ r, item, start, end: start + item.minutes });
        start += item.minutes;
      }
    }
    // Clients received at the same time are shown side by side.
    const columns = [];
    for (const block of blocks.sort((x, y2) => x.start - y2.start)) {
      const free = columns.findIndex((end) => end <= block.start);
      block.column = free < 0 ? columns.length : free;
      columns[block.column] = block.end;
    }
    for (const { r, item, start, column } of blocks) {
      const width = 100 / columns.length;
      const block = el("button", {
        type: "button",
        style: `top:${y(start) + 1}px;height:${(item.minutes / 60) * height - 3}px;left:calc(${column * width}% + 4px);width:calc(${width}% - 8px)`,
        onclick: () => openBookings("all", r.phone)
      }, el("strong", { textContent: `${toTime(start)} ${r.fullName}` }), el("span", { textContent: item.name }));
      block.dataset.status = r.status;
      block.setAttribute("aria-label", `${toTime(start)}, ${r.fullName}, ${item.name}, ${r.status}`);
      body.append(block);
    }
    if (date === today()) {
      const time = salonNow().slice(11);
      const now = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
      if (now > open && now < close) body.append(el("i", { style: `top:${y(now)}px` }));
    }
    grid.append(el("div", {}, el("b", { textContent: category }), body));
  }
}

function moveAgenda(days) {
  $("agendaDate").value = shiftDate($("agendaDate").value || today(), days);
  renderAgenda();
}

// Clients

function renderClients() {
  const query = $("clientSearch").value.trim().toLowerCase();
  const clients = clientList(reservations, today()).filter((c) => `${c.fullName} ${c.phone}`.toLowerCase().includes(query));
  const table = el("table", {}, el("thead", {}, el("tr", {}, ...["Cliente", "Visites", "Total estimé", "Dernière visite", "Prochain rendez-vous", "Prestation préférée"].map((x) => el("th", { scope: "col", textContent: x })))));
  table.append(el("tbody", {}, ...clients.slice(0, 200).map((c) => el("tr", {},
    el("td", {}, el("button", { type: "button", className: "name", textContent: c.fullName, onclick: () => openBookings("all", c.phone) }), el("small", { textContent: c.phone })),
    el("td", { className: "number", textContent: c.visits }),
    el("td", { className: "number", textContent: money(c.spent) }),
    el("td", { textContent: c.last ? shortDate(c.last) : "" }),
    el("td", { textContent: c.next ? shortDate(c.next) : "" }),
    el("td", { textContent: c.favourite })))));
  $("clientList").replaceChildren(clients.length ? el("div", { className: "table-scroll" }, table) : empty("Aucune cliente ne correspond."));
}

// Statistics

function withTip(node, text) {
  const show = () => {
    const box = node.getBoundingClientRect();
    $("tip").textContent = text;
    $("tip").hidden = false;
    const half = $("tip").offsetWidth / 2;
    $("tip").style.left = `${Math.min(Math.max(box.left + box.width / 2, half + 8), innerWidth - half - 8)}px`;
    $("tip").style.top = `${Math.max(box.top - 8, 44)}px`;
  };
  const hide = () => { $("tip").hidden = true; };
  node.tabIndex = 0;
  node.setAttribute("role", "img");
  node.setAttribute("aria-label", text);
  node.addEventListener("pointerenter", show);
  node.addEventListener("focus", show);
  node.addEventListener("pointerleave", hide);
  node.addEventListener("blur", hide);
  return node;
}

function dataTable(headers, rows) {
  return el("details", {}, el("summary", { textContent: "Voir les chiffres" }),
    el("table", {}, el("thead", {}, el("tr", {}, ...headers.map((x) => el("th", { scope: "col", textContent: x })))),
      el("tbody", {}, ...rows.map((row) => el("tr", {}, ...row.map((x) => el("td", { textContent: x })))))));
}

function change(now, before, format = (x) => x) {
  if (!before) return "Pas de comparaison possible";
  const percent = Math.round(((now - before) / before) * 100);
  return `${percent > 0 ? "+" : ""}${percent} % (${format(before)} avant)`;
}

function renderStats() {
  const days = Number($("period").value);
  const from = periodStart(today(), days);
  const length = Math.round((new Date(`${today()}T12:00:00Z`) - new Date(`${from}T12:00:00Z`)) / 864e5) + 1;
  const now = periodFigures(reservations, from, today());
  // Compare only when the data covers the whole previous period.
  const previousStart = shiftDate(from, -length);
  const covered = reservations.some((r) => r.date <= previousStart);
  const before = periodFigures(covered ? reservations : [], previousStart, shiftDate(from, -1));
  const percent = (x) => (x === null ? "0 %" : `${Math.round(x * 100)} %`);

  $("statTiles").replaceChildren(
    tile("Rendez-vous confirmés", now.count.toLocaleString("fr-FR"), change(now.count, before.count)),
    tile("Chiffre d’affaires estimé", money(now.revenue), change(now.revenue, before.revenue, money)),
    tile("Clientes", now.clients.toLocaleString("fr-FR"), `dont ${plural(now.returning, "venue")} au moins 2 fois`),
    tile("Annulées ou refusées", percent(now.lostRate), before.lostRate === null ? "Pas de comparaison possible" : `${percent(before.lostRate)} avant`));

  renderTimeChart(timeBuckets(now.confirmed, today(), days));
  renderServiceChart(serviceCounts(now.confirmed));
  renderHeatmap(hourCounts(now.confirmed));
}

function renderTimeChart(buckets) {
  const month = (date, style) => new Date(`${date}T12:00:00`).toLocaleDateString("fr-FR", { month: style, ...(style === "long" ? { year: "numeric" } : {}) });
  const short = (b) => (b.unit === "month" ? month(b.from, "short") : shortDate(b.from));
  const full = (b) => (b.unit === "month" ? month(b.from, "long") : b.unit === "week" ? `Du ${shortDate(b.from)} au ${shortDate(b.to)}` : shortDate(b.from));
  const max = Math.max(...buckets.map((b) => b.value));
  if (!max) return $("timeChart").replaceChildren(empty("Aucun rendez-vous confirmé sur cette période."));
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find((x) => max / x <= 4) || Math.ceil(max / 4);
  const top = Math.ceil(max / step) * step;
  const every = Math.ceil(buckets.length / (innerWidth < 700 ? 5 : 10));

  const plot = el("div", { className: "plot" });
  for (let v = 0; v <= top; v += step) plot.append(el("i", { style: `bottom:${(v / top) * 100}%` }, el("span", { textContent: v })));
  plot.append(el("div", { className: "bars" }, ...buckets.map((b) =>
    withTip(el("div", {}, el("b", { style: `height:${(b.value / top) * 100}%` })), `${full(b)} : ${plural(b.value, "rendez-vous", "rendez-vous")}`))));
  const labels = el("div", { className: "bar-labels" }, ...buckets.map((b, i) => el("span", { textContent: i % every ? "" : short(b) })));
  $("timeChart").replaceChildren(plot, labels, dataTable(["Période", "Rendez-vous"], buckets.map((b) => [full(b), b.value])));
}

function renderServiceChart(services) {
  if (!services.length) return $("serviceChart").replaceChildren(empty("Pas encore de données."));
  const row = ({ name, value }) => withTip(el("div", { className: "row" },
    el("span", { textContent: name }), el("div", {}, el("b", { style: `width:${(value / services[0].value) * 100}%` })), el("strong", { textContent: value })), `${name} : ${plural(value, "demande")}`);
  $("serviceChart").replaceChildren(...services.slice(0, 8).map(row));
  if (services.length > 8) $("serviceChart").append(dataTable(["Prestation", "Demandes"], services.map((x) => [x.name, x.value])));
}

function renderHeatmap(counts) {
  const max = Math.max(...counts.flatMap((day) => Object.values(day)), 0);
  if (!max) return $("heatmap").replaceChildren(empty("Pas encore de données."));
  const used = [...HOURS.filter(Boolean).flatMap(([open, close]) => [Math.floor(open / 60), Math.ceil(close / 60) - 1]), ...counts.flatMap((day) => Object.keys(day).map(Number))];
  const first = Math.min(...used);
  const hours = Array.from({ length: Math.max(...used) - first + 1 }, (_, i) => first + i);
  const names = DAYS;
  const week = [1, 2, 3, 4, 5, 6, 0].filter((day) => HOURS[day] || Object.keys(counts[day]).length);
  const grid = el("div", { className: "heat", style: `--columns:${hours.length}` }, el("span"), ...hours.map((h) => el("span", { textContent: h % 2 ? "" : `${h} h` })));
  for (const day of week) {
    grid.append(el("span", { textContent: names[day].slice(0, 3) }), ...hours.map((h) => {
      const value = counts[day][h] || 0;
      return withTip(el("div", { style: `--level:${value ? 15 + (value / max) * 85 : 0}%` }), `${names[day]} à ${h} h : ${plural(value, "rendez-vous", "rendez-vous")}`);
    }));
  }
  $("heatmap").replaceChildren(grid, el("p", { className: "scale" }, "0", el("i"), String(max)),
    dataTable(["Jour", ...hours.map((h) => `${h} h`)], week.map((day) => [names[day], ...hours.map((h) => counts[day][h] || 0)])));
}

// Phone bookings

const addItems = () => [...$("addServices").querySelectorAll(":checked")].map((input) => TREATMENTS.find((x) => x.name === input.value));

function renderAddSlots() {
  const date = $("addDate").value;
  const items = addItems();
  if (!date || !items.length) {
    $("addSlots").replaceChildren();
    $("addNote").textContent = "Choisissez d’abord les prestations et la date.";
    return;
  }
  $("addNote").textContent = renderSlotPicker($("addSlots"), date, items, addAvailability);
}

async function loadAddDay() {
  const date = $("addDate").value;
  const current = ++addRequest;
  addAvailability = null;
  renderAddSlots();
  if (!date) return;
  const result = await loadAvailability(date);
  if (current !== addRequest) return;
  addAvailability = result;
  renderAddSlots();
}

function renderAddServices() {
  const picked = addItems().map((x) => x?.name);
  $("addServices").replaceChildren(...Object.keys(CATALOG).map((category) => [category, TREATMENTS.filter((x) => x.category === category)])
    .filter(([, list]) => list.length)
    .map(([category, list]) => el("div", {}, el("strong", { textContent: category }), ...list.map((x) =>
      el("label", { className: "check" }, el("input", { type: "checkbox", value: x.name, checked: picked.includes(x.name) }), x.name)))));
}
$("addServices").addEventListener("change", renderAddSlots);
$("addDate").min = today();
$("addDate").addEventListener("change", loadAddDay);
$("openAdd").addEventListener("click", () => {
  if (currentTab === "agenda" && $("agendaDate").value >= today()) $("addDate").value = $("agendaDate").value;
  $("addMessage").textContent = "";
  $("addDialog").showModal();
  loadAddDay();
});
$("closeAdd").addEventListener("click", () => $("addDialog").close());

$("addForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const time = $("addSlots").querySelector(":checked")?.value;
  if (!addItems().length || !time) return say("Choisissez une prestation et une heure.", true);
  const button = $("addForm").querySelector("[type=submit]");
  button.disabled = true;
  const result = await request({
    action: "add",
    fullName: $("addName").value,
    phoneNumber: $("addPhone").value,
    services: addItems().map((x) => x.name).join(", "),
    date: $("addDate").value,
    time
  });
  button.disabled = false;
  if (!result.success) {
    if (result.code === "SLOT_TAKEN") loadAddDay();
    return;
  }
  $("addForm").reset();
  $("addDialog").close();
  if (await load()) say("Réservation ajoutée et confirmée.");
});

// Settings

function renderClosed() {
  $("closedList").replaceChildren(...closedDays.map((date) =>
    el("div", { className: "line" }, formatDate(date),
      el("button", { type: "button", textContent: "Rouvrir", onclick: () => setClosed(date, false) }))));
  if (!closedDays.length) $("closedList").append(empty("Aucune fermeture prévue."));
}

async function setClosed(date, closed) {
  const result = await request({ action: "setClosed", date, closed: closed ? "1" : "0" });
  if (!result.success) return;
  closedDays = result.closed;
  renderClosed();
  if (closed && result.booked) say(`Jour fermé. ${plural(result.booked, "réservation existe", "réservations existent")} ce jour-là : prévenez les clientes.`, true);
  else say(closed ? "Jour fermé." : "Jour rouvert.");
}

$("closedDate").min = today();
$("closedForm").addEventListener("submit", (event) => {
  event.preventDefault();
  setClosed($("closedDate").value, true);
  event.target.reset();
});

async function saveSalon(change) {
  const result = await request({ action: "setSalon", salon: JSON.stringify(change) });
  if (!result.success) return null;
  salon = result.salon;
  applySalon(salon);
  renderAddServices();
  return result;
}

// Hours

function renderHours() {
  $("hoursList").replaceChildren(...[1, 2, 3, 4, 5, 6, 0].map((day) => {
    const hours = salon.hours[day];
    const name = DAYS[day];
    const time = (label, value) => el("input", { type: "time", value: toTime(value), required: true, disabled: !hours, ariaLabel: `${name}, ${label}` });
    const inputs = [time("ouverture", hours?.[0] ?? 480), time("fermeture", hours?.[1] ?? 1230)];
    const open = el("input", { type: "checkbox", checked: Boolean(hours), onchange: () => inputs.forEach((x) => { x.disabled = !open.checked; }) });
    const line = el("div", { className: "line hours-line" }, el("label", { className: "check" }, open, name), el("span", {}, inputs[0], "à", inputs[1]));
    line.dataset.day = day;
    return line;
  }));
}

$("hoursForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const hours = Array(7).fill(null);
  for (const line of $("hoursList").children) {
    const [open, from, to] = line.querySelectorAll("input");
    if (!open.checked) continue;
    const range = [from, to].map((x) => Number(x.value.slice(0, 2)) * 60 + Number(x.value.slice(3)));
    if (range[1] < range[0] + 60) {
      to.focus();
      return say(`${DAYS[line.dataset.day]} : la fermeture doit être au moins une heure après l’ouverture.`, true);
    }
    hours[line.dataset.day] = range;
  }
  const result = await saveSalon({ hours });
  if (!result) return;
  if (result.outside) say(`Horaires enregistrés. ${plural(result.outside, "rendez-vous déjà pris tombe", "rendez-vous déjà pris tombent")} en dehors : prévenez les clientes.`, true);
  else say("Horaires enregistrés. Le site les affiche déjà.");
});

// Treatments

function markCatalog(changed) {
  catalogChanged = changed;
  $("catalogState").textContent = changed ? "Modifications non enregistrées" : "";
}

function treatmentRow([name, price, minutes, arabic] = ["", "", 60, ""]) {
  const field = (label, props) => el("label", {}, el("span", { textContent: label }), el("input", { required: true, ...props }));
  const text = { type: "text", maxLength: 50, pattern: "[^,<>\"\\\\]+", title: "Sans virgule, guillemets ni < >" };
  const row = el("div", { className: "treatment" },
    field("Nom", { ...text, value: name }),
    field("Nom en arabe (facultatif)", { ...text, value: arabic || "", required: false, dir: "auto" }),
    field("Prix, MAD", { type: "number", min: 1, max: 99999, step: 1, value: price }),
    field("Durée, min", { type: "number", min: 5, max: 600, step: 5, value: minutes }),
    el("button", { type: "button", textContent: "Supprimer", ariaLabel: `Supprimer ${name || "cette prestation"}`, onclick: () => { row.remove(); markCatalog(true); } }));
  return row;
}

function renderCatalog() {
  $("catalogList").replaceChildren(...Object.keys(CATALOG).map((category) => {
    const rows = el("div", {}, ...salon.catalog[category].map(treatmentRow));
    const group = el("section", { className: "treatment-group" },
      el("header", {}, el("h3", { textContent: category }),
        el("label", {}, "Clientes en même temps", el("input", { type: "number", className: "places", min: 1, max: 20, step: 1, required: true, value: salon.capacity[category] }))),
      rows,
      el("button", { type: "button", textContent: "Ajouter une prestation", onclick: () => {
        rows.append(treatmentRow());
        rows.lastElementChild.querySelector("input").focus();
        markCatalog(true);
      } }));
    group.dataset.category = category;
    return group;
  }));
  markCatalog(false);
}

$("catalogForm").addEventListener("input", () => markCatalog(true));
$("catalogForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const clean = (value) => value.replace(/\s+/g, " ").trim();
  const catalog = {};
  const capacity = {};
  const seen = new Set(Object.keys(CATALOG).map((x) => x.toLowerCase()));
  for (const group of $("catalogList").children) {
    const { category } = group.dataset;
    capacity[category] = Number(group.querySelector(".places").value);
    catalog[category] = [];
    for (const row of group.querySelectorAll(".treatment")) {
      const [name, arabic, price, minutes] = [...row.querySelectorAll("input")].map((x) => clean(x.value));
      const problem = !/^[\p{L}\d]/u.test(name) || (arabic && !/^[\p{L}\d]/u.test(arabic)) ? "Un nom doit commencer par une lettre ou un chiffre."
        : seen.has(name.toLowerCase()) ? `Le nom « ${name} » est déjà utilisé.` : "";
      if (problem) {
        row.querySelector("input").focus();
        return say(problem, true);
      }
      seen.add(name.toLowerCase());
      catalog[category].push([name, Number(price), Number(minutes), arabic]);
    }
  }
  if (!Object.values(catalog).flat().length) return say("Gardez au moins une prestation.", true);
  if (!await saveSalon({ catalog, capacity })) return;
  renderCatalog();
  say("Prestations enregistrées. Le site les affiche déjà.");
});
window.addEventListener("beforeunload", (event) => { if (catalogChanged) event.preventDefault(); });

$("login").addEventListener("submit", (event) => {
  event.preventDefault();
  sessionStorage.setItem(KEY, $("password").value);
  $("password").value = "";
  $("loginMessage").textContent = "Connexion…";
  load();
});
document.querySelectorAll("[data-tab]").forEach((button) => button.addEventListener("click", () => {
  showTab(button.dataset.tab);
  scrollTo(0, 0);
}));
$("filter").addEventListener("change", renderBookings);
$("search").addEventListener("input", renderBookings);
$("clientSearch").addEventListener("input", renderClients);
$("export").addEventListener("click", exportCsv);
$("period").addEventListener("change", renderStats);
$("agendaDate").addEventListener("change", renderAgenda);
$("dayBack").addEventListener("click", () => moveAgenda(-1));
$("dayNext").addEventListener("click", () => moveAgenda(1));
$("dayToday").addEventListener("click", () => { $("agendaDate").value = today(); renderAgenda(); });
$("refresh").addEventListener("click", async () => { if (await load()) say("Liste à jour."); });
$("logout").addEventListener("click", () => { logout(); say(""); });
$("demo").hidden = !IS_LOCAL && !IS_DEMO;
$("logout").hidden = IS_DEMO;

if (IS_DEMO || sessionStorage.getItem(KEY)) load();
