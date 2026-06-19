// pipeline.js, trigger → draft → render → queue, in one place, reused by the
// CLI, the Telegram server, and the MCP server. It NEVER sends anything; it
// drafts, renders a preview, and writes the touch to the approval queue. Sending
// is a separate, explicitly-gated step (the `approve` command, mailer.js).
import { readFileSync } from "node:fs";
import { config } from "./config.js";
import { loadContacts, resolveTrigger } from "./contacts.js";
import { draftFollowUp } from "./follow-up-engine.js";
import { writePreview, planText } from "./render.js";
import { enqueue, makeTouchId, logTouch } from "./queue.js";
import { autoSendEligible } from "./mailer.js";

/**
 * Process a single trigger end to end (no send). Returns one of:
 *   { skipped:true, reason, contact }                         , opted out / unreachable
 *   { queued:true, item, htmlPath, planText, autoSend }       , drafted & queued
 * `store` is optional; pass it to reuse a loaded contact store across triggers.
 */
export async function processTrigger(trigger, store = null) {
  store = store || loadContacts(config.contactsPath);
  const { contact, skip, reason } = resolveTrigger(store, trigger);

  if (skip) {
    logTouch({ event: "skipped", contact_id: trigger.contact_id, trigger: trigger.type, reason });
    return { skipped: true, reason, contact };
  }

  const draft = await draftFollowUp(contact, trigger, store);
  const id = makeTouchId(contact.id);
  const item = {
    id,
    contact: {
      id: contact.id,
      name: contact.name,
      email: contact.email,
      unsubscribed: contact.unsubscribed,
    },
    trigger: { type: trigger.type, occurred_at: trigger.occurred_at || "", context: trigger.context || "" },
    draft,
  };

  const auto = autoSendEligible(item);
  item.auto_send_eligible = auto.eligible;
  item.auto_send_reason = auto.reason;

  const htmlPath = writePreview(item);
  const queuePath = enqueue(item);
  logTouch({
    event: "queued",
    id,
    contact_id: contact.id,
    trigger: trigger.type,
    auto_send_eligible: auto.eligible,
  });

  return { queued: true, item, htmlPath, planText: planText(item), queuePath, autoSend: auto };
}

/** Load triggers from a JSON file ({ triggers: [...] } or a bare array). */
export function loadTriggers(path) {
  const json = JSON.parse(readFileSync(path, "utf8"));
  return Array.isArray(json) ? json : json.triggers || [];
}
