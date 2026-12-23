// Free-slot logic shared by the booking form, the client page (rdv.js) and the admin page.
const TREATMENTS = Object.entries(CATALOG).flatMap(([category, list]) =>
  list.map(([name, price, minutes]) => ({ category, name, price, minutes })));

let closedDays = [];
let removedTreatments = [];
let isEdited = false;

const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

const toTime = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const salonNow = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Africa/Casablanca", dateStyle: "short", timeStyle: "short" }).format(new Date());
const formatDate = (date, locale = "fr-FR") => new Date(`${date}T12:00:00`).toLocaleDateString(locale, { weekday: "long", year: "numeric", month: "long", day: "numeric" });

function findTreatments(services) {
  return services.split(", ").map((name) =>
    TREATMENTS.find((x) => x.name === name) || removedTreatments.find((x) => x.name === name) || { category: name, name, price: 0, minutes: 60 });
}

function applySalon(salon) {
  TREATMENTS.splice(0, TREATMENTS.length, ...Object.keys(CATALOG).flatMap((category) =>
    salon.catalog[category].map(([name, price, minutes, arabic = ""]) => ({ category, name, price, minutes, arabic }))));
  HOURS.splice(0, 7, ...salon.hours);
  removedTreatments = salon.removed.map(([name, category, minutes]) => ({ category, name, price: 0, minutes }));
  isEdited = salon.edited;
}

// What the salon changed in admin.html. Returns the settings, or null: then the values of config.js apply.
async function loadSettings() {
  try {
    const result = await callApi({ action: "settings" }, "GET");
    if (!result.salon) return null;
    closedDays = result.closed;
    applySalon(result.salon);
    return result.salon;
  } catch (error) {
    console.warn("Settings not loaded", error);
    return null;
  }
}

// Returns null when busy slots cannot be loaded: the backend still refuses a taken one.
async function loadAvailability(date, id = "") {
  try {
    const result = await callApi({ action: "availability", date, id }, "GET");
    return result.busy ? result : null;
  } catch (error) {
    console.warn("Availability not loaded", error);
    return null;
  }
}

// Mirrors hasConflict_ in the backend, which has the final word.
function isTaken(start, items, availability) {
  if (!availability) return false;
  return items.some((item) => {
    const end = start + item.minutes;
    const overlaps = availability.busy.filter((b) => b.category === item.category && b.start < end && start < b.end).length;
    start = end;
    return overlaps >= (availability.capacity[item.category] ?? 1);
  });
}

// Returns null on closed days, otherwise [{ time, taken }].
function getSlots(date, items, availability) {
  const hours = HOURS[new Date(`${date}T12:00:00`).getDay()];
  if (!hours || closedDays.includes(date)) return null;
  const duration = items.reduce((sum, x) => sum + x.minutes, 0);
  const now = salonNow();
  const slots = [];
  for (let start = hours[0]; start + duration <= hours[1]; start += SLOT_MINUTES) {
    const time = toTime(start);
    if (`${date} ${time}` > now) slots.push({ time, taken: isTaken(start, items, availability) });
  }
  return slots;
}

// Fills `box` with radio buttons, keeps the chosen time if still free, and returns a message in French.
function renderSlotPicker(box, date, items, availability) {
  const previous = box.querySelector(":checked")?.value;
  const slots = getSlots(date, items, availability);
  box.innerHTML = (slots || []).map(({ time, taken }) =>
    `<label><input type="radio" name="time" value="${time}"${taken ? " disabled" : ""}${!taken && time === previous ? " checked" : ""}>${time}</label>`).join("");
  if (!slots) return "Le salon est fermé ce jour-là. Choisissez un autre jour.";
  return slots.some((slot) => !slot.taken) ? "" : "Aucun créneau libre ce jour-là. Choisissez une autre date.";
}
