const $ = (id) => document.getElementById(id);
const KEY = "cebele-admin";
const ERRORS = {
  WRONG_PASSWORD: "Mot de passe incorrect.",
  LOCKED: "Trop d’essais. Réessayez dans 15 minutes.",
  NO_PASSWORD_SET: "Ajoutez la propriété ADMIN_PASSWORD dans Google Apps Script.",
  SLOT_TAKEN: "Ce créneau est déjà pris par une autre cliente.",
  CLOSED: "Le salon est fermé à cette heure.",
  INVALID: "Certaines informations ne sont pas valides.",
  NOT_FOUND: "Cette réservation n’existe plus. Actualisez la page."
};

let reservations = [];
let addAvailability = null;
let addRequest = 0;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function say(text) {
  $("message").textContent = text;
  $("loginMessage").textContent = $("panel").hidden ? text : "";
}

async function request(params) {
  say("Chargement…");
  let result;
  try {
    result = await callApi({ ...params, password: sessionStorage.getItem(KEY) || "" });
  } catch (error) {
    console.error(error);
    result = { success: false };
  }
  if (["WRONG_PASSWORD", "LOCKED"].includes(result.code)) logout();
  say(result.success ? "" : ERRORS[result.code]
    || (result.message && "La nouvelle version du script Google n’est pas encore déployée.")
    || "Le serveur ne répond pas. Réessayez.");
  return result;
}

async function load() {
  const [result] = await Promise.all([request({ action: "list" }), loadSettings()]);
  if (!result.success) return;
  reservations = result.reservations;
  $("login").hidden = true;
  $("panel").hidden = false;
  render();
  renderClosed();
  renderPrices();
}

function logout() {
  sessionStorage.removeItem(KEY);
  reservations = [];
  $("list").replaceChildren();
  $("panel").hidden = true;
  $("login").hidden = false;
}

function showTab(name) {
  document.querySelectorAll("[data-tab]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.tab === name));
    $(button.dataset.tab).hidden = button.dataset.tab !== name;
  });
  say("");
}

// Reservations

