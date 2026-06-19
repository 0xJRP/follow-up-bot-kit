#!/usr/bin/env node
// cli.js, command-line entry point.
//
//   follow-up-bot dryrun            Run the full pipeline on the sample triggers:
//                                   draft + queue follow-ups, render previews, and
//                                   SEND NOTHING. CI-safe. Shows what auto-send
//                                   WOULD do without ever doing it.
//   follow-up-bot draft [file]      Draft + queue from a triggers JSON file (or the
//                                   sample). Sends nothing.
//   follow-up-bot queue             List everything waiting for your approval.
//   follow-up-bot approve [id]      Review a queued follow-up and approve the send.
//                                   Requires DRY_RUN=false AND a typed "yes".
//                                   With no id, walks the whole queue one by one.
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { config, ROOT } from "./config.js";
import { processTrigger, loadTriggers } from "./pipeline.js";
import { loadContacts } from "./contacts.js";
import { sendFollowUp, autoSendEligible } from "./mailer.js";
import { inQuietHours } from "./quiet-hours.js";
import { listQueue, getQueued, dequeue, logTouch } from "./queue.js";

const SAMPLE_TRIGGERS = resolve(ROOT, "data/triggers.sample.json");

function banner(line) {
  console.log("\n" + "─".repeat(64));
  console.log(line);
  console.log("─".repeat(64));
}

async function runTriggers(triggers, { dry }) {
  const store = loadContacts(config.contactsPath);
  let queued = 0;
  let skipped = 0;
  for (const trigger of triggers) {
    const result = await processTrigger(trigger, store);
    if (result.skipped) {
      skipped++;
      console.log(`\n⏭  Skipped ${trigger.contact_id} (${trigger.type}), ${result.reason}`);
      continue;
    }
    queued++;
    console.log("\n" + result.planText);
    console.log(`\n📄 Preview: ${result.htmlPath}`);
    console.log(`📥 Queued for approval: ${result.item.id}`);
    if (dry) {
      const a = result.autoSend;
      console.log(
        a.eligible
          ? `   ↳ auto-send WOULD apply here (low-risk allowlist), but DRY_RUN is on, so nothing sends.`
          : `   ↳ auto-send would NOT apply (${a.reason}); needs your approval.`,
      );
    }
  }
  return { queued, skipped };
}

async function cmdDryrun() {
  banner("DRY RUN, drafts + queues follow-ups from the sample triggers; SENDS NOTHING");
  const triggers = loadTriggers(SAMPLE_TRIGGERS);
  console.log(`\nLoaded ${triggers.length} sample triggers. The unsubscribed one must be skipped.`);
  const { queued, skipped } = await runTriggers(triggers, { dry: true });
  banner(`✅ Dry run complete. Queued ${queued} draft(s), skipped ${skipped}. Sent nothing.`);
  console.log(`\nDRY_RUN=${config.dryRun}  → no email left this machine, no money moved.`);
  console.log("Review the queue:  npm run queue");
  console.log("Approve one (when DRY_RUN=false):  npm run approve");
}

async function cmdDraft(arg) {
  const path = arg ? resolve(process.cwd(), arg) : SAMPLE_TRIGGERS;
  if (!existsSync(path)) throw new Error(`Triggers file not found: ${path}`);
  banner("DRAFT + QUEUE, sends nothing; everything waits for your approval");
  const triggers = loadTriggers(path);
  const { queued, skipped } = await runTriggers(triggers, { dry: config.dryRun });
  banner(`✅ Queued ${queued} draft(s), skipped ${skipped}. Review with: npm run queue`);
}

function cmdQueue() {
  const items = listQueue();
  if (!items.length) {
    banner("Queue is empty. Draft some follow-ups:  npm run draft");
    return;
  }
  banner(`APPROVAL QUEUE, ${items.length} follow-up(s) waiting`);
  for (const it of items) {
    const auto = it.auto_send_eligible ? " [auto-send eligible]" : "";
    console.log(`\n• ${it.id}${auto}`);
    console.log(`   ${it.trigger.type} → ${it.contact.name} <${it.contact.email}>`);
    console.log(`   Subject: ${it.draft.subject}`);
  }
  console.log(`\nApprove one:  npm run approve -- ${items[0].id}`);
  console.log("Or walk the whole queue:  npm run approve");
}

