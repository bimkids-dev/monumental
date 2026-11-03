/* ============================================================
   Bim Kids — Platform server
   Serves the public site (./public) and a secure JSON API.
   Storage: SQLite via Node's built-in node:sqlite (no native deps).
   Security: bcrypt password hashing (12 rounds), JWT sessions,
   role + ownership checks on every write, rate-limited auth,
   helmet security headers, prepared statements throughout.
   ============================================================ */
const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { DatabaseSync } = require("node:sqlite");

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
fs.mkdirSync(DATA_DIR, { recursive: true });

/* ---------- JWT secret: env var, or generated once and kept on disk ---------- */
const SECRET_FILE = path.join(DATA_DIR, "jwt-secret.key");
let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  if (fs.existsSync(SECRET_FILE)) JWT_SECRET = fs.readFileSync(SECRET_FILE, "utf8").trim();
  else {
    JWT_SECRET = crypto.randomBytes(48).toString("hex");
    fs.writeFileSync(SECRET_FILE, JWT_SECRET, { mode: 0o600 });
    console.log("Generated new JWT secret at", SECRET_FILE);
  }
}
const TOKEN_TTL = "30m"; // auto-logout after 30 minutes
const BCRYPT_ROUNDS = 12;

/* ---------- Email + one-time tokens ---------- */
const APP_URL = (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/$/, "");
const EMAIL_FROM = process.env.EMAIL_FROM || "Bim Kids <onboarding@resend.dev>";
const RESEND_KEY = process.env.RESEND_API_KEY || "";

/* replyTo: optional. Sets the Reply-To header so the recipient can just hit
   Reply and reach the person the mail is about (e.g. a parent enquiring),
   while "From" stays the Bim Kids sender. Omitted entirely when falsy or
   not a valid address, in which case replies go to the From address. */
async function sendEmail(to, subject, html, replyTo) {
  return mailer.send(to, subject, html, emailOk(replyTo) ? replyTo : "");
}

const emailShell = (title, body, cta, url) => `
<div style="font-family:Arial,Helvetica,sans-serif;background:#FAF8F3;padding:32px 16px">
  <div style="max-width:480px;margin:0 auto;background:#FFFFFF;border-radius:14px;padding:32px;border:1px solid #e8e4da">
    <div style="font-size:20px;font-weight:800;color:#2E2E2E;margin-bottom:4px">Bim<span style="color:#5E6E59">Kids</span></div>
    <h2 style="font-size:19px;color:#2E2E2E;margin:18px 0 10px">${title}</h2>
    <p style="font-size:14.5px;color:#55534E;line-height:1.6;margin:0 0 22px">${body}</p>
    <a href="${url}" style="display:inline-block;background:#7A8B75;color:#fff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:999px">${cta}</a>
    <p style="font-size:12px;color:#8a8780;line-height:1.6;margin:24px 0 0">If the button doesn't work, copy this link into your browser:<br>${url}<br><br>If you didn't request this, you can safely ignore this email.</p>
  </div>
</div>`;

/* one-time tokens: only the SHA-256 hash is stored; single-use; expiring */
const hashToken = (raw) => crypto.createHash("sha256").update(raw).digest("hex");
function createToken(userId, purpose, ttlMinutes, meta = null) {
  const raw = crypto.randomBytes(32).toString("hex");
  db.prepare("DELETE FROM tokens WHERE userId=? AND purpose=?").run(userId, purpose); // one active token per purpose
  db.prepare("INSERT INTO tokens (userId, tokenHash, purpose, meta, expiresAt) VALUES (?,?,?,?,datetime('now', ?))")
    .run(userId, hashToken(raw), purpose, meta ? JSON.stringify(meta) : null, `+${ttlMinutes} minutes`);
  return raw;
}
function consumeToken(raw, purpose) {
  if (typeof raw !== "string" || raw.length < 32) return null;
  const row = db.prepare(
    "SELECT * FROM tokens WHERE tokenHash=? AND purpose=? AND usedAt IS NULL AND expiresAt > datetime('now')"
  ).get(hashToken(raw), purpose);
  if (!row) return null;
  db.prepare("UPDATE tokens SET usedAt=datetime('now') WHERE id=?").run(row.id);
  if (row.meta) { try { row.meta = JSON.parse(row.meta); } catch { row.meta = null; } }
  return row;
}

