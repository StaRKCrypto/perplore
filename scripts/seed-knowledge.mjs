import fs from "node:fs";
import crypto from "node:crypto";

const MEKO_KEY = process.env.MEKO_API_KEY;
const DP_ID = process.env.MEKO_DATAPACK_ID || "95883d47-e43d-4d50-b481-52bac899c031";
const MCP_URL = "https://mcp.mekodata.ai/mcp";

async function mcpCall(name, args) {
  const res = await fetch(MCP_URL, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + MEKO_KEY,
      "User-Agent": "perplore/1.0",
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Math.floor(Math.random() * 1e6),
      method: "tools/call",
      params: { name, arguments: { datapack_id: DP_ID, ...args } },
    }),
  });
  const raw = await res.text();
  const dataLine = raw.split(/\r?\n/).filter((l) => l.startsWith("data:")).pop();
  const parsed = dataLine ? JSON.parse(dataLine.slice(5).trim()) : JSON.parse(raw);
  const txt = parsed?.result?.content?.find((c) => c.type === "text")?.text;
  try { return JSON.parse(txt); } catch { return parsed?.result?.structuredContent || txt || parsed; }
}

const content = fs.readFileSync("/workspace/perplore/docs/perp-risk-accounting-guide.md");
const sha256 = crypto.createHash("sha256").update(content).digest("hex");
const headBase64 = content.subarray(0, 3072).toString("base64");

const convId = "3612f5ecbe7e6a0a1c5373377fa61533";
const up = await mcpCall("knowledgebase_upload_document", {
  conversation_id: convId,
  agent_id: "perplore-coach",
  filename: "perp-risk-accounting-guide.md",
  size: content.length,
  content_hash: sha256,
  content_head_base64: headBase64,
});

if (up?.url && up?.fields) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(up.fields)) fd.append(k, String(v));
  fd.append("file", new Blob([content], { type: "text/markdown" }), "perp-risk-accounting-guide.md");
  const postRes = await fetch(up.url, { method: "POST", body: fd });
  console.log("S3 presigned POST status:", postRes.status);
  if (!postRes.ok) console.log("S3 body:", (await postRes.text()).slice(0, 300));
  const docKey = up.document_key || up.fields.key;
  await new Promise((r) => setTimeout(r, 3000));
  const st = await mcpCall("knowledgebase_document_status", {
    conversation_id: convId,
    agent_id: "perplore-coach",
    document_key: docKey,
  });
  console.log("KB doc status:", JSON.stringify(st).slice(0, 400));
} else {
  console.log("KB upload response:", JSON.stringify(up).slice(0, 400));
}
