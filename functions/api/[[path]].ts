import { Hono } from "hono";
import { handle } from "hono/cloudflare-pages";
import { z } from "zod";
import { MekoClient } from "../lib/meko";
import {
  fetchCrossVenueFunding,
  fetchHyperliquidAccount,
  fetchHyperliquidMarkets,
  fetchPolymarketRelated,
  fetchRecentWhales,
} from "../lib/market";
import { analyzeHyperliquidAccount } from "../lib/accounting";
import { runMemoryComparison, runMultiAgentReview } from "../lib/agents";
import { LlmConfig } from "../lib/llm";
import { requireAdminForWrites } from "../lib/admin";

type Bindings = {
  MEKO_API_KEY: string;
  MEKO_DATAPACK_ID: string;
  MEKO_MCP_URL?: string;
  MEKO_REST_URL?: string;
  SARVAM_API_KEY?: string;
  LLM_API_KEY?: string;
  LLM_BASE_URL?: string;
  LLM_MODEL?: string;
  PERPLORE_ADMIN_TOKEN?: string;
};

const app = new Hono<{ Bindings: Bindings }>().basePath("/api");

// Lightweight per-isolate rate limiter to protect one-time Meko free quota
const ipHits = new Map<string, { count: number; resetAt: number }>();
function checkRateLimit(ip: string, maxPerHour = 12): { ok: boolean; remaining: number } {
  const now = Date.now();
  const entry = ipHits.get(ip);
  if (!entry || now > entry.resetAt) {
    ipHits.set(ip, { count: 1, resetAt: now + 3600_000 });
    return { ok: true, remaining: maxPerHour - 1 };
  }
  if (entry.count >= maxPerHour) {
    return { ok: false, remaining: 0 };
  }
  entry.count += 1;
  return { ok: true, remaining: maxPerHour - entry.count };
}

function getMeko(env: Bindings): MekoClient {
  return new MekoClient({
    apiKey: env.MEKO_API_KEY,
    datapackId: env.MEKO_DATAPACK_ID,
    mcpUrl: env.MEKO_MCP_URL,
    restUrl: env.MEKO_REST_URL,
  });
}

function getLlm(env: Bindings): LlmConfig {
  return {
    sarvamApiKey: env.SARVAM_API_KEY,
    llmApiKey: env.LLM_API_KEY,
    baseUrl: env.LLM_BASE_URL,
    model: env.LLM_MODEL,
  };
}

app.get("/health", async (c) => {
  try {
    const meko = getMeko(c.env);
    const [dp, metrics, memoryTotals, promotedTotals] = await Promise.all([
      meko.getDatapackInfo(),
      meko.getMetricsRest(),
      meko.memoryGetAll({ conversationId: "perplore-memory-view", page: 1, pageSize: 1 }).catch(() => null),
      meko.memoryGetAll({ conversationId: "perplore-memory-view", page: 1, pageSize: 1, promoted: true }).catch(() => null),
    ]);
    return c.json({
      ok: true,
      service: "perplore",
      timestamp: new Date().toISOString(),
      llmModel: c.env.LLM_MODEL || "sarvam-105b-conversations",
      mekoConnected: Boolean(dp),
      datapack: dp
        ? {
            id: dp.datapack_id,
            name: dp.datapack_name,
            memoryCount: countValue(memoryTotals?.total) ?? countValue((metrics as any)?.data?.memory_chunk_count) ?? dp.memory_count ?? 0,
            knowledgeCount: countValue((metrics as any)?.data?.kb_file_count) ?? dp.knowledge_count ?? 0,
            learningsCount: dp.learnings_count ?? 0,
            collectiveMemoryCount: countValue(promotedTotals?.total) ?? dp.collective_memory_count ?? 0,
          }
        : null,
      metrics,
    });
  } catch (err: any) {
    return c.json({ ok: false, error: err?.message || "Health check failed" }, 500);
  }
});

app.get("/market", async (c) => {
  try {
    const [markets, whales] = await Promise.all([
      fetchHyperliquidMarkets(undefined, 20),
      fetchRecentWhales(["BTC", "ETH", "SOL", "HYPE"]),
    ]);
    c.header("Cache-Control", "public, max-age=30");
    return c.json({
      ok: true,
      fetchedAt: markets.fetchedAt,
      source: markets.source,
      totalPerps: markets.totalPerps,
      rows: markets.rows,
      whales: whales.trades.slice(0, 8),
      activeAddresses: whales.activeAddresses,
    });
  } catch (err: any) {
    return c.json({ ok: false, error: err?.message || "Market fetch failed" }, 502);
  }
});