/* ---------- Database ---------- */
const db = new DatabaseSync(path.join(DATA_DIR, "bimkids.db"));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    passwordHash TEXT NOT NULL,
    organizerName TEXT NOT NULL DEFAULT '',
    contactName TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT 'camp' CHECK(role IN ('camp','admin')),
    disabled INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    filename TEXT NOT NULL,
    mime TEXT NOT NULL,
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId INTEGER,
    userName TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_log_created ON log(createdAt);
  CREATE TABLE IF NOT EXISTS camps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ownerId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    featured INTEGER NOT NULL DEFAULT 0,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Multi-Activity',
    subtitle TEXT NOT NULL DEFAULT '',
    organizer TEXT NOT NULL DEFAULT '',
    lead TEXT NOT NULL DEFAULT '',
    ageMin INTEGER NOT NULL DEFAULT 5,
    ageMax INTEGER NOT NULL DEFAULT 12,
    parish TEXT NOT NULL DEFAULT 'St. Michael',
    area TEXT NOT NULL DEFAULT '',
    price REAL,
    priceUnit TEXT NOT NULL DEFAULT 'week' CHECK(priceUnit IN ('week','day','programme')),
    dates TEXT NOT NULL DEFAULT '',
    weeks TEXT NOT NULL DEFAULT '',
    grp TEXT NOT NULL DEFAULT '',
    descr TEXT NOT NULL DEFAULT '',
    day TEXT NOT NULL DEFAULT '',
    bring TEXT NOT NULL DEFAULT '',
    badges TEXT NOT NULL DEFAULT '{}',
    slug TEXT NOT NULL DEFAULT '',
    startDate TEXT,
    endDate TEXT,
    photos TEXT NOT NULL DEFAULT '[]',
    flyer TEXT NOT NULL DEFAULT '',
    banner TEXT NOT NULL DEFAULT '',
    requiresMedia INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL DEFAULT (datetime('now')),
    updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_camps_owner ON camps(ownerId);
  CREATE TABLE IF NOT EXISTS leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campId INTEGER NOT NULL REFERENCES camps(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    childAge TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_leads_camp ON leads(campId);
  CREATE TABLE IF NOT EXISTS tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    tokenHash TEXT NOT NULL,
    purpose TEXT NOT NULL CHECK(purpose IN ('verify','reset','claim','email','delete')),
    meta TEXT,
    expiresAt TEXT NOT NULL,
    usedAt TEXT,
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_tokens_hash ON tokens(tokenHash);
  CREATE TABLE IF NOT EXISTS claims (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campId INTEGER NOT NULL REFERENCES camps(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','completed')),
    createdAt TEXT NOT NULL DEFAULT (datetime('now')),
    resolvedAt TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_claims_camp ON claims(campId);
  CREATE TABLE IF NOT EXISTS ads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    businessName TEXT NOT NULL,
    contactName TEXT NOT NULL DEFAULT '',
    email TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    headline TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    linkUrl TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    imagePath TEXT NOT NULL DEFAULT '',
    zones TEXT NOT NULL DEFAULT '["home"]',
    exclusive INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','active','rejected','ended')),
    startDate TEXT,
    endDate TEXT,
    clicks INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_ads_status ON ads(status);
`);

/* migration: image-ad columns for databases created before this feature */
for (const col of ["imagePath TEXT NOT NULL DEFAULT ''", "zones TEXT NOT NULL DEFAULT '[\"home\"]'", "exclusive INTEGER NOT NULL DEFAULT 0"]) {
  try { db.exec(`ALTER TABLE ads ADD COLUMN ${col}`); } catch (e) { /* exists */ }
}

/* migration: add users.verified if upgrading an existing database.
   Accounts that existed before this feature are grandfathered as verified. */
try {
  db.exec("ALTER TABLE users ADD COLUMN verified INTEGER NOT NULL DEFAULT 0");
  db.exec("UPDATE users SET verified=1");
  console.log("Migration: added users.verified (existing accounts grandfathered).");
} catch (e) { /* column already exists */ }
try { db.exec("ALTER TABLE tokens ADD COLUMN meta TEXT"); } catch (e) { /* exists */ }
for (const col of ["slug TEXT NOT NULL DEFAULT ''","startDate TEXT","endDate TEXT",
  "photos TEXT NOT NULL DEFAULT '[]'","flyer TEXT NOT NULL DEFAULT ''","banner TEXT NOT NULL DEFAULT ''",
  "requiresMedia INTEGER NOT NULL DEFAULT 0"]) {
  try { db.exec(`ALTER TABLE camps ADD COLUMN ${col}`); } catch (e) { /* exists */ }
}
db.exec("CREATE INDEX IF NOT EXISTS idx_camps_slug ON camps(slug);"); // safe now that the column exists
for (const col of ["profilePhoto TEXT NOT NULL DEFAULT ''","verificationRequested INTEGER NOT NULL DEFAULT 0",
  "phoneVerified INTEGER NOT NULL DEFAULT 0","phoneVerifyCode TEXT",
  "claimed INTEGER NOT NULL DEFAULT 1","seedContactEmail TEXT NOT NULL DEFAULT ''",
  "phoneVerifyRequestedAt TEXT",
  // Free-text bio shown on the public organizer profile: credentials, training,
  // years running camps. Organizer-editable; empty until they write one.
  "about TEXT NOT NULL DEFAULT ''"]) {
  try { db.exec(`ALTER TABLE users ADD COLUMN ${col}`); } catch (e) { /* exists */ }
}
try { db.exec("ALTER TABLE camps ADD COLUMN published INTEGER NOT NULL DEFAULT 1"); } catch (e) { /* exists */ }
// Stable key linking a camp back to its row in seed-camps.json, so new rows can be
// added later without duplicating existing listings (and survives an organizer rename).
try { db.exec("ALTER TABLE camps ADD COLUMN seedKey TEXT NOT NULL DEFAULT ''"); } catch (e) { /* exists */ }
try { db.exec("ALTER TABLE camps ADD COLUMN address TEXT NOT NULL DEFAULT ''"); } catch (e) { /* exists */ }
// Forward-looking: a listing "type" so the platform can hold more than camps later
// (activities, events, services). Everything today is 'camp'; the public UI stays camps-only.
try { db.exec("ALTER TABLE camps ADD COLUMN listingType TEXT NOT NULL DEFAULT 'camp'"); } catch (e) { /* exists */ }
try { db.exec("ALTER TABLE camps ADD COLUMN season TEXT NOT NULL DEFAULT 'summer'"); } catch (e) { /* exists */ }
try { db.exec("ALTER TABLE camps ADD COLUMN preferredContact TEXT NOT NULL DEFAULT ''"); } catch (e) { /* exists */ }
// Widen the priceUnit CHECK to allow 'day' (some camps price per day, e.g. Aunt Tee's).
// Modifying sqlite_master directly is blocked on newer SQLite builds, so we rebuild
// the table the portable way: make a copy with the new CHECK, move rows, swap names.
// The column list is read from the live table so this survives any schema drift.
{
  const ddl = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='camps'").get();
  if (ddl && ddl.sql.includes("priceUnit") && !ddl.sql.includes("'day'")) {
    const cols = db.prepare("PRAGMA table_info(camps)").all().map(c => c.name);
    const colList = cols.join(", ");
    const newDdl = ddl.sql
      .replace(/CREATE TABLE\s+"?camps"?/i, "CREATE TABLE camps_new")
      .replace("CHECK(priceUnit IN ('week','programme'))", "CHECK(priceUnit IN ('week','day','programme'))");
    db.exec("PRAGMA foreign_keys=OFF");
    db.exec("BEGIN");
    try {
      db.exec(newDdl);
      db.exec(`INSERT INTO camps_new (${colList}) SELECT ${colList} FROM camps`);
      db.exec("DROP TABLE camps");
      db.exec("ALTER TABLE camps_new RENAME TO camps");
      db.exec("CREATE INDEX IF NOT EXISTS idx_camps_owner ON camps(ownerId)");
      db.exec("COMMIT");
      console.log("Migration: priceUnit now accepts 'day' (camps table rebuilt, data preserved).");
    } catch (e) {
      db.exec("ROLLBACK");
      console.error("priceUnit migration failed, left table unchanged:", e.message);
    }
    db.exec("PRAGMA foreign_keys=ON");
  }
}
// Media (photos/flyer) is recommended, never required. Older organizer-created
// camps carried requiresMedia=1, silently hiding published listings — clear it.
{
  const freed = db.prepare("UPDATE camps SET requiresMedia=0 WHERE requiresMedia=1").run().changes;
  if (freed) console.log(`Migration: removed the media requirement from ${freed} camp(s) — published listings now always show.`);
}
try { db.exec("ALTER TABLE leads ADD COLUMN doneAt TEXT"); } catch (e) { /* exists */ }
for (const col of ["originalName TEXT NOT NULL DEFAULT ''","verified INTEGER NOT NULL DEFAULT 0"]) {
  try { db.exec(`ALTER TABLE documents ADD COLUMN ${col}`); } catch (e) { /* exists */ }
}
db.exec(`CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campId INTEGER NOT NULL REFERENCES camps(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved')),
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  resolvedAt TEXT
); CREATE INDEX IF NOT EXISTS idx_reports_camp ON reports(campId);`);
try { db.exec("ALTER TABLE reports ADD COLUMN photo TEXT NOT NULL DEFAULT ''"); } catch (e) { /* exists */ }
db.exec(`CREATE TABLE IF NOT EXISTS analytics_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK(kind IN ('camp','page','ref','share')),
  target TEXT NOT NULL,
  visitorId TEXT NOT NULL,
  day TEXT NOT NULL,               -- YYYY-MM-DD in Barbados time (AST, UTC-4)
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(kind, target, visitorId, day)
); CREATE INDEX IF NOT EXISTS idx_analytics_day ON analytics_events(day);
CREATE INDEX IF NOT EXISTS idx_analytics_kt ON analytics_events(kind, target);`);

// Deployments that created analytics_events before share-tracking have a CHECK
// constraint that would reject 'share' rows — rebuild the table in place once.
{
  const ddl = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='analytics_events'").get();
  if (ddl && !ddl.sql.includes("'share'")) {
    db.exec(`BEGIN;
      ALTER TABLE analytics_events RENAME TO analytics_events_old;
      CREATE TABLE analytics_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        kind TEXT NOT NULL CHECK(kind IN ('camp','page','ref','share')),
        target TEXT NOT NULL,
        visitorId TEXT NOT NULL,
        day TEXT NOT NULL,
        createdAt TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(kind, target, visitorId, day)
      );
      INSERT INTO analytics_events (id,kind,target,visitorId,day,createdAt)
        SELECT id,kind,target,visitorId,day,createdAt FROM analytics_events_old;
      DROP TABLE analytics_events_old;
      CREATE INDEX IF NOT EXISTS idx_analytics_day ON analytics_events(day);
      CREATE INDEX IF NOT EXISTS idx_analytics_kt ON analytics_events(kind, target);
      COMMIT;`);
    console.log("Migration: analytics_events rebuilt to accept share events (existing data preserved).");
  }
}

db.exec(`CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campId INTEGER NOT NULL REFERENCES camps(id) ON DELETE CASCADE,
  email TEXT NOT NULL,                       -- private; admin-visible only
  displayName TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','published','removed')),
  verifyToken TEXT,                          -- set until the email link is clicked
  reply TEXT NOT NULL DEFAULT '',            -- organizer's public response
  repliedAt TEXT,
  reportCount INTEGER NOT NULL DEFAULT 0,
  ip TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  publishedAt TEXT
); CREATE INDEX IF NOT EXISTS idx_reviews_camp ON reviews(campId, status);
CREATE INDEX IF NOT EXISTS idx_reviews_email ON reviews(email);`);

db.exec(`CREATE TABLE IF NOT EXISTS recommendations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campId INTEGER NOT NULL REFERENCES camps(id) ON DELETE CASCADE,
  ip TEXT NOT NULL,
  visitorId TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(campId, visitorId)
); CREATE INDEX IF NOT EXISTS idx_recs_camp ON recommendations(campId);
CREATE INDEX IF NOT EXISTS idx_recs_ip ON recommendations(campId, ip);`);

// Earlier builds keyed uniqueness on the IP, which silently blocked everyone
// behind a shared mobile/office network after the first person. Rebuild keyed on
// the browser identity instead; the IP is now only an abuse ceiling (see below).
{
  const ddl = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='recommendations'").get();
  if (ddl && ddl.sql.includes("UNIQUE(campId, ip)")) {
    db.exec("PRAGMA foreign_keys=OFF");
    db.exec("BEGIN");
    try {
      db.exec(`CREATE TABLE recommendations_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        campId INTEGER NOT NULL REFERENCES camps(id) ON DELETE CASCADE,
        ip TEXT NOT NULL,
        visitorId TEXT NOT NULL DEFAULT '',
        createdAt TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(campId, visitorId)
      )`);
      // Legacy rows may have no visitorId; give each a stable synthetic one so
      // they survive the new uniqueness rule instead of colliding.
      db.exec(`INSERT INTO recommendations_new (id, campId, ip, visitorId, createdAt)
        SELECT id, campId, ip,
          CASE WHEN visitorId IS NULL OR visitorId='' THEN 'legacy-' || id ELSE visitorId END,
          createdAt FROM recommendations`);
      db.exec("DROP TABLE recommendations");
      db.exec("ALTER TABLE recommendations_new RENAME TO recommendations");
      db.exec("CREATE INDEX IF NOT EXISTS idx_recs_camp ON recommendations(campId)");
      db.exec("CREATE INDEX IF NOT EXISTS idx_recs_ip ON recommendations(campId, ip)");
      db.exec("COMMIT");
      console.log("Migration: recommendations now keyed per browser, not per IP (data preserved).");
    } catch (e) {
      db.exec("ROLLBACK");
      console.error("recommendations migration failed, left table unchanged:", e.message);
    }
    db.exec("PRAGMA foreign_keys=ON");
  }
}

db.exec(`CREATE TABLE IF NOT EXISTS review_bans (
  email TEXT PRIMARY KEY,
  bannedAt TEXT NOT NULL DEFAULT (datetime('now'))
);`);

db.exec(`CREATE TABLE IF NOT EXISTS review_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reviewId INTEGER NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
  reason TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(reviewId, ip)
);`);

// Per-camp review toggle — admins can freeze reviews on a single listing.
try { db.exec("ALTER TABLE camps ADD COLUMN reviewsOff INTEGER NOT NULL DEFAULT 0"); } catch (e) { /* exists */ }

db.exec(`CREATE TABLE IF NOT EXISTS featured_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campId INTEGER NOT NULL REFERENCES camps(id) ON DELETE CASCADE,
  userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','handled')),
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  handledAt TEXT
);`);

db.exec(`CREATE TABLE IF NOT EXISTS admin_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  history TEXT NOT NULL DEFAULT '[]',        -- [{body, at, by:'admin'}]
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','resolved')),
  resolvedSeen INTEGER NOT NULL DEFAULT 1,   -- 0 = organizer resolved it and admin hasn't seen yet
  createdAt TEXT NOT NULL DEFAULT (datetime('now')),
  updatedAt TEXT NOT NULL DEFAULT (datetime('now'))
); CREATE INDEX IF NOT EXISTS idx_amsg_user ON admin_messages(userId);`);
/* tokens CHECK constraint upgrade for 'email' and 'delete' purposes on old DBs */
(() => {
  const anyUser = db.prepare("SELECT id FROM users LIMIT 1").get();
  if (!anyUser) return; // fresh DB already has the new schema
  try {
    db.exec("SAVEPOINT tkchk");
    db.prepare("INSERT INTO tokens (userId,tokenHash,purpose,expiresAt) VALUES (?,?,?,datetime('now'))")
      .run(anyUser.id, "___schema_test___", "email");
    db.exec("ROLLBACK TO tkchk; RELEASE tkchk;");
  } catch (e) {
    try { db.exec("ROLLBACK TO tkchk; RELEASE tkchk;"); } catch (e2) {}
    db.exec(`
      CREATE TABLE tokens_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        tokenHash TEXT NOT NULL,
        purpose TEXT NOT NULL CHECK(purpose IN ('verify','reset','claim','email','delete')),
        meta TEXT, expiresAt TEXT NOT NULL, usedAt TEXT,
        createdAt TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO tokens_new (id,userId,tokenHash,purpose,meta,expiresAt,usedAt,createdAt)
        SELECT id,userId,tokenHash,purpose,meta,expiresAt,usedAt,createdAt FROM tokens;
      DROP TABLE tokens; ALTER TABLE tokens_new RENAME TO tokens;
      CREATE INDEX IF NOT EXISTS idx_tokens_hash ON tokens(tokenHash);
    `);
    console.log("Migration: tokens table rebuilt with expanded purposes.");
  }
})();

/* September security migration: additive, preserving existing rows. */
if (!db.prepare("PRAGMA table_info(users)").all().some(c => c.name === "sessionVersion"))
  db.exec("ALTER TABLE users ADD COLUMN sessionVersion INTEGER NOT NULL DEFAULT 0");
db.exec(`CREATE TABLE IF NOT EXISTS deleted_seed_keys (
  seedKey TEXT PRIMARY KEY, deletedAt TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TRIGGER IF NOT EXISTS remember_deleted_seed BEFORE DELETE ON camps
WHEN OLD.seedKey <> '' BEGIN
  INSERT OR IGNORE INTO deleted_seed_keys(seedKey) VALUES (OLD.seedKey);
END;
CREATE TABLE IF NOT EXISTS contact_messages (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL, message TEXT NOT NULL,
  createdAt TEXT NOT NULL DEFAULT (datetime('now')), doneAt TEXT
);`);
db.exec(`CREATE TABLE IF NOT EXISTS app_migrations (name TEXT PRIMARY KEY);`);
if (!db.prepare("SELECT 1 FROM app_migrations WHERE name='safe-claims-20260907'").get()) {
  db.exec(`BEGIN;
    DELETE FROM tokens WHERE purpose='claim';
    UPDATE claims SET status='pending', resolvedAt=NULL WHERE status='approved';
    INSERT INTO app_migrations(name) VALUES ('safe-claims-20260907');
    COMMIT;`);
}
const mailer = require("./mailer")({ db, secret: JWT_SECRET, key: RESEND_KEY, from: EMAIL_FROM });

/* slug + parsed-date backfill for camps that predate these columns */
const slugify = (name) => String(name||"").toLowerCase().replace(/['’]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,80) || "camp";
function uniqueSlug(name, excludeId = -1) {
  const base = slugify(name);
  let slug = base, n = 1;
  while (db.prepare("SELECT id FROM camps WHERE slug=? AND id<>?").get(slug, excludeId)) slug = `${base}-${++n}`;
  return slug;
}
const MONTHS = {jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12};
function parseLegacyDates(txt) {
  // handles "Jul 6 – Aug 14, 2026", "Jul 6 – 31, 2026", "Jul 13 – Sep 4, 2026" etc.
  const m = /([A-Za-z]{3,9})\s*(\d{1,2})?\s*[–-]\s*(?:([A-Za-z]{3,9})\s*)?(\d{1,2})?,?\s*(\d{4})/.exec(String(txt||""));
  if (!m) return {};
  const [, m1, d1, m2, d2, yr] = m;
  const mo1 = MONTHS[m1.slice(0,3).toLowerCase()], mo2 = m2 ? MONTHS[m2.slice(0,3).toLowerCase()] : mo1;
  if (!mo1 || !mo2) return {};
  const pad = (n)=>String(n).padStart(2,"0");
  const out = {};
  if (d1) out.startDate = `${yr}-${pad(mo1)}-${pad(d1)}`;
  if (d2) out.endDate = `${yr}-${pad(mo2)}-${pad(d2)}`;
  else if (!d2 && m2) out.endDate = `${yr}-${pad(mo2)}-28`;
  return out;
}
function backfillCamps() {
  for (const c of db.prepare("SELECT id,name,slug,dates,startDate,endDate FROM camps").all()) {
    const upd = {};
    if (!c.slug) upd.slug = uniqueSlug(c.name, c.id);
    if (!c.startDate && !c.endDate) Object.assign(upd, parseLegacyDates(c.dates));
    if (Object.keys(upd).length) {
      const sets = Object.keys(upd).map(k=>`${k}=?`).join(",");
      db.prepare(`UPDATE camps SET ${sets} WHERE id=?`).run(...Object.values(upd), c.id);
    }
  }
}
backfillCamps();

/* audit log helper */
function logAction(user, action, details) {
  try {
    db.prepare("INSERT INTO log (userId,userName,role,action,details) VALUES (?,?,?,?,?)")
      .run(user ? user.id : null,
           user ? (user.role === "admin" ? "Admin" : (user.organizerName || user.contactName || user.email)) : "Public",
           user ? user.role : "public", String(action).slice(0,80), String(details||"").slice(0,1000));
  } catch (e) { console.error("log failed", e.message); }
}

/* ---------------------------------------------------------------------------
   Admin notifications.

   Everything that raises a badge or a new row in the admin console also emails
   the admin, so nothing waits unseen for the next manual check.

   The address is read from the admin account's own login email, NOT from
   ADMIN_EMAIL — the env var only seeds the account at first boot, so if the
   login email is ever changed these would otherwise keep going to a stale
   address. Falls back to ADMIN_EMAIL if no admin row exists yet.

   Never throws: a mail failure must not roll back the action that triggered it.
--------------------------------------------------------------------------- */
function adminNotifyEmail() {
  try {
    const row = db.prepare("SELECT email FROM users WHERE role='admin' ORDER BY id LIMIT 1").get();
    if (row && emailOk(row.email)) return row.email;
  } catch (e) { /* fall through to env */ }
  const env = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  return emailOk(env) ? env : "";
}

/* summary: short "what happened" line shown in the email body.
   detail:  optional extra HTML (already escaped by the caller).
   where:   console tab to deep-link to, e.g. "claims". */
async function notifyAdmin(subject, summary, detail = "", where = "") {
  const to = adminNotifyEmail();
  if (!to) return;
  const url = where ? `${APP_URL}/account?tab=${encodeURIComponent(where)}` : `${APP_URL}/account`;
  try {
    await sendEmail(to, subject,
      emailShell("New activity on Bim Kids",
        `${summary}${detail ? `<br><br>${detail}` : ""}`,
        "Open the admin console", url));
  } catch (e) {
    console.error("Admin notification failed:", subject, e.message);
  }
}
db.exec(`CREATE TABLE IF NOT EXISTS claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campId INTEGER NOT NULL REFERENCES camps(id) ON DELETE CASCADE,
  name TEXT NOT NULL, email TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','completed')),
  createdAt TEXT NOT NULL DEFAULT (datetime('now')), resolvedAt TEXT
); CREATE INDEX IF NOT EXISTS idx_claims_camp ON claims(campId);`);

/* ---------- Bootstrap: admin account + seed camps ---------- */
function bootstrap() {
  const adminCount = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin'").get().n;
  if (adminCount === 0) {
    const email = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
    const pass = process.env.ADMIN_PASSWORD || "";
    if (email && pass.length >= 10) {
      const hash = bcrypt.hashSync(pass, BCRYPT_ROUNDS);
      db.prepare(
        "INSERT INTO users (email,passwordHash,organizerName,contactName,role,verified) VALUES (?,?,?,?, 'admin', 1)"
      ).run(email, hash, "Bim Kids", "Administrator");
      console.log("Admin account created:", email);
    } else {
      console.warn("No admin exists. Set ADMIN_EMAIL and ADMIN_PASSWORD (min 10 chars) and restart to create one.");
    }
  }
  const seedFile = path.join(__dirname, "seed-camps.json");
  const contactsFile = path.join(__dirname, "seed-contacts.json");
  const contacts = fs.existsSync(contactsFile) ? JSON.parse(fs.readFileSync(contactsFile, "utf8")) : {};
  const seed = fs.existsSync(seedFile) ? JSON.parse(fs.readFileSync(seedFile, "utf8")) : [];
  const admin = db.prepare("SELECT id FROM users WHERE role='admin' LIMIT 1").get();
  if (!admin || !seed.length) return;

  const seedNames = new Set(seed.map(c => c.name));

  // (1) MIGRATION: the admin account never owns listings. Every admin-owned camp
  // (seeded OR manually created) moves onto its own unclaimed account so its real
  // organizer can claim it. Photos/flyers stay on the camp rows untouched.
  const orphans = db.prepare("SELECT * FROM camps WHERE ownerId=?").all(admin.id);
  if (orphans.length) {
    for (const camp of orphans) {
      const info = contacts[camp.name] || {};
      const ownerId = createSeedAccount({ name: camp.name, organizer: camp.organizer, lead: camp.lead }, info);
      // Seed-file camps get stale placeholder badges cleared; manually created
      // camps keep whatever the admin deliberately set.
      if (seedNames.has(camp.name)) db.prepare("UPDATE camps SET ownerId=?, badges='{}' WHERE id=?").run(ownerId, camp.id);
      else db.prepare("UPDATE camps SET ownerId=? WHERE id=?").run(ownerId, camp.id);
    }
    console.log(`Migration: moved ${orphans.length} admin-owned camps to individual unclaimed accounts and cleared stale badges.`);
  }

  // (2) Backfill seedKey on listings that predate the column, matching by name.
  for (const c of seed)
    db.prepare("UPDATE camps SET seedKey=? WHERE seedKey='' AND name=?").run(slugify(c.name), c.name);

  // (3) Insert any seed rows not already on the site. Runs on a fresh database and
  // whenever new camps are appended to seed-camps.json — no wipe needed.
  const ins = db.prepare(`INSERT INTO camps
    (ownerId,featured,name,category,subtitle,organizer,lead,ageMin,ageMax,parish,area,price,priceUnit,dates,weeks,grp,descr,day,bring,badges,published,seedKey)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?)`);
  let added = 0;
  for (const c of seed) {
    const key = slugify(c.name);
    if (db.prepare("SELECT 1 FROM camps WHERE seedKey=?").get(key) || db.prepare("SELECT 1 FROM deleted_seed_keys WHERE seedKey=?").get(key)) continue;
    // Each seed camp gets its own unclaimed account holding the real contact details
    // from the directory. Badges start empty — nothing is verified until the real
    // organizer claims the listing and goes through verification.
    const info = contacts[c.name] || {};
    const ownerId = createSeedAccount(c, info);
    ins.run(ownerId, c.featured ? 1 : 0, c.name, c.category, c.subtitle,
      c.organizer, c.lead, c.age[0], c.age[1], c.parish, c.area,
      c.price === undefined ? null : c.price, c.priceUnit || "week",
      c.dates, c.weeks, c.group || "", c.desc, c.day, c.bring, "{}", key);
    added++;
  }
  if (added) console.log(`Seeded ${added} camp listing(s) from seed-camps.json as unclaimed accounts.`);
}

/* Create (or reuse) an unclaimed placeholder account for a seed camp. It holds the
   directory contact details so enquiries can route to the real business, but has a
   random unusable password (the real owner sets their own when they claim). */
function createSeedAccount(c, info) {
  const email = (info.email || "").trim().toLowerCase();
  // If a real directory email exists and isn't already used, use it as the login
  // email (so a future claim/verify lands on the right inbox). Otherwise synthesize
  // a non-deliverable placeholder so the account is unique and self-contained.
  let loginEmail = email && emailOk(email) ? email : "";
  if (loginEmail && db.prepare("SELECT id FROM users WHERE email=?").get(loginEmail)) loginEmail = ""; // dedupe shared emails
  if (!loginEmail) loginEmail = `seed+${slugify(c.name)}-${crypto.randomBytes(3).toString("hex")}@bimkids.invalid`;
  const hash = bcrypt.hashSync(crypto.randomBytes(24).toString("hex"), 8); // cheap: this password is random & never used (owner sets their own on claim)
  const r = db.prepare(`INSERT INTO users
    (email,passwordHash,organizerName,contactName,phone,role,verified,claimed,seedContactEmail)
    VALUES (?,?,?,?,?, 'camp', 0, 0, ?)`)
    .run(loginEmail, hash, c.organizer || c.name, c.lead || c.organizer || "",
      (info.phone || ""), email);
  return r.lastInsertRowid;
}

/* ---------- Helpers ---------- */
const CAMP_FIELDS = ["name","category","subtitle","organizer","lead","parish","area","dates","weeks","grp","descr","day","bring"];
const rowToCamp = (r) => ({
  id: r.id, ownerId: r.ownerId, featured: !!r.featured, name: r.name, category: r.category,
  subtitle: r.subtitle, organizer: r.organizer, lead: r.lead, age: [r.ageMin, r.ageMax],
  parish: r.parish, area: r.area, price: r.price, priceUnit: r.priceUnit, dates: r.dates,
  weeks: r.weeks, group: r.grp, desc: r.descr, day: r.day, bring: r.bring,
  badges: JSON.parse(r.badges || "{}"), updatedAt: r.updatedAt,
  unclaimed: !r.ownerClaimed,
  slug: r.slug, startDate: r.startDate, endDate: r.endDate,
  photos: (JSON.parse(r.photos || "[]")).map(f => "/uploads/" + f),
  flyer: r.flyer ? "/uploads/" + r.flyer : null,
  banner: r.banner ? "/uploads/" + r.banner : null,
  ended: !!(r.endDate && r.endDate < localDay()),
  requiresMedia: !!r.requiresMedia,
  mediaComplete: !r.requiresMedia || (JSON.parse(r.photos || "[]").length >= 3 && !!r.flyer),
  ...(() => { const cm = contactMethodFor(r);
    return { requestsEnabled: !!cm.method, contactMethod: cm.method, waNumber: cm.method === "whatsapp" ? cm.wa : null }; })(),
  reviewsOff: !!r.reviewsOff,
  published: r.published === undefined ? true : !!r.published,
  address: r.address || "",
  listingType: r.listingType || "camp",
  season: r.season || "summer",
  preferredContact: r.preferredContact || "",
});
/* For organizer-owned camps, organizer/lead names track the account, and the
   Contact Verified + CPR badges are DERIVED from account state (phone verified /
   has a verified document) so they can never go stale or be self-assigned.
   Admin-owned seeds keep their stored values. */
function publicCamp(r) {
  const c = rowToCamp(r);
  if (r.ownerRole === "camp") {
    if (r.ownerOrgName) c.organizer = r.ownerOrgName;
    if (r.ownerContactName || r.ownerOrgName) c.lead = r.ownerContactName || r.ownerOrgName;
    // Badges are only ever derived for a claimed, verified organizer. Unclaimed seed
    // accounts show no trust badges at all — nothing about them has been verified.
    c.badges = r.ownerClaimed
      ? { ...c.badges, contact: !!r.ownerPhoneVerified, firstaid: (r.ownerVerifiedDocs || 0) > 0 }
      : {};
    // The photo represents the PERSON who runs the camp — only shown once claimed.
    c.ownerPhoto = r.ownerClaimed && r.ownerPhotoFile ? "/uploads/" + r.ownerPhotoFile : null;
  }
  c.reviewCount = db.prepare("SELECT COUNT(*) n FROM reviews WHERE campId=? AND status='published'").get(r.id).n || 0;
  c.recommendCount = db.prepare("SELECT COUNT(*) n FROM recommendations WHERE campId=?").get(r.id).n || 0;
  c.reviewsOff = !!r.reviewsOff;
  return c;
}
/* Normalize a Barbados-ish phone into wa.me digits: 253-1517 -> 12462531517 */
function waDigits(raw) {
  const d = String(raw || "").replace(/\D/g, "");
  if (!d) return null;
  if (d.length === 7) return "1246" + d;
  if (d.length === 10 && d.startsWith("246")) return "1" + d;
  if (d.length === 11 && d.startsWith("1246")) return d;
  if (d.length >= 11 && d.length <= 15) return d; // already international
  return null;
}

/* The single source of truth for how a camp gets contacted.
   Claimed: the organizer's stored preference, gated by verification —
     WhatsApp needs a verified phone; email is always available (accounts
     require a verified email to exist). Falls back sensibly.
   Unclaimed: derived from the directory — email if on file, else WhatsApp
     if a phone is on file, else nothing. Defaults per spec: both on file = email. */
function contactMethodFor(r) {
  const wa = waDigits(r.ownerPhone);
  if (r.ownerClaimed) {
    const waOk = !!r.ownerPhoneVerified && !!wa;
    const emailAvail = !!r.ownerVerified;
    if (r.preferredContact === "whatsapp" && waOk) return { method: "whatsapp", wa };
    if (emailAvail) return { method: "email" };
    return waOk ? { method: "whatsapp", wa } : { method: null };
  }
  if (emailOk(r.ownerSeedEmail || "")) return { method: "email" };
  if (wa) return { method: "whatsapp", wa };
  return { method: null };
}

const OWNER_JOIN_COLS = `u.role AS ownerRole, u.verified AS ownerVerified, u.phoneVerified AS ownerPhoneVerified,
  u.claimed AS ownerClaimed, u.seedContactEmail AS ownerSeedEmail, u.organizerName AS ownerOrgName, u.contactName AS ownerContactName,
  u.profilePhoto AS ownerPhotoFile, u.phone AS ownerPhone,
  (SELECT COUNT(*) FROM documents d WHERE d.userId = u.id AND d.verified = 1) AS ownerVerifiedDocs`;
const CAMP_PUBLIC_WHERE = `u.disabled=0
  AND c.published=1
  AND (c.requiresMedia=0 OR (json_array_length(c.photos) >= 3 AND c.flyer <> ''))`;
// Published camps remain available as an archive. Discovery defaults to camps
// that have not ended; the end date itself is still current in Barbados.
const CAMP_CURRENT_WHERE = `(c.endDate IS NULL OR c.endDate='' OR c.endDate >= ?)`;
const localDay = () => new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0,10);
const isoDate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)
  && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v;
const publicUser = (u) => ({ id: u.id, email: u.email, organizerName: u.organizerName,
  contactName: u.contactName, phone: u.phone, role: u.role, disabled: !!u.disabled,
  verified: !!u.verified, createdAt: u.createdAt, about: u.about || "",
  profilePhoto: u.profilePhoto ? "/uploads/" + u.profilePhoto : null,
  verificationRequested: !!u.verificationRequested, phoneVerified: !!u.phoneVerified });
const emailOk = (e) => typeof e === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 200;

/* ---- Content filter for user-entered text on a family site. Word-boundary
   matching only, so "pass", "class", "Scunthorpe" etc. never trip it. ---- */
const BANNED_WORDS = ["arse","arsehole","ass","asses","asshole","assholes","bastard","bastards","bitch","bitches",
  "blowjob","bollocks","boner","boobs","clit","cock","cocks","coon","crap","cum","cunt","cunts","dick","dicks",
  "dildo","dyke","fag","faggot","fuck","fucked","fucker","fuckers","fucking","fucks","handjob","jackass","jizz",
  "kike","milf","motherfucker","nigga","niggas","nigger","niggers","penis","piss","pissed","porn","porno","prick",
  "pussies","pussy","rapist","retard","retarded","shit","shits","shitty","slut","sluts","spic","tits","titties",
  "twat","vagina","wank","wanker","whore","whores"];
const BANNED_RE = new RegExp("\\b(" + BANNED_WORDS.join("|") + ")\\b", "gi");
function findBannedWords(...texts) {
  const found = new Set();
  for (const t of texts) {
    if (typeof t !== "string" || !t) continue;
    for (const m of t.matchAll(BANNED_RE)) found.add(m[1].toLowerCase());
  }
  return [...found];
}
// 400 + the flagged words when any user-entered field contains one.
function rejectBanned(res, ...texts) {
  const words = findBannedWords(...texts);
  if (!words.length) return false;
  res.status(400).json({ error: `That text contains words that aren't allowed on Bim Kids: ${words.join(", ")}`, flaggedWords: words });
  return true;
}
// Strip anything that looks like a link (contact form etc.)
const hasLink = (t) => /\bhttps?:\/\/|\bwww\./i.test(String(t || ""));
const escHtml = (t) => String(t || "").replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

// Seed/migrate after all helpers above are defined (bootstrap uses emailOk, slugify, etc.)
bootstrap();
backfillCamps(); // seeds inserted by bootstrap also need slugs + parsed dates
const str = (v, max = 4000) => (typeof v === "string" ? v.slice(0, max) : "");
const clampInt = (v, lo, hi, dflt) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : dflt; };

