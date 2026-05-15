const SHEET_NAME = "Reservations";

function doPost(e) {
  try {
    const sheet = getReservationSheet_();
    const data = e.parameter;

    const fullName = sanitize_(data.fullName);
    const phone = sanitize_(data.phoneNumber);
    const services = sanitize_(data.services);
    const date = sanitize_(data.date);
    const time = sanitize_(data.time);

    if (!fullName || !phone || !services || !date || !time) {
      return jsonResponse_({
        success: false,
        message: "Missing required reservation fields."
      });
    }

    sheet.appendRow([
      new Date(),
      fullName,
      phone,
      services,
      date,
      time
    ]);

    return jsonResponse_({
      success: true,
      message: "Reservation saved successfully."
    });
  } catch (error) {
    return jsonResponse_({
      success: false,
      message: error.message
    });
  }
}

function doGet() {
  return jsonResponse_({
    success: true,
    message: "Maison Cebele reservation endpoint is running."
  });
}

function getReservationSheet_() {
  const spreadsheet = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(SHEET_NAME);

  if (!sheet) {
    sheet = spreadsheet.insertSheet(SHEET_NAME);
  }

  if (sheet.getLastRow() === 0) {
    sheet.appendRow([
      "Timestamp",
      "Full Name",
      "Phone",
      "Services",
      "Date",
      "Time"
    ]);
  }

  return sheet;
}

function sanitize_(value) {
  return String(value || "").trim();
}

function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
