import express from "express";
import cors from "cors";
import db from "./db.js";

const app = express();
app.use(cors());
app.use(express.json());

function nowIso() {
  return new Date().toISOString();
}

async function sendTelegram(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return;

  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
  }).catch(() => {});
}

function requireAdmin(req, res, next) {
  const pass = req.headers["x-admin-password"];
  if (!process.env.ADMIN_PASSWORD)
    return res.status(500).json({ error: "ADMIN_PASSWORD not set" });
  if (pass !== process.env.ADMIN_PASSWORD)
    return res.status(401).json({ error: "Unauthorized" });
  next();
}

/** Create booking */
app.post("/api/bookings", async (req, res) => {
  const {
    serviceIds,
    serviceLabel,
    date,
    time,
    name,
    phone,
    email,
    notes,
    source,
    telegramUserId,
  } = req.body || {};

  if (!serviceIds || !serviceLabel || !date || !time || !name || !phone) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  const stmt = db.prepare(`
    INSERT INTO bookings (
      created_at, service_ids, service_label, date, time, name, phone, email, notes, source, telegram_user_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const info = stmt.run(
    nowIso(),
    JSON.stringify(serviceIds),
    String(serviceLabel),
    String(date),
    String(time),
    String(name),
    String(phone),
    email ? String(email) : null,
    notes ? String(notes) : null,
    source ? String(source) : "unknown",
    telegramUserId ? String(telegramUserId) : null,
  );

  // Notify salon (optional)
  const msg = `New booking request:
- Service: ${serviceLabel}
- When: ${date} at ${time}
- Name: ${name}
- Phone: ${phone}
- Email: ${email || "-"}
- Notes: ${notes || "-"}
- Booking ID: ${info.lastInsertRowid}`;

  await sendTelegram(msg);

  res.json({ ok: true, id: info.lastInsertRowid });
});

/** Promotions (public) */
app.get("/api/promotions", (req, res) => {
  const rows = db
    .prepare(
      `SELECT id, created_at, title, body FROM promotions WHERE active=1 ORDER BY id DESC`,
    )
    .all();
  res.json(rows);
});

/** Promotions (admin) */
app.get("/api/admin/promotions", requireAdmin, (req, res) => {
  const rows = db.prepare(`SELECT * FROM promotions ORDER BY id DESC`).all();
  res.json(rows);
});

app.post("/api/admin/promotions", requireAdmin, (req, res) => {
  const { title, body, active } = req.body || {};
  if (!title || !body)
    return res.status(400).json({ error: "Missing title/body" });
  const info = db
    .prepare(
      `
    INSERT INTO promotions (created_at, title, body, active) VALUES (?, ?, ?, ?)
  `,
    )
    .run(nowIso(), String(title), String(body), active ? 1 : 0);
  res.json({ ok: true, id: info.lastInsertRowid });
});

app.put("/api/admin/promotions/:id", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const { title, body, active } = req.body || {};
  db.prepare(
    `
    UPDATE promotions SET title=?, body=?, active=? WHERE id=?
  `,
  ).run(String(title), String(body), active ? 1 : 0, id);
  res.json({ ok: true });
});

app.delete("/api/admin/promotions/:id", requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  db.prepare(`DELETE FROM promotions WHERE id=?`).run(id);
  res.json({ ok: true });
});

app.get("/api/health", (req, res) => res.json({ ok: true }));

app.listen(process.env.PORT || 8080, () => {
  console.log("Server running on port", process.env.PORT || 8080);
});