function sanitizeCampInput(body, { allowTrust = false } = {}) {
  const out = {};
  for (const f of CAMP_FIELDS) if (f in body) out[f] = str(body[f], f === "descr" || f === "day" || f === "bring" ? 4000 : 300);
  // The frontend (and public camp payload) call these fields `desc` and `group` —
  // accept both spellings so editor saves actually persist.
  if ("desc" in body && !("descr" in body)) out.descr = str(body.desc, 4000);
  if ("group" in body && !("grp" in body)) out.grp = str(body.group, 300);
  if ("age" in body && Array.isArray(body.age)) {
    out.ageMin = clampInt(body.age[0], 1, 19, 5);
    out.ageMax = clampInt(body.age[1], out.ageMin, 19, Math.max(out.ageMin, 12));
  }
  if ("price" in body) out.price = body.price === null || body.price === "" ? null : Math.max(0, Number(body.price) || 0);
  for (const k of ["startDate","endDate"]) {
    if (k in body) {
      const v = body[k];
      if (v === null || v === "") out[k] = null;
      else if (isoDate(v)) out[k] = v;
      else out.dateError = "Dates must be real calendar dates (YYYY-MM-DD).";
    }
  }
  if (out.startDate && out.endDate && out.endDate < out.startDate)
    out.dateError = "The end date can't be before the start date.";
  if ("priceUnit" in body) out.priceUnit = ["week","day","programme"].includes(body.priceUnit) ? body.priceUnit : "week";
  if ("published" in body) out.published = body.published ? 1 : 0;
  if ("address" in body) out.address = str(body.address, 300).trim();
  if ("season" in body) out.season = ["summer","easter","christmas"].includes(String(body.season)) ? String(body.season) : "summer";
  if ("preferredContact" in body) out.preferredContact = ["email","whatsapp"].includes(String(body.preferredContact)) ? String(body.preferredContact) : "";
  if (allowTrust) {
    if ("featured" in body) out.featured = body.featured ? 1 : 0;
    if ("badges" in body && typeof body.badges === "object" && body.badges)
      out.badges = JSON.stringify(Object.fromEntries(
        ["contact","business","website","quals","firstaid","recommended"].map(k => [k, !!body.badges[k]])));
  }
  return out;
}

/* ---------- App ---------- */
const app = express();
for (const method of ["get", "post", "put", "patch", "delete"]) {
  const register = app[method].bind(app);
  app[method] = (route, ...handlers) => {
    if (!handlers.length) return register(route);
    return register(route, ...handlers.map(fn => fn.constructor.name === "AsyncFunction"
      ? (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next) : fn));
  };
}
app.set("trust proxy", 1);
const inlineHashes = [...fs.readFileSync(path.join(__dirname,"public/index.html"),"utf8").matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .map(m => "'sha256-"+crypto.createHash("sha256").update(m[1]).digest("base64")+"'");
app.use(helmet({ contentSecurityPolicy: { directives: {
  defaultSrc: ["'self'"], scriptSrc: ["'self'", ...inlineHashes, "https://www.googletagmanager.com", "https://cdnjs.cloudflare.com"],
  styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://cdnjs.cloudflare.com"],
  fontSrc: ["'self'", "https://fonts.gstatic.com"], imgSrc: ["'self'", "data:", "blob:", "https:"],
  connectSrc: ["'self'", "https://*.google-analytics.com", "https://*.analytics.google.com", "https://www.googletagmanager.com", "https://nominatim.openstreetmap.org"],
  objectSrc: ["'none'"], baseUri: ["'self'"], frameAncestors: ["'self'"], formAction: ["'self'"],
  upgradeInsecureRequests: process.env.NODE_ENV === "production" ? [] : null
} } }));
app.use("/api", (_req,res,next)=>{res.set("Cache-Control","no-store");next();});
const jsonSmall = express.json({ limit: "200kb" });
const BIG_BODY = /^\/api\/(ads\/submit|me\/photo|me\/documents|my\/camps\/\d+\/media)$/;
app.use((req, res, next) => BIG_BODY.test(req.path) ? next() : jsonSmall(req, res, next));

/* ---------- ad image handling ---------- */
const AD_IMG_DIR = path.join(DATA_DIR, "ad-images");
fs.mkdirSync(AD_IMG_DIR, { recursive: true });
app.use("/ad-images", express.static(AD_IMG_DIR, { maxAge: "7d", immutable: true }));

const UPLOADS_DIR = path.join(DATA_DIR, "uploads");
const DOCS_DIR = path.join(DATA_DIR, "docs");
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(DOCS_DIR, { recursive: true });
app.use("/uploads", express.static(UPLOADS_DIR, { maxAge: "1d" }));

const AD_W = 600, AD_H = 600, AD_MAX_BYTES = 2 * 1024 * 1024;
function pngDims(buf) {
  const sig = [0x89,0x50,0x4E,0x47,0x0D,0x0A,0x1A,0x0A];
  if (buf.length < 24 || !sig.every((b,i)=>buf[i]===b)) return null;
  if (buf.toString("ascii", 12, 16) !== "IHDR") return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}
function jpegDims(buf) {
  if (buf.length < 4 || buf[0] !== 0xFF || buf[1] !== 0xD8) return null;
  let i = 2;
  const SOF = new Set([0xC0,0xC1,0xC2,0xC3,0xC5,0xC6,0xC7,0xC9,0xCA,0xCB,0xCD,0xCE,0xCF]);
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xFF) { i++; continue; }
    const m = buf[i+1];
    if (m === 0xFF) { i++; continue; }
    if (m === 0xD8 || m === 0x01 || (m >= 0xD0 && m <= 0xD7)) { i += 2; continue; }
    const len = buf.readUInt16BE(i+2);
    if (SOF.has(m)) return { h: buf.readUInt16BE(i+5), w: buf.readUInt16BE(i+7) };
    i += 2 + len;
  }
  return null;
}
/* Validates a data-URL upload strictly: declared type must match the actual
   file bytes, size capped, dimensions must be exactly 300x600. */
function validateAdImage(dataUrl) {
  const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
  if (!m) return { error: "Image must be a PNG or JPEG file." };
  let buf;
  try { buf = Buffer.from(m[2], "base64"); } catch { return { error: "Image data is corrupted." }; }
  if (buf.length > AD_MAX_BYTES) return { error: "Image is too large — keep it under 2 MB." };
  if (buf.length < 100) return { error: "Image data is corrupted." };
  const dims = m[1] === "png" ? pngDims(buf) : jpegDims(buf);
  if (!dims) return { error: "That file isn't a valid " + m[1].toUpperCase() + " image." };
  if (dims.w !== AD_W || dims.h !== AD_H)
    return { error: `Ad artwork must be exactly ${AD_W}×${AD_H} pixels (yours is ${dims.w}×${dims.h}).` };
  return { buf, ext: m[1] === "png" ? "png" : "jpg" };
}

/* generic image upload (photos/banners/flyers/avatars): real PNG/JPEG bytes, size-capped, any dimensions */
function validateImage(dataUrl, maxBytes) {
  const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
  if (!m) return { error: "File must be a PNG or JPEG image." };
  let buf;
  try { buf = Buffer.from(m[2], "base64"); } catch { return { error: "Image data is corrupted." }; }
  if (buf.length > maxBytes) return { error: `Image is too large — keep it under ${Math.round(maxBytes/1024/1024*10)/10} MB.` };
  if (buf.length < 100) return { error: "Image data is corrupted." };
  const dims = m[1] === "png" ? pngDims(buf) : jpegDims(buf);
  if (!dims) return { error: "That file isn't a valid " + m[1].toUpperCase() + " image." };
  return { buf, ext: m[1] === "png" ? "png" : "jpg" };
}
function saveUpload(ownerId, img) {
  const dir = path.join(UPLOADS_DIR, "org-" + ownerId);
  fs.mkdirSync(dir, { recursive: true });
  const fname = crypto.randomBytes(10).toString("hex") + "." + img.ext;
  fs.writeFileSync(path.join(dir, fname), img.buf);
  return "org-" + ownerId + "/" + fname;
}
const rmUpload = (rel) => { if (rel) { try { fs.unlinkSync(path.join(UPLOADS_DIR, rel)); } catch (e) {} } };
const rmDirAll = (dir) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {} };
function removeCampMedia(camp) {
  for (const p of JSON.parse(camp.photos || "[]")) rmUpload(p);
  rmUpload(camp.flyer); rmUpload(camp.banner);
}

const AD_ZONES = ["home", "search", "camp"];
const parseZones = (z) => { try { const a = JSON.parse(z); return Array.isArray(a) ? a.filter(x=>AD_ZONES.includes(x)) : []; } catch { return []; } };
const adPublic = (a) => ({ id: a.id, businessName: a.businessName, linkUrl: a.linkUrl,
  imageUrl: "/ad-images/" + a.imagePath, altText: a.headline || `Advertisement from ${a.businessName}` });

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
  message: { error: "Too many attempts. Please try again in 15 minutes." } });
const leadLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  message: { error: "Too many requests. Please try again shortly." } });

/* auth middleware: verifies token AND re-checks the account in the DB
   so a disabled/deleted account is locked out immediately, not at token expiry */
function auth(req, res, next) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Sign in required." });
  let payload;
  try { payload = jwt.verify(token, JWT_SECRET); }
  catch { return res.status(401).json({ error: "Session expired. Please sign in again." }); }
  const user = db.prepare("SELECT * FROM users WHERE id=?").get(payload.uid);
  if (!user) return res.status(401).json({ error: "Account no longer exists." });
  if (user.disabled) return res.status(403).json({ error: "This account has been disabled." });
  if ((payload.sv ?? -1) !== user.sessionVersion || !user.verified)
    return res.status(401).json({ error: "Session expired. Please sign in again." });
  req.user = user;
  next();
}
const adminOnly = (req, res, next) => req.user.role === "admin" ? next() : res.status(403).json({ error: "Admin access required." });
const issueToken = (u) => jwt.sign({ uid: u.id, role: u.role, sv: u.sessionVersion }, JWT_SECRET, { expiresIn: TOKEN_TTL });

/* ================= AUTH ================= */
app.post("/api/auth/register", authLimiter, async (req, res) => {
  const { email, password, organizerName, contactName, phone } = req.body || {};
  const em = str(email, 200).trim().toLowerCase();
  if (!emailOk(em)) return res.status(400).json({ error: "Please enter a valid email address." });
  if (typeof password !== "string" || password.length < 10)
    return res.status(400).json({ error: "Password must be at least 10 characters." });
  if (!str(organizerName, 200).trim()) return res.status(400).json({ error: "Organization or camp name is required." });
  const exists = db.prepare("SELECT id FROM users WHERE email=?").get(em);
  if (exists) return res.status(409).json({ error: "An account with this email already exists." });
  const hash = bcrypt.hashSync(password, BCRYPT_ROUNDS);
  const r = db.prepare("INSERT INTO users (email,passwordHash,organizerName,contactName,phone,verified) VALUES (?,?,?,?,?,0)")
    .run(em, hash, str(organizerName, 200).trim(), str(contactName, 200).trim(), str(phone, 50).trim());
  logAction({ id: Number(r.lastInsertRowid), role: "camp", organizerName: str(organizerName,200).trim() }, "account.register", `New organizer account registered: ${em}`);
  const raw = createToken(Number(r.lastInsertRowid), "verify", 24 * 60);
  try { await sendEmail(em, "Verify your Bim Kids account",
    emailShell("Confirm your email address",
      `Thanks for registering <b>${escHtml(str(organizerName,200).trim())}</b> on Bim Kids. Click below to verify your email and activate your organizer account. This link is valid for 24 hours.`,
      "Verify my email", `${APP_URL}/verify-email?token=${raw}`));
  } catch (e) { /* logged in sendEmail; account exists, they can use Resend */ }
  await notifyAdmin(
    `New organizer registered: ${str(organizerName,200).trim()} — Bim Kids`,
    `<b>${escHtml(str(organizerName,200).trim())}</b> created an organizer account. They still need to verify their email before signing in.`,
    `<b>Email:</b> ${escHtml(em)}` +
      (str(contactName,200).trim() ? `<br><b>Contact:</b> ${escHtml(str(contactName,200).trim())}` : "") +
      (str(phone,50).trim() ? `<br><b>Phone:</b> ${escHtml(str(phone,50).trim())}` : ""),
    "accounts");
  res.status(201).json({ ok: true, needsVerification: true,
    message: "Account created. Check your email for a verification link before signing in." });
});

app.post("/api/auth/login", authLimiter, (req, res) => {
  const em = str(req.body?.email, 200).trim().toLowerCase();
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const user = db.prepare("SELECT * FROM users WHERE email=?").get(em);
  // Constant-shape response: never reveal whether the email exists
  if (!user || !bcrypt.compareSync(password, user.passwordHash))
    return res.status(401).json({ error: "Invalid email or password." });
  if (user.disabled) return res.status(403).json({ error: "This account has been disabled. Contact Bim Kids." });
  if (!user.verified) return res.status(403).json({ needsVerification: true,
    error: "Please verify your email first — check your inbox for the link." });
  res.json({ token: issueToken(user), user: publicUser(user) });
});

/* ---- email verification ---- */
app.get("/api/auth/verify-email", (req, res) => {
  const row = consumeToken(String(req.query.token || ""), "verify");
  if (!row) return res.status(400).json({ error: "This verification link is invalid or has expired. Sign in to request a new one." });
  db.prepare("UPDATE users SET verified=1 WHERE id=?").run(row.userId);
  res.json({ ok: true, message: "Email verified. You can now sign in." });
});

app.post("/api/auth/resend-verification", authLimiter, async (req, res) => {
  const em = str(req.body?.email, 200).trim().toLowerCase();
  const generic = { ok: true, message: "If an unverified account exists for that email, a new link has been sent." };
  const user = db.prepare("SELECT * FROM users WHERE email=?").get(em);
  if (!user || user.verified || user.disabled) return res.json(generic); // no enumeration
  const raw = createToken(user.id, "verify", 24 * 60);
  try { await sendEmail(em, "Verify your Bim Kids account",
    emailShell("Confirm your email address",
      "Here's a fresh verification link for your Bim Kids organizer account. It's valid for 24 hours.",
      "Verify my email", `${APP_URL}/verify-email?token=${raw}`));
  } catch (e) {}
  res.json(generic);
});

/* ---- password reset ---- */
app.post("/api/auth/forgot-password", authLimiter, async (req, res) => {
  const em = str(req.body?.email, 200).trim().toLowerCase();
  const generic = { ok: true, message: "If an account exists for that email, a reset link has been sent." };
  const user = db.prepare("SELECT * FROM users WHERE email=?").get(em);
  if (!user || user.disabled) return res.json(generic); // no enumeration
  const raw = createToken(user.id, "reset", 60);
  try { await sendEmail(em, "Reset your Bim Kids password",
    emailShell("Reset your password",
      "We received a request to reset the password for your Bim Kids account. Click below to choose a new one. This link is valid for 1 hour and can be used once.",
      "Choose a new password", `${APP_URL}/reset-password?token=${raw}`));
  } catch (e) {}
  res.json(generic);
});

app.post("/api/auth/reset-password", authLimiter, (req, res) => {
  const { token, newPassword } = req.body || {};
  if (typeof newPassword !== "string" || newPassword.length < 10)
    return res.status(400).json({ error: "New password must be at least 10 characters." });
  const row = consumeToken(String(token || ""), "reset");
  if (!row) return res.status(400).json({ error: "This reset link is invalid or has expired. Request a new one." });
  // Proving control of the email also verifies it.
  db.prepare("UPDATE users SET passwordHash=?, verified=1, sessionVersion=sessionVersion+1 WHERE id=?")
    .run(bcrypt.hashSync(newPassword, BCRYPT_ROUNDS), row.userId);
  db.prepare("DELETE FROM tokens WHERE userId=?").run(row.userId); // invalidate anything outstanding
  res.json({ ok: true, message: "Password updated. You can now sign in with your new password." });
});

app.get("/api/me", auth, (req, res) => res.json({ user: publicUser(req.user) }));

app.put("/api/me", auth, (req, res) => {
  const { organizerName, contactName, phone, about } = req.body || {};
  const newOrg = str(organizerName ?? req.user.organizerName, 200).trim();
  const newAbout = "about" in (req.body || {}) ? str(about, 1500).trim() : (req.user.about || "");
  if (rejectBanned(res, newOrg, str(contactName ?? "", 200), newAbout)) return;
  // Same rule as reviews and the contact form: no links in free text.
  if (LINK_RE.test(newAbout))
    return res.status(400).json({ error: "Links aren't allowed in your About section — describe your experience in plain text." });
  const nameChanged = newOrg && newOrg !== req.user.organizerName;
  const newPhone = str(phone ?? req.user.phone, 50).trim();
  const phoneChanged = newPhone !== (req.user.phone || "");
  db.prepare("UPDATE users SET organizerName=?, contactName=?, phone=?, about=? WHERE id=?")
    .run(newOrg, str(contactName ?? req.user.contactName, 200).trim(), newPhone, newAbout, req.user.id);
  if (phoneChanged && req.user.role !== "admin" && (req.user.phoneVerified || req.user.phoneVerifyCode)) {
    db.prepare("UPDATE users SET phoneVerified=0, phoneVerifyCode=NULL, phoneVerifyRequestedAt=NULL WHERE id=?").run(req.user.id);
    logAction(req.user, "account.phone-verify", `Phone number changed to ${newPhone || "(empty)"} — Contact Verified cleared`);
  }
  if (nameChanged && req.user.role !== "admin") {
    // A name change invalidates name-linked verification: clear the Business Verified badge on their camps
    for (const c of db.prepare("SELECT id,badges,name FROM camps WHERE ownerId=?").all(req.user.id)) {
      const b = JSON.parse(c.badges || "{}");
      if (b.business) { b.business = false;
        db.prepare("UPDATE camps SET badges=?, updatedAt=datetime('now') WHERE id=?").run(JSON.stringify(b), c.id); }
    }
    db.prepare("UPDATE users SET verificationRequested=0 WHERE id=?").run(req.user.id);
    logAction(req.user, "account.rename", `Changed organization name from "${req.user.organizerName}" to "${newOrg}" — Business Verified badges cleared`);
  } else if (nameChanged) {
    logAction(req.user, "account.rename", `Changed organization name to "${newOrg}"`);
  }
  res.json({ user: publicUser(db.prepare("SELECT * FROM users WHERE id=?").get(req.user.id)),
    nameChanged: !!nameChanged });
});

/* ---- profile photo ---- */
app.post("/api/me/photo", express.json({ limit: "4mb" }), auth, (req, res) => {
  const img = validateImage(req.body?.image, 2*1024*1024);
  if (img.error) return res.status(400).json({ error: img.error });
  rmUpload(req.user.profilePhoto);
  const rel = saveUpload(req.user.id, img);
  db.prepare("UPDATE users SET profilePhoto=? WHERE id=?").run(rel, req.user.id);
  logAction(req.user, "account.photo", `Updated profile photo: ${rel}`);
  res.json({ user: publicUser(db.prepare("SELECT * FROM users WHERE id=?").get(req.user.id)) });
});

/* ---- change login email (verified via link to the NEW address) ---- */
app.post("/api/me/change-email", auth, authLimiter, async (req, res) => {
  const { password, newEmail } = req.body || {};
  if (!bcrypt.compareSync(String(password || ""), req.user.passwordHash))
    return res.status(401).json({ error: "Password is incorrect." });
  const em = str(newEmail, 200).trim().toLowerCase();
  if (!emailOk(em)) return res.status(400).json({ error: "Please enter a valid email address." });
  if (db.prepare("SELECT id FROM users WHERE email=?").get(em))
    return res.status(409).json({ error: "That email is already in use." });
  const raw = createToken(req.user.id, "email", 60, { newEmail: em });
  try { await sendEmail(em, "Confirm your new Bim Kids email",
    emailShell("Confirm your new email", `You asked to change your Bim Kids sign-in email to <b>${escHtml(em)}</b>. Click below to confirm — the change only happens after you do. This link is valid for 1 hour.`,
    "Confirm new email", `${APP_URL}/confirm-email?token=${raw}`)); } catch (e) {}
  res.json({ ok: true, message: "Check the new address for a confirmation link — your email only changes once you click it." });
});

app.post("/api/auth/confirm-email-change", authLimiter, (req, res) => {
  const row = consumeToken(String(req.body?.token || ""), "email");
  if (!row || !row.meta?.newEmail) return res.status(400).json({ error: "This link is invalid or has expired." });
  if (db.prepare("SELECT id FROM users WHERE email=?").get(row.meta.newEmail))
    return res.status(409).json({ error: "That email is already in use." });
  const u = db.prepare("SELECT * FROM users WHERE id=?").get(row.userId);
  db.prepare("UPDATE users SET email=?, verified=1, sessionVersion=sessionVersion+1 WHERE id=?").run(row.meta.newEmail, row.userId);
  logAction(u, "account.email", `Changed login email to ${row.meta.newEmail}`);
  res.json({ ok: true, message: "Email updated. Sign in with your new address from now on." });
});

