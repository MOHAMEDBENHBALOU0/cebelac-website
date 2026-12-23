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

const SECTIONS = { "Spa": "spa", "Coiffure": "hair", "Onglerie": "nails", "Maquillage": "makeup", "Soins du visage": "facial" };
const inCategory = (category) => TREATMENTS.filter((x) => x.category === category);

// Keeps what is already ticked when the settings arrive after the first display.
function renderServices() {
  const picked = selectedTreatments().map((x) => x.name);
  const categories = Object.keys(CATALOG).filter((category) => inCategory(category).length);
  const shown = $("categoryTabs").querySelector('[aria-pressed="true"]')?.dataset.category;
  $("categoryTabs").innerHTML = categories.map((category) =>
    `<button type="button" data-category="${category}">${t(category)}<i hidden></i></button>`).join("");
  $("servicePicker").innerHTML = categories.map((category) => `
    <div class="service-group" data-group="${category}">
      ${inCategory(category).map(({ name, price }) => `<label><input type="checkbox" name="services" value="${escapeHtml(name)}"${picked.includes(name) ? " checked" : ""}><span>${escapeHtml(t(name))}</span><b>${t(`dès ${price} MAD`)}</b></label>`).join("")}
    </div>`).join("");
  showCategory(categories.includes(shown) ? shown : categories[0]);
}

function showCategory(category) {
  $("categoryTabs").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.category === category)));
  $("servicePicker").querySelectorAll("[data-group]").forEach((g) => { g.hidden = g.dataset.group !== category; });
}

// index.html holds the starting price lists and hours; this shows what the salon saved in admin.html.
function showSalon() {
  for (const { name, arabic } of TREATMENTS) if (LANG === "ar" && arabic) AR[name] = arabic;
  for (const [category, id] of Object.entries(SECTIONS)) {
    const list = inCategory(category);
    $(id).hidden = !list.length;
    document.querySelector(`.panels [href="#${id}"]`).hidden = !list.length;
    // Until the salon has checked the durations, only those of the spa are certain.
    $(id).querySelector(".menu").innerHTML = list.map(({ name, price, minutes }) => `
      <li>
        <div><h3>${escapeHtml(t(name))}</h3><p>${t(`${isEdited || category === "Spa" ? `${minutes} min · ` : ""}dès ${price} MAD`)}</p></div>
        <button type="button" class="pick" data-pick="${escapeHtml(name)}" aria-pressed="false">${t("Choisir")}</button>
      </li>`).join("");
  }
  HOURS.forEach((hours, day) => {
    document.querySelector(`.hours-list [data-day="${day}"] strong`).textContent = hours ? hours.map(toTime).join("–") : t("Fermé");
  });
  const data = document.querySelector('script[type="application/ld+json"]');
  const names = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  data.textContent = JSON.stringify({
    ...JSON.parse(data.textContent),
    openingHoursSpecification: HOURS.flatMap((hours, day) => (hours
      ? [{ "@type": "OpeningHoursSpecification", dayOfWeek: names[day], opens: toTime(hours[0]), closes: toTime(hours[1]) }] : []))
  });
}

const LOCALE = LANG === "ar" ? "ar-MA" : "fr-FR";
const addDays = (date, count) => {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + count);
  return day.toISOString().slice(0, 10);
};
const isOpenDay = (date) => HOURS[new Date(`${date}T12:00:00`).getDay()] && !closedDays.includes(date);

function renderDays() {
  const today = salonNow().slice(0, 10);
  const part = (date, options) => new Date(`${date}T12:00:00`).toLocaleDateString(LOCALE, options);
  $("days").innerHTML = Array.from({ length: 14 }, (_, i) => addDays(today, i)).map((date) =>
    `<button type="button" data-date="${date}" aria-label="${formatDate(date, LOCALE)}"${isOpenDay(date) ? "" : " disabled"}><span>${part(date, { weekday: "short" })}</span><b>${part(date, { day: "numeric" })}</b><span>${part(date, { month: "short" })}</span></button>`).join("");
}

function renderSlots() {
  const date = $("date").value;
  const items = selectedTreatments();
  $("days").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.date === date)));
  if (!items.length || !date) {
    $("slots").innerHTML = "";
    $("slotNote").textContent = t("Choisissez d’abord vos prestations et une date.");
  } else {
    $("slotNote").textContent = t(renderSlotPicker($("slots"), date, items, availability));
  }
  renderSummary();
}

// Everything on the page that shows the current choice.
function renderSummary() {
  const items = selectedTreatments();
  const date = $("date").value;
  const total = items.length ? `${t("Total à partir de")} ${items.reduce((sum, x) => sum + x.price, 0)} ${t("MAD")}` : "";
  $("bookingTotal").textContent = total;
  $("summaryList").innerHTML = items.map((x) => `<li><span>${escapeHtml(t(x.name))}</span><span>${x.price} ${t("MAD")}</span></li>`).join("")
    || `<li>${t("Aucune prestation choisie pour le moment.")}</li>`;
  $("summaryWhen").textContent = date ? [formatDate(date, LOCALE), selectedTime()].filter(Boolean).join(" · ") : "";
  $("cartText").textContent = total;
  document.querySelectorAll("[data-pick]").forEach((button) => {
    const picked = items.some((x) => x.name === button.dataset.pick);
    button.setAttribute("aria-pressed", String(picked));
    button.textContent = t(picked ? "Choisi" : "Choisir");
  });
  $("categoryTabs").querySelectorAll("button").forEach((button) => {
    const count = items.filter((x) => x.category === button.dataset.category).length;
    const badge = button.querySelector("i");
    badge.hidden = !count;
    badge.textContent = count;
  });
  updateCartBar();
}

