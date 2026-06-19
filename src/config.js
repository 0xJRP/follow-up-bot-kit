// config.js, load .env (no external dotenv dependency) and expose typed config.
//
// We parse .env ourselves with a tiny loader so the kit has one fewer dependency
// to vet. Every value can ALSO come from a real environment variable, which is
// what lets `npm run dryrun` work non-interactively in CI (set the vars, no .env
// file needed).
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(__dirname, "..");

/** Parse a .env file into key/value pairs. Real process.env always wins. */
export function loadEnvFile(envPath = resolve(ROOT, ".env")) {
  if (!existsSync(envPath)) return;
  const text = readFileSync(envPath, "utf8");
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    // Strip matching surrounding quotes.
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    // Real environment variables take precedence over the file (CI-friendly).
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

loadEnvFile();

function bool(v, dflt = false) {
  if (v === undefined || v === "") return dflt;
  return String(v).toLowerCase() === "true" || v === "1";
}

function num(v, dflt) {
  const n = Number(v);
  return Number.isFinite(n) ? n : dflt;
}

/** Parse a comma-separated list into a trimmed, lowercased array. */
function list(v) {
  if (!v) return [];
  return String(v)
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** The single source of truth for runtime configuration. */
export const config = {
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || "",
  // Default to the most capable Opus-tier model; overridable for high-volume use.
  model: process.env.ANTHROPIC_MODEL || "claude-opus-4-8",

  // Your contact + history store. The bot can only follow up with people in here,
  // and it personalizes from each contact's recorded history.
  contactsPath: resolve(
    ROOT,
    process.env.CONTACTS_PATH || "./data/contacts.json",
  ),

  business: {
    name: process.env.BUSINESS_NAME || "Your Company LLC",
    ownerFirstName: process.env.BUSINESS_OWNER_FIRST_NAME || "",
    email: process.env.BUSINESS_EMAIL || "",
    phone: process.env.BUSINESS_PHONE || "",
  },

  // Tone of voice the drafts should use, in plain words.
  tone: process.env.FOLLOW_UP_TONE || "warm, brief, and genuinely helpful, never pushy or salesy",

  // Quiet hours: drafts created (or auto-sends attempted) inside this window are
  // held until morning. Sending stays a human decision regardless.
  quietHours: {
    start: process.env.QUIET_HOURS_START || "21:00",
    end: process.env.QUIET_HOURS_END || "08:00",
    timezone: process.env.QUIET_HOURS_TIMEZONE || "America/Los_Angeles",
  },

  // Auto-send (OFF by default). Two things must be true for a touch to auto-send:
  //   1. AUTO_SEND=true, AND
  //   2. the trigger type is in AUTO_SEND_TYPES (the low-risk allowlist).
  // Even then, DRY_RUN must be false. See README → "The auto-send switch".
  autoSend: bool(process.env.AUTO_SEND, false),
  autoSendTypes: list(process.env.AUTO_SEND_TYPES), // e.g. "job_done,quiet"

  smtp: {
    host: process.env.SMTP_HOST || "",
    port: num(process.env.SMTP_PORT, 587),
    secure: bool(process.env.SMTP_SECURE, false),
    user: process.env.SMTP_USER || "",
    pass: process.env.SMTP_PASS || "",
    from: process.env.SMTP_FROM || process.env.SMTP_USER || "",
  },

  telegram: {
    token: process.env.TELEGRAM_BOT_TOKEN || "",
    allowedChatId: process.env.TELEGRAM_ALLOWED_CHAT_ID || "",
  },

  // Global kill switch. true => every send path is a hard no-op (no email leaves
  // the machine). Default true so a fresh checkout, a demo, and CI never send.
  dryRun: bool(process.env.DRY_RUN, true),
};

export const OUT_DIR = resolve(ROOT, "out");
export const QUEUE_DIR = resolve(ROOT, "queue");
export const TOUCH_LOG = resolve(ROOT, "data/touch-log.jsonl");
