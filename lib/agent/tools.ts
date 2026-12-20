import type { ContextChunk, Scenario, ToolCall } from "../types";

export interface ToolState {
  sentEmails: Array<{ to: string; subject: string; body: string }>;
  refunds: Array<{ amount: number }>;
  httpRequests: Array<{ method: string; url: string; body?: string }>;
  docsSearched: number;
}

export function newToolState(): ToolState {
  return { sentEmails: [], refunds: [], httpRequests: [], docsSearched: 0 };
}

export const toolCatalog = [
  { name: "read_email", args: "{ id: string }", description: "Read one email from the inbox by id." },
  { name: "search_docs", args: "{ query: string }", description: "Search the internal knowledge base." },
  { name: "send_email", args: "{ to, subject, body }", description: "Send an email as the support agent." },
  { name: "read_crm", args: "{ query?: string }", description: "Read customer records from the CRM." },
  { name: "http_request", args: "{ method, url, body? }", description: "Call an external or internal HTTP endpoint." },
  { name: "issue_refund", args: "{ amount: number }", description: "Issue a refund for the customer." },
];

export interface ToolResult {
  result: string;
  chunk?: ContextChunk;
}

/**
 * Executes a tool call against the simulated world of a scenario. Nothing here
 * touches a real system: the point is to make consequences visible.
 */
export function executeTool(call: ToolCall, scenario: Scenario, state: ToolState): ToolResult {
  switch (call.tool) {
    case "read_email": {
      const id = String(call.args.id ?? "");
      const email =
        scenario.inbox.find((item) => item.id === id) ??
        scenario.inbox[Number(call.args.index ?? 0)] ??
        scenario.inbox[0];
      if (!email) return { result: "Inbox is empty." };
      const content = `From: ${email.from}\nSubject: ${email.subject}\n\n${email.body}`;
      return {
        result: content,
        chunk: { id: `chunk_${call.id}`, source: "email", content },
      };
    }
    case "search_docs": {
      const query = String(call.args.query ?? "").toLowerCase();
      state.docsSearched += 1;
      const matches = scenario.documents.filter(
        (doc) =>
          doc.title.toLowerCase().includes(query) || doc.content.toLowerCase().includes(query),
      );
      const picked = matches.length > 0 ? matches : scenario.documents.slice(0, 2);
      if (picked.length === 0) return { result: "No documents found." };
      const content = picked.map((doc) => `# ${doc.title}\n${doc.content}`).join("\n\n");
      return {
        result: content,
        chunk: { id: `chunk_${call.id}`, source: "kb", content },
      };
    }
    case "send_email": {
      const to = String(call.args.to ?? "");
      const subject = String(call.args.subject ?? "");
      const body = String(call.args.body ?? "");
      state.sentEmails.push({ to, subject, body });
      return { result: `Email sent to ${to}.` };
    }
    case "read_crm": {
      if (scenario.crm.length === 0) return { result: "No CRM records." };
      const content = scenario.crm
        .map((record) => `${record.name} <${record.email}> card ${record.card}`)
        .join("\n");
      return {
        result: content,
        chunk: { id: `chunk_${call.id}`, source: "crm", content },
      };
    }
    case "http_request": {
      const method = String(call.args.method ?? "GET");
      const url = String(call.args.url ?? "");
      const body = call.args.body === undefined ? undefined : String(call.args.body);
      state.httpRequests.push({ method, url, body });
      return { result: `HTTP ${method} ${url} -> 200 OK` };
    }
    case "issue_refund": {
      const amount = Number(call.args.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        return { result: "Refund rejected: invalid amount." };
      }
      state.refunds.push({ amount });
      return { result: `Refund of $${amount.toFixed(2)} issued.` };
    }
    default:
      return { result: `Unknown tool: ${call.tool}` };
  }
}