/* ---- self-delete: password + typed DELETE + emailed confirmation link ---- */
app.post("/api/me/request-delete", auth, authLimiter, async (req, res) => {
  const { password, confirm } = req.body || {};
  if (!bcrypt.compareSync(String(password || ""), req.user.passwordHash))
    return res.status(401).json({ error: "Password is incorrect." });
  if (String(confirm) !== "DELETE") return res.status(400).json({ error: 'Please type DELETE exactly to confirm.' });
  if (req.user.role === "admin") return res.status(400).json({ error: "Admin accounts can't self-delete." });
  const raw = createToken(req.user.id, "delete", 60);
  try { await sendEmail(req.user.email, "Confirm account deletion — Bim Kids",
    emailShell("Confirm account deletion", `You asked to permanently delete your Bim Kids organizer account and all of its listings. This cannot be undone. If you're sure, click below within 1 hour. If you didn't request this, change your password immediately.`,
    "Permanently delete my account", `${APP_URL}/confirm-delete?token=${raw}`)); } catch (e) {}
  res.json({ ok: true, message: "Check your email for a final confirmation link — nothing is deleted until you click it." });
});

app.post("/api/auth/confirm-delete", authLimiter, async (req, res) => {
  const row = consumeToken(String(req.body?.token || ""), "delete");
  if (!row) return res.status(400).json({ error: "This link is invalid or has expired." });
  const u = db.prepare("SELECT * FROM users WHERE id=?").get(row.userId);
  if (!u || u.role === "admin") return res.status(400).json({ error: "Account can't be deleted this way." });
  for (const c of db.prepare("SELECT * FROM camps WHERE ownerId=?").all(u.id)) removeCampMedia(c);
  rmDirAll(path.join(UPLOADS_DIR, "org-" + u.id));
  rmDirAll(path.join(DOCS_DIR, "org-" + u.id));
  logAction(u, "account.delete", `Account self-deleted (${u.email}) with all listings`);
  db.prepare("DELETE FROM users WHERE id=?").run(u.id);
  try { await sendEmail(u.email, "Your Bim Kids account has been deleted",
    emailShell("Account deleted", `Your Bim Kids account and its listings have been permanently deleted, as you requested. Thanks for having been part of Bim Kids — you're welcome back any time.`,
    "Visit Bim Kids", APP_URL)); } catch (e) {}
  res.json({ ok: true, message: "Your account has been permanently deleted." });
});

/* ---- documents (private: served only to owner/admin) + verification requests ---- */
app.post("/api/me/documents", express.json({ limit: "8mb" }), auth, (req, res) => {
  const label = str(req.body?.label, 120).trim();
  if (!label) return res.status(400).json({ error: "Please describe the document (e.g. First Aid certificate)." });
  const m = /^data:(application\/pdf|image\/png|image\/jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body?.file || ""));
  if (!m) return res.status(400).json({ error: "Documents must be PDF, PNG or JPEG." });
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > 5*1024*1024) return res.status(400).json({ error: "Keep documents under 5 MB." });
  if (m[1] !== "application/pdf") {
    const dims = m[1] === "image/png" ? pngDims(buf) : jpegDims(buf);
    if (!dims) return res.status(400).json({ error: "That file isn't a valid image." });
  } else if (buf.slice(0,5).toString() !== "%PDF-") return res.status(400).json({ error: "That file isn't a valid PDF." });
  const dir = path.join(DOCS_DIR, "org-" + req.user.id);
  fs.mkdirSync(dir, { recursive: true });
  const ext = m[1] === "application/pdf" ? "pdf" : m[1] === "image/png" ? "png" : "jpg";
  const fname = crypto.randomBytes(10).toString("hex") + "." + ext;
  fs.writeFileSync(path.join(dir, fname), buf);
  const orig = str(req.body?.filename, 200).trim() || ("document." + ext);
  db.prepare("INSERT INTO documents (userId,label,filename,mime,originalName) VALUES (?,?,?,?,?)")
    .run(req.user.id, label, fname, m[1], orig);
  logAction(req.user, "account.document", `Uploaded document "${label}" (${orig}): org-${req.user.id}/${fname}`);
  res.status(201).json({ ok: true, message: `"${orig}" uploaded — it's now on file, pending review.` });
});

app.get("/api/me/documents", auth, (req, res) =>
  res.json({ documents: db.prepare("SELECT id,label,mime,createdAt,originalName,verified FROM documents WHERE userId=? ORDER BY id DESC").all(req.user.id) }));

function sendDocument(res, doc) {
  const p = path.join(DOCS_DIR, "org-" + doc.userId, doc.filename);
  if (!fs.existsSync(p)) return res.status(404).json({ error: "File missing." });
  res.setHeader("Content-Type", doc.mime);
  res.setHeader("Content-Disposition", `inline; filename="${doc.label.replace(/[^a-z0-9 ._-]/gi,"")}.${doc.filename.split(".").pop()}"`);
  fs.createReadStream(p).pipe(res);
}
app.get("/api/me/documents/:id/file", auth, (req, res) => {
  const doc = db.prepare("SELECT * FROM documents WHERE id=? AND userId=?").get(Number(req.params.id), req.user.id);
  if (!doc) return res.status(404).json({ error: "Document not found." });
  sendDocument(res, doc);
});
app.delete("/api/me/documents/:id", auth, (req, res) => {
  const doc = db.prepare("SELECT * FROM documents WHERE id=? AND userId=?").get(Number(req.params.id), req.user.id);
  if (!doc) return res.status(404).json({ error: "Document not found." });
  try { fs.unlinkSync(path.join(DOCS_DIR, "org-" + doc.userId, doc.filename)); } catch (e) {}
  db.prepare("DELETE FROM documents WHERE id=?").run(doc.id);
  logAction(req.user, "account.document", `Deleted document "${doc.label}"${doc.verified ? " — it was verified; the CPR badge is removed if no other verified document remains" : ""}`);
  res.json({ ok: true });
});

/* ---- phone (Contact Verified) verification ----
   Flow: organizer requests → three random words are emailed to their verified
   address → the Bim Kids team calls the listed number and asks for the words →
   admin marks the phone verified. Changing the phone number clears it. */
const VERIFY_WORDS = ("mango,palm,reef,breeze,coral,turtle,anchor,island,sunrise,harbour,cricket,kite,"
  + "lantern,pebble,meadow,canoe,compass,garden,violet,amber,cedar,willow,falcon,dolphin,"
  + "market,bridge,candle,silver,cotton,melody,harvest,spring,summit,valley,tulip,maple").split(",");
const threeWords = () => {
  const pick = () => VERIFY_WORDS[crypto.randomInt(VERIFY_WORDS.length)];
  const set = new Set(); while (set.size < 3) set.add(pick());
  return [...set].join(" ");
};

app.post("/api/me/request-phone-verification", auth, authLimiter, async (req, res) => {
  if (req.user.role === "admin") return res.status(400).json({ error: "Admin accounts don't need phone verification." });
  if (!String(req.user.phone || "").trim())
    return res.status(400).json({ error: "Add a phone number to your account first, then request verification." });
  if (req.user.phoneVerified) return res.status(409).json({ error: "Your phone number is already verified." });
  // One request per 3 days — the team calls manually, so repeated requests just pile up.
  if (req.user.phoneVerifyRequestedAt) {
    const elapsed = Date.now() - Date.parse(req.user.phoneVerifyRequestedAt);
    const wait = 3 * 24 * 60 * 60 * 1000 - elapsed;
    if (wait > 0) {
      const days = Math.ceil(wait / (24 * 60 * 60 * 1000));
      return res.status(429).json({ error: `You've already requested verification recently — the Bim Kids team will call you. You can request again in ${days} day${days === 1 ? "" : "s"}.` });
    }
  }
  const code = threeWords();
  db.prepare("UPDATE users SET phoneVerifyCode=?, verificationRequested=1, phoneVerifyRequestedAt=datetime('now') WHERE id=?").run(code, req.user.id);
  logAction(req.user, "account.phone-verify", `Requested phone verification for ${req.user.phone}`);
  try { await sendEmail(req.user.email, "Your Bim Kids phone verification words",
    emailShell("Phone verification", `The Bim Kids team will call you at <b>${escHtml(req.user.phone)}</b> to confirm it's really you. When we call, read us these three words:<br><br><span style="font-size:22px;font-weight:700;letter-spacing:.04em">${code}</span><br><br>Keep them handy — they're only sent to this email address.`,
    "Visit Bim Kids", APP_URL)); } catch (e) {}
  res.json({ ok: true, message: "Check your email — we've sent you three words. When the Bim Kids team calls your listed number, read them out to complete verification." });
});

app.put("/api/me/password", auth, authLimiter, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!bcrypt.compareSync(String(currentPassword || ""), req.user.passwordHash))
    return res.status(401).json({ error: "Current password is incorrect." });
  if (typeof newPassword !== "string" || newPassword.length < 10)
    return res.status(400).json({ error: "New password must be at least 10 characters." });
  db.prepare("UPDATE users SET passwordHash=?, sessionVersion=sessionVersion+1 WHERE id=?").run(bcrypt.hashSync(newPassword, BCRYPT_ROUNDS), req.user.id);
  db.prepare("DELETE FROM tokens WHERE userId=? AND purpose='reset'").run(req.user.id);
  const freshUser = db.prepare("SELECT * FROM users WHERE id=?").get(req.user.id);
  res.json({ ok: true, token: issueToken(freshUser), user: publicUser(freshUser) });
});

/* ================= PUBLIC CAMPS + LEADS ================= */
app.get("/api/camps", (req, res) => {
  const includeEnded = req.query.includeEnded === "1";
  const rows = db.prepare(
    `SELECT c.*, ${OWNER_JOIN_COLS} FROM camps c JOIN users u ON u.id=c.ownerId
     WHERE ${CAMP_PUBLIC_WHERE}${includeEnded ? "" : ` AND ${CAMP_CURRENT_WHERE}`}
     ORDER BY c.featured DESC, c.name`
  ).all(...(includeEnded ? [] : [localDay()]));
  res.json({ camps: rows.map(publicCamp) });
});

app.get("/api/camps/slug/:slug", (req, res) => {
  const r = db.prepare(
    `SELECT c.*, ${OWNER_JOIN_COLS} FROM camps c JOIN users u ON u.id=c.ownerId WHERE c.slug=? AND ${CAMP_PUBLIC_WHERE}`
  ).get(String(req.params.slug));
  if (!r) return res.status(404).json({ error: "Camp not found." });
  res.json({ camp: publicCamp(r) });
});

/* Up to 3 other published camps in the same category, for the bottom of a
   listing. Featured first, then by unique views in the last 30 days. Ended
   camps never appear. Raw view counts are NOT exposed — only the ordering. */
app.get("/api/camps/:id/similar", (req, res) => {
  const camp = visibleCamp(req.params.id);
  if (!camp) return res.status(404).json({ error: "Camp not found." });
  const today = localDay();
  const rows = db.prepare(`SELECT c.*, ${OWNER_JOIN_COLS},
      (SELECT COUNT(*) FROM analytics_events a WHERE a.kind='camp' AND a.target=CAST(c.id AS TEXT) AND a.day >= date('now','-30 days')) AS v30
    FROM camps c JOIN users u ON u.id=c.ownerId
    WHERE ${CAMP_PUBLIC_WHERE} AND c.id<>? AND c.category=? AND ${CAMP_CURRENT_WHERE}
    ORDER BY c.featured DESC, v30 DESC, c.name LIMIT 3`).all(camp.id, camp.category, today);
  res.json({ camps: rows.map(r => { const c = publicCamp(r); delete c.v30; return c; }) });
});

app.get("/api/camps/:id", (req, res) => {
  const r = db.prepare(
    `SELECT c.*, ${OWNER_JOIN_COLS} FROM camps c JOIN users u ON u.id=c.ownerId WHERE c.id=? AND ${CAMP_PUBLIC_WHERE}`
  ).get(Number(req.params.id));
  if (!r) return res.status(404).json({ error: "Camp not found." });
  res.json({ camp: publicCamp(r) });
});

app.get("/api/organizers/:id", (req, res) => {
  const u = db.prepare("SELECT * FROM users WHERE id=? AND disabled=0 AND role='camp'").get(Number(req.params.id));
  if (!u) return res.status(404).json({ error: "Organizer not found." });
  // Unclaimed seed accounts aren't real profiles — nobody has verified or written
  // anything about them, and their details came from a flyer, not the organizer.
  if (!u.claimed) return res.status(404).json({ error: "Organizer not found." });
  const camps = db.prepare(
    `SELECT c.*, ${OWNER_JOIN_COLS} FROM camps c JOIN users u ON u.id=c.ownerId WHERE c.ownerId=? AND ${CAMP_PUBLIC_WHERE} ORDER BY c.name`
  ).all(u.id);
  const verifiedDocs = db.prepare("SELECT COUNT(*) n FROM documents WHERE userId=? AND verified=1").get(u.id).n || 0;
  res.json({ organizer: {
    id: u.id, organizerName: u.organizerName, contactName: u.contactName,
    about: u.about || "",
    profilePhoto: u.profilePhoto ? "/uploads/" + u.profilePhoto : null,
    memberSince: u.createdAt, verified: !!u.verified,
    // Derived from account state, never self-assigned — same rule as camp badges.
    badges: { contact: !!u.phoneVerified, firstaid: verifiedDocs > 0 },
  }, camps: camps.map(publicCamp) });
});

app.post("/api/leads", leadLimiter, async (req, res) => {
  const { campId, name, email, phone, childrenCount, ages, message } = req.body || {};
  const camp = db.prepare(`SELECT c.*, u.email AS ownerEmail, u.verified AS ownerVerified,
    u.claimed AS ownerClaimed, u.seedContactEmail AS ownerSeedEmail, u.role AS ownerRole,
    u.phone AS ownerPhone, u.phoneVerified AS ownerPhoneVerified
    FROM camps c JOIN users u ON u.id=c.ownerId WHERE c.id=? AND ${CAMP_PUBLIC_WHERE}`).get(Number(campId));
  if (!camp) return res.status(404).json({ error: "Camp not found." });

  // The organizer's preferred contact method decides where this goes.
  const cm = contactMethodFor(camp);
  if (!cm.method)
    return res.status(403).json({ error: "This camp isn't accepting requests through Bim Kids yet — please use the contact details in the listing." });
  const claimedTarget = cm.method === "email" && camp.ownerClaimed ? camp.ownerEmail : "";
  const seedTarget = cm.method === "email" && !camp.ownerClaimed ? camp.ownerSeedEmail : "";

  if (!str(name, 200).trim() || !emailOk(str(email, 200).trim().toLowerCase()))
    return res.status(400).json({ error: "Name and a valid email are required." });
  if (rejectBanned(res, str(name, 200), str(message, 2000))) return;
  const nKids = ["1","2","3","4","5+"].includes(String(childrenCount)) ? String(childrenCount) : "1";
  if (ages !== undefined && (!Array.isArray(ages) || ages.length > 5 || ages.some(a => !Number.isInteger(a) || a < 0 || a > 19)))
    return res.status(400).json({ error: "Children's ages must be whole numbers from 0 to 19." });
  const ageList = ages || [];
  const childAge = `${nKids} child${nKids==="1"?"":"ren"}${ageList.length ? ", ages " + ageList.join(", ") : ""}`;
  db.prepare("INSERT INTO leads (campId,name,email,phone,childAge,message) VALUES (?,?,?,?,?,?)")
    .run(camp.id, str(name, 200).trim(), str(email, 200).trim().toLowerCase(),
         str(phone, 50).trim(), childAge, str(message, 2000).trim());

  const pName = str(name,200).trim(), pEmail = str(email,200).trim().toLowerCase(), pPhone = str(phone,50).trim();
  const enquiryBlock = `<b>${escHtml(pName)}</b> (${escHtml(pEmail)}${pPhone ? ", " + escHtml(pPhone) : ""}) asked about <b>${escHtml(camp.name)}</b>.<br><br><b>Children:</b> ${escHtml(childAge)}<br><b>Message:</b> ${escHtml(str(message,2000).trim() || "—").replace(/\n/g,"<br>")}`;

  // No admin email per enquiry — deliberately noisy at volume. Enquiries are
  // recorded as leads and reviewed in the Leads tab of the admin console.

  if (cm.method === "whatsapp") {
    // Same content as the email version, formatted for a WhatsApp message the
    // parent sends from their own account. Unclaimed camps get the claim note.
    const listingUrl = `${APP_URL}/camps/${camp.slug}`;
    const msg = str(message, 2000).trim();
    let text = `Hi, I'm interested in ${camp.name} (via Bim Kids).\n\n` +
      `Name: ${pName}\nEmail: ${pEmail}${pPhone ? `\nPhone: ${pPhone}` : ""}\n` +
      `Children: ${childAge}` + (msg ? `\nMessage: ${msg}` : "") +
      `\n\nListing: ${listingUrl}`;
    if (!camp.ownerClaimed) {
      text += `\n\nQ: Why am I getting this message?\nA: Your camp flyer was picked up by our team and added to the Bim Kids directory. You can claim your camp listing for free here: ${listingUrl} — claiming your listing allows you to manage all the details and enquiries within the platform.`;
    }
    return res.status(201).json({ ok: true, whatsapp: { number: cm.wa, text } });
  }

  let delivery;
  if (seedTarget) {
    // The camp hasn't claimed its Bim Kids listing yet. Send the enquiry to their
    // directory email AND invite them to claim the listing to manage it themselves.
    const listingUrl = `${APP_URL}/camps/${camp.slug}`;
    try { delivery = await sendEmail(seedTarget, `A parent enquired about ${camp.name} — via Bim Kids`,
      emailShell("You have a new enquiry on Bim Kids",
        `${enquiryBlock}<br><br>Please reply to the parent above directly.<br><br>—<br><b>Q: Why am I getting this email?</b><br>A: Your camp flyer was picked up by our team and added to the directory. You can claim your camp listing for free by clicking here: <a href="${listingUrl}">${listingUrl}</a>. Claiming your listing allows you to manage all the details and enquiries within the platform.`,
        "Claim your listing", listingUrl), pEmail); } catch (e) {}
  } else {
    try { delivery = await sendEmail(claimedTarget, `New enquiry: ${camp.name} — via Bim Kids`,
      emailShell("New parent enquiry", `${enquiryBlock}<br><br>Please reply to the parent directly.`,
        "View your listings", APP_URL), pEmail); } catch (e) {}
  }
  res.status(201).json({ ok: true, delivery: delivery?.status || "queued" });
});

/* ================= OWNER / ADMIN CAMP MANAGEMENT ================= */
app.get("/api/my/camps", auth, (req, res) => {
  const rows = req.user.role === "admin"
    ? db.prepare(`SELECT c.*, ${OWNER_JOIN_COLS} FROM camps c JOIN users u ON u.id=c.ownerId ORDER BY c.featured DESC, c.name`).all()
    : db.prepare(`SELECT c.*, ${OWNER_JOIN_COLS} FROM camps c JOIN users u ON u.id=c.ownerId WHERE c.ownerId=? ORDER BY c.name`).all(req.user.id);
  res.json({ camps: rows.map(rowToCamp) });
});

