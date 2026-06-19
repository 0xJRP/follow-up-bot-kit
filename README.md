# follow-up-bot-kit

**A trigger fires. Claude drafts the follow-up. You approve before it sends.**

The money you leave on the table is almost never the lead you never got. It's the customer you already won and never followed up with: the job that wrapped and never got a "how's everything holding up?", the quote you sent that went quiet, the no-show you never rebooked.

This kit watches for those moments, **job done, no-show, quote sent, X days quiet**, and for each one, Claude writes a short, warm, *personal* follow-up from that customer's own history. The draft lands in an approval queue. You glance at it, tap approve, and it goes. Or you skip it. **Nothing reaches a customer without your say-so.**

It follows up only with people in **your** contact store (a file you own and edit), respects unsubscribes and quiet hours, logs every touch, and **never moves money** (it drafts messages, that's it).

This is a real, runnable, MIT-licensed kit. No paywall, no neutered features. Run it on your own machine.

---

## Quickstart

```bash
git clone https://github.com/0xJRP/follow-up-bot-kit.git
cd follow-up-bot-kit
npm install
npm run setup     # friendly wizard: Claude API key + your contact store + business info
npm run dryrun    # drafts + queues follow-ups from sample triggers and SENDS NOTHING
```

`npm run dryrun` calls Claude, drafts a follow-up for each sample trigger, personalizes it from each contact's history, renders a preview into `out/`, writes each one to the approval queue, and prints exactly what would happen, then sends nothing. The unsubscribed contact in the sample is **skipped on purpose** so you can see the opt-out guard work. It's the safest way to see the whole pipeline end to end. (It needs `ANTHROPIC_API_KEY` set, since it actually calls Claude.)

When you're ready to work a real list of triggers:

```bash
npm run draft -- data/triggers.sample.json    # draft + queue from your own triggers file
npm run queue                                 # see everything waiting for approval
npm run approve                               # walk the queue; approve sends one by one
```

Open a preview in `out/` to read the message exactly as the customer would.

---

## What it does

```
   A trigger              Claude brain              Your queue
  ┌──────────┐   ───▶   ┌────────────────┐   ───▶   ┌──────────────────┐
  │ job done │          │ warm, personal │          │ drafted follow-up│
  │ no-show  │          │ follow-up from │          │ waiting for your │
  │ quote    │          │ THEIR history  │          │ approval → send  │
  │  sent... │          │ (no invented   │          │ (or skip / edit) │
  └──────────┘          │  facts)        │          └──────────────────┘
   Telegram / CLI / MCP  └────────────────┘           every touch logged
                          skips unsubscribed          quiet hours respected
```

1. **A trigger.** Something happened worth a follow-up: a job wrapped, a customer no-showed, a quote went quiet. Triggers come from a small JSON file (`data/triggers.sample.json`), the CLI, or a Telegram text. In production we wire these to your real CRM / scheduler so they fire on their own.
2. **A brain + your contact store.** Claude reads the trigger and the contact's recorded history from `data/contacts.json`, **a file you own and edit**, and writes a short, specific message. It is told, in hard rules, to use only the facts it's given: no invented prices, dates, or promises.
3. **A queued draft.** Each follow-up is rendered to a clean preview and written to the approval queue (`queue/`). Nothing has been sent.
4. **Your approval.** Run `npm run approve`. You see the message, approve with a typed `yes`, and it emails the customer. Decline → it stays queued. Edit the trigger and re-draft → it revises.
5. **Optional auto-send for low-risk types.** A friendly "how'd it go?" doesn't always need a human. You can let specific low-risk trigger types send automatically, but that switch **ships OFF** and is gated three ways (see below).
6. **Every touch logged.** Drafted, queued, sent, skipped, suppressed, all appended to `data/touch-log.jsonl` so you always have a record of who was contacted and why.

### The contact store is yours

`data/contacts.json` is the heart of the kit and you own it. The setup wizard copies a sample with real-looking contacts and histories; swap in yours. Each contact has an `id`, `name`, `email`, optional `tags`, an `unsubscribed` flag, and a `history` array (dated notes: jobs done, quotes sent, no-shows). The bot personalizes from that history and **can only follow up with people in this file**.

### Contact lookup as an MCP tool

The contact store is also exposed as an [MCP](https://modelcontextprotocol.io) server (`npm run mcp`, built on the official `@modelcontextprotocol/sdk`). It offers three **read-only** tools, `contact_search`, `contact_history`, `followup_due`, so any MCP-aware client (Claude Desktop, an agent) can reason about who's due for a follow-up without ever being able to send anything.

---

## The safety model: draft-first, approval by default

This kit is **draft-first by design**. That's the whole point, and it's Rabbithole's trust differentiator.

- **Nothing leaves your machine without your say-so.** Drafting, rendering, and queueing are local and send nothing.
- **Approval is the default.** Every follow-up waits in the queue until you approve it. A send happens only when (1) `DRY_RUN=false` in your `.env` **and** (2) you type `yes` (or auto-send approves it, see below). `DRY_RUN` defaults to `true` on a fresh checkout, a hard kill switch that makes every send path a no-op until you deliberately turn it off.
- **Unsubscribes are honored in code.** A contact with `unsubscribed: true` is skipped before the brain ever sees them, and the send path refuses them again. A model can't talk the kit into messaging someone who opted out.
- **Quiet hours are respected.** A send attempted late at night is held until morning. Drafting is never blocked; only the actual send waits.
- **The Telegram reply is your private draft.** When you text the bot, it replies to *you* with the draft and queues it. It does **not** email the customer.
- **Money is never moved.** The kit drafts messages. It does not charge cards, take payments, or touch a payment processor. There is no such code path.

| Path | What guards it |
|---|---|
| Draft a follow-up (Claude call) | Local; sends nothing to any customer |
| Render preview + queue | Local file writes to `out/` and `queue/` |
| Follow up with an unsubscribed contact | **Blocked (skipped before drafting and again at send)** |
| **Email an approved follow-up** | `DRY_RUN=false` **and** typed `yes` **and** not quiet hours |
| **Auto-send a low-risk follow-up** | `DRY_RUN=false` **and** `AUTO_SEND=true` **and** type in `AUTO_SEND_TYPES` **and** not quiet hours |
| Charge a card / take payment | **Not implemented (by design)** |

CI / demos stay safe automatically: with `DRY_RUN=true` (the default), `npm run dryrun` runs the whole pipeline and provably sends nothing.

### The auto-send switch (ships OFF)

Some follow-ups are low-stakes enough that you may not want to approve each one by hand (a friendly check-in after a finished job, say). You can opt specific trigger types into auto-send. It is **off by default** and gated so it can't surprise you:

1. `AUTO_SEND=true` in `.env` (default `false`), **and**
2. the trigger's type is in your `AUTO_SEND_TYPES` allowlist (e.g. `AUTO_SEND_TYPES=job_done,quiet`), **and**
3. `DRY_RUN=false`, **and**
4. it is not quiet hours, **and**
5. the model itself flagged the touch as low-risk (anything with pricing or commitments is never auto-sent).

Leave all of this untouched and **every** follow-up waits for your approval. That is the recommended default; turn auto-send on only once you trust the drafts for a specific, safe trigger type.

---

## Configuration

Run `npm run setup`, or copy `.env.example` to `.env` and fill it in. Every value can also be supplied as a real environment variable, so `npm run dryrun` works non-interactively in CI:

```bash
ANTHROPIC_API_KEY=sk-ant-... npm run dryrun
```

Key settings (see `.env.example` for all of them, with comments):

| Variable | What it's for |
|---|---|
| `ANTHROPIC_API_KEY` | Your Claude API key (from console.anthropic.com) |
| `ANTHROPIC_MODEL` | Defaults to `claude-opus-4-8`. For high-volume use, `claude-haiku-4-5` is cheaper and faster |
| `CONTACTS_PATH` | Path to your contact store (the trigger source) |
| `BUSINESS_NAME` / `_OWNER_FIRST_NAME` / `_EMAIL` / `_PHONE` | Identity used in the messages |
| `FOLLOW_UP_TONE` | How the drafts should sound, in plain words |
| `QUIET_HOURS_*` | The window where sends are held until morning |
| `AUTO_SEND` / `AUTO_SEND_TYPES` | The documented auto-send switch (OFF by default) |
| `SMTP_*` | Email creds, only needed to actually send an approved follow-up |
| `TELEGRAM_BOT_TOKEN` | Optional phone channel (reuse the Lesson 2 bot) |
| `DRY_RUN` | Global kill switch. `true` (default) = nothing can send |

### Which model?

The default is `claude-opus-4-8`, the most capable Opus-tier model, great while you're dialing in your tone and the kinds of follow-ups you want. Once the drafts read the way you like and you're running high volume, set `ANTHROPIC_MODEL=claude-haiku-4-5` for a cheaper, faster option. A short, structured follow-up is a clean task, so Haiku handles it well.

### Want an actual PDF (not just print-to-PDF)?

The kit renders self-contained HTML previews so there's no headless-browser binary to install. If you want a real `.pdf`, add Puppeteer (`npm i puppeteer`) and render the preview to PDF, about ten lines. Print-to-PDF from any browser (Cmd/Ctrl-P → Save as PDF) works today with zero extra setup.

---

## How it's built

- **Runtime:** Node.js, ES modules.
- **Brain:** the official Anthropic SDK (`@anthropic-ai/sdk`) with structured outputs (`messages.parse` + `zodOutputFormat`) so each follow-up comes back as a typed object (subject, body, rationale). Model defaults to `claude-opus-4-8`. We deliberately do not pass `temperature` / `top_p` / `top_k` / `thinking.budget_tokens`, those are removed on `claude-opus-4-8` and return HTTP 400.
- **Tools:** the official MCP SDK (`@modelcontextprotocol/sdk`) exposes the contact store as read-only tools.
- **Email:** `nodemailer` (only used when you turn sending on).
- **Inbound:** Telegram long-polling over `fetch`, no extra dependency.

```
src/
  config.js          # loads .env (and real env vars) into typed config
  contacts.js        # load/query the contact + history store you own
  follow-up-engine.js# the Claude brain, drafts a structured follow-up
  quiet-hours.js     # is it too late to send? (holds sends until morning)
  queue.js           # the approval queue + the touch log (paper trail)
  render.js          # draft → clean HTML preview + a plain-text plan
  mailer.js          # the only send path; gated behind DRY_RUN + approval
  pipeline.js        # trigger → draft → render → queue (sends nothing)
  cli.js             # dryrun / draft / queue / approve (confirm-before-send)
  setup.js           # the first-run wizard (writes .env, copies the contacts)
  mcp-server.js      # MCP server exposing the contacts as read-only tools
  server.js          # Telegram inbound, replies to YOU with a queued draft
data/
  contacts.sample.json    # sample contact store with history (you own a copy)
  triggers.sample.json    # the example triggers the dry run uses
```

---

## DIY, or have us run it

You just got a complete, working customer-follow-up bot for free. Run it yourself, that's the whole idea.

When you're ready for the production version, that's where we come in. **Rabbithole wires this to your real tools and runs it for your shop:** triggers that fire automatically off your actual CRM and scheduler (jobs closing, no-shows, quote-sent timers, X-days-quiet sweeps), your real contact data, send-tracking and reply handling, per-staff approval inboxes, and guardrails tuned to how your business actually talks to customers.

**You can run this yourself, or we'll build the production version for your whole team. → [rabbithole.consulting](https://rabbithole.consulting)**

---

## License

MIT © 2026 Rabbithole Consulting. See [LICENSE](./LICENSE). Use it, fork it, ship it.
