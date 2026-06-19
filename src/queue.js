// queue.js, the approval queue and the touch log.
//
// A drafted follow-up is QUEUED (written as a file under queue/) for a human to
// approve. Approving moves it to the send path; declining drops it. Every touch
// the kit takes, drafted, queued, sent, skipped, suppressed, is appended to a
// touch log (data/touch-log.jsonl) so you always have a paper trail of who was
// contacted and why. None of this sends anything; sending is a separate, gated
// step (see mailer.js).
import { writeFileSync, readFileSync, readdirSync, existsSync, mkdirSync, appendFileSync, unlinkSync } from "node:fs";
import { resolve } from "node:path";
import { QUEUE_DIR, TOUCH_LOG } from "./config.js";

/** Append a structured event to the touch log. Never throws on a logging failure. */
export function logTouch(event) {
  try {
    const line = JSON.stringify({ at: new Date().toISOString(), ...event });
    appendFileSync(TOUCH_LOG, line + "\n", "utf8");
  } catch {
    // Logging is best-effort; do not let it break the pipeline.
  }
}

/**
 * Write a queued follow-up to disk for approval. Returns the queue item path.
 * Status is "queued", it has NOT been sent. `auto_send_eligible` records whether
 * the auto-send allowlist + switch would have let it send without a human.
 */
export function enqueue(item) {
  mkdirSync(QUEUE_DIR, { recursive: true });
  const id = item.id;
  const path = resolve(QUEUE_DIR, `${id}.json`);
  const record = { status: "queued", queued_at: new Date().toISOString(), ...item };
  writeFileSync(path, JSON.stringify(record, null, 2), "utf8");
  return path;
}

/** Read every queued follow-up (status === "queued"), oldest first. */
export function listQueue() {
  if (!existsSync(QUEUE_DIR)) return [];
  return readdirSync(QUEUE_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      const p = resolve(QUEUE_DIR, f);
      try {
        return { path: p, ...JSON.parse(readFileSync(p, "utf8")) };
      } catch {
        return null;
      }
    })
    .filter((x) => x && x.status === "queued")
    .sort((a, b) => String(a.queued_at).localeCompare(String(b.queued_at)));
}

/** Load one queued item by id. */
export function getQueued(id) {
  const p = resolve(QUEUE_DIR, `${id}.json`);
  if (!existsSync(p)) return null;
  return { path: p, ...JSON.parse(readFileSync(p, "utf8")) };
}

/** Remove a queue item (after it has been sent or declined). */
export function dequeue(id) {
  const p = resolve(QUEUE_DIR, `${id}.json`);
  if (existsSync(p)) unlinkSync(p);
}

/** Generate a stable, sortable queue id for a touch. */
export function makeTouchId(contactId) {
  const d = new Date();
  const stamp =
    d.getFullYear().toString() +
    String(d.getMonth() + 1).padStart(2, "0") +
    String(d.getDate()).padStart(2, "0") +
    String(d.getHours()).padStart(2, "0") +
    String(d.getMinutes()).padStart(2, "0");
  const rand = Math.floor(Math.random() * 9000 + 1000);
  return `F-${stamp}-${contactId}-${rand}`;
}