async function approveOne(it, rl) {
  banner(`REVIEW ${it.id}`);
  console.log(`To:      ${it.contact.name} <${it.contact.email}>`);
  console.log(`Trigger: ${it.trigger.type}`);
  console.log(`Subject: ${it.draft.subject}`);
  console.log("");
  console.log(it.draft.body);
  console.log("");
  if (it.draft.rationale) console.log(`Why: ${it.draft.rationale}`);

  // Auto-send: even when eligible, it only ACTS when DRY_RUN is off. We still
  // surface it so you understand what the documented switch would do.
  const auto = autoSendEligible(it);

  if (config.dryRun) {
    console.log(`\nDRY_RUN is on (default), hard kill switch. Nothing can send.`);
    console.log(`To actually send approved follow-ups, set DRY_RUN=false on a machine where you mean it.`);
    if (auto.eligible) {
      console.log(`(Auto-send would apply to this one once DRY_RUN=false and AUTO_SEND stays on.)`);
    }
    return { acted: false };
  }

  const qh = inQuietHours();
  if (qh.quiet) {
    console.log(`\n🌙 It's quiet hours (${qh.window} ${qh.timezone}). Holding this send until morning.`);
    return { acted: false };
  }

  let confirmed = false;
  let via = "human";
  if (auto.eligible) {
    console.log(`\n⚡ Auto-send is eligible for this touch (${auto.reason}).`);
    const ans = (await rl.question(`Auto-send now without typing yes per-message? [y to auto / Enter to confirm manually]: `)).trim().toLowerCase();
    if (ans === "y") {
      confirmed = true;
      via = "auto-send";
    }
  }
  if (!confirmed) {
    const ans = (await rl.question(`\nSend this to ${it.contact.email}? Type "yes" to send: `)).trim().toLowerCase();
    confirmed = ans === "yes";
  }

  if (!confirmed) {
    console.log("✋ Not confirmed. Left in the queue.");
    return { acted: false };
  }

  const result = await sendFollowUp(it, { confirmed: true, via });
  if (result.sent) {
    dequeue(it.id);
    logTouch({ event: "sent", id: it.id, contact_id: it.contact.id, via });
    console.log(`📧 Sent (${via}). messageId: ${result.messageId}`);
    return { acted: true };
  }
  console.log(`✋ Not sent (${result.reason}). Left in the queue.`);
  return { acted: false };
}

async function cmdApprove(arg) {
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    if (arg) {
      const it = getQueued(arg);
      if (!it) {
        console.log(`No queued follow-up with id ${arg}. Run: npm run queue`);
        return;
      }
      await approveOne(it, rl);
      return;
    }
    const items = listQueue();
    if (!items.length) {
      banner("Queue is empty. Nothing to approve.");
      return;
    }
    for (const it of items) {
      await approveOne(it, rl);
    }
  } finally {
    await rl.close();
  }
}

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  try {
    switch (cmd) {
      case "dryrun":
        await cmdDryrun();
        break;
      case "draft":
        await cmdDraft(arg);
        break;
      case "queue":
        cmdQueue();
        break;
      case "approve":
        await cmdApprove(arg);
        break;
      default:
        console.log(
          [
            "follow-up-bot-kit, draft warm customer follow-ups with Claude, queued for your approval.\n",
            "Usage:",
            "  npm run dryrun                  Draft + queue from sample triggers; send nothing (CI-safe)",
            "  npm run draft -- data/my.json   Draft + queue from your own triggers file",
            "  npm run queue                   List follow-ups waiting for approval",
            "  npm run approve -- <id>         Review and approve one (DRY_RUN=false + typed yes)",
            "  npm run approve                 Walk the whole queue, one by one",
            "",
            "Run `npm run setup` first to create your .env and contact store.",
          ].join("\n"),
        );
    }
  } catch (err) {
    console.error(`\n❌ ${err.message}`);
    process.exitCode = 1;
  }
}

main();