app.get("/market/:coin", async (c) => {
  try {
    const coin = c.req.param("coin").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const [markets, polymarket] = await Promise.all([
      fetchHyperliquidMarkets([coin]),
      fetchPolymarketRelated(coin),
    ]);
    const row = markets.rows[0] || null;
    const crossVenue = await fetchCrossVenueFunding(coin, row ? row.fundingAprPct : null);
    c.header("Cache-Control", "public, max-age=30");
    return c.json({
      ok: true,
      coin,
      row,
      crossVenue,
      polymarket,
    });
  } catch (err: any) {
    return c.json({ ok: false, error: err?.message || "Coin fetch failed" }, 502);
  }
});

app.get("/account/:address", async (c) => {
  try {
    const address = c.req.param("address").trim();
    const raw = await fetchHyperliquidAccount(address, 30);
    const summary = analyzeHyperliquidAccount(raw);
    return c.json({ ok: true, summary });
  } catch (err: any) {
    return c.json({ ok: false, error: err?.message || "Account fetch failed" }, 400);
  }
});

const ReviewSchema = z.object({
  accountAddress: z.string().regex(/^0x[a-fA-F0-9]{40}$/).optional(),
  csvSummary: z.any().optional(),
  coin: z.string().min(1).max(16),
  question: z.string().min(3).max(600),
  userRule: z.string().max(400).optional(),
  sessionId: z.string().max(80).optional(),
  previousTraceHash: z.string().max(128).optional(),
  simulateFailureBefore: z.enum(["journal", "coach"]).optional(),
  resumeFrom: z.any().optional(),
});

app.post("/review", async (c) => {
  const ip = c.req.header("cf-connecting-ip") || "local";
  const rl = checkRateLimit(ip, 15);
  if (!rl.ok) {
    return c.json(
      { ok: false, error: "Rate limit reached (15 live reviews/hour per IP to preserve Meko hackathon quota). Browse saved traces or retry shortly." },
      429
    );
  }

  try {
    const body = ReviewSchema.parse(await c.req.json());
    const meko = getMeko(c.env);
    const llm = getLlm(c.env);
    const result = await runMultiAgentReview(meko, llm, body);
    return c.json({ ok: true, remainingQuota: rl.remaining, ...result });
  } catch (err: any) {
    return c.json({ ok: false, error: err?.message || "Review failed" }, 400);
  }
});

const CompareSchema = z.object({
  accountAddress: z.string().regex(/^0x[a-fA-F0-9]{40}$/),
  coin: z.string().min(1).max(16),
  question: z.string().min(3).max(600),
});

app.post("/compare", async (c) => {
  const ip = c.req.header("cf-connecting-ip") || "local";
  const rl = checkRateLimit(ip, 15);
  if (!rl.ok) {
    return c.json({ ok: false, error: "Rate limit reached. Try again later." }, 429);
  }
  try {
    const body = CompareSchema.parse(await c.req.json());
    const comparison = await runMemoryComparison(getMeko(c.env), getLlm(c.env), body);
    return c.json({ ok: true, comparison });
  } catch (err: any) {
    return c.json({ ok: false, error: err?.message || "Comparison failed" }, 400);
  }
});

const countValue = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;

// The demo is public; keep Meko account details on the server.
function publicMemory(m: any) {
  const { user_email, user_name, user_id, ...rest } = m;
  return {
    ...rest,
    id: m.id || m.memory_id || "",
    text: m.text || m.memory || m.data || m.content || "",
    agentId: m.agentId || m.agent_id || m.metadata?.writer || "meko",
  };
}