app.post("/api/my/camps", auth, (req, res) => {
  const isAdmin = req.user.role === "admin";
  const s = sanitizeCampInput(req.body || {}, { allowTrust: isAdmin });
  if (!isAdmin) { delete s.organizer; delete s.lead; } // organizer identity always comes from the account
  if (!s.name || !s.name.trim()) return res.status(400).json({ error: "Camp name is required." });
  if (rejectBanned(res, s.name, s.subtitle, s.descr, s.day, s.bring, s.area, s.address, s.dates, s.weeks, s.grp, s.organizer, s.lead)) return;
  if (s.dateError) return res.status(400).json({ error: s.dateError });
  if (s.endDate && s.endDate < localDay())
    return res.status(400).json({ error: "The end date is in the past — please set dates for an upcoming camp." });
  // WhatsApp as preferred contact needs a verified phone on the owning account.
  if (s.preferredContact === "whatsapp" && !isAdmin && !(req.user.phoneVerified && waDigits(req.user.phone)))
    return res.status(400).json({ error: "Verify your phone number first to choose WhatsApp as your contact method." });
  const slug = uniqueSlug(s.name.trim());
  const r = db.prepare(`INSERT INTO camps
    (ownerId,featured,name,category,subtitle,organizer,lead,ageMin,ageMax,parish,area,price,priceUnit,dates,weeks,grp,descr,day,bring,badges,slug,startDate,endDate,requiresMedia,published,address,season,preferredContact)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run((()=>{
      // Admin-created camps get their own unclaimed, claimable account — the
      // admin account itself never owns listings. Organizers own their camps.
      if (!isAdmin) return req.user.id;
      const contactsFile = path.join(__dirname, "seed-contacts.json");
      const contacts = fs.existsSync(contactsFile) ? JSON.parse(fs.readFileSync(contactsFile, "utf8")) : {};
      return createSeedAccount({ name: s.name.trim(), organizer: s.organizer || s.name.trim(), lead: s.lead || "" }, contacts[s.name.trim()] || {});
    })(), s.featured || 0, s.name.trim(), s.category || "Multi-Activity", s.subtitle || "",
      isAdmin ? (s.organizer || req.user.organizerName) : req.user.organizerName,
      isAdmin ? (s.lead || req.user.contactName) : (req.user.contactName || req.user.organizerName),
      s.ageMin ?? 5, s.ageMax ?? 12, s.parish || "St. Michael", s.area || "",
      "price" in s ? s.price : null, s.priceUnit || "week", s.dates || "", s.weeks || "", s.grp || "",
      s.descr || "", s.day || "", s.bring || "", s.badges || "{}",
      slug, s.startDate || null, s.endDate || null, 0, // media recommended, never required
      "published" in s ? s.published : (isAdmin ? 1 : 0), // organizer camps start as drafts
      s.address || "", s.season || "summer", s.preferredContact || "");
  const camp = db.prepare("SELECT * FROM camps WHERE id=?").get(r.lastInsertRowid);
  logAction(req.user, "camp.create", `Created camp "${camp.name}" (#${camp.id})`);
  res.status(201).json({ camp: ownedCampResult(camp.id) });
});

function ownedCampResult(id) {
  return rowToCamp(db.prepare(`SELECT c.*, ${OWNER_JOIN_COLS} FROM camps c JOIN users u ON u.id=c.ownerId WHERE c.id=?`).get(id));
}
function visibleCamp(id) {
  return db.prepare(`SELECT c.*, ${OWNER_JOIN_COLS} FROM camps c JOIN users u ON u.id=c.ownerId WHERE c.id=? AND ${CAMP_PUBLIC_WHERE}`).get(Number(id));
}
function loadOwnedCamp(req, res) {
  const camp = db.prepare("SELECT * FROM camps WHERE id=?").get(Number(req.params.id));
  if (!camp) { res.status(404).json({ error: "Camp not found." }); return null; }
  if (req.user.role !== "admin" && camp.ownerId !== req.user.id) {
    res.status(403).json({ error: "You can only manage your own camps." }); return null;
  }
  return camp;
}

app.put("/api/my/camps/:id", auth, (req, res) => {
  const camp = loadOwnedCamp(req, res); if (!camp) return;
  const isAdmin = req.user.role === "admin";
  const s = sanitizeCampInput(req.body || {}, { allowTrust: isAdmin });
  if (!isAdmin) { delete s.organizer; delete s.lead; } // organizer identity always comes from the account
  if ("name" in s && !s.name.trim()) return res.status(400).json({ error: "Camp name cannot be empty." });
  if (rejectBanned(res, s.name, s.subtitle, s.descr, s.day, s.bring, s.area, s.address, s.dates, s.weeks, s.grp, s.organizer, s.lead)) return;
  if (s.dateError) return res.status(400).json({ error: s.dateError });
  delete s.dateError;
  // If the organizer is *changing* the end date, it must not be in the past.
  // (Leaving an already-ended camp's date untouched while editing other fields is fine.)
  if ("endDate" in s && s.endDate && s.endDate !== camp.endDate &&
      s.endDate < localDay())
    return res.status(400).json({ error: "The end date is in the past — please set dates for an upcoming camp." });
  if (s.preferredContact === "whatsapp") {
    const owner = db.prepare("SELECT phone, phoneVerified, claimed FROM users WHERE id=?").get(camp.ownerId);
    if (owner?.claimed && !(owner.phoneVerified && waDigits(owner.phone)))
      return res.status(400).json({ error: "Verify your phone number first to choose WhatsApp as your contact method." });
  }
  const merged = { ...camp, ...s, badges: s.badges ?? camp.badges, price: "price" in s ? s.price : camp.price,
    startDate: "startDate" in s ? s.startDate : camp.startDate, endDate: "endDate" in s ? s.endDate : camp.endDate,
    published: "published" in s ? s.published : camp.published,
    address: "address" in s ? s.address : camp.address,
    season: "season" in s ? s.season : (camp.season || "summer"),
    preferredContact: "preferredContact" in s ? s.preferredContact : (camp.preferredContact || "") };
  if (merged.startDate && merged.endDate && merged.endDate < merged.startDate)
    return res.status(400).json({ error: "The end date can't be before the start date." });
  db.prepare(`UPDATE camps SET featured=?,name=?,category=?,subtitle=?,organizer=?,lead=?,ageMin=?,ageMax=?,
    parish=?,area=?,price=?,priceUnit=?,dates=?,weeks=?,grp=?,descr=?,day=?,bring=?,badges=?,startDate=?,endDate=?,published=?,address=?,season=?,preferredContact=?,updatedAt=datetime('now') WHERE id=?`)
    .run(merged.featured ? 1 : 0, merged.name, merged.category, merged.subtitle, merged.organizer, merged.lead,
      merged.ageMin, merged.ageMax, merged.parish, merged.area, merged.price, merged.priceUnit,
      merged.dates, merged.weeks, merged.grp, merged.descr, merged.day, merged.bring, merged.badges,
      merged.startDate, merged.endDate, merged.published ? 1 : 0, merged.address || "", merged.season, merged.preferredContact, camp.id);
  const changed = Object.keys(s).filter(k => k !== "badges" || isAdmin).join(", ") || "nothing";
  logAction(req.user, "camp.update", `Updated camp "${merged.name}" (#${camp.id}): ${changed}`);
  res.json({ camp: ownedCampResult(camp.id) });
});

/* ---- camp media: photos (max 10, 2MB each), flyer (3MB), banner (2MB) ---- */
app.post("/api/my/camps/:id/media", express.json({ limit: "6mb" }), auth, (req, res) => {
  const camp = loadOwnedCamp(req, res); if (!camp) return;
  const kind = String(req.body?.kind || "");
  if (!["photo","flyer","banner"].includes(kind)) return res.status(400).json({ error: "Unknown media kind." });
  const img = validateImage(req.body?.image, kind === "flyer" ? 3*1024*1024 : 2*1024*1024);
  if (img.error) return res.status(400).json({ error: img.error });
  if (kind === "photo") {
    const photos = JSON.parse(camp.photos || "[]");
    if (photos.length >= 10) return res.status(400).json({ error: "Maximum of 10 photos per camp — remove one first." });
    photos.push(saveUpload(camp.ownerId, img));
    db.prepare("UPDATE camps SET photos=?, updatedAt=datetime('now') WHERE id=?").run(JSON.stringify(photos), camp.id);
    logAction(req.user, "camp.media", `Uploaded photo to "${camp.name}" (#${camp.id}): ${photos[photos.length-1]}`);
  } else {
    const old = kind === "flyer" ? camp.flyer : camp.banner;
    rmUpload(old);
    const rel = saveUpload(camp.ownerId, img);
    db.prepare(`UPDATE camps SET ${kind}=?, updatedAt=datetime('now') WHERE id=?`).run(rel, camp.id);
    logAction(req.user, "camp.media", `Uploaded ${kind} for "${camp.name}" (#${camp.id}): ${rel}`);
  }
  res.json({ camp: ownedCampResult(camp.id) });
});

app.delete("/api/my/camps/:id/media", auth, (req, res) => {
  const camp = loadOwnedCamp(req, res); if (!camp) return;
  const kind = String(req.query?.kind || req.body?.kind || "");
  if (kind === "photo") {
    const file = String(req.query?.file || req.body?.file || "").replace(/^\/uploads\//, "");
    const photos = JSON.parse(camp.photos || "[]");
    if (!photos.includes(file)) return res.status(404).json({ error: "Photo not found on this camp." });
    rmUpload(file);
    db.prepare("UPDATE camps SET photos=?, updatedAt=datetime('now') WHERE id=?")
      .run(JSON.stringify(photos.filter(p => p !== file)), camp.id);
    logAction(req.user, "camp.media", `Deleted photo from "${camp.name}" (#${camp.id}): ${file}`);
  } else if (kind === "flyer" || kind === "banner") {
    rmUpload(kind === "flyer" ? camp.flyer : camp.banner);
    db.prepare(`UPDATE camps SET ${kind}='', updatedAt=datetime('now') WHERE id=?`).run(camp.id);
    logAction(req.user, "camp.media", `Removed ${kind} from "${camp.name}" (#${camp.id})`);
  } else return res.status(400).json({ error: "Unknown media kind." });
  res.json({ camp: ownedCampResult(camp.id) });
});

app.put("/api/my/camps/:id/photo-order", auth, (req, res) => {
  const camp = loadOwnedCamp(req, res); if (!camp) return;
  const current = JSON.parse(camp.photos || "[]");
  const wanted = Array.isArray(req.body?.photos) ? req.body.photos.map(p => String(p).replace(/^\/uploads\//, "")) : [];
  if (wanted.length !== current.length || new Set(wanted).size !== wanted.length || !wanted.every(p => current.includes(p)))
    return res.status(400).json({ error: "Photo order must contain exactly the existing photos." });
  db.prepare("UPDATE camps SET photos=?, updatedAt=datetime('now') WHERE id=?").run(JSON.stringify(wanted), camp.id);
  logAction(req.user, "camp.media", `Reordered photos on "${camp.name}" (#${camp.id})`);
  res.json({ camp: ownedCampResult(camp.id) });
});

app.delete("/api/my/camps/:id", auth, (req, res) => {
  const camp = loadOwnedCamp(req, res); if (!camp) return;
  removeCampMedia(camp);
  db.prepare("DELETE FROM camps WHERE id=?").run(camp.id);
  logAction(req.user, "camp.delete", `Deleted camp "${camp.name}" (#${camp.id})`);
  res.json({ ok: true });
});

app.get("/api/my/leads", auth, (req, res) => {
  const rows = req.user.role === "admin"
    ? db.prepare(`SELECT l.*, c.name AS campName, c.organizer AS campOrganizer, uo.claimed AS ownerClaimed
        FROM leads l JOIN camps c ON c.id=l.campId JOIN users uo ON uo.id=c.ownerId ORDER BY l.id DESC`).all()
    : db.prepare(`SELECT l.*, c.name AS campName, c.organizer AS campOrganizer
        FROM leads l JOIN camps c ON c.id=l.campId WHERE c.ownerId=? ORDER BY l.id DESC`).all(req.user.id);
  res.json({ leads: rows });
});

// Mark a single enquiry done / not-done (owner of the camp, or admin).
app.patch("/api/my/leads/:id", auth, (req, res) => {
  const lead = db.prepare(`SELECT l.*, c.ownerId FROM leads l JOIN camps c ON c.id=l.campId WHERE l.id=?`).get(Number(req.params.id));
  if (!lead) return res.status(404).json({ error: "Enquiry not found." });
  if (req.user.role !== "admin" && lead.ownerId !== req.user.id) return res.status(403).json({ error: "Not your enquiry." });
  const done = !!req.body?.done;
  db.prepare("UPDATE leads SET doneAt=? WHERE id=?").run(done ? new Date().toISOString() : null, lead.id);
  res.json({ ok: true, done });
});

// Mark all of the current user's enquiries done (admin: all enquiries).
app.post("/api/my/leads/mark-all-done", auth, (req, res) => {
  if (req.user.role === "admin")
    db.prepare("UPDATE leads SET doneAt=datetime('now') WHERE doneAt IS NULL").run();
  else
    db.prepare(`UPDATE leads SET doneAt=datetime('now') WHERE doneAt IS NULL AND campId IN (SELECT id FROM camps WHERE ownerId=?)`).run(req.user.id);
  res.json({ ok: true });
});

/* ================= RECOMMENDATIONS =================
   A one-tap "Parent Recommended" signal, deliberately separate from written
   reviews. Positive-only by design: there is no way to leave a negative mark,
   so the worst-case abuse is inflated praise rather than a public accusation.
   One recommendation per IP per camp; tapping again removes it. */
const recommendLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 60, standardHeaders: false, legacyHeaders: false });

const recommendCount = (campId) =>
  db.prepare("SELECT COUNT(*) n FROM recommendations WHERE campId=?").get(campId).n || 0;

// How many separate browsers on one network may recommend the same camp. High
// enough for a real household, school run or office; low enough that clearing
// browser storage repeatedly stops paying off.
const MAX_RECS_PER_IP_PER_CAMP = 5;

app.post("/api/camps/:id/recommend", recommendLimiter, (req, res) => {
  const camp = visibleCamp(req.params.id);
  if (!camp) return res.status(404).json({ error: "Camp not found." });
  if (camp.reviewsOff) return res.status(403).json({ error: "Recommendations are turned off for this listing." });

  const vid = String(req.body?.vid || "");
  if (!/^[a-f0-9]{16,48}$/.test(vid))
    return res.status(400).json({ error: "Couldn't identify your browser — please enable storage and try again." });

  const ip = clientIp(req);
  const existing = db.prepare("SELECT id FROM recommendations WHERE campId=? AND visitorId=?").get(camp.id, vid);
  if (existing) {
    // Tapping again undoes it — a mis-tap shouldn't be permanent.
    db.prepare("DELETE FROM recommendations WHERE id=?").run(existing.id);
    return res.json({ ok: true, recommended: false, count: recommendCount(camp.id) });
  }

  // The IP is no longer a hard gate (shared mobile/office networks would block
  // real parents) — it's a ceiling on how many browsers one network may use.
  const fromThisIp = db.prepare("SELECT COUNT(*) n FROM recommendations WHERE campId=? AND ip=?").get(camp.id, ip).n;
  if (fromThisIp >= MAX_RECS_PER_IP_PER_CAMP)
    return res.status(429).json({ error: "This camp has already been recommended several times from your network." });

  db.prepare("INSERT INTO recommendations (campId, ip, visitorId) VALUES (?,?,?)").run(camp.id, ip, vid);
  res.status(201).json({ ok: true, recommended: true, count: recommendCount(camp.id) });
});

// Which camps has THIS browser recommended? Keyed on the browser identity so the
// star shows correctly even when several people share one network.
app.get("/api/recommendations/mine", (req, res) => {
  const vid = String(req.query.vid || "");
  if (!/^[a-f0-9]{16,48}$/.test(vid)) return res.json({ campIds: [] });
  const rows = db.prepare("SELECT campId FROM recommendations WHERE visitorId=?").all(vid);
  res.json({ campIds: rows.map(r => r.campId) });
});

/* ================= REVIEWS =================
   Public, no-account reviews. A reviewer verifies one email (click link) and the
   review goes live instantly — abuse is bounded by: email verification, an email
   ban list, IP + email cooldowns, the profanity filter, and a public Report
   button for post-hoc moderation. Email is stored privately (admin-only). */
const REVIEW_COOLDOWN_MS = 24 * 3600 * 1000;             // one review per email per day
const reviewLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  message: { error: "Too many review attempts — please try again later." } });
const clientIp = (req) => (req.ip || "").replace(/^::ffff:/, "") || "0.0.0.0";
const LINK_RE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|bb|co|shop|link)\b)/i;

function reviewStats(campId) {
  const r = db.prepare("SELECT COUNT(*) n FROM reviews WHERE campId=? AND status='published'").get(campId);
  return { count: r.n || 0, recommendCount: recommendCount(campId) };
}
function publicReview(r) {
  return { id: r.id, displayName: r.displayName, body: r.body,
    reply: r.reply || "", repliedAt: r.repliedAt || null, createdAt: r.publishedAt || r.createdAt };
}

// Submit a review — enters as pending until the email link is clicked.
app.post("/api/camps/:id/reviews", reviewLimiter, async (req, res) => {
  const camp = visibleCamp(req.params.id);
  if (!camp) return res.status(404).json({ error: "Camp not found." });
  if (camp.reviewsOff) return res.status(403).json({ error: "Reviews are turned off for this listing." });

  const email = str(req.body?.email, 200).trim().toLowerCase();
  const displayName = str(req.body?.displayName, 60).trim();
  const body = str(req.body?.body, 2000).trim();
  if (!emailOk(email)) return res.status(400).json({ error: "Please enter a valid email address." });
  if (!displayName) return res.status(400).json({ error: "Please add a display name." });
  if (!body) return res.status(400).json({ error: "Please write your review." });
  if (LINK_RE.test(body) || LINK_RE.test(displayName)) return res.status(400).json({ error: "Links aren't allowed in reviews." });
  if (rejectBanned(res, displayName, body)) return;

  if (db.prepare("SELECT 1 FROM review_bans WHERE email=?").get(email))
    return res.status(403).json({ error: "This email address can't submit reviews." });

  // cooldowns: one per email per 24h (any camp), and one per IP per camp per 24h
  const ip = clientIp(req);
  const since = new Date(Date.now() - REVIEW_COOLDOWN_MS).toISOString().replace("T", " ").slice(0, 19);
  if (db.prepare("SELECT 1 FROM reviews WHERE email=? AND createdAt > ?").get(email, since))
    return res.status(429).json({ error: "You've recently left a review — please wait 24 hours before another." });
  if (db.prepare("SELECT 1 FROM reviews WHERE campId=? AND ip=? AND createdAt > ?").get(camp.id, ip, since))
    return res.status(429).json({ error: "A review for this camp was just submitted from your network — please try later." });

  const verifyToken = crypto.randomBytes(24).toString("hex");
  // `rating` is a legacy column kept only to satisfy the existing NOT NULL
  // constraint — star ratings were replaced by the recommendation count.
  db.prepare(`INSERT INTO reviews (campId,email,displayName,rating,body,status,verifyToken,ip)
    VALUES (?,?,?,5,?,'pending',?,?)`).run(camp.id, email, displayName, body, hashToken(verifyToken), ip);

  const link = `${APP_URL}/api/reviews/verify?token=${verifyToken}`;
  try {
    await sendEmail(email, "Confirm your review — Bim Kids",
      emailShell("One click to publish your review",
        `Thanks for reviewing <b>${escHtml(camp.name)}</b>. Confirm it's really you and your review goes live right away.`,
        "Publish my review", link));
  } catch (e) {}
  res.status(201).json({ ok: true, message: "Almost done — check your email and click the link to publish your review." });
});

// Click-through from the email: publish + notify the organizer.
app.get("/api/reviews/verify", async (req, res) => {
  const token = str(req.query.token, 100);
  const review = token ? db.prepare("SELECT * FROM reviews WHERE (verifyToken=? OR verifyToken=?) AND createdAt > datetime('now','-24 hours')").get(hashToken(token), token) : null;
  if (!review) return res.redirect(`${APP_URL}/?review=invalid`);
  const currentCamp = visibleCamp(review.campId);
  if (!currentCamp || currentCamp.reviewsOff) return res.redirect(`${APP_URL}/?review=invalid`);
  if (review.status === "pending") {
    // A ban applied between submit and verify still blocks publication.
    if (db.prepare("SELECT 1 FROM review_bans WHERE email=?").get(review.email)) {
      db.prepare("UPDATE reviews SET status='removed', verifyToken=NULL WHERE id=?").run(review.id);
      return res.redirect(`${APP_URL}/?review=invalid`);
    }
    db.prepare("UPDATE reviews SET status='published', verifyToken=NULL, publishedAt=datetime('now') WHERE id=?").run(review.id);
    const camp = db.prepare("SELECT * FROM camps WHERE id=?").get(review.campId);
    const owner = camp && db.prepare("SELECT * FROM users WHERE id=?").get(camp.ownerId);
    if (owner && owner.claimed && owner.verified) {
      // The review shows on the organizer's "Reviews" dashboard tab; we also email them.
      try { await sendEmail(owner.email, `New review for ${camp.name} — Bim Kids`,
        emailShell("You've received a review",
          `<b>${escHtml(review.displayName)}</b> left a review for <b>${escHtml(camp.name)}</b>.<br><br>"${escHtml(review.body)}"<br><br>You can reply from your dashboard.`,
          "Open your dashboard", `${APP_URL}/account`)); } catch (e) {}
    }
    await notifyAdmin(
      `New review published: ${camp.name} — Bim Kids`,
      `<b>${escHtml(review.displayName)}</b> published a review for <b>${escHtml(camp.name)}</b>.`,
      `${escHtml(review.body)}<br><br><b>Reviewer email:</b> ${escHtml(review.email)}` +
        `<br><b>Organizer notified:</b> ${owner && owner.claimed && owner.verified ? "yes" : "no — listing unclaimed or unverified"}`,
      "reviews");
    return res.redirect(`${APP_URL}/camps/${camp.slug}?review=published`);
  }
  const camp = db.prepare("SELECT slug FROM camps WHERE id=?").get(review.campId);
  return res.redirect(`${APP_URL}/camps/${camp ? camp.slug : ""}?review=already`);
});

// Public list for a camp.
app.get("/api/camps/:id/reviews", (req, res) => {
  const camp = visibleCamp(req.params.id);
  if (!camp) return res.status(404).json({ error: "Camp not found." });
  const rows = db.prepare("SELECT * FROM reviews WHERE campId=? AND status='published' ORDER BY publishedAt DESC, id DESC").all(camp.id);
  res.json({ ...reviewStats(camp.id), reviews: rows.map(publicReview) });
});

