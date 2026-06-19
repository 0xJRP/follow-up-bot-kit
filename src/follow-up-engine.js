// follow-up-engine.js, the Claude brain.
//
// Turns a TRIGGER (job done, no-show, quote sent, X days quiet) plus a contact's
// recorded history into a STRUCTURED follow-up draft (subject + body + a short
// rationale). We use the official Anthropic SDK with structured outputs
// (client.messages.parse + zodOutputFormat) so Claude returns a typed object we
// can trust, queue, and log.
//
// Model: defaults to claude-opus-4-8 (overridable via ANTHROPIC_MODEL).
// We deliberately do NOT pass temperature / top_p / top_k / thinking.budget_tokens
//, those are removed on claude-opus-4-8 and return HTTP 400.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { config } from "./config.js";
import { historyForPrompt } from "./contacts.js";

// What we ask Claude to produce. A draft is a subject line, a short body, and a
// one-line rationale the human can sanity-check before approving the send.
const DraftSchema = z.object({
  subject: z.string().describe("A short, specific email subject line. No emoji, no ALL CAPS."),
  body: z
    .string()
    .describe(
      "The follow-up message body, plain text. Keep it to a few short sentences. Reference the actual history. Sign off as the business owner. Do NOT invent facts, prices, dates, or commitments not present in the history or context.",
    ),
  rationale: z
    .string()
    .describe("One sentence explaining why this is the right follow-up, for the human reviewer."),
  recommend_auto_send: z
    .boolean()
    .describe(
      "True only if this is a clearly low-risk, low-stakes touch (e.g. a friendly check-in) with no pricing, no commitments, and no sensitive context. The human still decides; this is only a hint.",
    ),
});

/** @typedef {z.infer<typeof DraftSchema>} RawDraft */

function buildSystemPrompt(store) {
  const biz = { ...store.business, ...config.business };
  return [
    "You write short, personal customer follow-up messages for a local service business.",
    `The business is "${biz.name || config.business.name}".`,
    biz.ownerFirstName || biz.owner_first_name
      ? `Sign off as ${biz.ownerFirstName || biz.owner_first_name}, the owner.`
      : "Sign off as the owner.",
    `Tone: ${config.tone}.`,
    "",
    "HARD RULES, follow exactly:",
    "1. Use ONLY the facts in the contact's history and the trigger context. Never invent a",
    "   price, a date, a discount, a promise, or a detail that is not given to you.",
    "2. Keep it short: a greeting, two or three sentences, and a sign-off. No walls of text.",
    "3. Be human and specific. Reference the actual job or interaction. Avoid generic filler",
    "   and obvious template language.",
    "4. No pressure. One clear, easy next step at most (reply, rebook, ask a question).",
    "5. This is a DRAFT a human will review before it is ever sent. Write it so it could go",
    "   out as-is, but assume a person will read it first.",
    "6. Never include unsubscribe spam, tracking links, or anything the business did not ask for.",
  ].join("\n");
}

function buildUserPrompt(contact, trigger) {
  return [
    `Write a follow-up to ${contact.name}.`,
    "",
    `Trigger: ${trigger.type}`,
    trigger.occurred_at ? `When it happened: ${trigger.occurred_at}` : "",
    trigger.context ? `Context for this follow-up: ${trigger.context}` : "",
    "",
    "Recent history with this contact (most recent first):",
    historyForPrompt(contact) || "(no recorded history)",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Ask Claude to draft a follow-up for one resolved trigger.
 * @param {object} contact resolved, eligible contact (NOT unsubscribed)
 * @param {object} trigger {type, occurred_at, context}
 * @param {object} store loaded contact store (for business identity)
 * @returns {Promise<RawDraft>}
 */
export async function draftFollowUp(contact, trigger, store) {
  if (!config.anthropicApiKey) {
    throw new Error(
      "ANTHROPIC_API_KEY is not set. Run `npm run setup` or add it to .env / your environment.",
    );
  }
  const client = new Anthropic({ apiKey: config.anthropicApiKey });

  const response = await client.messages.parse({
    model: config.model,
    max_tokens: 1200,
    system: buildSystemPrompt(store),
    messages: [{ role: "user", content: buildUserPrompt(contact, trigger) }],
    output_config: { format: zodOutputFormat(DraftSchema, "follow_up_draft") },
  });

  if (response.stop_reason === "refusal") {
    throw new Error("The model declined this request (stop_reason: refusal).");
  }
  const parsed = response.parsed_output;
  if (!parsed) {
    throw new Error("Could not parse a structured follow-up from the model response.");
  }
  return parsed;
}
