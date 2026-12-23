const $ = (id) => document.getElementById(id);
const form = $("bookingForm");
const submitButton = form.querySelector(".submit-button");

const ERRORS = {
  SLOT_TAKEN: "Ce créneau vient d’être réservé. Choisissez une autre heure.",
  CLOSED: "Le salon est fermé à cette heure. Choisissez un autre créneau.",
  TOO_MANY: "Vous avez déjà plusieurs demandes en attente. Contactez-nous sur WhatsApp.",
  INVALID: "Certaines informations ne sont pas valides. Vérifiez le formulaire.",
  OTHER: "Votre demande n’a pas pu être enregistrée. Envoyez-la sur WhatsApp."
};

const treatments = Object.entries(CATALOG).flatMap(([category, list]) =>
  list.map(([name, price, minutes]) => ({ category, name, price, minutes })));

// Busy blocks for the selected date: null when they could not be loaded.
let availability = null;
let availabilityRequest = 0;

const toTime = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const salonNow = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Casablanca", dateStyle: "short", timeStyle: "short" }).format(new Date());
const selectedTreatments = () => [...form.querySelectorAll('input[name="services"]:checked')].map((input) => treatments.find((x) => x.name === input.value));
const selectedTime = () => form.querySelector('input[name="time"]:checked')?.value || "";

function formatDate(date, locale = "fr-FR") {
  return new Date(`${date}T12:00:00`).toLocaleDateString(locale, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
}

function renderServices() {
  $("servicePicker").innerHTML = Object.entries(CATALOG).map(([category, list], index) => `
    <details class="service-group"${index ? "" : " open"}>
      <summary>${t(category)}</summary>
      ${list.map(([name, price]) => `<label><input type="checkbox" name="services" value="${name}"><span>${t(name)}</span>${t(`dès ${price} MAD`)}</label>`).join("")}
    </details>`).join("");
}

// Mirrors hasConflict_ in the backend, which has the final word.
function isTaken(start, items) {
  if (!availability) return false;
  return items.some((item) => {
    const end = start + item.minutes;
    const overlaps = availability.busy.filter((b) => b.category === item.category && b.start < end && start < b.end).length;
    start = end;
    return overlaps >= (availability.capacity[item.category] ?? 1);
  });
}

function renderSlots() {
  const date = $("date").value;
  const items = selectedTreatments();
  const previous = selectedTime();
  const note = (text) => { $("slotNote").textContent = t(text); };

  $("slots").innerHTML = "";
  $("bookingTotal").textContent = items.length
    ? `${t("Total à partir de")} ${items.reduce((sum, x) => sum + x.price, 0)} ${t("MAD")}`
    : "";

  if (!items.length || !date) return note("Choisissez d’abord vos prestations et une date.");
  const hours = HOURS[new Date(`${date}T12:00:00`).getDay()];
  if (!hours) return note("Le salon est fermé le mardi. Choisissez un autre jour.");

  const duration = items.reduce((sum, x) => sum + x.minutes, 0);
  const now = salonNow();
  let free = 0;
  for (let start = hours[0]; start + duration <= hours[1]; start += SLOT_MINUTES) {
    const time = toTime(start);
    if (`${date} ${time}` <= now) continue;
    const taken = isTaken(start, items);
    if (!taken) free += 1;
    $("slots").insertAdjacentHTML("beforeend",
      `<label><input type="radio" name="time" value="${time}"${taken ? " disabled" : ""}${!taken && time === previous ? " checked" : ""}>${time}</label>`);
  }
  note(free ? "" : "Aucun créneau libre ce jour-là. Choisissez une autre date.");
}

async function loadAvailability() {
  const date = $("date").value;
  const request = ++availabilityRequest;
  availability = null;
  renderSlots();
  if (!date || !HOURS[new Date(`${date}T12:00:00`).getDay()]) return;
  try {
    const result = await callApi({ action: "availability", date }, "GET");
    if (request !== availabilityRequest) return;
    if (result.busy) availability = result;
  } catch (error) {
    // Slots stay selectable; the backend still refuses a taken one.
    console.warn("Availability not loaded", error);
  }
  if (request === availabilityRequest) renderSlots();
}

function whatsAppLink(r) {
  const message = `Bonjour Maison Cebele,
Je souhaite confirmer ma demande de réservation :
Nom : ${r.fullName}
Téléphone : ${r.phoneNumber}
Prestations : ${r.services}
Date : ${formatDate(r.date)}
Heure : ${r.time}`;
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}

function showError(message, field) {
  $("formStatus").textContent = t(message);
  field?.focus();
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  $("whatsappFallback").hidden = true;
  const items = selectedTreatments();
  const reservation = {
    fullName: $("fullName").value.trim(),
    phoneNumber: $("phoneNumber").value.trim(),
    services: items.map((x) => x.name).join(", "),
    date: $("date").value,
    time: selectedTime(),
    website: $("website").value
  };

  if (!reservation.fullName) return showError("Indiquez votre nom.", $("fullName"));
  if (!/^\+?\d{9,15}$/.test(reservation.phoneNumber.replace(/[\s().-]/g, ""))) return showError("Indiquez un numéro de téléphone valide.", $("phoneNumber"));
  if (!items.length) return showError("Choisissez au moins une prestation.", form.querySelector("summary"));
  if (!reservation.date) return showError("Choisissez une date.", $("date"));
  if (!reservation.time) return showError("Choisissez une heure.", form.querySelector('input[name="time"]:enabled'));

  submitButton.disabled = true;
  $("formStatus").textContent = t("Envoi de votre demande en cours…");
  let result;
  try {
    result = await callApi(reservation);
  } catch (error) {
    console.error(error);
    result = { success: false };
  }
  submitButton.disabled = false;

  if (!result.success) {
    showError(ERRORS[result.code] || ERRORS.OTHER);
    if (result.code === "SLOT_TAKEN") {
      loadAvailability();
    } else if (result.code !== "INVALID" && result.code !== "CLOSED") {
      $("whatsappFallback").href = whatsAppLink(reservation);
      $("whatsappFallback").hidden = false;
    }
    return;
  }

  $("bookingSummary").textContent = `${items.map((x) => t(x.name)).join(LANG === "ar" ? "، " : ", ")} · ${formatDate(reservation.date, LANG === "ar" ? "ar-MA" : "fr-FR")} · ${reservation.time}`;
  $("whatsappDone").href = whatsAppLink(reservation);
  $("formStatus").textContent = "";
  form.reset();
  renderSlots();
  form.hidden = true;
  $("bookingDone").hidden = false;
  $("bookingDone").focus();
});

