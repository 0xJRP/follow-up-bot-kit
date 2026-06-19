// mailer.js, the ONLY path that leaves the machine. Heavily gated.
//
// A follow-up is emailed only when ALL of these are true:
//   1. config.dryRun is false (the global kill switch, default true), AND
//   2. the caller passes an explicit `confirmed: true`, meaning either a human
//      typed "yes" to approve, OR the documented auto-send allowlist approved it
//      (AUTO_SEND=true AND the trigger type is in AUTO_SEND_TYPES), AND
//   3. it is not currently quiet hours (sends are held until morning), AND
//   4. the contact has an email and has NOT unsubscribed.
// In dry-run, sendFollowUp returns a "planned" result and touches no network.
import nodemailer from "nodemailer";
import { config } from "./config.js";
import { inQuietHours } from "./quiet-hours.js";

/** Build (but do not send) the email plan for a queued follow-up. */
export function planEmail(t) {
  return {
    to: t.contact.email || "(no email on file)",
    from: config.smtp.from || config.business.email || "(SMTP not configured)",
    subject: t.draft.subject,
  };
}

/**
 * Send an approved follow-up. Returns a structured result; never throws on a
 * gated path. `opts.confirmed` must be explicitly true (human yes OR auto-send
 * allowlist). `opts.via` records who approved it ("human" | "auto-send").
 */
export async function sendFollowUp(t, opts = {}) {
  const plan = planEmail(t);

  // Lock 1: global kill switch.
  if (config.dryRun) {
    return { sent: false, reason: "dry-run", plan };
  }
  // Lock 2: explicit confirmation (a human typed yes, or auto-send approved).
  if (opts.confirmed !== true) {
    return { sent: false, reason: "not-confirmed", plan };
  }
  // Lock 3: never reach out to someone who opted out.
  if (t.contact.unsubscribed) {
    return { sent: false, reason: "unsubscribed", plan };
  }
  if (!t.contact.email) {
    return { sent: false, reason: "no-email", plan };
  }
  // Lock 4: quiet hours, hold until morning rather than ping someone at night.
  const qh = inQuietHours();
  if (qh.quiet) {
    return { sent: false, reason: "quiet-hours", plan, quietWindow: qh.window };
  }
  // Preconditions for a real send.
  if (!config.smtp.host || !config.smtp.user) {
    return { sent: false, reason: "smtp-not-configured", plan };
  }

  const transport = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: { user: config.smtp.user, pass: config.smtp.pass },
  });

  const info = await transport.sendMail({
    from: plan.from,
    to: plan.to,
    subject: plan.subject,
    text: t.draft.body,
  });

  return { sent: true, messageId: info.messageId, plan, via: opts.via || "human" };
}

/**
 * Decide whether a touch qualifies for auto-send WITHOUT a human, per the
 * documented switch. Returns { eligible, reason }. This is gated even when true:
 * dry-run and quiet hours still apply in sendFollowUp.
 */
export function autoSendEligible(t) {
  if (!config.autoSend) return { eligible: false, reason: "AUTO_SEND is off (default)" };
  if (!config.autoSendTypes.includes(String(t.trigger.type).toLowerCase())) {
    return {
      eligible: false,
      reason: `trigger "${t.trigger.type}" is not in AUTO_SEND_TYPES allowlist`,
    };
  }
  if (t.draft.recommend_auto_send === false) {
    return { eligible: false, reason: "model flagged this touch as not low-risk" };
  }
  return { eligible: true, reason: "low-risk type on the auto-send allowlist" };
}
