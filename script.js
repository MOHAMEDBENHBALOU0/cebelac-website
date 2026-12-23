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

// Busy blocks for the selected date: null when they could not be loaded.
let availability = null;
let availabilityRequest = 0;

const selectedTreatments = () => [...form.querySelectorAll('input[name="services"]:checked')].map((input) => TREATMENTS.find((x) => x.name === input.value));
const selectedTime = () => form.querySelector('input[name="time"]:checked')?.value || "";

function renderServices() {
  $("servicePicker").innerHTML = Object.entries(CATALOG).map(([category, list], index) => `
    <details class="service-group"${index ? "" : " open"}>
      <summary>${t(category)}</summary>
      ${list.map(([name, price]) => `<label><input type="checkbox" name="services" value="${name}"><span>${t(name)}</span><b data-price="${name}">${t(`dès ${price} MAD`)}</b></label>`).join("")}
    </details>`).join("");
}

// Prices are edited in admin.html; index.html holds the defaults.
function showPrices() {
  for (const { name, price } of TREATMENTS) {
    form.querySelector(`[data-price="${name}"]`).textContent = t(`dès ${price} MAD`);
    const title = [...document.querySelectorAll(".mini-cards h3")].find((h3) => h3.textContent === t(name));
    const minutes = title.nextElementSibling.dataset.minutes;
    title.nextElementSibling.textContent = t(`${minutes ? `${minutes} min · ` : ""}dès ${price} MAD`);
  }
}

function renderSlots() {
  const date = $("date").value;
  const items = selectedTreatments();
  $("bookingTotal").textContent = items.length
    ? `${t("Total à partir de")} ${items.reduce((sum, x) => sum + x.price, 0)} ${t("MAD")}`
    : "";
  if (!items.length || !date) {
    $("slots").innerHTML = "";
    $("slotNote").textContent = t("Choisissez d’abord vos prestations et une date.");
    return;
  }
  $("slotNote").textContent = t(renderSlotPicker($("slots"), date, items, availability));
}

async function updateDay() {
  const date = $("date").value;
  const request = ++availabilityRequest;
  availability = null;
  renderSlots();
  if (!date) return;
  const result = await loadAvailability(date);
  if (request !== availabilityRequest) return;
  availability = result;
  renderSlots();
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
      updateDay();
    } else if (result.code !== "INVALID" && result.code !== "CLOSED") {
      $("whatsappFallback").href = whatsAppLink(reservation);
      $("whatsappFallback").hidden = false;
    }
    return;
  }

  $("bookingSummary").textContent = `${items.map((x) => t(x.name)).join(LANG === "ar" ? "، " : ", ")} · ${formatDate(reservation.date, LANG === "ar" ? "ar-MA" : "fr-FR")} · ${reservation.time}`;
  $("whatsappDone").href = whatsAppLink(reservation);
  $("manageLink").hidden = !result.id;
  $("manageLink").href = `rdv.html${LANG === "ar" ? "?lang=ar" : ""}#${result.id}`;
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
  updateDay();
  $("fullName").focus();
});

$("date").min = salonNow().slice(0, 10);
$("date").addEventListener("change", updateDay);
renderServices();
$("servicePicker").addEventListener("change", renderSlots);
renderSlots();
loadSettings().then(() => {
  showPrices();
  renderSlots();
});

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
