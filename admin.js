const $ = (id) => document.getElementById(id);
const KEY = "cebele-admin";
const ERRORS = {
  WRONG_PASSWORD: "Mot de passe incorrect.",
  LOCKED: "Trop d’essais. Réessayez dans 15 minutes.",
  NO_PASSWORD_SET: "Ajoutez la propriété ADMIN_PASSWORD dans Google Apps Script.",
  SLOT_TAKEN: "Ce créneau a été donné à une autre cliente.",
  NOT_FOUND: "Cette réservation n’existe plus. Actualisez la page."
};

let reservations = [];

const formatDate = (date) => new Date(`${date}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

async function request(params) {
  $("message").textContent = "Chargement…";
  let result;
  try {
    result = await callApi({ ...params, password: sessionStorage.getItem(KEY) || "" });
  } catch (error) {
    console.error(error);
    result = { success: false };
  }
  $("message").textContent = result.success ? "" : ERRORS[result.code] || (result.message && "La nouvelle version du script Google n’est pas encore déployée.") || "Le serveur ne répond pas. Réessayez.";
  if (["WRONG_PASSWORD", "LOCKED"].includes(result.code)) logout();
  return result;
}

async function load() {
  const result = await request({ action: "list" });
  if (!result.success) return;
  reservations = result.reservations;
  $("login").hidden = true;
  $("panel").hidden = false;
  render();
}

function logout() {
  sessionStorage.removeItem(KEY);
  reservations = [];
  $("list").replaceChildren();
  $("panel").hidden = true;
  $("login").hidden = false;
}

function replyLink(r) {
  const text = r.status === "Refusée"
    ? `Bonjour ${r.fullName}, nous ne sommes malheureusement pas disponibles le ${formatDate(r.date)} à ${r.time}. Souhaitez-vous un autre créneau ? Maison Cebele`
    : `Bonjour ${r.fullName}, votre rendez-vous du ${formatDate(r.date)} à ${r.time} (${r.services}) est confirmé. À bientôt, Maison Cebele`;
  let phone = r.phone.replace(/\D/g, "").replace(/^00/, "");
  if (/^0?[5-7]\d{8}$/.test(phone)) phone = `212${phone.slice(-9)}`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

function card(r) {
  const setStatus = async (status) => {
    $("list").querySelectorAll("button").forEach((b) => { b.disabled = true; });
    const result = await request({ action: "setStatus", id: r.id, status });
    if (result.success) r.status = status;
    render();
  };
  const actions = el("div", { className: "actions" });
  if (r.status !== "Confirmée") actions.append(el("button", { type: "button", className: "confirm", textContent: "Confirmer", onclick: () => setStatus("Confirmée") }));
  if (r.status !== "Refusée") actions.append(el("button", { type: "button", textContent: "Refuser", onclick: () => setStatus("Refusée") }));
  if (r.status !== "En attente") actions.append(el("a", { className: "action", href: replyLink(r), target: "_blank", rel: "noreferrer", textContent: "Prévenir sur WhatsApp" }));

  const status = el("span", { className: "status", textContent: r.status });
  status.dataset.status = r.status;
  return el("article", { className: "card" },
    el("div", { className: "head" }, el("strong", { textContent: `${r.time} · ${r.fullName}` }), status),
    el("p", {}, `${r.services}${r.total ? ` · dès ${r.total} MAD` : ""}`, el("br"), r.phone),
    actions);
}

function render() {
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Casablanca" }).format(new Date());
  const filter = $("filter").value;
  const shown = reservations
    .filter((r) => filter === "all" || (r.date >= today && (filter === "upcoming" || r.status === "En attente")))
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  if (filter === "all") shown.reverse();

  $("list").replaceChildren();
  let day = "";
  for (const r of shown) {
    if (r.date !== day) $("list").append(el("h2", { textContent: formatDate(r.date) }));
    day = r.date;
    $("list").append(card(r));
  }
  if (!shown.length) $("list").append(el("p", { textContent: "Aucune réservation." }));
}

$("login").addEventListener("submit", (event) => {
  event.preventDefault();
  sessionStorage.setItem(KEY, $("password").value);
  $("password").value = "";
  load();
});
$("filter").addEventListener("change", render);
$("refresh").addEventListener("click", load);
$("logout").addEventListener("click", logout);

if (sessionStorage.getItem(KEY)) load();