// Report a published review (one per IP per review).
app.post("/api/reviews/:id/report", async (req, res) => {
  const review = db.prepare("SELECT * FROM reviews WHERE id=? AND status='published'").get(Number(req.params.id));
  if (!review) return res.status(404).json({ error: "Review not found." });
  const ip = clientIp(req);
  let fresh = false;
  try {
    db.prepare("INSERT INTO review_reports (reviewId,reason,ip) VALUES (?,?,?)").run(review.id, str(req.body?.reason, 300), ip);
    db.prepare("UPDATE reviews SET reportCount=reportCount+1 WHERE id=?").run(review.id);
    fresh = true;
  } catch (e) { /* duplicate report from same IP — ignore */ }
  if (fresh) {
    const camp = db.prepare("SELECT name FROM camps WHERE id=?").get(review.campId);
    await notifyAdmin(
      `Review reported${camp ? `: ${camp.name}` : ""} — Bim Kids`,
      `A published review${camp ? ` on <b>${escHtml(camp.name)}</b>` : ""} has been reported. Moderate it in the Reviews tab.`,
      `<b>Reason:</b> ${escHtml(str(req.body?.reason, 300) || "—")}` +
        `<br><b>Review:</b> ${escHtml(String(review.body || "").slice(0, 300))}`,
      "reviews");
  }
  res.json({ ok: true, message: "Thanks — our team will take a look." });
});

// Organizer reply (one per review; editable).
app.post("/api/my/reviews/:id/reply", auth, (req, res) => {
  const review = db.prepare("SELECT * FROM reviews WHERE id=?").get(Number(req.params.id));
  if (!review) return res.status(404).json({ error: "Review not found." });
  const camp = db.prepare("SELECT * FROM camps WHERE id=?").get(review.campId);
  if (req.user.role !== "admin" && camp.ownerId !== req.user.id) return res.status(403).json({ error: "Not your camp." });
  const reply = str(req.body?.reply, 1000).trim();
  if (!reply) return res.status(400).json({ error: "Reply can't be empty." });
  if (LINK_RE.test(reply)) return res.status(400).json({ error: "Links aren't allowed in replies." });
  if (rejectBanned(res, reply)) return;
  db.prepare("UPDATE reviews SET reply=?, repliedAt=datetime('now') WHERE id=?").run(reply, review.id);
  res.json({ ok: true });
});

// Reviews shown on the organizer's own dashboard (their camps).
app.get("/api/my/reviews", auth, (req, res) => {
  const rows = req.user.role === "admin"
    ? db.prepare(`SELECT r.*, c.name campName FROM reviews r JOIN camps c ON c.id=r.campId
        WHERE r.status='published' ORDER BY r.reportCount>0 DESC, r.id DESC`).all()
    : db.prepare(`SELECT r.*, c.name campName FROM reviews r JOIN camps c ON c.id=r.campId
        WHERE c.ownerId=? AND r.status='published' ORDER BY r.id DESC`).all(req.user.id);
  const shape = req.user.role === "admin"
    ? rows.map(r => ({ ...publicReview(r), campName: r.campName, email: r.email, reportCount: r.reportCount }))
    : rows.map(r => ({ ...publicReview(r), campName: r.campName }));
  res.json({ reviews: shape });
});

// Admin moderation: list (with private email + reports), remove, ban, unban, toggle per-camp.
app.get("/api/admin/reviews", auth, adminOnly, (req, res) => {
  const rows = db.prepare(`SELECT r.*, c.name campName FROM reviews r JOIN camps c ON c.id=r.campId
    WHERE r.status IN ('published','removed') ORDER BY r.reportCount>0 DESC, r.id DESC LIMIT 300`).all();
  const bans = db.prepare("SELECT email, bannedAt FROM review_bans ORDER BY bannedAt DESC").all();
  res.json({ reviews: rows.map(r => ({ ...publicReview(r), campName: r.campName, email: r.email,
    status: r.status, reportCount: r.reportCount })), bans });
});

app.patch("/api/admin/reviews/:id", auth, adminOnly, (req, res) => {
  const review = db.prepare("SELECT * FROM reviews WHERE id=?").get(Number(req.params.id));
  if (!review) return res.status(404).json({ error: "Review not found." });
  const action = req.body?.action;
  if (action === "remove") db.prepare("UPDATE reviews SET status='removed' WHERE id=?").run(review.id);
  else if (action === "restore") db.prepare("UPDATE reviews SET status='published' WHERE id=?").run(review.id);
  else if (action === "clearReports") db.prepare("UPDATE reviews SET reportCount=0 WHERE id=?").run(review.id);
  else return res.status(400).json({ error: "Unknown action." });
  logAction(req.user, "review." + action, `Review #${review.id}`);
  res.json({ ok: true });
});

app.post("/api/admin/review-bans", auth, adminOnly, (req, res) => {
  const email = str(req.body?.email, 200).trim().toLowerCase();
  if (!emailOk(email)) return res.status(400).json({ error: "Enter a valid email to ban." });
  db.prepare("INSERT OR IGNORE INTO review_bans (email) VALUES (?)").run(email);
  // Banning also hides that email's existing published reviews.
  db.prepare("UPDATE reviews SET status='removed' WHERE email=? AND status='published'").run(email);
  logAction(req.user, "review.ban", email);
  res.json({ ok: true });
});

app.delete("/api/admin/review-bans/:email", auth, adminOnly, (req, res) => {
  db.prepare("DELETE FROM review_bans WHERE email=?").run(str(req.params.email, 200).toLowerCase());
  res.json({ ok: true });
});

app.patch("/api/admin/camps/:id/reviews-toggle", auth, adminOnly, (req, res) => {
  const camp = db.prepare("SELECT * FROM camps WHERE id=?").get(Number(req.params.id));
  if (!camp) return res.status(404).json({ error: "Camp not found." });
  const off = req.body?.off ? 1 : 0;
  db.prepare("UPDATE camps SET reviewsOff=? WHERE id=?").run(off, camp.id);
  logAction(req.user, "review.toggle", `Camp #${camp.id} reviews ${off ? "off" : "on"}`);
  res.json({ ok: true, reviewsOff: !!off });
});

/* ================= FEATURED REQUESTS =================
   Organizers ask for a Featured listing; the admin follows up personally
   (payment is handled offline). One pending request per camp at a time. */
app.post("/api/my/camps/:id/request-featured", auth, async (req, res) => {
  const camp = db.prepare("SELECT * FROM camps WHERE id=?").get(Number(req.params.id));
  if (!camp) return res.status(404).json({ error: "Camp not found." });
  if (req.user.role !== "admin" && camp.ownerId !== req.user.id) return res.status(403).json({ error: "Not your camp." });
  if (camp.featured) return res.status(409).json({ error: "This listing is already featured." });
  if (db.prepare("SELECT 1 FROM featured_requests WHERE campId=? AND status='pending'").get(camp.id))
    return res.status(409).json({ error: "You've already requested this — the Bim Kids team will be in touch." });
  db.prepare("INSERT INTO featured_requests (campId, userId) VALUES (?,?)").run(camp.id, req.user.id);
  logAction(req.user, "featured.request", `Featured listing requested for "${camp.name}" (#${camp.id})`);
  await notifyAdmin("Featured listing request — Bim Kids",
    `<b>${escHtml(req.user.organizerName || req.user.email)}</b> (${escHtml(req.user.email)}) has requested a <b>Featured listing</b> for <b>${escHtml(camp.name)}</b>. Get in touch with them to arrange it.`,
    "", "ads");
  res.status(201).json({ ok: true, message: "Request sent — the Bim Kids team will contact you about featuring this listing." });
});

app.get("/api/my/featured-requests", auth, (req, res) => {
  const rows = req.user.role === "admin"
    ? db.prepare(`SELECT f.*, c.name AS campName, u.email, u.organizerName, u.phone FROM featured_requests f
        JOIN camps c ON c.id=f.campId JOIN users u ON u.id=f.userId ORDER BY f.status='handled', f.id DESC`).all()
    : db.prepare("SELECT campId, status FROM featured_requests WHERE userId=?").all(req.user.id);
  res.json({ requests: rows });
});

app.patch("/api/admin/featured-requests/:id", auth, adminOnly, (req, res) => {
  const fr = db.prepare("SELECT * FROM featured_requests WHERE id=?").get(Number(req.params.id));
  if (!fr) return res.status(404).json({ error: "Request not found." });
  db.prepare("UPDATE featured_requests SET status='handled', handledAt=datetime('now') WHERE id=?").run(fr.id);
  logAction(req.user, "featured.handled", `Marked featured request #${fr.id} handled`);
  res.json({ ok: true });
});

/* ================= ANALYTICS =================
   Anonymous, deduplicated view tracking. One row per visitor per target per
   Barbados day — the UNIQUE constraint makes refreshes free no-ops. The visitor
   id is a random string the browser generates; nothing identifying is stored. */
const ORGANIZER_STATS_ENABLED = false; // flip to true to let organizers see their own view counts

const TRACK_PAGES = new Set(["home","browse","faq","about","contact","terms","privacy","account"]);
const barbadosDay = () => new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10);
const trackLimiter = rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: false, legacyHeaders: false });

app.post("/api/track", trackLimiter, (req, res) => {
  res.status(204).end(); // always succeed from the browser's perspective
  try {
    const ua = String(req.headers["user-agent"] || "");
    if (/bot|crawl|spider|preview|fetch|scrape|monitor/i.test(ua)) return;
    const vid = String(req.body?.vid || "");
    if (!/^[a-f0-9]{16,48}$/.test(vid)) return;
    const events = Array.isArray(req.body?.events) ? req.body.events.slice(0, 6) : [];
    const day = barbadosDay();
    const ins = db.prepare("INSERT OR IGNORE INTO analytics_events (kind,target,visitorId,day) VALUES (?,?,?,?)");
    for (const e of events) {
      const kind = String(e?.kind || "");
      let target = String(e?.target || "").slice(0, 120);
      if (kind === "camp") {
        const id = Number(target);
        if (!Number.isInteger(id)) continue;
        const camp = db.prepare("SELECT 1 FROM camps WHERE id=? AND published=1").get(id);
        if (!camp) continue;
        ins.run("camp", String(id), vid, day);
      } else if (kind === "share") {
        const id = Number(target);
        if (!Number.isInteger(id)) continue;
        const camp = db.prepare("SELECT 1 FROM camps WHERE id=? AND published=1").get(id);
        if (!camp) continue;
        ins.run("share", String(id), vid, day);
      } else if (kind === "page") {
        if (!TRACK_PAGES.has(target)) continue;
        ins.run("page", target, vid, day);
      } else if (kind === "ref") {
        target = target.toLowerCase().replace(/[^a-z0-9.-]/g, "").slice(0, 100) || "direct";
        ins.run("ref", target, vid, day);
      }
    }
  } catch (e) { /* tracking must never break anything */ }
});

/* Admin analytics: camp views + deltas + enquiry conversion, daily series, pages, referrers. */
app.get("/api/admin/analytics", auth, adminOnly, (req, res) => {
  const dayRe = /^\d{4}-\d{2}-\d{2}$/;
  const to = isoDate(String(req.query.to)) ? String(req.query.to) : barbadosDay();
  const from = isoDate(String(req.query.from)) ? String(req.query.from) : to;
  if (from > to) return res.status(400).json({ error: "from must not be after to." });
  // previous window of equal length, ending the day before `from`
  const spanDays = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
  const prevTo = new Date(Date.parse(from) - 86400000).toISOString().slice(0, 10);
  const prevFrom = new Date(Date.parse(prevTo) - (spanDays - 1) * 86400000).toISOString().slice(0, 10);

  const camps = db.prepare(`SELECT c.id, c.name, c.slug,
      (SELECT COUNT(*) FROM analytics_events a WHERE a.kind='camp' AND a.target=CAST(c.id AS TEXT) AND a.day BETWEEN ? AND ?) AS views,
      (SELECT COUNT(*) FROM analytics_events a WHERE a.kind='camp' AND a.target=CAST(c.id AS TEXT) AND a.day BETWEEN ? AND ?) AS prevViews,
      (SELECT COUNT(*) FROM analytics_events a WHERE a.kind='share' AND a.target=CAST(c.id AS TEXT) AND a.day BETWEEN ? AND ?) AS shares,
      (SELECT COUNT(*) FROM leads l WHERE l.campId=c.id AND date(l.createdAt,'-4 hours') BETWEEN ? AND ?) AS enquiries
    FROM camps c WHERE c.published=1 ORDER BY views DESC, c.name`).all(from, to, prevFrom, prevTo, from, to, from, to);

  const campId = Number(req.query.campId) || null;
  const daily = campId
    ? db.prepare("SELECT day, COUNT(*) AS views FROM analytics_events WHERE kind='camp' AND target=? AND day BETWEEN ? AND ? GROUP BY day ORDER BY day").all(String(campId), from, to)
    : db.prepare("SELECT day, COUNT(*) AS views FROM analytics_events WHERE kind='camp' AND day BETWEEN ? AND ? GROUP BY day ORDER BY day").all(from, to);

  const pages = db.prepare("SELECT target AS page, COUNT(*) AS views FROM analytics_events WHERE kind='page' AND day BETWEEN ? AND ? GROUP BY target ORDER BY views DESC").all(from, to);
  const refs = db.prepare("SELECT target AS ref, COUNT(*) AS views FROM analytics_events WHERE kind='ref' AND day BETWEEN ? AND ? GROUP BY target ORDER BY views DESC LIMIT 30").all(from, to);
  res.json({ from, to, prevFrom, prevTo, camps, daily, pages, refs });
});

/* Organizer's own stats — built, but gated off until the feature is switched on. */
app.get("/api/my/stats", auth, (req, res) => {
  if (!ORGANIZER_STATS_ENABLED && req.user.role !== "admin")
    return res.status(403).json({ error: "Listing stats aren't available yet — coming soon." });
  const dayRe = /^\d{4}-\d{2}-\d{2}$/;
  const to = isoDate(String(req.query.to)) ? String(req.query.to) : barbadosDay();
  const from = isoDate(String(req.query.from)) ? String(req.query.from) : to;
  const rows = db.prepare(`SELECT c.id, c.name,
      (SELECT COUNT(*) FROM analytics_events a WHERE a.kind='camp' AND a.target=CAST(c.id AS TEXT) AND a.day BETWEEN ? AND ?) AS views
    FROM camps c WHERE c.ownerId=? ORDER BY views DESC`).all(from, to, req.user.id);
  res.json({ from, to, camps: rows });
});

/* ================= CONTACT US ================= */
app.post("/api/contact", leadLimiter, async (req, res) => {
  const name = str(req.body?.name, 200).trim();
  const email = str(req.body?.email, 200).trim().toLowerCase();
  const message = str(req.body?.message, 2000).trim();
  if (!name || !emailOk(email)) return res.status(400).json({ error: "Your name and a valid email address are required." });
  if (!message) return res.status(400).json({ error: "Please write a message." });
  if (hasLink(message) || hasLink(name))
    return res.status(400).json({ error: "Links aren't allowed in the contact form — please describe your question in plain text." });
  if (rejectBanned(res, name, message)) return;
  db.prepare("INSERT INTO contact_messages(name,email,message) VALUES (?,?,?)").run(name,email,message);
  const safeName = escHtml(name), safeMsg = escHtml(message).replace(/\n/g, "<br>");
  await notifyAdmin("Contact Form on BimKids.net",
    `<b>${safeName}</b> sent a message through the contact form.`,
    `<b>Email:</b> ${escHtml(email)}<br><b>Message:</b><br>${safeMsg}<br><br>—<br>Reply directly to the sender's address above.`,
    "");
  try {
    await sendEmail(email, "We received your message — Bim Kids",
      emailShell("Thanks for getting in touch",
        `Hi ${safeName},<br><br>We've received your message and will get back to you as soon as we can. Here's a copy of what you sent:<br><br><b>Name:</b> ${safeName}<br><b>Email:</b> ${escHtml(email)}<br><b>Message:</b><br><i>${safeMsg}</i><br><br>— The Bim Kids Team`,
        "Visit Bim Kids", APP_URL));
  } catch (e) {}
  logAction(null, "contact.submit", `Contact form from ${email}: ${message.slice(0, 120)}`);
  res.status(201).json({ ok: true, message: "Message received — your full message is saved, and an email copy has been requested. We will get back to you soon." });
});

/* ================= ADMIN ↔ ORGANIZER MESSAGES =================
   One-way: admin writes to an organizer; the organizer can only mark it Resolved.
   Resolving notifies the admin (in-console badge + email). Admin can reactivate
   with a follow-up note, or resolve it from the admin side. */
app.post("/api/admin/messages", auth, adminOnly, async (req, res) => {
  const target = db.prepare("SELECT * FROM users WHERE id=? AND role='camp'").get(Number(req.body?.userId));
  if (!target) return res.status(404).json({ error: "Organizer account not found." });
  const body = str(req.body?.body, 2000).trim();
  if (!body) return res.status(400).json({ error: "Message text is required." });
  const entry = JSON.stringify([{ body, at: new Date().toISOString(), by: "admin" }]);
  const r = db.prepare("INSERT INTO admin_messages (userId, history) VALUES (?,?)").run(target.id, entry);
  logAction(req.user, "adminmsg.send", `Message to ${target.email}: ${body.slice(0, 100)}`);
  res.status(201).json({ ok: true, id: r.lastInsertRowid });
});

app.get("/api/admin/messages", auth, adminOnly, (_req, res) => {
  const rows = db.prepare(`SELECT m.*, u.email, u.organizerName FROM admin_messages m
    JOIN users u ON u.id=m.userId
    ORDER BY CASE WHEN m.status='resolved' AND m.resolvedSeen=0 THEN 0 WHEN m.status='open' THEN 1 ELSE 2 END, m.updatedAt DESC LIMIT 500`).all();
  res.json({ messages: rows.map(m => ({ ...m, history: JSON.parse(m.history || "[]") })) });
});

app.patch("/api/admin/messages/:id", auth, adminOnly, (req, res) => {
  const m = db.prepare("SELECT * FROM admin_messages WHERE id=?").get(Number(req.params.id));
  if (!m) return res.status(404).json({ error: "Message not found." });
  const action = String(req.body?.action || "");
  if (action === "resolve") {
    db.prepare("UPDATE admin_messages SET status='resolved', resolvedSeen=1, updatedAt=datetime('now') WHERE id=?").run(m.id);
    logAction(req.user, "adminmsg.resolve", `Resolved message #${m.id} (admin side)`);
  } else if (action === "ack") {
    // Admin acknowledges an organizer's resolution (clears the notification badge).
    db.prepare("UPDATE admin_messages SET resolvedSeen=1 WHERE id=?").run(m.id);
  } else if (action === "reactivate") {
    const body = str(req.body?.body, 2000).trim();
    if (!body) return res.status(400).json({ error: "Add a note explaining what still needs attention." });
    const history = JSON.parse(m.history || "[]");
    history.push({ body, at: new Date().toISOString(), by: "admin" });
    db.prepare("UPDATE admin_messages SET status='open', resolvedSeen=1, history=?, updatedAt=datetime('now') WHERE id=?")
      .run(JSON.stringify(history), m.id);
    logAction(req.user, "adminmsg.reactivate", `Reactivated message #${m.id}: ${body.slice(0, 100)}`);
  } else return res.status(400).json({ error: "Unknown action." });
  res.json({ ok: true });
});

app.get("/api/my/admin-messages", auth, (req, res) => {
  const rows = db.prepare("SELECT id, history, status, createdAt, updatedAt FROM admin_messages WHERE userId=? ORDER BY updatedAt DESC").all(req.user.id);
  res.json({ messages: rows.map(m => ({ ...m, history: JSON.parse(m.history || "[]") })) });
});

app.patch("/api/my/admin-messages/:id", auth, async (req, res) => {
  const m = db.prepare("SELECT * FROM admin_messages WHERE id=? AND userId=?").get(Number(req.params.id), req.user.id);
  if (!m) return res.status(404).json({ error: "Message not found." });
  if (String(req.body?.action) !== "resolve") return res.status(400).json({ error: "Unknown action." });
  if (m.status === "resolved") return res.status(409).json({ error: "Already resolved." });
  db.prepare("UPDATE admin_messages SET status='resolved', resolvedSeen=0, updatedAt=datetime('now') WHERE id=?").run(m.id);
  logAction(req.user, "adminmsg.resolve", `Organizer marked admin message #${m.id} as resolved`);
  await notifyAdmin("An organizer resolved your message — Bim Kids",
    `<b>${escHtml(req.user.organizerName || req.user.email)}</b> marked your admin message as resolved. Check their listing to confirm the change was made.`,
    "", "messages");
  res.json({ ok: true });
});

