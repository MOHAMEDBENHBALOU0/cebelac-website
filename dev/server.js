// Local preview: `node dev/server.js`, then http://localhost:4173 (admin password: test).
// Runs the real Apps Script file against an in-memory sheet. Nothing is sent to Google.
const fs = require("fs");
const http = require("http");
const path = require("path");

const root = path.join(__dirname, "..");

const demo = require("../demo.js");

const source = fs.readFileSync(path.join(root, "google-apps-script-backend.gs"), "utf8");
const createBackend = (options) => demo.createBackend(source, { ...options, properties: { ADMIN_PASSWORD: "test", NOTIFY_EMAIL: "salon@example.com" } });

module.exports = { createBackend };

if (require.main === module) {
  const backend = createBackend({ rows: demo.demoRows() });
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".mp4": "video/mp4", ".xml": "application/xml", ".txt": "text/plain" };
  http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/api") {
      let body = "";
      req.on("data", (c) => { body += c; }).on("end", () => {
        const params = Object.fromEntries(req.method === "POST" ? new URLSearchParams(body) : url.searchParams);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(req.method === "POST" ? backend.post(params) : backend.get(params)));
      });
      return;
    }
    const file = path.join(root, decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname));
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return res.writeHead(404).end("Not found");
    res.writeHead(200, { "Content-Type": `${types[path.extname(file)] || "application/octet-stream"}; charset=utf-8`, "Cache-Control": "no-store" });
    fs.createReadStream(file).pipe(res);
  }).listen(4173, "127.0.0.1", () => console.log("http://localhost:4173"));
}
