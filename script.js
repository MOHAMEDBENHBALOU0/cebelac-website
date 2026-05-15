const STORAGE_KEY = "maison-cebele-reservations";
const SALON_WHATSAPP_NUMBER = "212689316756";
const GOOGLE_SHEETS_WEB_APP_URL = "https://script.google.com/macros/s/AKfycbzI_qtCbC7DnSF2YdMgq-uZ0qw8y_eN2Vjdveu4R5TPY4yL7HXI-GihpSySu8e6Fwkg/exec";

const bookingForm = document.getElementById("bookingForm");
const formStatus = document.getElementById("formStatus");
const menuToggle = document.querySelector(".menu-toggle");
const navLinks = document.querySelector(".nav-links");

const fields = {
  fullName: document.getElementById("fullName"),
  phoneNumber: document.getElementById("phoneNumber"),
  date: document.getElementById("date"),
  time: document.getElementById("time")
};

fields.date.min = new Date().toISOString().split("T")[0];

function getReservations() {
  return JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
}

function saveReservations(reservations) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(reservations));
}

function getSelectedServices() {
  return [...document.querySelectorAll('input[name="services"]:checked')].map((input) => input.value);
}

function formatDate(dateString) {
  return new Date(`${dateString}T00:00:00`).toLocaleDateString("fr-FR", {
    year: "numeric",
    month: "long",
    day: "numeric"
  });
}

function buildWhatsAppLink(reservation) {
  const message = `Bonjour Maison Cebele,
Je souhaite confirmer ma demande de réservation :
Nom : ${reservation.fullName}
Téléphone : ${reservation.phoneNumber}
Prestations : ${reservation.services.join(", ")}
Date : ${formatDate(reservation.date)}
Heure : ${reservation.time}`;

  return `https://wa.me/${SALON_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}

async function sendToGoogleSheets(reservation) {
  if (GOOGLE_SHEETS_WEB_APP_URL.includes("PASTE_YOUR")) {
    return { ok: false, skipped: true };
  }

  try {
    const payload = new URLSearchParams({
      fullName: reservation.fullName,
      phoneNumber: reservation.phoneNumber,
      services: reservation.services.join(", "),
      date: reservation.date,
      time: reservation.time,
      createdAt: reservation.createdAt
    });

    await fetch(GOOGLE_SHEETS_WEB_APP_URL, {
      method: "POST",
      mode: "no-cors",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: payload
    });
    return { ok: true, opaque: true };
  } catch (error) {
    return { ok: false, error };
  }
}

bookingForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const reservation = {
    fullName: fields.fullName.value.trim(),
    phoneNumber: fields.phoneNumber.value.trim(),
    services: getSelectedServices(),
    date: fields.date.value,
    time: fields.time.value,
    createdAt: new Date().toISOString()
  };

  if (!reservation.fullName || !reservation.phoneNumber || !reservation.services.length || !reservation.date || !reservation.time) {
    formStatus.textContent = "Veuillez renseigner tous les champs et sélectionner au moins une prestation.";
    return;
  }

  const reservations = getReservations();
  reservations.push(reservation);
  saveReservations(reservations);

  formStatus.textContent = "Envoi de votre demande en cours…";
  const sheetsResult = await sendToGoogleSheets(reservation);
  bookingForm.reset();
  window.open(buildWhatsAppLink(reservation), "_blank", "noopener,noreferrer");

  formStatus.textContent = sheetsResult.ok
    ? "Votre demande a été enregistrée avec succès."
    : "Votre demande est prête sur WhatsApp. Une sauvegarde temporaire a été conservée.";
});

menuToggle.addEventListener("click", () => {
  const isOpen = navLinks.classList.toggle("open");
  menuToggle.setAttribute("aria-expanded", String(isOpen));
  document.querySelector(".navbar").classList.toggle("menu-open", isOpen);
});

document.querySelectorAll(".nav-links a").forEach((link) => {
  link.addEventListener("click", () => {
    navLinks.classList.remove("open");
    menuToggle.setAttribute("aria-expanded", "false");
    document.querySelector(".navbar").classList.remove("menu-open");
  });
});

const observer = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("visible");
      } else {
        entry.target.classList.remove("visible");
      }
    });
  },
  { threshold: 0.16 }
);

document.querySelectorAll(".reveal").forEach((element) => observer.observe(element));

document.querySelectorAll(".button, .nav-cta, .slider button, .floating-whatsapp").forEach((control) => {
  control.addEventListener("pointerdown", () => {
    control.classList.remove("is-pressed");
    void control.offsetWidth;
    control.classList.add("is-pressed");
  });

  control.addEventListener("animationend", () => {
    control.classList.remove("is-pressed");
  });
});

document.querySelectorAll("[data-slider]").forEach((slider) => {
  const slides = [...slider.querySelectorAll(".slides img")];
  const prevButton = slider.querySelector("[data-prev]");
  const nextButton = slider.querySelector("[data-next]");
  let currentIndex = 0;

  function showSlide(index) {
    slides.forEach((slide, slideIndex) => {
      slide.classList.toggle("active", slideIndex === index);
    });
  }

  prevButton.addEventListener("click", () => {
    currentIndex = (currentIndex - 1 + slides.length) % slides.length;
    showSlide(currentIndex);
  });

  nextButton.addEventListener("click", () => {
    currentIndex = (currentIndex + 1) % slides.length;
    showSlide(currentIndex);
  });
});