$("bookAgain").addEventListener("click", () => {
  $("bookingDone").hidden = true;
  form.hidden = false;
  loadAvailability();
  $("fullName").focus();
});

$("date").min = salonNow().slice(0, 10);
$("date").addEventListener("change", loadAvailability);
renderServices();
$("servicePicker").addEventListener("change", renderSlots);
renderSlots();

const navbar = document.querySelector(".navbar");
const menuToggle = document.querySelector(".menu-toggle");
const navLinks = document.querySelector(".nav-links");

function setMenu(isOpen) {
  navLinks.classList.toggle("open", isOpen);
  navbar.classList.toggle("menu-open", isOpen);
  menuToggle.setAttribute("aria-expanded", String(isOpen));
}

menuToggle.addEventListener("click", () => setMenu(!navLinks.classList.contains("open")));
navLinks.addEventListener("click", (event) => { if (event.target.closest("a")) setMenu(false); });
document.addEventListener("keydown", (event) => { if (event.key === "Escape") setMenu(false); });

const observer = new IntersectionObserver((entries) => {
  entries.filter((entry) => entry.isIntersecting).forEach((entry) => {
    entry.target.classList.add("visible");
    observer.unobserve(entry.target);
  });
}, { threshold: 0.05 });
document.querySelectorAll(".reveal").forEach((element) => observer.observe(element));

if (matchMedia("(prefers-reduced-motion: reduce)").matches) document.querySelector(".hero-video").pause();

document.querySelectorAll(".button, .nav-cta, .slider button, .floating-whatsapp").forEach((control) => {
  control.addEventListener("pointerdown", () => {
    control.classList.remove("is-pressed");
    void control.offsetWidth;
    control.classList.add("is-pressed");
  });
  control.addEventListener("animationend", () => control.classList.remove("is-pressed"));
});

document.querySelectorAll("[data-slider]").forEach((slider) => {
  const slides = [...slider.querySelectorAll(".slides img")];
  let current = 0;
  const move = (step) => {
    slides[current].classList.remove("active");
    current = (current + step + slides.length) % slides.length;
    slides[current].classList.add("active");
  };
  slider.querySelector("[data-prev]").addEventListener("click", () => move(-1));
  slider.querySelector("[data-next]").addEventListener("click", () => move(1));
});