function tomorrow() {
  const day = new Date(`${salonNow().slice(0, 10)}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}

function whatsAppLink(r, text) {
  let phone = r.phone.replace(/\D/g, "").replace(/^00/, "");
  if (/^0?[5-7]\d{8}$/.test(phone)) phone = `212${phone.slice(-9)}`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

function statusMessage(r) {
  if (r.status === "Refusée") return `Bonjour ${r.fullName}, nous ne sommes malheureusement pas disponibles le ${formatDate(r.date)} à ${r.time}. Souhaitez-vous un autre créneau ? Maison Cebele`;
  return `Bonjour ${r.fullName}, votre rendez-vous du ${formatDate(r.date)} à ${r.time} (${r.services}) est confirmé. Pour le changer ou l’annuler : ${manageLink(r)}\nÀ bientôt, Maison Cebele`;
}

function reminderMessage(r) {
  return `Bonjour ${r.fullName}, nous vous rappelons votre rendez-vous de demain, ${formatDate(r.date)} à ${r.time} (${r.services}). Un empêchement ? ${manageLink(r)}\nMaison Cebele`;
}

function manageLink(r) {
  return new URL(`rdv.html#${r.id}`, location.href).href;
}

function card(r) {
  const setStatus = async (status) => {
    $("list").querySelectorAll("button").forEach((b) => { b.disabled = true; });
    const result = await request({ action: "setStatus", id: r.id, status });
    if (result.success) r.status = status;
    render();
  };
  const link = (textContent, text, onclick) => el("a", { className: "action", href: whatsAppLink(r, text), target: "_blank", rel: "noreferrer", textContent, onclick });
  const actions = el("div", { className: "actions" });
  if (r.status !== "Confirmée") actions.append(el("button", { type: "button", className: "confirm", textContent: "Confirmer", onclick: () => setStatus("Confirmée") }));
  if (["En attente", "Confirmée"].includes(r.status)) actions.append(el("button", { type: "button", textContent: "Refuser", onclick: () => setStatus("Refusée") }));
  if (["Confirmée", "Refusée"].includes(r.status)) actions.append(link("Prévenir sur WhatsApp", statusMessage(r)));
  if (r.status === "Confirmée" && r.date === tomorrow()) {
    actions.append(link(r.reminded ? "Rappeler de nouveau" : "Envoyer le rappel", reminderMessage(r), async () => {
      const result = await request({ action: "remind", id: r.id });
      if (result.success) r.reminded = true;
      render();
    }));
  }

  const status = el("span", { className: "status", textContent: r.status + (r.reminded ? " · rappel ouvert" : "") });
  status.dataset.status = r.status;
  return el("article", { className: "card" },
    el("div", { className: "head" }, el("strong", { textContent: `${r.time} · ${r.fullName}` }), status),
    el("p", {}, `${r.services}${r.total ? ` · dès ${r.total} MAD` : ""}`, el("br"), r.phone),
    actions);
}

function render() {
  const today = salonNow().slice(0, 10);
  const filters = {
    upcoming: (r) => r.date >= today,
    pending: (r) => r.date >= today && r.status === "En attente",
    tomorrow: (r) => r.date === tomorrow() && r.status === "Confirmée",
    all: () => true
  };
  const shown = reservations.filter(filters[$("filter").value])
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  if ($("filter").value === "all") shown.reverse();

  $("list").replaceChildren();
  let day = "";
  for (const r of shown) {
    if (r.date !== day) $("list").append(el("h2", { textContent: formatDate(r.date) }));
    day = r.date;
    $("list").append(card(r));
  }
  if (!shown.length) $("list").append(el("p", { textContent: "Aucune réservation." }));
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

$("addServices").append(...TREATMENTS.map((x) =>
  el("label", { className: "check" }, el("input", { type: "checkbox", value: x.name }), `${x.name} (${x.category})`)));
$("addServices").addEventListener("change", renderAddSlots);
$("addDate").min = salonNow().slice(0, 10);
$("addDate").addEventListener("change", loadAddDay);
renderAddSlots();

$("addForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const time = $("addSlots").querySelector(":checked")?.value;
  if (!addItems().length || !time) return say("Choisissez une prestation et une heure.");
  const button = event.submitter;
  if (button) button.disabled = true;
  const result = await request({
    action: "add",
    fullName: $("addName").value,
    phoneNumber: $("addPhone").value,
    services: addItems().map((x) => x.name).join(", "),
    date: $("addDate").value,
    time
  });
  if (button) button.disabled = false;
  if (!result.success) {
    if (result.code === "SLOT_TAKEN") loadAddDay();
    return;
  }
  $("addForm").reset();
  loadAddDay();
  await load();
  showTab("bookings");
  say("Réservation ajoutée et confirmée.");
});

// Closed days

function renderClosed() {
  $("closedList").replaceChildren(...closedDays.map((date) =>
    el("div", { className: "card head" }, formatDate(date),
      el("button", { type: "button", textContent: "Rouvrir", onclick: () => setClosed(date, false) }))));
  if (!closedDays.length) $("closedList").append(el("p", { textContent: "Aucune fermeture prévue." }));
}

async function setClosed(date, closed) {
  const result = await request({ action: "setClosed", date, closed: closed ? "1" : "0" });
  if (!result.success) return;
  closedDays = result.closed;
  renderClosed();
  renderAddSlots();
  if (closed && result.booked) say(`Jour fermé. Attention : ${result.booked} réservation(s) ce jour-là, prévenez les clientes.`);
}

$("closedDate").min = salonNow().slice(0, 10);
$("closedForm").addEventListener("submit", (event) => {
  event.preventDefault();
  setClosed($("closedDate").value, true);
  event.target.reset();
});

// Prices

function renderPrices() {
  $("priceList").replaceChildren(...TREATMENTS.map((x) =>
    el("label", { className: "price" }, `${x.name} (${x.category})`,
      el("input", { type: "number", name: x.name, value: x.price, min: 1, max: 99999, step: 1, required: true }))));
}

$("priceForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const prices = Object.fromEntries([...$("priceList").querySelectorAll("input")].map((input) => [input.name, Number(input.value)]));
  const result = await request({ action: "setPrices", prices: JSON.stringify(prices) });
  if (!result.success) return;
  TREATMENTS.forEach((x) => { x.price = prices[x.name]; });
  say("Prix enregistrés. Le site les affiche déjà.");
});

$("login").addEventListener("submit", (event) => {
  event.preventDefault();
  sessionStorage.setItem(KEY, $("password").value);
  $("password").value = "";
  load();
});
document.querySelectorAll("[data-tab]").forEach((button) => button.addEventListener("click", () => showTab(button.dataset.tab)));
$("filter").addEventListener("change", render);
$("refresh").addEventListener("click", load);
$("logout").addEventListener("click", () => { logout(); say(""); });

if (sessionStorage.getItem(KEY)) load();