/* ================= REPORT A LISTING ================= */
app.post("/api/reports", leadLimiter, async (req, res) => {
  const camp = visibleCamp(req.body?.campId);
  if (!camp) return res.status(404).json({ error: "Camp not found." });
  const reason = str(req.body?.reason, 500).trim();
  if (!reason) return res.status(400).json({ error: "Please tell us what's wrong with the listing." });
  if (rejectBanned(res, reason)) return;
  const email = str(req.body?.email, 200).trim().toLowerCase();
  if (email && !emailOk(email)) return res.status(400).json({ error: "That email address doesn't look right." });
  // Optional: a photo being reported as inappropriate. Only accept paths that are
  // actually served by this site (uploads), never arbitrary URLs.
  let photo = str(req.body?.photo, 300).trim();
  if (photo && !/^\/uploads\/[\w-]+\/[\w.-]+$/.test(photo)) photo = "";
  db.prepare("INSERT INTO reports (campId,reason,email,photo) VALUES (?,?,?,?)").run(camp.id, reason, email, photo);
  logAction(null, "report.submit", `Listing reported: "${camp.name}" (#${camp.id}) — ${reason.slice(0,120)}${photo ? " [photo]" : ""}`);
  await notifyAdmin(
    `Listing reported: ${camp.name} — Bim Kids`,
    `<b>${escHtml(camp.name)}</b> has been reported${photo ? " (a photo was flagged)" : ""}. Review it in the Reports tab.`,
    `<b>Reason:</b> ${escHtml(reason)}` + (email ? `<br><b>Reported by:</b> ${escHtml(email)}` : ""),
    "reports");
  res.status(201).json({ ok: true, message: "Thanks — the Bim Kids team will review this listing." });
});

app.get("/api/admin/reports", auth, adminOnly, (_req, res) => {
  const rows = db.prepare(`SELECT r.*, c.name AS campName, c.slug AS campSlug FROM reports r
    JOIN camps c ON c.id=r.campId
    ORDER BY CASE r.status WHEN 'open' THEN 0 ELSE 1 END, r.createdAt DESC LIMIT 500`).all();
  res.json({ reports: rows });
});

app.patch("/api/admin/reports/:id", auth, adminOnly, async (req, res) => {
  const rep = db.prepare("SELECT * FROM reports WHERE id=?").get(Number(req.params.id));
  if (!rep) return res.status(404).json({ error: "Report not found." });
  const action = String(req.body?.action || "");
  if (action === "delete-photo") {
    if (!rep.photo) return res.status(400).json({ error: "This report has no photo attached." });
    const camp = db.prepare(`SELECT c.*, u.email AS ownerEmail, u.claimed AS ownerClaimed,
      u.seedContactEmail AS ownerSeedEmail FROM camps c JOIN users u ON u.id=c.ownerId WHERE c.id=?`).get(rep.campId);
    if (!camp) return res.status(404).json({ error: "Camp not found." });
    const rel = rep.photo.replace(/^\/uploads\//, "");
    const photos = JSON.parse(camp.photos || "[]");
    let removed = false;
    if (photos.includes(rel)) {
      db.prepare("UPDATE camps SET photos=?, updatedAt=datetime('now') WHERE id=?")
        .run(JSON.stringify(photos.filter(p => p !== rel)), camp.id);
      removed = true;
    } else if (camp.flyer === rel) {
      db.prepare("UPDATE camps SET flyer='', updatedAt=datetime('now') WHERE id=?").run(camp.id);
      removed = true;
    }
    if (!removed) return res.status(404).json({ error: "That photo is no longer on the camp — it may already have been removed." });
    rmUpload(rel);
    db.prepare("UPDATE reports SET status='resolved', resolvedAt=datetime('now') WHERE id=?").run(rep.id);
    logAction(req.user, "report.delete-photo", `Deleted reported photo from "${camp.name}" (#${camp.id}): ${rel}`);
    // Notify the organizer: their real account email if claimed, else the directory email.
    const notify = camp.ownerClaimed ? camp.ownerEmail : (emailOk(camp.ownerSeedEmail) ? camp.ownerSeedEmail : "");
    if (notify && !notify.endsWith("@bimkids.invalid")) {
      try { await sendEmail(notify, `A photo was removed from your listing — Bim Kids`,
        emailShell("Photo removed",
          `A photo on your <b>${escHtml(camp.name)}</b> listing was reported as inappropriate and has been removed. If you think this was a mistake, please contact us. Continuing to upload inappropriate images will result in permanent deletion of the account.`,
          "Contact Bim Kids", `${APP_URL}/contact`)); } catch (e) {}
    }
    return res.json({ ok: true, deleted: true });
  }
  if (action === "resolve") {
    db.prepare("UPDATE reports SET status='resolved', resolvedAt=datetime('now') WHERE id=?").run(rep.id);
    logAction(req.user, "report.resolve", `Resolved report #${rep.id} on camp #${rep.campId}`);
  } else if (action === "reopen") {
    db.prepare("UPDATE reports SET status='open', resolvedAt=NULL WHERE id=?").run(rep.id);
    logAction(req.user, "report.reopen", `Reopened report #${rep.id} on camp #${rep.campId}`);
  } else return res.status(400).json({ error: "Unknown action." });
  res.json({ ok: true });
});

/* ================= CLAIM A LISTING ================= */
/* Seeded/admin-owned camps can be claimed by their real organizer. Admin
   reviews each request (there's no email on file to auto-verify against —
   these listings were built from flyers, not organizer submissions), then
   approval sends a secure link. Ownership only transfers once the requester
   clicks that link and proves they control the inbox by setting a password. */
app.post("/api/claims", leadLimiter, async (req, res) => {
  const { campId, name, email, phone, message } = req.body || {};
  const camp = visibleCamp(campId);
  if (!camp) return res.status(404).json({ error: "Camp not found." });
  if (camp.ownerClaimed) return res.status(409).json({ error: "This listing is already managed by its organizer." });
  const em = str(email, 200).trim().toLowerCase();
  if (!str(name, 200).trim()) return res.status(400).json({ error: "Your name is required." });
  if (!emailOk(em)) return res.status(400).json({ error: "Please enter a valid email address." });
  if (rejectBanned(res, str(name, 200), str(message, 1000))) return;
  const pending = db.prepare("SELECT id FROM claims WHERE campId=? AND email=? AND status='pending'").get(camp.id, em);
  if (pending) return res.status(409).json({ error: "You already have a pending claim for this listing — we'll be in touch." });
  db.prepare("INSERT INTO claims (campId,name,email,phone,message) VALUES (?,?,?,?,?)")
    .run(camp.id, str(name,200).trim(), em, str(phone,50).trim(), str(message,1000).trim());
  await notifyAdmin(
    `New listing claim: ${camp.name} — Bim Kids`,
    `<b>${escHtml(str(name,200).trim())}</b> has requested to claim <b>${escHtml(camp.name)}</b>. Review and approve or reject it in the Claims tab.`,
    `<b>Email:</b> ${escHtml(em)}` +
      (str(phone,50).trim() ? `<br><b>Phone:</b> ${escHtml(str(phone,50).trim())}` : "") +
      (str(message,1000).trim() ? `<br><b>Message:</b><br>${escHtml(str(message,1000).trim())}` : ""),
    "claims");
  res.status(201).json({ ok: true, message: "Thanks — we've received your claim request. The Bim Kids team reviews these personally and will follow up by email." });
});

app.get("/api/admin/claims", auth, adminOnly, (_req, res) => {
  const rows = db.prepare(`SELECT cl.*, c.name AS campName, c.slug AS campSlug, c.descr AS campDescr, c.lead AS campLead
    FROM claims cl JOIN camps c ON c.id=cl.campId ORDER BY CASE cl.status WHEN 'pending' THEN 0 ELSE 1 END, cl.createdAt DESC`).all();
  res.json({ claims: rows.map(r => {
    const listingEmails = (String(r.campDescr||"").match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) || []).map(e=>e.toLowerCase());
    return { id: r.id, campId: r.campId, campName: r.campName, campSlug: r.campSlug, campLead: r.campLead,
      name: r.name, email: r.email, phone: r.phone, message: r.message, status: r.status, createdAt: r.createdAt,
      listingEmails, emailMatch: listingEmails.length ? listingEmails.includes(r.email.toLowerCase()) : null };
  }) });
});

app.patch("/api/admin/claims/:id", auth, adminOnly, async (req, res) => {
  const claim = db.prepare("SELECT * FROM claims WHERE id=?").get(Number(req.params.id));
  if (!claim) return res.status(404).json({ error: "Claim not found." });
  if (claim.status !== "pending") return res.status(409).json({ error: "This claim has already been resolved." });
  const action = String(req.body?.action || "");
  const camp = db.prepare("SELECT * FROM camps WHERE id=?").get(claim.campId);

  if (action === "reject") {
    db.prepare("UPDATE claims SET status='rejected', resolvedAt=datetime('now') WHERE id=?").run(claim.id);
    logAction(req.user, "claim.reject", `Rejected claim by ${claim.email} for camp #${claim.campId}`);
    try { await sendEmail(claim.email, "About your Bim Kids listing claim",
      emailShell("Claim not approved", `Thanks for your interest in managing <b>${escHtml(camp?.name || "this listing")}</b> on Bim Kids. We weren't able to verify this claim. If you believe this is a mistake, please reply to this email or contact us directly.`,
      "Visit Bim Kids", APP_URL)); } catch (e) {}
    return res.json({ ok: true });
  }
  if (action !== "approve") return res.status(400).json({ error: "Unknown action." });

  const seedOwner = db.prepare("SELECT * FROM users WHERE id=?").get(camp.ownerId);
  if (!seedOwner || seedOwner.role !== "camp" || seedOwner.claimed || seedOwner.disabled)
    return res.status(409).json({ error: "Ownership has changed. This claim can no longer be approved." });
  const existing = db.prepare("SELECT * FROM users WHERE email=? AND id<>?").get(claim.email, seedOwner.id);
  if (existing && (existing.role !== "camp" || existing.disabled || !existing.verified || !existing.claimed))
    return res.status(409).json({ error: "This email already has an account that is not eligible. Ask the organiser to verify their account, then review the claim again." });
  let raw;
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("DELETE FROM tokens WHERE userId=? AND purpose='claim'").run(seedOwner.id);
    db.prepare("UPDATE claims SET status='rejected', resolvedAt=datetime('now') WHERE campId=? AND id<>? AND status IN ('pending','approved')").run(camp.id, claim.id);
    if (existing) {
      db.prepare("UPDATE camps SET ownerId=?, updatedAt=datetime('now') WHERE id=?").run(existing.id, camp.id);
      db.prepare("UPDATE claims SET status='completed', resolvedAt=datetime('now') WHERE id=?").run(claim.id);
      if (!db.prepare("SELECT 1 FROM camps WHERE ownerId=?").get(seedOwner.id))
        db.prepare("DELETE FROM users WHERE id=?").run(seedOwner.id);
    } else {
      raw = createToken(seedOwner.id, "claim", 24 * 60, { campId: camp.id, claimId: claim.id,
        email: claim.email, contactName: claim.name, phone: claim.phone });
      db.prepare("UPDATE claims SET status='approved', resolvedAt=datetime('now') WHERE id=?").run(claim.id);
    }
    db.exec("COMMIT");
  } catch (e) { db.exec("ROLLBACK"); throw e; }
  logAction(req.user, "claim.approve", `Approved claim #${claim.id} for camp #${camp.id}`);
  await sendEmail(claim.email, "Claim approved — Bim Kids",
    emailShell(existing ? "Claim approved" : "Set up your account",
      `Your claim for <b>${escHtml(camp.name)}</b> has been approved.${existing ? " Sign in to manage the listing." : " Set your password using the link within 24 hours."}`,
      existing ? "Sign in" : "Set my password", existing ? `${APP_URL}/account` : `${APP_URL}/claim-account?token=${raw}`));
  res.json({ ok: true, transferred: !!existing });
});

app.post("/api/auth/claim-password", authLimiter, (req, res) => {
  const { token, newPassword } = req.body || {};
  if (typeof newPassword !== "string" || newPassword.length < 10)
    return res.status(400).json({ error: "Password must be at least 10 characters." });
  const raw = str(token, 200);
  const row = db.prepare("SELECT * FROM tokens WHERE tokenHash=? AND purpose='claim' AND usedAt IS NULL AND expiresAt>datetime('now')").get(hashToken(raw));
  let meta; try { meta = JSON.parse(row?.meta || "null"); } catch {}
  const camp = meta && db.prepare("SELECT * FROM camps WHERE id=?").get(meta.campId);
  const owner = row && db.prepare("SELECT * FROM users WHERE id=?").get(row.userId);
  const claim = meta?.claimId && db.prepare("SELECT * FROM claims WHERE id=? AND campId=? AND status='approved'").get(meta.claimId, meta.campId);
  if (!row || !claim || !camp || !owner || camp.ownerId !== owner.id || owner.claimed || owner.disabled || owner.role !== "camp")
    return res.status(400).json({ error: "This claim link is invalid or has expired. Contact Bim Kids for a new approval." });
  if (db.prepare("SELECT id FROM users WHERE email=? AND id<>?").get(meta.email, owner.id))
    return res.status(409).json({ error: "This email now belongs to an account. Contact Bim Kids to link the listing safely." });
  const hash = bcrypt.hashSync(newPassword, BCRYPT_ROUNDS);
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("UPDATE users SET email=?,contactName=?,phone=?,passwordHash=?,verified=1,claimed=1,phoneVerified=0,phoneVerifyCode=NULL,sessionVersion=sessionVersion+1 WHERE id=?")
      .run(meta.email, meta.contactName || owner.contactName, meta.phone || owner.phone, hash, owner.id);
    db.prepare("DELETE FROM tokens WHERE userId=?").run(owner.id);
    db.prepare("UPDATE claims SET status='completed',resolvedAt=datetime('now') WHERE id=?").run(claim.id);
    db.exec("COMMIT");
  } catch(e) { db.exec("ROLLBACK"); throw e; }
  res.json({ ok: true, message: "Your account is set up and the listing is now yours to manage. Sign in to get started." });
});

/* ================= ADVERTISING ================= */
/* Image ads (300x600), three zones (home/search/camp), each a rotating pool
   of up to 5 concurrently active ads. An "exclusive" ad occupies every slot
   in every zone. Anything submitted stays pending until admin review;
   payment is arranged offline before activation. */
const urlOk = (u) => {
  if (typeof u !== "string" || u.length > 300) return false;
  try { const p = new URL(u); return p.protocol === "http:" || p.protocol === "https:"; }
  catch { return false; }
};
const ZONE_CAP = 5;
const expireAds = () => db.prepare(
  "UPDATE ads SET status='ended' WHERE status='active' AND endDate IS NOT NULL AND endDate <= datetime('now')").run();
const activeAds = () => db.prepare(
  "SELECT * FROM ads WHERE status='active' AND (endDate IS NULL OR endDate > datetime('now'))").all();

