#!/usr/bin/env node
// mcp-server.js, expose the contact store as MCP tools.
//
// This is the official Model Context Protocol server (@modelcontextprotocol/sdk)
// that fronts your contact + history store. Any MCP-aware client (Claude Desktop,
// an agent, the kit's own brain) can look up contacts and read their history to
// reason about who is due for a follow-up, WITHOUT being able to send anything.
//
// Tools (all READ-ONLY, this server looks things up; it never emails or queues):
//   contact_search     find contacts by name / email / tag
//   contact_history    read one contact's recent history
//   followup_due       list contacts eligible for a follow-up (skips unsubscribed)
//
// Run standalone:  npm run mcp     (speaks MCP over stdio)
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { config } from "./config.js";
import { loadContacts, historyForPrompt } from "./contacts.js";

function ok(text) {
  return { content: [{ type: "text", text }] };
}

async function main() {
  const store = loadContacts(config.contactsPath);

  const server = new McpServer({
    name: "follow-up-bot-contacts",
    version: "1.0.0",
  });

  server.registerTool(
    "contact_search",
    {
      title: "Search contacts",
      description:
        "Find contacts by name, email, or tag. Returns id, name, email, tags, and whether they have unsubscribed. Read-only.",
      inputSchema: {
        query: z.string().describe("Keyword to match against name, email, or tag."),
      },
    },
    async ({ query }) => {
      const q = (query || "").toLowerCase();
      const matches = store.contacts.filter((c) =>
        `${c.name} ${c.email} ${(c.tags || []).join(" ")}`.toLowerCase().includes(q),
      );
      if (!matches.length) return ok(`No contacts match "${query}".`);
      return ok(
        matches
          .map(
            (c) =>
              `${c.id}, ${c.name} <${c.email}>, tags: ${(c.tags || []).join(", ") || "none"}${c.unsubscribed ? ", UNSUBSCRIBED (do not contact)" : ""}`,
          )
          .join("\n"),
      );
    },
  );

  server.registerTool(
    "contact_history",
    {
      title: "Read a contact's history",
      description: "Get the recent interaction history for one contact by id. Read-only.",
      inputSchema: { id: z.string().describe("Exact contact id, e.g. 'c-1001'.") },
    },
    async ({ id }) => {
      const c = store.byId.get(id);
      if (!c) return ok(`No contact with id ${id}. Use contact_search to find one.`);
      const flag = c.unsubscribed ? "\n  ⚠ UNSUBSCRIBED, do not contact." : "";
      return ok(`${c.name} <${c.email}>${flag}\n\n${historyForPrompt(c) || "(no history)"}`);
    },
  );

  server.registerTool(
    "followup_due",
    {
      title: "List contacts eligible for follow-up",
      description:
        "List contacts who can be followed up with, those with an email who have NOT unsubscribed. Optionally filter by tag. Read-only; never sends or queues anything.",
      inputSchema: {
        tag: z.string().optional().describe("Optional tag filter, e.g. 'residential'."),
      },
    },
    async ({ tag }) => {
      const t = (tag || "").toLowerCase();
      const eligible = store.contacts.filter(
        (c) =>
          !c.unsubscribed &&
          c.email &&
          (!t || (c.tags || []).map((x) => x.toLowerCase()).includes(t)),
      );
      if (!eligible.length) return ok("No eligible contacts.");
      return ok(
        eligible
          .map((c) => {
            const last = [...(c.history || [])].sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
            return `${c.id}, ${c.name}, last: ${last ? `${last.date} ${last.type}` : "none"}`;
          })
          .join("\n"),
      );
    },
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Note to stderr so stdout stays a clean MCP channel.
  console.error(
    `follow-up-bot contacts MCP server ready (${store.contacts.length} contacts from ${config.contactsPath}). 3 read-only tools.`,
  );
}

main().catch((err) => {
  console.error(`MCP server failed: ${err.message}`);
  process.exit(1);
});