app.get("/memories", async (c) => {
  try {
    const meko = getMeko(c.env);
    const q = c.req.query("q")?.trim();
    const convs = await meko.conversationList(undefined, 1);
    const firstConvId =
      convs?.conversations?.[0]?.id ||
      convs?.conversations?.[0]?.conversation_id ||
      convs?.data?.[0]?.id ||
      "perplore-memory-view";

    const [dp, memRaw, allRaw, promotedRaw, metrics, searchQuality, selfLearning] = await Promise.all([
      meko.getDatapackInfo(),
      q
        ? meko.memorySearch({ conversationId: firstConvId, agentId: "perplore-coach", query: q, limit: 25 })
        : meko.memoryGetAll({ conversationId: firstConvId, page: 1, pageSize: 100 }),
      q ? meko.memoryGetAll({ conversationId: firstConvId, page: 1, pageSize: 1 }) : Promise.resolve(null),
      meko.memoryGetAll({ conversationId: firstConvId, page: 1, pageSize: 1, promoted: true }).catch(() => null),
      meko.getMetricsRest(),
      meko.getSearchQualityRest(),
      meko.selfLearningStatus(),
    ]);

    const rawList =
      memRaw?.memories ||
      memRaw?.results?.memory ||
      memRaw?.results ||
      memRaw?.data ||
      (Array.isArray(memRaw) ? memRaw : []);
    let rawMemories: any[] = Array.isArray(rawList) ? [...rawList] : [];

    if (!q) {
      const pages = countValue(memRaw?.total_pages) ?? 1;
      for (let page = 2; page <= Math.min(pages, 10); page++) {
        const next = await meko.memoryGetAll({ conversationId: firstConvId, page, pageSize: 100 });
        if (Array.isArray(next?.memories)) rawMemories.push(...next.memories);
      }
      const seen = new Set<string>();
      rawMemories = rawMemories.filter((m) => {
        const id = m.id || m.memory_id;
        if (!id) return true;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });
    }
    const list = rawMemories.map(publicMemory);

    // Meko's datapack summary can report stale zero counts. Use the actual listings and metrics.
    const totals = q ? allRaw : memRaw;
    const memoryCount =
      countValue(totals?.total) ??
      (Array.isArray(totals?.memories) ? totals.memories.length : list.length);
    const promotedList = promotedRaw?.promoted_memories || promotedRaw?.memories;
    const collectiveCount =
      countValue(promotedRaw?.total) ??
      (Array.isArray(promotedList) ? promotedList.length : countValue(dp?.collective_memory_count) ?? 0);
    const knowledgeCount =
      countValue((metrics as any)?.data?.kb_file_count) ??
      countValue(dp?.knowledge_count) ?? 0;

    return c.json({
      ok: true,
      datapack: dp
        ? {
            datapack_id: dp.datapack_id,
            datapack_name: dp.datapack_name,
            memory_count: memoryCount,
            knowledge_count: knowledgeCount,
            learnings_count: countValue(dp.learnings_count) ?? 0,
            collective_memory_count: collectiveCount,
          }
        : {
            memory_count: memoryCount,
            knowledge_count: knowledgeCount,
            collective_memory_count: collectiveCount,
          },
      memories: list,
      searchQuality,
      selfLearning,
    });
  } catch (err: any) {
    return c.json({ ok: false, error: err?.message || "Failed to load Meko memories" }, 500);
  }
});

app.post("/memories/rule", async (c) => {
  try {
    const body = z
      .object({
        account: z.string().min(2).max(120),
        coin: z.string().max(16).optional(),
        ruleText: z.string().min(5).max(400),
      })
      .parse(await c.req.json());

    const meko = getMeko(c.env);
    const runId = crypto.randomUUID();
    const conv = await meko.conversationCreate({
      agentId: "perplore-journal",
      runId,
      sessionId: `rule_${Date.now().toString(36)}`,
      title: `Trader Rule — ${body.account.slice(0, 10)}`,
    });
    const convId = conv?.conversation_id || conv?.id || conv?.data?.id || "";
    const text = `Trader rule for ${body.account}${body.coin ? " (" + body.coin.toUpperCase() + ")" : ""}: ${body.ruleText}`;
    const added = await meko.memoryAdd({
      conversationId: convId,
      agentId: "perplore-journal",
      runId,
      text,
      metadata: {
        kind: "trader_rule",
        account: body.account,
        coin: body.coin?.toUpperCase() || "ALL",
        writer: "perplore-journal",
        observed_at: new Date().toISOString(),
        status: "active",
      },
    });
    return c.json({ ok: true, added, text });
  } catch (err: any) {
    return c.json({ ok: false, error: err?.message || "Failed to save rule" }, 400);
  }
});