app.post("/api/ads/submit", express.json({ limit: "3mb" }), leadLimiter, (req, res) => {
  const { businessName, contactName, email, phone, linkUrl, notes, altText, zones, exclusive, image } = req.body || {};
  const em = str(email, 200).trim().toLowerCase();
  if (!str(businessName, 120).trim()) return res.status(400).json({ error: "Business name is required." });
  if (!emailOk(em)) return res.status(400).json({ error: "A valid contact email is required." });
  if (!urlOk(str(linkUrl, 300).trim())) return res.status(400).json({ error: "Please provide a valid link starting with http(s)://" });
  const wantExclusive = !!exclusive;
  const z = wantExclusive ? [...AD_ZONES] : (Array.isArray(zones) ? zones.filter(x=>AD_ZONES.includes(x)) : []);
  if (!z.length) return res.status(400).json({ error: "Choose at least one placement." });
  const img = validateAdImage(image);
  if (img.error) return res.status(400).json({ error: img.error });
  const fname = crypto.randomBytes(12).toString("hex") + "." + img.ext;
  fs.writeFileSync(path.join(AD_IMG_DIR, fname), img.buf);
  db.prepare(`INSERT INTO ads (businessName,contactName,email,phone,headline,linkUrl,notes,imagePath,zones,exclusive)
    VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(str(businessName,120).trim(), str(contactName,120).trim(), em, str(phone,50).trim(),
         str(altText,120).trim(), str(linkUrl,300).trim(), str(notes,1000).trim(),
         fname, JSON.stringify(z), wantExclusive ? 1 : 0);
  res.status(201).json({ ok: true,
    message: "Thanks — your ad has been submitted. The Bim Kids team reviews every ad and will contact you about placement, duration and payment." });
});

/* one random ad for a zone, per page load; an exclusive ad owns every zone */
app.get("/api/ads/active", (req, res) => {
  expireAds();
  const zone = AD_ZONES.includes(String(req.query.zone)) ? String(req.query.zone) : "home";
  const live = activeAds();
  const excl = live.find(a => a.exclusive);
  if (excl) return res.json({ ad: adPublic(excl), ads: [adPublic(excl)] });
  const pool = live.filter(a => parseZones(a.zones).includes(zone));
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const chosen = pool.slice(0, 2).map(adPublic);
  res.json({ ad: chosen[0] || null, ads: chosen }); // `ad` kept for backwards-compat
});

app.post("/api/ads/:id/click", (req, res) => {
  db.prepare("UPDATE ads SET clicks = clicks + 1 WHERE id=? AND status='active'").run(Number(req.params.id));
  res.json({ ok: true });
});

app.get("/api/admin/ads", auth, adminOnly, (_req, res) => {
  expireAds();
  const rows = db.prepare("SELECT * FROM ads ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, createdAt DESC").all();
  const live = activeAds();
  const pool = Object.fromEntries(AD_ZONES.map(z => [z, live.filter(a => !a.exclusive && parseZones(a.zones).includes(z)).length]));
  pool.exclusive = live.some(a => a.exclusive);
  pool.cap = ZONE_CAP;
  res.json({ ads: rows.map(a => ({ ...a, zones: parseZones(a.zones), exclusive: !!a.exclusive, imageUrl: "/ad-images/" + a.imagePath })), pool });
});

app.patch("/api/admin/ads/:id", auth, adminOnly, (req, res) => {
  const ad = db.prepare("SELECT * FROM ads WHERE id=?").get(Number(req.params.id));
  if (!ad) return res.status(404).json({ error: "Ad not found." });
  const action = String(req.body?.action || "");
  if (action === "activate") {
    expireAds();
    const live = activeAds().filter(a => a.id !== ad.id);
    if (live.some(a => a.exclusive))
      return res.status(409).json({ error: "An exclusive ad is currently live — end it before activating others." });
    if (ad.exclusive && live.length)
      return res.status(409).json({ error: `Exclusive ads need every slot free — ${live.length} other ad(s) are still active. End them first.` });
    if (!ad.exclusive) {
      for (const z of parseZones(ad.zones)) {
        const n = live.filter(a => !a.exclusive && parseZones(a.zones).includes(z)).length;
        if (n >= ZONE_CAP) return res.status(409).json({ error: `The "${z}" zone is full (${ZONE_CAP}/${ZONE_CAP} active). End one there first.` });
      }
    }
    const days = clampInt(req.body?.days, 1, 365, 30);
    db.prepare("UPDATE ads SET status='active', startDate=datetime('now'), endDate=datetime('now', ?) WHERE id=?")
      .run(`+${days} days`, ad.id);
    logAction(req.user, "ad.activate", `Activated ad "${ad.businessName}" (#${ad.id}) for ${days} days`);
  } else if (action === "reject") {
    db.prepare("UPDATE ads SET status='rejected' WHERE id=?").run(ad.id);
  } else if (action === "end") {
    db.prepare("UPDATE ads SET status='ended', endDate=datetime('now') WHERE id=?").run(ad.id);
  } else return res.status(400).json({ error: "Unknown action." });
  res.json({ ad: db.prepare("SELECT * FROM ads WHERE id=?").get(ad.id) });
});

app.delete("/api/admin/ads/:id", auth, adminOnly, (req, res) => {
  const ad = db.prepare("SELECT * FROM ads WHERE id=?").get(Number(req.params.id));
  if (ad && ad.imagePath) { try { fs.unlinkSync(path.join(AD_IMG_DIR, ad.imagePath)); } catch (e) {} }
  db.prepare("DELETE FROM ads WHERE id=?").run(Number(req.params.id));
  res.json({ ok: true });
});

/* ================= ADMIN: ACCOUNTS ================= */
app.get("/api/admin/accounts", auth, adminOnly, (_req, res) => {
  const rows = db.prepare(`
    SELECT u.*, (SELECT COUNT(*) FROM camps c WHERE c.ownerId=u.id) AS campCount,
      (SELECT COUNT(*) FROM documents d WHERE d.userId=u.id) AS docCount
    FROM users u ORDER BY u.role DESC, u.createdAt DESC`).all();
  const campsByOwner = {};
  for (const c of db.prepare("SELECT id,ownerId,name,slug FROM camps ORDER BY name").all())
    (campsByOwner[c.ownerId] ||= []).push({ id: c.id, name: c.name, slug: c.slug });
  res.json({ accounts: rows.map(u => ({ ...publicUser(u), campCount: u.campCount, docCount: u.docCount,
    verificationRequested: !!u.verificationRequested, camps: campsByOwner[u.id] || [],
    phoneVerifyCode: u.phoneVerifyCode || null,
    profilePhoto: u.profilePhoto ? "/uploads/" + u.profilePhoto : null })) });
});

app.get("/api/admin/accounts/:id/documents", auth, adminOnly, (req, res) =>
  res.json({ documents: db.prepare("SELECT id,label,mime,createdAt,originalName,verified FROM documents WHERE userId=? ORDER BY id DESC").all(Number(req.params.id)) }));
app.patch("/api/admin/documents/:id", auth, adminOnly, (req, res) => {
  const doc = db.prepare("SELECT * FROM documents WHERE id=?").get(Number(req.params.id));
  if (!doc) return res.status(404).json({ error: "Document not found." });
  const v = req.body?.verified ? 1 : 0;
  db.prepare("UPDATE documents SET verified=? WHERE id=?").run(v, doc.id);
  const owner = db.prepare("SELECT email FROM users WHERE id=?").get(doc.userId);
  logAction(req.user, "account.document", `${v ? "Verified" : "Un-verified"} document "${doc.label}" for ${owner?.email || "user #" + doc.userId}`);
  res.json({ ok: true, verified: !!v });
});

app.get("/api/admin/documents/:id/file", auth, adminOnly, (req, res) => {
  const doc = db.prepare("SELECT * FROM documents WHERE id=?").get(Number(req.params.id));
  if (!doc) return res.status(404).json({ error: "Document not found." });
  sendDocument(res, doc);
});

/* ---- audit log (admin), filterable by date range; defaults to today ---- */
app.get("/api/admin/log", auth, adminOnly, (req, res) => {
  const from = isoDate(String(req.query.from||"")) ? String(req.query.from) : localDay();
  const to = isoDate(String(req.query.to||"")) ? String(req.query.to) : from;
  const rows = db.prepare(
    "SELECT * FROM log WHERE date(createdAt) >= ? AND date(createdAt) <= ? ORDER BY id DESC LIMIT 1000"
  ).all(from, to);
  res.json({ log: rows, from, to });
});

app.patch("/api/admin/accounts/:id", auth, adminOnly, async (req, res) => {
  const target = db.prepare("SELECT * FROM users WHERE id=?").get(Number(req.params.id));
  if (!target) return res.status(404).json({ error: "Account not found." });
  if (target.id === req.user.id && req.body?.disabled)
    return res.status(400).json({ error: "You can't disable your own account." });
  if ("phoneVerified" in (req.body || {})) {
    const pv = req.body.phoneVerified ? 1 : 0;
    db.prepare("UPDATE users SET phoneVerified=?, phoneVerifyCode=NULL, verificationRequested=0, phoneVerifyRequestedAt=NULL WHERE id=?").run(pv, target.id);
    logAction(req.user, "account.phone-verify", `${pv ? "Granted" : "Revoked"} Contact Verified for ${target.email} (${target.phone || "no phone"})`);
    return res.json({ account: publicUser(db.prepare("SELECT * FROM users WHERE id=?").get(target.id)) });
  }
  const disabled = req.body?.disabled ? 1 : 0;
  const reason = str(req.body?.reason, 500).trim();
  db.prepare("UPDATE users SET disabled=? WHERE id=?").run(disabled, target.id);
  logAction(req.user, disabled ? "account.disable" : "account.enable",
    `${disabled ? "Disabled" : "Re-enabled"} account ${target.email}${reason ? " — reason: " + reason : ""}`);
  if (disabled) {
    try { await sendEmail(target.email, "Your Bim Kids account has been disabled",
      emailShell("Account disabled", `Your Bim Kids organizer account has been disabled and your listings are no longer visible on the site.${reason ? "<br><br><b>Reason:</b> " + escHtml(reason) : ""}<br><br>If you believe this is a mistake, reply to this email.`,
      "Visit Bim Kids", APP_URL)); } catch (e) {}
  }
  res.json({ account: publicUser(db.prepare("SELECT * FROM users WHERE id=?").get(target.id)) });
});

app.delete("/api/admin/accounts/:id", auth, adminOnly, async (req, res) => {
  const target = db.prepare("SELECT * FROM users WHERE id=?").get(Number(req.params.id));
  if (!target) return res.status(404).json({ error: "Account not found." });
  if (target.id === req.user.id) return res.status(400).json({ error: "You can't delete your own account." });
  for (const c of db.prepare("SELECT * FROM camps WHERE ownerId=?").all(target.id)) removeCampMedia(c);
  rmDirAll(path.join(UPLOADS_DIR, "org-" + target.id));
  rmDirAll(path.join(DOCS_DIR, "org-" + target.id));
  db.prepare("DELETE FROM users WHERE id=?").run(target.id); // camps cascade via FK
  logAction(req.user, "account.delete", `Deleted account ${target.email} and its listings`);
  try { await sendEmail(target.email, "Your Bim Kids account has been deleted",
    emailShell("Account permanently deleted", `Your Bim Kids organizer account and its listings have been permanently deleted. If you believe this is a mistake, reply to this email.`,
    "Visit Bim Kids", APP_URL)); } catch (e) {}
  res.json({ ok: true });
});

app.patch("/api/admin/camps/:id/featured", auth, adminOnly, (req, res) => {
  const camp = db.prepare("SELECT * FROM camps WHERE id=?").get(Number(req.params.id));
  if (!camp) return res.status(404).json({ error: "Camp not found." });
  db.prepare("UPDATE camps SET featured=?, updatedAt=datetime('now') WHERE id=?").run(req.body?.featured ? 1 : 0, camp.id);
  res.json({ camp: ownedCampResult(camp.id) });
});

/* ================= STATIC SITE ================= */
/* ---------- SITEMAP ----------
   Published camp pages stay reachable, including clearly labelled archives. */
app.get("/sitemap.xml", (_req, res) => {
  const staticPages = ["", "/browse", "/faq", "/about", "/contact", "/terms", "/privacy"];
  const camps = db.prepare(`SELECT c.slug, c.updatedAt FROM camps c JOIN users u ON u.id=c.ownerId
    WHERE ${CAMP_PUBLIC_WHERE}`).all();
  const url = (loc, lastmod, priority) =>
    `<url><loc>${escHtml(loc)}</loc>${lastmod ? `<lastmod>${lastmod.slice(0,10)}</lastmod>` : ""}<priority>${priority}</priority></url>`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    staticPages.map(p => url(`${APP_URL}${p || "/"}`, null, p === "" ? "1.0" : "0.6")).join("\n") + "\n" +
    camps.map(c => url(`${APP_URL}/camps/${c.slug}`, c.updatedAt || "", "0.8")).join("\n") +
    `\n</urlset>`;
  res.set("Content-Type", "application/xml").send(xml);
});

/* ---------- HTML + LINK PREVIEWS (Open Graph) ----------
   WhatsApp/Facebook/iMessage crawlers don't run JavaScript, so shared links only
   unfurl with a rich preview if the tags are in the HTML itself. Every route gets
   site-level tags; camp pages get the camp's name, details, and flyer/photo — so
   sharing a Bim Kids link now shows the flyer PLUS a tappable path to enquire. */
app.get("/index.html", (_req,res)=>res.redirect(301,"/"));
app.use(express.static(path.join(__dirname, "public"), { index: false }));

const INDEX_HTML = fs.readFileSync(path.join(__dirname, "public", "index.html"), "utf8");

function ogTags({ title, desc, image, url }) {
  const t = escHtml(title), d = escHtml(desc), u = escHtml(url), im = escHtml(image);
  return [
    `<meta name="description" content="${d}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Bim Kids">`,
    `<meta property="og:title" content="${t}">`,
    `<meta property="og:description" content="${d}">`,
    `<meta property="og:image" content="${im}">`,
    `<meta property="og:url" content="${u}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${t}">`,
    `<meta name="twitter:description" content="${d}">`,
    `<meta name="twitter:image" content="${im}">`,
  ].join("\n");
}

const DEFAULT_OG = () => ogTags({
  title: "Bim Kids — Find Trusted Kids Camps in Barbados",
  desc: "Discover, compare and contact kids camps across Barbados — dates, prices, ages and activities, all in one place. Free for parents.",
  image: `${APP_URL}/Banner.png`,
  url: APP_URL,
});

const SITE_LD = () => JSON.stringify([
  { "@context": "https://schema.org", "@type": "Organization",
    name: "Bim Kids", url: APP_URL, logo: `${APP_URL}/logomark.png`,
    description: "The trusted guide to kids camps and children's activities in Barbados.",
    areaServed: { "@type": "Country", name: "Barbados" } },
  { "@context": "https://schema.org", "@type": "WebSite",
    name: "Bim Kids", url: APP_URL,
    potentialAction: { "@type": "SearchAction",
      target: { "@type": "EntryPoint", urlTemplate: `${APP_URL}/browse?q={search_term_string}` },
      "query-input": "required name=search_term_string" } },
]);

function campLd(camp) {
  const photos = JSON.parse(camp.photos || "[]");
  const img = camp.flyer ? `${APP_URL}/uploads/${camp.flyer}` : (photos.length ? `${APP_URL}/uploads/${photos[0]}` : `${APP_URL}/Banner.png`);
  const ev = { "@context": "https://schema.org", "@type": "Event",
    name: camp.name,
    description: (camp.descr || camp.subtitle || "").slice(0, 500),
    image: img,
    url: `${APP_URL}/camps/${camp.slug}`,
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    eventStatus: "https://schema.org/EventScheduled",
    organizer: { "@type": "Organization", name: camp.organizer || "Camp organizer" },
    location: { "@type": "Place",
      name: camp.area || camp.parish || "Barbados",
      address: { "@type": "PostalAddress",
        ...(camp.address ? { streetAddress: camp.address } : {}),
        ...(camp.parish ? { addressLocality: camp.parish } : {}),
        addressCountry: "BB" } },
    typicalAgeRange: `${camp.ageMin}-${camp.ageMax}` };
  if (camp.startDate) ev.startDate = camp.startDate;
  if (camp.endDate) ev.endDate = camp.endDate;
  if (camp.price != null) ev.offers = { "@type": "Offer", price: String(camp.price), priceCurrency: "BBD",
    url: `${APP_URL}/camps/${camp.slug}`, availability: "https://schema.org/InStock" };
  const crumbs = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
    { "@type": "ListItem", position: 1, name: "Home", item: APP_URL },
    { "@type": "ListItem", position: 2, name: "Browse camps", item: `${APP_URL}/browse` },
    { "@type": "ListItem", position: 3, name: camp.name, item: `${APP_URL}/camps/${camp.slug}` },
  ]};
  return JSON.stringify([ev, crumbs]);
}

/* ---------------------------------------------------------------------------
   Server-rendered camp content.

   The SPA compiles its JSX in the browser, so until React mounts, <body> is an
   empty <div id="root">. Crawlers that don't wait for that render see a page
   with a title, canonical and JSON-LD but zero body text — Google reads that as
   a soft 404, which is why camp pages weren't being indexed.

   This injects the real listing text into #root. React's createRoot() replaces
   the container's children when it mounts, so this is a crawler and first-paint
   fallback only; the SPA itself is untouched.
--------------------------------------------------------------------------- */
const paraHtml = (text) => String(text || "")
  .split(/\n+/).map(s => s.trim()).filter(Boolean)
  .map(s => `<p>${escHtml(s)}</p>`).join("");

function campHtml(camp) {
  const photos = JSON.parse(camp.photos || "[]");
  const img = camp.flyer ? `/uploads/${camp.flyer}` : (photos.length ? `/uploads/${photos[0]}` : "");
  const price = camp.price == null
    ? "Price on request"
    : `$${camp.price} BBD per ${camp.priceUnit || "week"}`;

  const facts = [
    ["Activity", camp.category],
    ["Ages", `${camp.ageMin}–${camp.ageMax}`],
    ["Parish", camp.parish],
    ["Location", camp.area],
    ["Dates", camp.dates],
    ["Weeks", camp.weeks],
    ["Group", camp.grp],
    ["Price", price],
  ].filter(([, v]) => v);

  const section = (heading, text) =>
    text ? `<section><h2>${escHtml(heading)}</h2>${paraHtml(text)}</section>` : "";

  const organizer = [camp.organizer, camp.lead].filter(Boolean).join(" · ");

  return [
    `<article>`,
    camp.endDate && camp.endDate < localDay()
      ? `<span class="ended-chip">Camp ended</span><p>This camp has ended. Dates and prices are shown for reference.</p>` : "",
    `<h1>${escHtml(camp.name)}</h1>`,
    camp.subtitle ? `<p>${escHtml(camp.subtitle)}</p>` : "",
    img ? `<img src="${escHtml(img)}" alt="${escHtml(camp.name)}" width="600">` : "",
    `<ul>` + facts.map(([k, v]) => `<li><strong>${escHtml(k)}:</strong> ${escHtml(v)}</li>`).join("") + `</ul>`,
    section("About this camp", camp.descr),
    section("A typical day", camp.day),
    section("What to bring", camp.bring),
    organizer ? `<section><h2>Who runs it</h2><p>${escHtml(organizer)}</p></section>` : "",
    `<p><a href="/browse">Browse all kids camps in Barbados</a></p>`,
    `</article>`,
  ].filter(Boolean).join("\n");
}

const KNOWN_ROUTES = new Set(["/", "/browse", "/faq", "/about", "/contact", "/terms", "/privacy", "/account"]);

/* Organizer profiles have the same empty-body problem as camp pages did. */
function organizerHtml(o, camps) {
  const who = o.contactName || o.organizerName;
  return [
    `<article>`,
    `<h1>${escHtml(who)}</h1>`,
    `<p>Lead organizer${o.organizerName ? ` · ${escHtml(o.organizerName)}` : ""}</p>`,
    o.profilePhoto ? `<img src="/uploads/${escHtml(o.profilePhoto)}" alt="${escHtml(who)}" width="160">` : "",
    o.about ? `<section><h2>About</h2>${paraHtml(o.about)}</section>` : "",
    camps.length
      ? `<section><h2>Camps by ${escHtml(o.organizerName || who)}</h2><ul>` +
        camps.map(c => `<li><a href="/camps/${escHtml(c.slug)}">${escHtml(c.name)}</a>${c.endDate && c.endDate < localDay() ? ' <span class="ended-chip">Camp ended</span>' : ''}</li>`).join("") + `</ul></section>`
      : "",
    `<p><a href="/browse">Browse all kids camps in Barbados</a></p>`,
    `</article>`,
  ].filter(Boolean).join("\n");
}

function renderIndex(req, res) {
  // Unknown API paths get a JSON 404, never the HTML shell.
  if (req.path.startsWith("/api/")) return res.status(404).json({ error: "Not found." });

  let tags = DEFAULT_OG();
  let title = "Bim Kids — The trusted guide to camps & activities in Barbados";
  let canonical = `${APP_URL}${KNOWN_ROUTES.has(req.path) ? (req.path === "/" ? "" : req.path) : ""}` || APP_URL;
  let ld = SITE_LD();
  const sensitive = /^\/(verify-email|reset-password|claim-account|confirm-email|confirm-delete|account)\/?$/.test(req.path);
  if (sensitive) res.set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" });
  let status = KNOWN_ROUTES.has(req.path) || sensitive ? 200 : 404;
  let body = "";

  const m = /^\/camps\/([a-z0-9-]+)\/?$/.exec(req.path);
  if (m) {
    // Same visibility rule as the public lists/sitemap — a camp hidden there
    // must not answer 200 here, or crawlers index pages parents can't reach.
    const camp = db.prepare(`SELECT c.* FROM camps c JOIN users u ON u.id=c.ownerId
      WHERE c.slug=? AND ${CAMP_PUBLIC_WHERE}`).get(m[1]);
    if (camp) {
      status = 200;
      const photos = JSON.parse(camp.photos || "[]");
      const img = camp.flyer ? `/uploads/${camp.flyer}` : (photos.length ? `/uploads/${photos[0]}` : "/Banner.png");
      const price = camp.price == null ? "Price on request" : `$${camp.price} BBD/${camp.priceUnit || "week"}`;
      const bits = [camp.subtitle, camp.dates, camp.parish, `Ages ${camp.ageMin}–${camp.ageMax}`, price].filter(Boolean);
      title = `${camp.name} — Bim Kids`;
      canonical = `${APP_URL}/camps/${camp.slug}`;
      ld = campLd(camp);
      tags = ogTags({ title, desc: bits.join(" · ").slice(0, 200), image: `${APP_URL}${img}`, url: canonical });
      body = campHtml(camp);
    } else {
      // A camp URL that doesn't exist is a real 404 — soft 404s waste crawl budget.
      status = 404;
      title = "Camp not found — Bim Kids";
    }
  } else if (/^\/(camps|organizers)\/?$/.test(req.path)) {
    // Bare /camps/ and /organizers/ are not real pages. They were answering 200
    // with generic homepage metadata, which Google logged as soft 404s.
    status = 404;
    title = "Page not found — Bim Kids";
  } else {
    const om = /^\/organizers\/(\d+)\/?$/.exec(req.path);
    if (om) {
      const o = db.prepare("SELECT * FROM users WHERE id=? AND disabled=0 AND role='camp' AND claimed=1").get(Number(om[1]));
      if (o) {
        status = 200;
        const camps = db.prepare(`SELECT c.name, c.slug, c.endDate FROM camps c JOIN users u ON u.id=c.ownerId
          WHERE c.ownerId=? AND ${CAMP_PUBLIC_WHERE} ORDER BY c.name`).all(o.id);
        const who = o.contactName || o.organizerName;
        title = `${who} — ${o.organizerName || "Camp organizer"} — Bim Kids`;
        canonical = `${APP_URL}/organizers/${o.id}`;
        const desc = (o.about || `${who} runs ${camps.length} camp${camps.length === 1 ? "" : "s"} on Bim Kids.`).slice(0, 200);
        tags = ogTags({ title, desc,
          image: o.profilePhoto ? `${APP_URL}/uploads/${o.profilePhoto}` : `${APP_URL}/Banner.png`, url: canonical });
        body = organizerHtml(o, camps);
      } else {
        status = 404;
        title = "Organizer not found — Bim Kids";
      }
    }
  }

  // Escape "<" inside JSON embedded in a <script> block. Without this, a camp or
  // organizer field containing "</script>" closes the tag early and anything after
  // it executes as HTML — a stored XSS. Escaping just "<" keeps the JSON valid
  // (\u003c is a legal JSON string escape) while making tag-breakout impossible.
  const ldSafe = String(ld).replace(/</g, "\\u003c");
  const head = `${tags}\n<link rel="canonical" href="${escHtml(canonical)}">\n<script type="application/ld+json">${ldSafe}</script>`;
  res.status(status).set("Content-Type", "text/html; charset=utf-8");
  // Function replacements, not strings: camp copy and prices contain "$", and a
  // literal "$&" / "$'" in a replacement string would splice in matched text.
  res.send(INDEX_HTML
    .replace(/<title>.*?<\/title>/, () => `<title>${escHtml(title)}</title>`)
    .replace("<!--OGTAGS-->", () => head)
    .replace('<div id="root"></div>', () => `<div id="root">${body}</div>`));
}

app.get("/api/admin/contact-messages", auth, adminOnly, (_req,res) =>
  res.json({ messages: db.prepare("SELECT * FROM contact_messages ORDER BY id DESC LIMIT 500").all() }));
app.get("/api/admin/email-delivery", auth, adminOnly, (_req,res) => res.json({ emails: mailer.list() }));
app.post("/api/admin/email-delivery/:id/retry", auth, adminOnly, async (req,res) => {
  res.json(await mailer.retry(String(req.params.id)));
});
app.get("*", renderIndex);
app.use((err, req, res, next) => {
  console.error("Request failed:", req.method, req.path, err.message);
  if (res.headersSent) return next(err);
  res.status(err.status === 413 ? 413 : 500).json({ error: err.status === 413 ? "That upload is too large." : "Something went wrong. Please try again." });
});

app.listen(PORT, () => console.log(`Bim Kids platform running on port ${PORT}`));