let bookingVisible = false;
function updateCartBar() {
  const show = !bookingVisible && selectedTreatments().length > 0 && !form.hidden;
  $("cartBar").hidden = !show;
  document.body.classList.toggle("has-cart", show);
  document.body.classList.toggle("is-booking", bookingVisible);
}

function showOpenNow() {
  const [today, time] = salonNow().split(" ");
  const minutes = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const range = isOpenDay(today) && HOURS[new Date(`${today}T12:00:00`).getDay()];
  const isOpen = Boolean(range) && minutes >= range[0] && minutes < range[1];
  $("openNow").classList.toggle("is-open", isOpen);
  if (isOpen) {
    $("openNow").textContent = `${t("Ouvert maintenant, jusqu’à")} ${toTime(range[1])}`;
    return;
  }
  const next = Array.from({ length: 60 }, (_, i) => addDays(today, i))
    .find((date, i) => isOpenDay(date) && (i > 0 || minutes < HOURS[new Date(`${date}T12:00:00`).getDay()][0]));
  if (!next) {
    $("openNow").textContent = "";
    return;
  }
  const day = new Date(`${next}T12:00:00`);
  $("openNow").textContent = `${t("Fermé, ouvre")} ${day.toLocaleDateString(LOCALE, { weekday: "long" })} ${t("à")} ${toTime(HOURS[day.getDay()][0])}`;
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
  if (!items.length) return showError("Choisissez au moins une prestation.", $("categoryTabs").firstElementChild);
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

  $("bookingSummary").textContent = `${items.map((x) => t(x.name)).join(LANG === "ar" ? "، " : ", ")} · ${formatDate(reservation.date, LOCALE)} · ${reservation.time}`;
  $("whatsappDone").href = whatsAppLink(reservation);
  $("manageLink").hidden = !result.id;
  $("manageLink").href = `rdv.html${LANG === "ar" ? "?lang=ar" : ""}#${result.id}`;
  $("formStatus").textContent = "";
  form.reset();
  renderSlots();
  form.hidden = true;
  updateCartBar();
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
$("days").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  $("date").value = button.dataset.date;
  updateDay();
});
$("slots").addEventListener("change", renderSummary);
$("categoryTabs").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (button) showCategory(button.dataset.category);
});
$("servicePicker").addEventListener("change", renderSlots);

// "Choisir" buttons of the price lists.
$("services").addEventListener("click", (event) => {
  const button = event.target.closest("[data-pick]");
  if (!button) return;
  const input = [...form.querySelectorAll('input[name="services"]')].find((x) => x.value === button.dataset.pick);
  input.checked = !input.checked;
  showCategory(input.closest("[data-group]").dataset.group);
  renderSlots();
});

renderServices();
renderDays();
renderSlots();
showOpenNow();
loadSettings().then((salon) => {
  if (salon) {
    showSalon();
    renderServices();
  }
  renderDays();
  renderSlots();
  showOpenNow();
});

new IntersectionObserver(([entry]) => {
  bookingVisible = entry.isIntersecting;
  updateCartBar();
}).observe($("reservation"));

document.querySelector(`.hours-list [data-day="${new Date(`${salonNow().slice(0, 10)}T12:00:00`).getDay()}"]`).classList.add("today");

const navbar = document.querySelector(".navbar");
const menuToggle = document.querySelector(".menu-toggle");

function setMenu(isOpen) {
  navbar.classList.toggle("menu-open", isOpen);
  menuToggle.setAttribute("aria-expanded", String(isOpen));
}

menuToggle.addEventListener("click", () => setMenu(!navbar.classList.contains("menu-open")));
$("navLinks").addEventListener("click", (event) => { if (event.target.closest("a")) setMenu(false); });
document.addEventListener("keydown", (event) => { if (event.key === "Escape") setMenu(false); });

const onScroll = () => navbar.classList.toggle("scrolled", scrollY > 40);
addEventListener("scroll", onScroll, { passive: true });
onScroll();

const observer = new IntersectionObserver((entries) => {
  entries.filter((entry) => entry.isIntersecting).forEach((entry) => {
    entry.target.classList.add("visible");
    observer.unobserve(entry.target);
  });
}, { threshold: 0.15 });
document.querySelectorAll(".reveal").forEach((element) => observer.observe(element));

if (matchMedia("(prefers-reduced-motion: reduce)").matches) document.querySelector(".hero-video").pause();

const photos = [...$("galleryGrid").querySelectorAll("img")];
let photoIndex = 0;
function showPhoto(index) {
  photoIndex = (index + photos.length) % photos.length;
  $("lightboxImage").src = photos[photoIndex].src;
  $("lightboxImage").alt = photos[photoIndex].alt;
}
photos.forEach((photo, index) => photo.parentElement.addEventListener("click", () => {
  showPhoto(index);
  $("lightbox").showModal();
}));
$("lightboxPrev").addEventListener("click", () => showPhoto(photoIndex - 1));
$("lightboxNext").addEventListener("click", () => showPhoto(photoIndex + 1));
$("lightboxClose").addEventListener("click", () => $("lightbox").close());
$("lightbox").addEventListener("click", (event) => { if (event.target === $("lightbox")) $("lightbox").close(); });
$("lightbox").addEventListener("keydown", (event) => {
  if (event.key === "ArrowLeft") showPhoto(photoIndex - 1);
  if (event.key === "ArrowRight") showPhoto(photoIndex + 1);
});
