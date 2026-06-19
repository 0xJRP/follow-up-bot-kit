// render.js, turn a follow-up draft into a clean preview + a plain-text plan.
//
// We render self-contained HTML (no external assets) so you can eyeball the
// drafted message exactly as a customer would read it before approving a send.
// No headless-browser binary to install; print to PDF from any browser if you
// want a file. We also produce a plain-text plan used in the CLI approval prompt
// and the Telegram reply.
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { OUT_DIR } from "./config.js";

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}

/**
 * Render a follow-up draft to an HTML preview string.
 * @param {object} t a queue item: { id, contact, trigger, draft }
 */
export function renderHtml(t) {
  const { contact, trigger, draft } = t;
  const bodyHtml = esc(draft.body).replace(/\n/g, "<br />");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Follow-up draft, ${esc(contact.name)}</title>
<style>
  :root { --ink:#1a1a1a; --muted:#6b7280; --line:#e3e6eb; --navy:#0a0e1c; --green:#15803d; }
  * { box-sizing: border-box; }
  body { font: 15px/1.6 -apple-system, "Segoe UI", Inter, Roboto, Arial, sans-serif;
         color: var(--ink); margin: 0; background:#f5f6f8; }
  .sheet { max-width: 640px; margin: 32px auto; padding: 0 16px; }
  .card { background:#fff; border:1px solid var(--line); border-radius:10px; overflow:hidden; }
  .meta { background:#0a0e1c; color:#fff; padding: 14px 20px; font-size: 13px; }
  .meta .trig { display:inline-block; background:#1d3a8a; border-radius: 5px; padding: 2px 8px;
                font-size: 12px; letter-spacing:.5px; text-transform: uppercase; }
  .meta .who { font-size: 15px; font-weight: 700; margin-top: 6px; }
  .email { padding: 20px; }
  .subject { font-weight: 700; font-size: 17px; margin: 0 0 4px; }
  .to { color: var(--muted); font-size: 13px; margin-bottom: 16px; border-bottom:1px solid var(--line);
        padding-bottom: 12px; }
  .body { white-space: normal; }
  .why { margin: 18px 20px 0; padding: 12px 14px; background:#f0fdf4; border:1px solid #bbf7d0;
         border-radius:8px; font-size: 13px; color: var(--green); }
  footer { padding: 14px 20px 18px; font-size: 12px; color: var(--muted); }
  .draft-badge { position: fixed; top: 14px; left: 14px; background:#fef3c7; color:#92400e;
                 border:1px solid #fcd34d; border-radius: 6px; padding: 4px 10px; font-size: 12px;
                 font-weight: 700; }
  @media print { .draft-badge { display:none; } body { background:#fff; } .sheet { margin: 0; } }
</style>
</head>
<body>
  <div class="draft-badge">DRAFT, review before sending</div>
  <div class="sheet">
    <div class="card">
      <div class="meta">
        <span class="trig">${esc(trigger.type)}</span>
        <div class="who">Follow-up to ${esc(contact.name)}</div>
      </div>
      <div class="email">
        <p class="subject">${esc(draft.subject)}</p>
        <div class="to">To: ${esc(contact.name)} &lt;${esc(contact.email)}&gt;</div>
        <div class="body">${bodyHtml}</div>
      </div>
      ${draft.rationale ? `<div class="why"><strong>Why this:</strong> ${esc(draft.rationale)}</div>` : ""}
      <footer>
        This is a draft. Nothing has been sent. Approve from your machine to send,
        or edit the trigger and re-draft.
      </footer>
    </div>
  </div>
</body>
</html>`;
}

/** Render and write the HTML preview to out/. Returns the file path. */
export function writePreview(t) {
  mkdirSync(OUT_DIR, { recursive: true });
  const file = resolve(OUT_DIR, `${t.id}.html`);
  writeFileSync(file, renderHtml(t), "utf8");
  return file;
}

/** A plain-text plan of the draft, used in approval prompts and Telegram. */
export function planText(t) {
  const { contact, trigger, draft } = t;
  const lines = [];
  lines.push(`FOLLOW-UP DRAFT ${t.id}`);
  lines.push(`Trigger: ${trigger.type}${trigger.occurred_at ? ` (${trigger.occurred_at})` : ""}`);
  lines.push(`To:      ${contact.name} <${contact.email}>`);
  lines.push(`Subject: ${draft.subject}`);
  lines.push("");
  lines.push(draft.body);
  lines.push("");
  if (draft.rationale) lines.push(`Why: ${draft.rationale}`);
  return lines.join("\n");
}
