#!/usr/bin/env node
// server.js, the inbound phone channel (Telegram).
//
// Text the bot a trigger in plain words and it replies with a DRAFTED follow-up
// and queues it for approval. It NEVER emails the customer on its own, the
// Telegram reply is your private draft, and approving the send is a deliberate,
// separate step (the CLI's `approve` command, with DRY_RUN off). This mirrors the
// secretary kit's Telegram step (Lesson 2) so it feels familiar.
//
// You can text either a contact id ("c-1002 quote_sent") or a free-form note
// ("follow up with Dana, bathroom remodel wrapped up, ask for a review").
//
// Uses Telegram's long-polling HTTP API via fetch, no extra dependency.
import { config } from "./config.js";
import { loadContacts } from "./contacts.js";
import { processTrigger } from "./pipeline.js";

const API = (method) => `https://api.telegram.org/bot${config.telegram.token}/${method}`;

async function tg(method, body) {
  const res = await fetch(API(method), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!json.ok) throw new Error(`Telegram ${method} failed: ${json.description}`);
  return json.result;
}

function allowed(chatId) {
  if (!config.telegram.allowedChatId) return true;
  return String(chatId) === String(config.telegram.allowedChatId);
}

const TRIGGER_TYPES = ["job_done", "no_show", "quote_sent", "quiet", "booked", "estimate_visit"];

/**
 * Turn a free-form Telegram text into a trigger. Two shapes:
 *   "c-1002 quote_sent some context"  → contact id + type + context
 *   "anything else"                   → a free-form note against the first match
 * We try to resolve a contact id or a name from the store so the brain has real
 * history to work from.
 */
function parseTrigger(text, store) {
  const tokens = text.trim().split(/\s+/);
  let contactId = null;
  let type = "quiet";

  // Look for an explicit contact id (c-####) anywhere in the message.
  const idTok = tokens.find((t) => /^c-\w+$/i.test(t));
  if (idTok && store.byId.has(idTok)) contactId = idTok;

  // Look for a known trigger type word.
  const typeTok = tokens.find((t) => TRIGGER_TYPES.includes(t.toLowerCase()));
  if (typeTok) type = typeTok.toLowerCase();

  // If no id, try to match a contact by a name mentioned in the text.
  if (!contactId) {
    const lower = text.toLowerCase();
    const match = store.contacts.find((c) => lower.includes(c.name.split(" ")[0].toLowerCase()));
    if (match) contactId = match.id;
  }

  return contactId
    ? { contact_id: contactId, type, occurred_at: "", context: text }
    : null;
}

async function handleMessage(msg, store) {
  const chatId = msg.chat.id;
  const text = (msg.text || "").trim();
  if (!text) return;

  if (!allowed(chatId)) {
    await tg("sendMessage", { chat_id: chatId, text: "This bot is private." });
    return;
  }

  if (text === "/start" || text === "/help") {
    await tg("sendMessage", {
      chat_id: chatId,
      text:
        "🐇 Follow-up bot. Tell me who to follow up with and why, and I'll draft a warm message from their history, queued for your approval.\n\n" +
        'Examples:\n"c-1002 quote_sent" \n"follow up with Dana, bathroom remodel wrapped up, ask for a review"\n\n' +
        "I draft and queue only, I never email a customer on my own.",
    });
    return;
  }

  const trigger = parseTrigger(text, store);
  if (!trigger) {
    await tg("sendMessage", {
      chat_id: chatId,
      text:
        "I couldn't match that to a contact. Try a contact id (e.g. c-1002) or a name in your store.\n" +
        "List eligible contacts with the MCP tool `followup_due`, or `npm run queue` on your machine.",
    });
    return;
  }

  await tg("sendChatAction", { chat_id: chatId, action: "typing" });
  try {
    const result = await processTrigger(trigger, store);
    if (result.skipped) {
      await tg("sendMessage", { chat_id: chatId, text: `⏭ Skipped: ${result.reason}` });
      return;
    }
    const reply =
      "🧾 DRAFT (queued for approval, nothing sent to the customer):\n\n" +
      result.planText +
      `\n\nPreview: ${result.htmlPath}\n` +
      "Approve a send from your computer:\n" +
      `  npm run approve -- ${result.item.id}\n(DRY_RUN must be off to actually email.)`;
    await tg("sendMessage", { chat_id: chatId, text: reply });
  } catch (err) {
    await tg("sendMessage", { chat_id: chatId, text: `Couldn't draft that: ${err.message}` });
  }
}

async function main() {
  if (!config.telegram.token) {
    console.error(
      "TELEGRAM_BOT_TOKEN is not set. Add it in .env (run `npm run setup`) to use the phone channel.\n" +
        "You can still draft follow-ups without Telegram:  npm run dryrun  /  npm run draft",
    );
    process.exit(1);
  }
  const store = loadContacts(config.contactsPath);
  console.log(`🐇 follow-up-bot Telegram channel listening (DRY_RUN=${config.dryRun}). Text the bot a follow-up.`);
  console.log("   Drafts + queues only, the bot never emails a customer by itself. Ctrl-C to stop.");

  let offset = 0;
  // Long-poll loop.
  for (;;) {
    let updates;
    try {
      updates = await tg("getUpdates", { offset, timeout: 30 });
    } catch (err) {
      console.error(`poll error: ${err.message}; retrying in 3s`);
      await new Promise((r) => setTimeout(r, 3000));
      continue;
    }
    for (const u of updates) {
      offset = u.update_id + 1;
      if (u.message) await handleMessage(u.message, store).catch((e) => console.error(e.message));
    }
  }
}

main();