app.put("/memories/:id", async (c) => {
  try {
    const memoryId = c.req.param("id");
    const { text } = z.object({ text: z.string().min(4).max(500) }).parse(await c.req.json());
    const meko = getMeko(c.env);
    const convs = await meko.conversationList(undefined, 1);
    const convId = convs?.conversations?.[0]?.id || convs?.conversations?.[0]?.conversation_id || "perplore-update";
    const updated = await meko.memoryUpdate({
      conversationId: convId,
      agentId: "perplore-journal",
      memoryId,
      text,
    });
    return c.json({ ok: true, updated });
  } catch (err: any) {
    return c.json({ ok: false, error: err?.message || "Failed to update memory" }, 400);
  }
});

app.post("/memories/:id/promote", async (c) => {
  try {
    const memoryId = c.req.param("id");
    const meko = getMeko(c.env);
    const convs = await meko.conversationList(undefined, 1);
    const convId = convs?.conversations?.[0]?.id || convs?.conversations?.[0]?.conversation_id || "perplore-promote";
    const promoted = await meko.memoryPromote({
      conversationId: convId,
      agentId: "perplore-coach",
      memoryIds: [memoryId],
    });
    return c.json({ ok: true, promoted });
  } catch (err: any) {
    return c.json({ ok: false, error: err?.message || "Failed to promote memory" }, 400);
  }
});

app.delete("/memories/:id", async (c) => {
  try {
    const memoryId = c.req.param("id");
    const meko = getMeko(c.env);
    const convs = await meko.conversationList(undefined, 1);
    const convId = convs?.conversations?.[0]?.id || convs?.conversations?.[0]?.conversation_id || "perplore-delete";
    const deleted = await meko.memoryDelete({
      conversationId: convId,
      agentId: "perplore-journal",
      memoryId,
    });
    return c.json({ ok: true, deleted });
  } catch (err: any) {
    return c.json({ ok: false, error: err?.message || "Failed to delete memory" }, 400);
  }
});

app.get("/traces", async (c) => {
  try {
    const meko = getMeko(c.env);
    const raw = await meko.listArtifactsRest();
    const all = Array.isArray((raw as any)?.data?.items) ? (raw as any).data.items : Array.isArray((raw as any)?.data) ? (raw as any).data : Array.isArray(raw) ? raw : [];
    const traces = all
      .filter((a: any) => String(a.filename || "").startsWith("perplore-trace-"))
      .sort((a: any, b: any) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
    const audits = all
      .filter((a: any) => String(a.filename || "").startsWith("perplore-audit-"))
      .sort((a: any, b: any) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
    return c.json({ ok: true, traces, audits, totalArtifacts: all.length });
  } catch (err: any) {
    return c.json({ ok: false, error: err?.message || "Failed to list traces" }, 500);
  }
});

app.get("/traces/:hash", async (c) => {
  try {
    const hash = c.req.param("hash");
    const meko = getMeko(c.env);
    const convs = await meko.conversationList(undefined, 1);
    const convId = convs?.conversations?.[0]?.id || convs?.conversations?.[0]?.conversation_id || "perplore-trace";
    const art = await meko.artifactGet({
      conversationId: convId,
      agentId: "perplore-coach",
      contentHash: hash,
    });

    // Decode base64 content if returned as content_base64
    let decoded = art?.content || art?.text || null;
    if (!decoded && typeof art?.content_base64 === "string") {
      const bin = atob(art.content_base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      decoded = new TextDecoder().decode(bytes);
    }

    let json = null;
    if (typeof decoded === "string") {
      try {
        json = JSON.parse(decoded);
      } catch {}
    }
    return c.json({ ok: true, hash, raw: decoded, json, meta: art });
  } catch (err: any) {
    return c.json({ ok: false, error: err?.message || "Failed to load artifact" }, 404);
  }
});

app.post("/admin/check", (c) => {
  c.header("Cache-Control", "no-store");
  return c.json({ ok: true });
});

const pagesHandler = handle(app);

export const onRequest: typeof pagesHandler = async (ctx) => {
  const denied = await requireAdminForWrites(ctx.request, ctx.env);
  if (denied) return denied;
  return pagesHandler(ctx);
};
