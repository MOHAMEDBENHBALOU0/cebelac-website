// Opened from a personal link: rdv.html#<reservation ID>. The part after # is never sent to the web server.
const $ = (id) => document.getElementById(id);
const id = location.hash.slice(1);
const ERRORS = {
  NOT_FOUND: "Ce rendez-vous est introuvable. Vérifiez le lien ou contactez-nous.",
  NOT_EDITABLE: "Ce rendez-vous ne peut plus être modifié.",
  SLOT_TAKEN: "Ce créneau vient d’être réservé. Choisissez une autre heure.",
  CLOSED: "Le salon est fermé à cette heure. Choisissez un autre créneau.",
  OTHER: "Une erreur est survenue. Réessayez ou contactez-nous sur WhatsApp."
};

let reservation = null;
let slotRequest = 0;

const say = (text) => { $("message").textContent = t(text); };

async function send(params) {
  document.querySelectorAll("button").forEach((b) => { b.disabled = true; });
  say("Chargement…");
  let result;
  try {
    result = await callApi({ ...params, id });
  } catch (error) {
    console.error(error);
    result = { success: false };
  }
  document.querySelectorAll("button").forEach((b) => { b.disabled = false; });
  say(result.success ? "" : ERRORS[result.code] || ERRORS.OTHER);
  return result;
}

async function load(message = "") {
  const result = await send({ action: "view" });
  if (!result.success || !result.services) {
    if (result.success) say(ERRORS.OTHER);
    return;
  }
  reservation = result;
  const editable = !result.past && ["En attente", "Confirmée"].includes(result.status);
  $("status").textContent = t(result.status);
  $("services").textContent = result.services.split(", ").map(t).join(LANG === "ar" ? "، " : ", ");
  $("when").textContent = `${formatDate(result.date, LANG === "ar" ? "ar-MA" : "fr-FR")} · ${result.time}`;
  $("showMove").hidden = !editable;
  $("cancel").hidden = !editable;
  $("details").hidden = false;
  $("moveForm").hidden = true;
  say(message);
}

async function updateSlots() {
  const date = $("date").value;
  const request = ++slotRequest;
  $("slots").innerHTML = "";
  if (!date) return;
  $("slotNote").textContent = t("Chargement…");
  const availability = await loadAvailability(date, id);
  if (request !== slotRequest) return;
  $("slotNote").textContent = t(renderSlotPicker($("slots"), date, findTreatments(reservation.services), availability));
}

$("showMove").addEventListener("click", () => {
  $("details").hidden = true;
  $("moveForm").hidden = false;
  $("date").min = salonNow().slice(0, 10);
  $("date").value = reservation.date;
  say("");
  updateSlots();
});

$("hideMove").addEventListener("click", () => {
  $("moveForm").hidden = true;
  $("details").hidden = false;
  say("");
});

$("date").addEventListener("change", updateSlots);

$("moveForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const time = $("slots").querySelector(":checked")?.value;
  if (!time) return say("Choisissez une heure.");
  const result = await send({ action: "move", date: $("date").value, time });
  if (result.success) await load("Votre rendez-vous est déplacé. Le salon doit encore le confirmer.");
  else if (result.code === "SLOT_TAKEN") updateSlots();
});

$("cancel").addEventListener("click", async () => {
  if (!confirm(t("Annuler ce rendez-vous ?"))) return;
  const result = await send({ action: "cancel" });
  if (result.success) await load("Votre rendez-vous est annulé.");
});

window.addEventListener("hashchange", () => location.reload());
// Loaded first: it brings the Arabic names of new treatments.
if (id) {
  say("Chargement…");
  loadSettings().then(() => {
    for (const { name, arabic } of TREATMENTS) if (arabic) AR[name] = arabic;
    load();
  });
}
else say(ERRORS.NOT_FOUND);
