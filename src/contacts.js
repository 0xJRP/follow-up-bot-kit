// contacts.js, load and query the contact + history store you own.
//
// This is the heart of the kit: the bot can ONLY follow up with people in this
// file, and it personalizes each message from that contact's recorded history
// (jobs done, quotes sent, no-shows, notes). It is your data, in your store.
//
// Defense in depth: we resolve and validate every contact here before the brain
// ever sees them, and we enforce the unsubscribe flag in code so a model can
// never talk the kit into messaging someone who opted out.
import { readFileSync, existsSync } from "node:fs";

/**
 * @typedef {Object} HistoryEntry
 * @property {string} date  ISO date (YYYY-MM-DD)
 * @property {string} type  e.g. job_done, quote_sent, no_show, booked
 * @property {string} note  plain-English note
 *
 * @typedef {Object} Contact
 * @property {string} id
 * @property {string} name
 * @property {string} email
 * @property {string} [phone]
 * @property {string[]} [tags]
 * @property {boolean} unsubscribed
 * @property {HistoryEntry[]} history
 */

/** Load the contact store from disk. Returns { business, quiet_hours, contacts, byId }. */
export function loadContacts(path) {
  if (!existsSync(path)) {
    throw new Error(
      `Contact store not found at ${path}\n` +
        `→ Run "npm run setup" (it copies the sample), or set CONTACTS_PATH in .env.`,
    );
  }
  const json = JSON.parse(readFileSync(path, "utf8"));
  const contacts = (json.contacts || [])
    .filter((c) => c && c.id && c.name)
    .map((c) => ({
      id: String(c.id).trim(),
      name: String(c.name).trim(),
      email: String(c.email || "").trim(),
      phone: c.phone ? String(c.phone).trim() : "",
      tags: Array.isArray(c.tags) ? c.tags.map((t) => String(t)) : [],
      unsubscribed: Boolean(c.unsubscribed),
      history: Array.isArray(c.history) ? c.history : [],
    }));
  if (!contacts.length) {
    throw new Error(`Contact store at ${path} has no usable contacts.`);
  }
  const byId = new Map(contacts.map((c) => [c.id, c]));
  return { business: json.business || {}, quietHours: json.quiet_hours || null, contacts, byId };
}

/** Most-recent-first history, capped, as a compact string for the prompt. */
export function historyForPrompt(contact, max = 6) {
  const sorted = [...(contact.history || [])].sort((a, b) =>
    String(b.date).localeCompare(String(a.date)),
  );
  return sorted
    .slice(0, max)
    .map((h) => `- ${h.date} [${h.type}] ${h.note}`)
    .join("\n");
}

/**
 * Resolve a trigger to a contact and decide whether it's eligible.
 * Returns { contact, skip, reason }. `skip` is true when the contact opted out,
 * cannot be reached, or does not exist, the caller must never draft for a skip.
 */
export function resolveTrigger(store, trigger) {
  const contact = store.byId.get(trigger.contact_id);
  if (!contact) {
    return { contact: null, skip: true, reason: `no contact with id ${trigger.contact_id}` };
  }
  if (contact.unsubscribed) {
    return { contact, skip: true, reason: "contact has unsubscribed (opted out)" };
  }
  if (!contact.email) {
    return { contact, skip: true, reason: "contact has no email on file" };
  }
  return { contact, skip: false, reason: "" };
}
