// Shared by the booking form (script.js) and the admin page (admin.js).
// CATALOG and HOURS are only starting values: the salon changes them in admin.html (Réglages).
// They are repeated in google-apps-script-backend.gs.
const IS_LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);

// index.html?demo and admin.html?demo show invented reservations (demo.js) and never reach the real sheet.
const IS_DEMO = new URLSearchParams(location.search).has("demo");

function withDemo(url) {
  if (!IS_DEMO) return url;
  const link = new URL(url, location.href);
  link.searchParams.set("demo", "1");
  return link.href;
}

// Invented phone numbers may belong to someone: in a test, WhatsApp opens without a recipient.
const whatsAppUrl = (phone, text) => `https://wa.me/${IS_DEMO || IS_LOCAL ? "" : phone}?text=${encodeURIComponent(text)}`;

const demoReady = IS_DEMO && new Promise((resolve, reject) => {
  document.head.append(Object.assign(document.createElement("script"), { src: "demo.js", onload: resolve, onerror: reject }));
});

// Locally, requests go to dev/server.js so tests never reach the real sheet.
const API_URL = IS_LOCAL
  ? "/api"
  : "https://script.google.com/macros/s/AKfycbzp523jpRf9HhtaoJGLqM-76cND-vR36EabpG6gp-cNsJQs5pMc70GfOKf0b5NAEqD7/exec";

const WHATSAPP_NUMBER = "212689316756";
const SLOT_MINUTES = 60;

// Index = day of the week (0 = Sunday), values in minutes since midnight, null = closed.
const HOURS = [[480, 1260], [480, 1230], null, [480, 1230], [480, 1230], [480, 1260], [480, 1260]];

// [name, price in MAD, minutes]. Only the spa durations are published; the others are 60 min estimates.
const CATALOG = {
  "Spa": [["Massage signature", 480, 60], ["Rituel duo", 790, 90], ["Gommage velours", 320, 45]],
  "Coiffure": [["Brushing luxe", 180, 60], ["Coupe signature", 250, 60], ["Color gloss", 420, 60]],
  "Onglerie": [["Manucure clean", 140, 60], ["Gel sculpté", 260, 60], ["Nail art chic", 90, 60]],
  "Maquillage": [["Soft glam", 300, 60], ["Maquillage soirée", 380, 60], ["Bridal look", 650, 60]],
  "Soins du visage": [["Hydra glow", 350, 60], ["Éclat profond", 420, 60], ["Rituel peau neuve", 520, 60]]
};

async function callApi(params, method = "POST") {
  if (IS_DEMO) {
    await demoReady;
    return window.demoApi(params, method);
  }
  const body = new URLSearchParams(params);
  const options = { method, signal: AbortSignal.timeout(20000) };
  if (method === "POST") options.body = body;
  const response = await fetch(method === "GET" ? `${API_URL}?${body}` : API_URL, options);
  return response.json();
}
