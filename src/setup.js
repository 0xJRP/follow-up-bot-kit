#!/usr/bin/env node
// setup.js, the friendly first-run wizard.
//
// Writes a .env file (Claude API key + the trigger source + business identity +
// optional email creds + the auto-send switch) and copies the sample contact
// store to data/contacts.json so the business has its own editable file.
// Designed to be run by a non-developer: it explains each step in plain English.
//
// It ALSO reads from environment variables, so it can run non-interactively
// (e.g. in CI: `ANTHROPIC_API_KEY=... npm run setup` writes a .env with no
// prompts). Any value already present in the environment is used as the default
// and, when --non-interactive / no TTY, accepted without asking.
import { writeFileSync, copyFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { ROOT } from "./config.js";

const ENV_PATH = resolve(ROOT, ".env");
const SAMPLE_CONTACTS = resolve(ROOT, "data/contacts.sample.json");
const USER_CONTACTS = resolve(ROOT, "data/contacts.json");

const nonInteractive = !stdin.isTTY || process.argv.includes("--non-interactive");

async function run() {
  console.log("\n🐇  follow-up-bot-kit setup\n");
  console.log("This creates your .env and a contact store you own. Nothing is sent anywhere.\n");

  let rl = null;
  if (!nonInteractive) rl = createInterface({ input: stdin, output: stdout });

  /** Ask a question; fall back to env var / default when non-interactive. */
  async function ask(label, envKey, dflt = "") {
    const envVal = process.env[envKey];
    const fallback = envVal !== undefined && envVal !== "" ? envVal : dflt;
    if (nonInteractive) return fallback;
    const suffix = fallback ? ` [${fallback}]` : "";
    const answer = (await rl.question(`${label}${suffix}: `)).trim();
    return answer || fallback;
  }

  // ── Claude brain ────────────────────────────────────────────────────────
  console.log("── Claude (the brain) ───────────────────────────────");
  console.log("Get a key at https://console.anthropic.com/  (looks like sk-ant-...)");
  const apiKey = await ask("Anthropic API key", "ANTHROPIC_API_KEY", "");
  const model = await ask(
    "Model (claude-opus-4-8 default; claude-haiku-4-5 is cheaper/faster)",
    "ANTHROPIC_MODEL",
    "claude-opus-4-8",
  );

  // ── The trigger source: your contact store ───────────────────────────────
  console.log("\n── Your contact store (the trigger source, you own this file) ──");
  console.log("Contacts + their history (jobs done, quotes sent, no-shows). The bot only");
  console.log("follows up with people in here, and personalizes from their history.");
  if (!existsSync(USER_CONTACTS)) {
    copyFileSync(SAMPLE_CONTACTS, USER_CONTACTS);
    console.log(`✅ Copied a sample to ${rel(USER_CONTACTS)}, open it and put in your real contacts.`);
  } else {
    console.log(`(Keeping your existing ${rel(USER_CONTACTS)}.)`);
  }
  const contactsPath = await ask("Contact store path", "CONTACTS_PATH", "./data/contacts.json");

  // ── Business identity ─────────────────────────────────────────────────────
  console.log("\n── Your business (used in the messages) ─────────────");
  const businessName = await ask("Business name", "BUSINESS_NAME", "Your Company LLC");
  const ownerFirst = await ask("Owner first name (who the follow-up signs off as)", "BUSINESS_OWNER_FIRST_NAME", "");
  const businessEmail = await ask("Business email", "BUSINESS_EMAIL", "");
  const businessPhone = await ask("Business phone", "BUSINESS_PHONE", "");
  const tone = await ask(
    "Tone of voice for follow-ups",
    "FOLLOW_UP_TONE",
    "warm, brief, and genuinely helpful, never pushy or salesy",
  );

  // ── Quiet hours ───────────────────────────────────────────────────────────
  console.log("\n── Quiet hours (no follow-up lands late at night) ───");
  const qhStart = await ask("Quiet hours start (HH:MM)", "QUIET_HOURS_START", "21:00");
  const qhEnd = await ask("Quiet hours end (HH:MM)", "QUIET_HOURS_END", "08:00");
  const qhTz = await ask("Timezone", "QUIET_HOURS_TIMEZONE", "America/Los_Angeles");

  // ── Auto-send switch (OFF by default) ─────────────────────────────────────
  console.log("\n── Auto-send (OFF by default, read the README first) ──");
  console.log("By default EVERY follow-up waits for your approval. You can let low-risk");
  console.log("types send automatically. This stays OFF unless you deliberately turn it on.");
  const autoSend = process.env.AUTO_SEND !== undefined ? process.env.AUTO_SEND : "false";
  const autoSendTypes = await ask(
    "Auto-send allowlist (comma-separated trigger types, blank = none)",
    "AUTO_SEND_TYPES",
    "",
  );

  // ── Email (optional) ──────────────────────────────────────────────────────
  console.log("\n── Email (optional, only needed to actually send) ──");
  console.log("Skip these to stay draft-only. SMTP works with Gmail app passwords, Fastmail, etc.");
  const smtpHost = await ask("SMTP host (blank to skip)", "SMTP_HOST", "");
  const smtpPort = await ask("SMTP port", "SMTP_PORT", "587");
  const smtpSecure = await ask("SMTP secure (true/false)", "SMTP_SECURE", "false");
  const smtpUser = await ask("SMTP username", "SMTP_USER", businessEmail);
  const smtpPass = await ask("SMTP password / app password", "SMTP_PASS", "");
  const smtpFrom = await ask("From: address", "SMTP_FROM", smtpUser);

  // ── Telegram (optional) ───────────────────────────────────────────────────
  console.log("\n── Telegram phone channel (optional) ────────────────");
  console.log("Reuse the bot from Lesson 2: message @BotFather → /newbot → paste the token.");
  const tgToken = await ask("Telegram bot token (blank to skip)", "TELEGRAM_BOT_TOKEN", "");
  const tgChat = await ask("Restrict to your Telegram user id (blank = anyone)", "TELEGRAM_ALLOWED_CHAT_ID", "");

  // ── Safety switch ─────────────────────────────────────────────────────────
  // Keep DRY_RUN=true by default. Only an explicit env flag flips it here.
  const dryRun = process.env.DRY_RUN !== undefined ? process.env.DRY_RUN : "true";

  if (rl) await rl.close();

  const env = [
    "# Written by `npm run setup`. Secrets, do NOT commit this file (.gitignored).",
    "",
    `ANTHROPIC_API_KEY=${apiKey}`,
    `ANTHROPIC_MODEL=${model}`,
    "",
    `CONTACTS_PATH=${contactsPath}`,
    "",
    `BUSINESS_NAME=${businessName}`,
    `BUSINESS_OWNER_FIRST_NAME=${ownerFirst}`,
    `BUSINESS_EMAIL=${businessEmail}`,
    `BUSINESS_PHONE=${businessPhone}`,
    `FOLLOW_UP_TONE=${tone}`,
    "",
    `QUIET_HOURS_START=${qhStart}`,
    `QUIET_HOURS_END=${qhEnd}`,
    `QUIET_HOURS_TIMEZONE=${qhTz}`,
    "",
    "# Auto-send: leave AUTO_SEND=false to require approval for everything (default).",
    "# Set AUTO_SEND=true AND list low-risk types in AUTO_SEND_TYPES to let those send",
    "# without a per-message yes. DRY_RUN and quiet hours still apply.",
    `AUTO_SEND=${autoSend}`,
    `AUTO_SEND_TYPES=${autoSendTypes}`,
    "",
    `SMTP_HOST=${smtpHost}`,
    `SMTP_PORT=${smtpPort}`,
    `SMTP_SECURE=${smtpSecure}`,
    `SMTP_USER=${smtpUser}`,
    `SMTP_PASS=${smtpPass}`,
    `SMTP_FROM=${smtpFrom}`,
    "",
    `TELEGRAM_BOT_TOKEN=${tgToken}`,
    `TELEGRAM_ALLOWED_CHAT_ID=${tgChat}`,
    "",
    "# Global kill switch. true => nothing can ever be emailed (safe default).",
    `DRY_RUN=${dryRun}`,
    "",
  ].join("\n");

  writeFileSync(ENV_PATH, env, "utf8");

  console.log(`\n✅ Wrote ${rel(ENV_PATH)}`);
  console.log("\nNext:");
  console.log("  1. Open data/contacts.json and put in YOUR real contacts + history.");
  console.log("  2. Run:  npm run dryrun     (drafts + queues from the sample triggers; sends nothing)");
  console.log("  3. Review:  npm run queue");
  console.log("  4. When ready, set DRY_RUN=false and:  npm run approve");
  if (!apiKey) {
    console.log("\n⚠️  No API key set, `npm run dryrun` will need ANTHROPIC_API_KEY to call Claude.");
  }
  console.log("\nDRY_RUN is on by default. The bot will never email a customer until you turn it off.\n");
}

function rel(p) {
  return p.replace(ROOT + "/", "");
}

run().catch((err) => {
  console.error(`\n❌ setup failed: ${err.message}`);
  process.exitCode = 1;
});
