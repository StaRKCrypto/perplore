/**
 * PerpLore Multi-Agent Orchestrator: Scout, Journal, Coach
 * Coordinates 3 specialized agents sharing persistent memory, knowledge,
 * conversations, token tracking, and versioned audit artifacts in Meko.
 */

import { MekoClient, MekoCallMetric } from "./meko";
import {
  PerpMarketRow,
  VenueFunding,
  WhaleTrade,
  fetchCrossVenueFunding,
  fetchHyperliquidAccount,
  fetchHyperliquidMarkets,
  fetchPolymarketRelated,
  fetchRecentWhales,
} from "./market";
import { AccountSummary, analyzeHyperliquidAccount } from "./accounting";
import { LlmConfig, callLlmJson } from "./llm";

export type VerdictCode = "WITHIN_RULES" | "WATCH" | "CONFLICTS_WITH_RULES" | "INSUFFICIENT_DATA";

export interface MemoryItem {
  id: string;
  text: string;
  agentId?: string;
  kind?: string;
  promoted?: boolean;
  score?: number;
  createdAt?: string;
  metadata?: Record<string, unknown>;
}

export interface AgentStepTrace {
  agent: "perplore-scout" | "perplore-journal" | "perplore-coach";
  label: "Scout" | "Journal" | "Coach";
  status: "completed" | "failed" | "resumed";
  conversationId: string;
  messageId?: string;
  seed: string;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  model: string;
  tokens: { prompt: number; completion: number; total: number };
  summary: string;
  reasoning: string;
  plan: string;
  memoriesRead: string[];
  memoriesWritten: { id: string; action: "add" | "update"; text: string; previousText?: string }[];
  dataSources: { source: string; fetchedAt: string }[];
}

export interface CoachFinding {
  title: string;
  detail: string;
  severity: "info" | "warn" | "conflict";
  citedMemoryIds: string[];
  citedMetrics: string[];
}

export interface ReviewTraceArtifact {
  schemaVersion: "perplore.trace.v1";
  runId: string;
  sessionId: string;
  createdAt: string;
  accountLabel: string;
  accountType: "hyperliquid_public" | "csv_import";
  coin: string;
  question: string;
  userRuleInput?: string;
  resumedFrom?: string;
  verdict: VerdictCode;
  verdictHeadline: string;
  whyThisReview: string;
  findings: CoachFinding[];
  marketSnapshot: {
    coinRow: PerpMarketRow | null;
    crossVenue: VenueFunding[];
    topWhaleTrades: WhaleTrade[];
    polymarket: { question: string; yesPct: number | null; volumeUsd: number }[];
  };
  accountSummary: AccountSummary;
  retrievedContext: {
    query: string;
    memories: MemoryItem[];
    knowledgeSnippets: { title: string; snippet: string; score?: number }[];
  };
  steps: AgentStepTrace[];
  mekoCalls: MekoCallMetric[];
  totals: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    totalDurationMs: number;
    mekoCallsCount: number;
  };
  previousTraceHash?: string;
  traceArtifactHash?: string;
  auditReportHash?: string;
}

export interface RunReviewInput {
  accountAddress?: string;
  csvSummary?: AccountSummary;
  coin: string;
  question: string;
  userRule?: string;
  sessionId?: string;
  previousTraceHash?: string;
  simulateFailureBefore?: "journal" | "coach";
  resumeFrom?: {
    runId: string;
    sessionId: string;
    completedSteps: AgentStepTrace[];
    retrievedContext: ReviewTraceArtifact["retrievedContext"];
    marketSnapshot: ReviewTraceArtifact["marketSnapshot"];
    accountSummary: AccountSummary;
  };
}

function extractId(obj: any, keys: string[]): string {
  if (!obj || typeof obj !== "object") return "";
  for (const k of keys) {
    if (typeof obj[k] === "string" && obj[k]) return obj[k];
  }
  if (obj.data && typeof obj.data === "object") {
    for (const k of keys) {
      if (typeof obj.data[k] === "string" && obj.data[k]) return obj.data[k];
    }
  }
  return "";
}

function normalizeMemoriesFromSearch(raw: any): {
  memories: MemoryItem[];
  knowledgeSnippets: { title: string; snippet: string; score?: number }[];
} {
  const memories: MemoryItem[] = [];
  const knowledgeSnippets: { title: string; snippet: string; score?: number }[] = [];

  const memArrays = [
    raw?.results?.memory,
    raw?.results?.memories,
    raw?.memories,
    raw?.data?.memories,
    raw?.data?.items,
    raw?.memory_results,
    Array.isArray(raw) ? raw : null,
  ].filter(Array.isArray);

  const seen = new Set<string>();
  for (const arr of memArrays) {
    for (const m of arr) {
      const id = String(m.id || m.memory_id || m.uuid || "");
      const text = String(m.text || m.memory || m.data || m.content || "").trim();
      if (!text) continue;
      const key = id || text.slice(0, 80);
      if (seen.has(key)) continue;
      seen.add(key);
      memories.push({
        id: id || `mem_${memories.length + 1}`,
        text,
        agentId: m.agent_id || m.metadata?.writer,
        kind: m.metadata?.kind,
        promoted: Boolean(m.promoted),
        score: typeof m.score === "number" ? m.score : typeof m.similarity === "number" ? m.similarity : undefined,
        createdAt: m.created_at,
        metadata: m.metadata || {},
      });
    }
  }

  const kbArrays = [
    raw?.results?.knowledge_base,
    raw?.results?.knowledge,
    raw?.knowledge_base,
    raw?.knowledge,
    raw?.knowledge_results,
    raw?.documents,
    raw?.data?.knowledge,
  ].filter(Array.isArray);

  for (const arr of kbArrays) {
    for (const k of arr) {
      const snippet = String(k.chunk_text || k.content || k.text || k.chunk || k.snippet || "").trim();
      if (!snippet) continue;
      knowledgeSnippets.push({
        title: String(k.filename || k.document_name || k.title || "PerpLore Knowledge Base"),
        snippet: snippet.slice(0, 400),
        score: typeof k.rerank_score === "number" ? k.rerank_score : typeof k.score === "number" ? k.score : undefined,
      });
    }
  }

  return { memories, knowledgeSnippets };
}

export function buildAuditMarkdown(trace: ReviewTraceArtifact): string {
  const lines: string[] = [
    `# PerpLore Decision Audit Report`,
    ``,
    `- **Run ID:** \`${trace.runId}\``,
    `- **Session ID:** \`${trace.sessionId}\``,
    `- **Timestamp (UTC):** ${trace.createdAt}`,
    `- **Account:** \`${trace.accountLabel}\` (${trace.accountType})`,
    `- **Coin:** ${trace.coin}`,
    `- **Question:** ${trace.question}`,
    `- **Verdict:** **${trace.verdict}** — ${trace.verdictHeadline}`,
    trace.previousTraceHash ? `- **Previous Trace Hash:** \`${trace.previousTraceHash}\`` : "",
    ``,
    `## Plain-Language Explanation ("Why This Review?")`,
    trace.whyThisReview,
    ``,
    `## Coach Findings & Memory Citations`,
    ...trace.findings.map(
      (f, i) =>
        `${i + 1}. **[${f.severity.toUpperCase()}] ${f.title}**\n   ${f.detail}\n   - Cited Memories: ${f.citedMemoryIds.length ? f.citedMemoryIds.map((id) => `\`${id}\``).join(", ") : "None (first observation)"}\n   - Cited Metrics: ${f.citedMetrics.join("; ") || "Live snapshot"}`
    ),
    ``,
    `## Live Market Snapshot (${trace.coin})`,
    trace.marketSnapshot.coinRow
      ? `- Mark Price: $${trace.marketSnapshot.coinRow.markPx.toFixed(4)} | Funding APR: ${trace.marketSnapshot.coinRow.fundingAprPct.toFixed(2)}% | OI: $${Math.round(trace.marketSnapshot.coinRow.openInterestUsd).toLocaleString()} | 24h Vol: $${Math.round(trace.marketSnapshot.coinRow.dayVolumeUsd).toLocaleString()} (Source: ${trace.marketSnapshot.coinRow.source} at ${trace.marketSnapshot.coinRow.fetchedAt})`
      : `- Market row unavailable`,
    `- Cross-Venue Funding APR: ${trace.marketSnapshot.crossVenue.map((v) => `${v.venue}: ${v.available && v.fundingAprPct !== null ? v.fundingAprPct.toFixed(1) + "%" : "N/A"}`).join(" | ")}`,
    ``,
    `## Account Accounting Summary (Deterministic)`,
    `- Fills analyzed: ${trace.accountSummary.fillCount} | Closed trades: ${trace.accountSummary.closedTradeCount}`,
    `- Gross Realized PnL: $${trace.accountSummary.grossRealizedPnlUsd.toFixed(2)} | Fees: $${trace.accountSummary.totalFeesUsd.toFixed(2)} | Net Funding: $${trace.accountSummary.netFundingUsd.toFixed(2)} | **Net PnL After Costs: $${trace.accountSummary.netPnlAfterCostsUsd.toFixed(2)}**`,
    `- Rapid re-entries (<15m after loss): ${trace.accountSummary.rapidReentryCount}`,
    `- Open Positions: ${trace.accountSummary.openPositions.length ? trace.accountSummary.openPositions.map((p) => `${p.coin} ${p.side} ${p.leverage}x ($${Math.round(p.notionalUsd).toLocaleString()})`).join(", ") : "None"}`,
    ``,
    `## Agent Execution & Meko Memory Trail`,
    ...trace.steps.map(
      (s) =>
        `### ${s.label} (\`${s.agent}\`) — ${s.status.toUpperCase()} (${s.durationMs}ms, ${s.tokens.total} tokens)\n- Conversation ID: \`${s.conversationId}\` | Seed: \`${s.seed}\`\n- Plan: ${s.plan}\n- Summary: ${s.summary}\n- Memories Read: ${s.memoriesRead.length}\n- Memories Written/Updated: ${s.memoriesWritten.length ? s.memoriesWritten.map((m) => `[${m.action.toUpperCase()} ${m.id}] ${m.text}`).join(" ; ") : "None"}`
    ),
    ``,
    `## Telemetry`,
    `- Total Tokens: ${trace.totals.totalTokens} (Prompt: ${trace.totals.promptTokens}, Completion: ${trace.totals.completionTokens})`,
    `- Total Meko MCP Calls: ${trace.totals.mekoCallsCount}`,
    `- Total Runtime: ${trace.totals.totalDurationMs}ms`,
    ``,
    `*Educational research only. Read-only analysis — no wallets, signing, or trading execution.*`,
  ];
  return lines.filter((l) => l !== undefined).join("\n");
}

export async function runMultiAgentReview(
  meko: MekoClient,
  llmCfg: LlmConfig,
  input: RunReviewInput
): Promise<{
  status: "completed" | "interrupted";
  failedBefore?: "journal" | "coach";
  trace: ReviewTraceArtifact;
}> {
  const runStart = Date.now();
  const coin = input.coin.toUpperCase().replace(/[^A-Z0-9]/g, "") || "SOL";
  const runId = input.resumeFrom?.runId || crypto.randomUUID();
  const sessionId = input.resumeFrom?.sessionId || input.sessionId || `sess_${Date.now().toString(36)}`;
  const steps: AgentStepTrace[] = input.resumeFrom ? [...input.resumeFrom.completedSteps] : [];

  // 1. Gather real live market & account data (or reuse from checkpoint on resume)
  let marketSnapshot = input.resumeFrom?.marketSnapshot;
  let accountSummary = input.resumeFrom?.accountSummary;
  const accountType: "hyperliquid_public" | "csv_import" = input.csvSummary ? "csv_import" : "hyperliquid_public";

  if (!marketSnapshot || !accountSummary) {
    const [hlMarkets, whales, polymarket, hlAccount] = await Promise.all([
      fetchHyperliquidMarkets([coin, "BTC", "ETH", "SOL", "HYPE"]),
      fetchRecentWhales([coin, "BTC", "ETH"]),
      fetchPolymarketRelated(coin),
      input.csvSummary
        ? Promise.resolve(null)
        : input.accountAddress
          ? fetchHyperliquidAccount(input.accountAddress, 30)
          : Promise.resolve(null),
    ]);

    const coinRow = hlMarkets.rows.find((r) => r.coin === coin) || hlMarkets.rows[0] || null;
    const crossVenue = await fetchCrossVenueFunding(coin, coinRow ? coinRow.fundingAprPct : null);

    marketSnapshot = {
      coinRow,
      crossVenue,
      topWhaleTrades: whales.trades.slice(0, 5),
      polymarket: polymarket.markets.map((m) => ({
        question: m.question,
        yesPct: m.yesPct,
        volumeUsd: m.volumeUsd,
      })),
    };

    if (input.csvSummary) {
      accountSummary = input.csvSummary;
    } else if (hlAccount) {
      accountSummary = analyzeHyperliquidAccount(hlAccount);
    } else {
      // Fallback: pick top live active whale address from Hyperliquid recentTrades
      const pickedAddr = whales.activeAddresses[0]?.address;
      if (!pickedAddr) throw new Error("Provide a public Hyperliquid 0x address or upload a CSV ledger.");
      const pickedAcct = await fetchHyperliquidAccount(pickedAddr, 30);
      accountSummary = analyzeHyperliquidAccount(pickedAcct);
    }
  }

  const accountShort =
    accountSummary.accountLabel.length > 16
      ? `${accountSummary.accountLabel.slice(0, 8)}...${accountSummary.accountLabel.slice(-4)}`
      : accountSummary.accountLabel;

  // 2. Open Scout conversation and perform ONE unified context_search in Meko
  const alreadyHasScout = steps.some((s) => s.agent === "perplore-scout");
  const alreadyHasJournal = steps.some((s) => s.agent === "perplore-journal");

  let retrievedContext = input.resumeFrom?.retrievedContext;
  let scoutConvId = steps.find((s) => s.agent === "perplore-scout")?.conversationId || "";

  if (!scoutConvId) {
    const scoutConv = await meko.conversationCreate({
      agentId: "perplore-scout",
      runId,
      sessionId: `${sessionId}:scout`,
      title: `Scout — ${coin} (${accountShort})`,
      metadata: { coin, account: accountSummary.accountLabel, runId },
    });
    scoutConvId = extractId(scoutConv, ["conversation_id", "id"]);
  }

  if (!retrievedContext) {
    const searchQuery = `${coin} funding open interest regime trader rules risk ${accountSummary.accountLabel}`;
    const rawCtx = await meko.contextSearch({
      conversationId: scoutConvId,
      agentId: "perplore-scout",
      query: searchQuery,
      limit: 10,
    });
    const norm = normalizeMemoriesFromSearch(rawCtx);
    retrievedContext = {
      query: searchQuery,
      memories: norm.memories,
      knowledgeSnippets: norm.knowledgeSnippets,
    };
  }

  const priorMemoriesText = retrievedContext.memories.length
    ? retrievedContext.memories
        .map((m) => `[ID:${m.id} | writer:${m.agentId || "unknown"} | kind:${m.kind || "memory"}] ${m.text}`)
        .join("\n")
    : "No prior memories found in datapack yet.";

  const kbText = retrievedContext.knowledgeSnippets.length
    ? retrievedContext.knowledgeSnippets.map((k) => `[KB: ${k.title}] ${k.snippet}`).join("\n")
    : "No knowledge snippets matched.";

  // =========================================================
  // AGENT 1: SCOUT (Market Regime & Whale Flow)
  // =========================================================
  let scoutSummaryText = steps.find((s) => s.agent === "perplore-scout")?.summary || "";
  if (!alreadyHasScout) {
    const t0 = Date.now();
    const startedAt = new Date().toISOString();
    const seed = `${runId}:scout:1`;

    const scoutPrompt = JSON.stringify({
      coin,
      liveMarket: marketSnapshot.coinRow,
      crossVenueFundingApr: marketSnapshot.crossVenue.map((v) => ({
        venue: v.venue,
        available: v.available,
        aprPct: v.fundingAprPct !== null ? Number(v.fundingAprPct.toFixed(2)) : null,
      })),
      recentWhalePrints: marketSnapshot.topWhaleTrades.slice(0, 4).map((t) => ({
        coin: t.coin,
        side: t.side,
        notionalUsd: Math.round(t.notionalUsd),
        px: t.px,
      })),
      polymarketContext: marketSnapshot.polymarket.slice(0, 3),
      priorMekoMemories: priorMemoriesText,
    });

    const scoutLlm = await callLlmJson<{
      summary: string;
      regimeLabel: string;
      reasoning: string;
      plan: string;
      shouldWriteMemory: boolean;
      memoryAction?: "add" | "update";
      supersedesMemoryId?: string;
      memoryText?: string;
    }>(
      llmCfg,
      `You are Scout (perplore-scout), a sharp perpetual futures market-regime analyst.
Compare live Hyperliquid & cross-venue market data against prior Meko memories.
Never invent numbers — cite only values provided in the payload.
Respond ONLY with valid JSON:
{
  "summary": "2-3 concise sentences summarizing current funding APR, OI, cross-venue spread, whale flow, and any shift vs prior memory.",
  "regimeLabel": "short 3-5 word label e.g. Elevated Long Crowding",
  "reasoning": "1-2 sentences explaining how you compared live metrics to prior memory.",
  "plan": "1 sentence on what Journal and Coach should check next.",
  "shouldWriteMemory": true or false (true if no prior regime memory for this coin or funding shifted materially),
  "memoryAction": "add" or "update",
  "supersedesMemoryId": "existing memory ID if updating, else empty string",
  "memoryText": "One crisp factual sentence naming coin, mark price, funding APR%, OI, and UTC timestamp if shouldWriteMemory is true."
}`,
      scoutPrompt,
      700
    );

    const parsed = scoutLlm.json || {
      summary: `${coin} trades at $${marketSnapshot.coinRow?.markPx?.toFixed(2) ?? "N/A"} with ${marketSnapshot.coinRow?.fundingAprPct?.toFixed(1) ?? "0"}% APR funding and $${Math.round(marketSnapshot.coinRow?.openInterestUsd ?? 0).toLocaleString()} OI.`,
      regimeLabel: "Live Market Snapshot",
      reasoning: "Evaluated live Hyperliquid mark, funding APR, OI, and cross-venue rates against retrieved Meko memories.",
      plan: "Pass live funding and crowding context to Journal and Coach.",
      shouldWriteMemory: true,
      memoryAction: "add" as const,
      memoryText: `${coin} market regime at ${startedAt}: mark $${marketSnapshot.coinRow?.markPx?.toFixed(2) ?? "N/A"}, funding ${marketSnapshot.coinRow?.fundingAprPct?.toFixed(1) ?? "0"}% APR, OI $${Math.round(marketSnapshot.coinRow?.openInterestUsd ?? 0).toLocaleString()}.`,
    };

    const msgRes = await meko.conversationAddMessage({
      conversationId: scoutConvId,
      agentId: "perplore-scout",
      input: `Analyze live market regime for ${coin} and compare to Meko memory.`,
      output: parsed.summary,
      reasoning: parsed.reasoning,
      plan: parsed.plan,
      seed,
      metadata: { runId, coin, regimeLabel: parsed.regimeLabel },
    });
    const messageId = extractId(msgRes, ["message_id", "id"]);

    await meko.trackTokenUsage({
      conversationId: scoutConvId,
      name: "perplore-scout",
      model: scoutLlm.model,
      inputTokens: scoutLlm.usage.promptTokens,
      outputTokens: scoutLlm.usage.completionTokens,
      totalTokens: scoutLlm.usage.totalTokens,
      messageId: messageId || undefined,
    }).catch(() => {});

    const memoriesWritten: AgentStepTrace["memoriesWritten"] = [];
    if (parsed.shouldWriteMemory && parsed.memoryText) {
      const existingMatch = parsed.supersedesMemoryId
        ? retrievedContext.memories.find((m) => m.id === parsed.supersedesMemoryId)
        : undefined;

      if (parsed.memoryAction === "update" && existingMatch) {
        await meko.memoryUpdate({
          conversationId: scoutConvId,
          agentId: "perplore-scout",
          memoryId: existingMatch.id,
          text: parsed.memoryText,
        });
        memoriesWritten.push({
          id: existingMatch.id,
          action: "update",
          text: parsed.memoryText,
          previousText: existingMatch.text,
        });
      } else {
        const memRes = await meko.memoryAdd({
          conversationId: scoutConvId,
          agentId: "perplore-scout",
          runId,
          text: parsed.memoryText,
          metadata: {
            kind: "market_regime",
            account: accountSummary.accountLabel,
            coin,
            writer: "perplore-scout",
            run_id: runId,
            observed_at: startedAt,
            source: "https://api.hyperliquid.xyz/info",
            status: "active",
          },
        });
        const newId = extractId(memRes, ["memory_id", "id"]) || `mem_scout_${Date.now().toString(36)}`;
        memoriesWritten.push({ id: newId, action: "add", text: parsed.memoryText });
      }
    }

    scoutSummaryText = parsed.summary;
    steps.push({
      agent: "perplore-scout",
      label: "Scout",
      status: "completed",
      conversationId: scoutConvId,
      messageId: messageId || undefined,
      seed,
      startedAt,
      completedAt: new Date().toISOString(),
      durationMs: Date.now() - t0,
      model: scoutLlm.model,
      tokens: {
        prompt: scoutLlm.usage.promptTokens,
        completion: scoutLlm.usage.completionTokens,
        total: scoutLlm.usage.totalTokens,
      },
      summary: parsed.summary,
      reasoning: parsed.reasoning,
      plan: parsed.plan,
      memoriesRead: retrievedContext.memories.map((m) => m.id),
      memoriesWritten,
      dataSources: [
        { source: "https://api.hyperliquid.xyz/info", fetchedAt: marketSnapshot.coinRow?.fetchedAt || startedAt },
      ],
    });
  }

  // Optional simulated interruption BEFORE Journal (demonstrates Replay & Resume!)
  if (input.simulateFailureBefore === "journal" && !alreadyHasJournal) {
    return {
      status: "interrupted",
      failedBefore: "journal",
      trace: buildPartialTrace(runId, sessionId, accountSummary, accountType, coin, input, marketSnapshot, retrievedContext, steps, meko, runStart),
    };
  }

  // =========================================================
  // AGENT 2: JOURNAL (Deterministic Accounting + Trader Rules)
  // =========================================================
  let journalSummaryText = steps.find((s) => s.agent === "perplore-journal")?.summary || "";
  if (!alreadyHasJournal) {
    const t0 = Date.now();
    const startedAt = new Date().toISOString();
    const seed = `${runId}:journal:1`;

    const journalConv = await meko.conversationCreate({
      agentId: "perplore-journal",
      runId,
      sessionId: `${sessionId}:journal`,
      title: `Journal — ${accountShort} (${coin})`,
      metadata: { coin, account: accountSummary.accountLabel, runId },
    });
    const journalConvId = extractId(journalConv, ["conversation_id", "id"]);

    const journalPrompt = JSON.stringify({
      account: accountSummary.accountLabel,
      coin,
      userStatedRuleOrNote: input.userRule || "",
      accounting: {
        accountValueUsd: accountSummary.accountValueUsd,
        openPositions: accountSummary.openPositions.slice(0, 6),
        fillCount: accountSummary.fillCount,
        closedTradeCount: accountSummary.closedTradeCount,
        grossRealizedPnlUsd: Number(accountSummary.grossRealizedPnlUsd.toFixed(2)),
        totalFeesUsd: Number(accountSummary.totalFeesUsd.toFixed(2)),
        netFundingUsd: Number(accountSummary.netFundingUsd.toFixed(2)),
        netPnlAfterCostsUsd: Number(accountSummary.netPnlAfterCostsUsd.toFixed(2)),
        winRatePct: accountSummary.winRatePct !== null ? Number(accountSummary.winRatePct.toFixed(1)) : null,
        rapidReentryCount: accountSummary.rapidReentryCount,
        behavioralFlags: accountSummary.behavioralFlags,
      },
      scoutFindings: scoutSummaryText,
      priorMekoMemories: priorMemoriesText,
    });

    const journalLlm = await callLlmJson<{
      summary: string;
      reasoning: string;
      plan: string;
      shouldWriteMemory: boolean;
      memoryKind?: "trader_rule" | "behavior_pattern";
      memoryAction?: "add" | "update";
      supersedesMemoryId?: string;
      memoryText?: string;
    }>(
      llmCfg,
      `You are Journal (perplore-journal), a deterministic trading-ledger and trader-psychology analyst.
Review the trader's real realized PnL, fees, funding, open leverage, rapid re-entries, and any stated rules.
If userStatedRuleOrNote is non-empty, ALWAYS save it (or update an existing conflicting rule memory) so Coach and Scout remember it in future sessions!
Never invent numbers. Respond ONLY with valid JSON:
{
  "summary": "2-3 sentences summarizing net PnL after fees/funding, open exposure on the target coin, and any behavioral flags or active rules.",
  "reasoning": "1-2 sentences explaining how you reconciled deterministic ledger stats with prior trader memories.",
  "plan": "1 sentence instructing Coach what rule or cost leak to evaluate.",
  "shouldWriteMemory": true or false,
  "memoryKind": "trader_rule" or "behavior_pattern",
  "memoryAction": "add" or "update",
  "supersedesMemoryId": "existing memory ID if updating a rule, else empty string",
  "memoryText": "One crisp factual sentence naming the account/trader, the rule or verified cost/behavior pattern, and timestamp."
}`,
      journalPrompt,
      700
    );

    const parsed = journalLlm.json || {
      summary: `Analyzed ${accountSummary.fillCount} fills for ${accountShort}: net PnL after fees ($${accountSummary.totalFeesUsd.toFixed(2)}) and funding ($${accountSummary.netFundingUsd.toFixed(2)}) is $${accountSummary.netPnlAfterCostsUsd.toFixed(2)}.`,
      reasoning: "Applied deterministic accounting to live fills and checked for stated trader rules.",
      plan: "Hand accounting summary and active trader rules to Coach for final verdict.",
      shouldWriteMemory: Boolean(input.userRule),
      memoryKind: input.userRule ? ("trader_rule" as const) : ("behavior_pattern" as const),
      memoryAction: "add" as const,
      memoryText: input.userRule
        ? `Trader rule for ${accountSummary.accountLabel} (recorded ${startedAt}): ${input.userRule}`
        : `Account ${accountSummary.accountLabel} ledger snapshot (${startedAt}): ${accountSummary.fillCount} fills, net PnL $${accountSummary.netPnlAfterCostsUsd.toFixed(2)}, fees $${accountSummary.totalFeesUsd.toFixed(2)}.`,
    };

    const msgRes = await meko.conversationAddMessage({
      conversationId: journalConvId,
      agentId: "perplore-journal",
      input: `Audit ledger and rules for ${accountSummary.accountLabel} on ${coin}.${input.userRule ? " User rule: " + input.userRule : ""}`,
      output: parsed.summary,
      reasoning: parsed.reasoning,
      plan: parsed.plan,
      seed,
      metadata: { runId, coin, account: accountSummary.accountLabel, fillCount: accountSummary.fillCount },
    });
    const messageId = extractId(msgRes, ["message_id", "id"]);

    await meko.trackTokenUsage({
      conversationId: journalConvId,
      name: "perplore-journal",
      model: journalLlm.model,
      inputTokens: journalLlm.usage.promptTokens,
      outputTokens: journalLlm.usage.completionTokens,
      totalTokens: journalLlm.usage.totalTokens,
      messageId: messageId || undefined,
    }).catch(() => {});

    const memoriesWritten: AgentStepTrace["memoriesWritten"] = [];
    const mustSaveRule = Boolean(input.userRule && input.userRule.trim().length > 2);
    const memText =
      parsed.memoryText ||
      (mustSaveRule ? `Trader rule for ${accountSummary.accountLabel}: ${input.userRule!.trim()}` : "");

    if ((parsed.shouldWriteMemory || mustSaveRule) && memText) {
      const existingMatch = parsed.supersedesMemoryId
        ? retrievedContext.memories.find((m) => m.id === parsed.supersedesMemoryId)
        : undefined;

      if (parsed.memoryAction === "update" && existingMatch) {
        await meko.memoryUpdate({
          conversationId: journalConvId,
          agentId: "perplore-journal",
          memoryId: existingMatch.id,
          text: memText,
        });
        memoriesWritten.push({
          id: existingMatch.id,
          action: "update",
          text: memText,
          previousText: existingMatch.text,
        });
      } else {
        const memRes = await meko.memoryAdd({
          conversationId: journalConvId,
          agentId: "perplore-journal",
          runId,
          text: memText,
          metadata: {
            kind: mustSaveRule ? "trader_rule" : parsed.memoryKind || "behavior_pattern",
            account: accountSummary.accountLabel,
            coin,
            writer: "perplore-journal",
            run_id: runId,
            observed_at: startedAt,
            source: accountSummary.source,
            status: "active",
          },
        });
        const newId = extractId(memRes, ["memory_id", "id"]) || `mem_journal_${Date.now().toString(36)}`;
        memoriesWritten.push({ id: newId, action: "add", text: memText });
      }
    }

    journalSummaryText = parsed.summary;
    steps.push({
      agent: "perplore-journal",
      label: "Journal",
      status: "completed",
      conversationId: journalConvId,
      messageId: messageId || undefined,
      seed,
      startedAt,
      completedAt: new Date().toISOString(),
      durationMs: Date.now() - t0,
      model: journalLlm.model,
      tokens: {
        prompt: journalLlm.usage.promptTokens,
        completion: journalLlm.usage.completionTokens,
        total: journalLlm.usage.totalTokens,
      },
      summary: parsed.summary,
      reasoning: parsed.reasoning,
      plan: parsed.plan,
      memoriesRead: retrievedContext.memories.map((m) => m.id),
      memoriesWritten,
      dataSources: [{ source: accountSummary.source, fetchedAt: accountSummary.fetchedAt }],
    });
  }

  // Optional simulated interruption BEFORE Coach (demonstrates Replay & Resume!)
  if (input.simulateFailureBefore === "coach") {
    return {
      status: "interrupted",
      failedBefore: "coach",
      trace: buildPartialTrace(runId, sessionId, accountSummary, accountType, coin, input, marketSnapshot, retrievedContext, steps, meko, runStart),
    };
  }

  // =========================================================
  // AGENT 3: COACH (Cross-Agent Synthesis & Verdict)
  // =========================================================
  const tCoach = Date.now();
  const coachStartedAt = new Date().toISOString();
  const coachSeed = `${runId}:coach:1`;

  const coachConv = await meko.conversationCreate({
    agentId: "perplore-coach",
    runId,
    sessionId: `${sessionId}:coach`,
    title: `Coach Verdict — ${coin} (${accountShort})`,
    metadata: { coin, account: accountSummary.accountLabel, runId },
  });
  const coachConvId = extractId(coachConv, ["conversation_id", "id"]);

  const newlyWrittenMemories = steps
    .flatMap((s) => s.memoriesWritten.map((m) => `[NEW ID:${m.id} | ${s.label} ${m.action}] ${m.text}`))
    .join("\n");

  const coachPrompt = JSON.stringify({
    question: input.question,
    coin,
    account: accountSummary.accountLabel,
    scoutSummary: scoutSummaryText,
    journalSummary: journalSummaryText,
    liveCoinMetrics: marketSnapshot.coinRow,
    openPositions: accountSummary.openPositions.slice(0, 5),
    netPnlAfterCostsUsd: Number(accountSummary.netPnlAfterCostsUsd.toFixed(2)),
    totalFeesUsd: Number(accountSummary.totalFeesUsd.toFixed(2)),
    netFundingUsd: Number(accountSummary.netFundingUsd.toFixed(2)),
    behavioralFlags: accountSummary.behavioralFlags,
    priorMekoMemories: priorMemoriesText,
    newlyWrittenMemories: newlyWrittenMemories || "None",
    knowledgeBaseContext: kbText,
  });

  const coachLlm = await callLlmJson<{
    verdict: VerdictCode;
    verdictHeadline: string;
    whyThisReview: string;
    reasoning: string;
    plan: string;
    findings: CoachFinding[];
    lessonMemoryText?: string;
  }>(
    llmCfg,
    `You are Coach (perplore-coach), an impartial, crystal-clear perp risk & trading coach.
Combine Scout's live market data, Journal's deterministic PnL/cost analysis, and Meko shared memories into an actionable review.
A non-engineer must be able to read "whyThisReview" and understand the exact decision chain in under 2 minutes.
Cite actual memory IDs from priorMekoMemories or newlyWrittenMemories whenever a rule or prior regime shaped your verdict.
Never invent numbers. Respond ONLY with valid JSON:
{
  "verdict": "WITHIN_RULES" | "WATCH" | "CONFLICTS_WITH_RULES" | "INSUFFICIENT_DATA",
  "verdictHeadline": "Crisp 6-12 word headline",
  "whyThisReview": "Plain-language 3-4 sentence explanation tying together live market state, account costs/positions, and what Meko remembered from earlier sessions.",
  "reasoning": "1-2 sentence internal trace of how you weighed Scout + Journal + Meko memory.",
  "plan": "1 concrete next step for the trader before their next entry.",
  "findings": [
    {
      "title": "Short finding title",
      "detail": "Specific 1-2 sentence finding with real numbers.",
      "severity": "info" | "warn" | "conflict",
      "citedMemoryIds": ["exact memory IDs used, or empty array"],
      "citedMetrics": ["e.g. Funding APR 10.9%", "e.g. Net PnL -$412.50"]
    }
  ],
  "lessonMemoryText": "Optional 1-sentence durable lesson to remember for future sessions (or empty string if none)."
}`,
    coachPrompt,
    1000
  );

  const validVerdicts: VerdictCode[] = ["WITHIN_RULES", "WATCH", "CONFLICTS_WITH_RULES", "INSUFFICIENT_DATA"];
  const cJson = coachLlm.json;
  const verdict: VerdictCode = cJson && validVerdicts.includes(cJson.verdict) ? cJson.verdict : "WATCH";
  const verdictHeadline = cJson?.verdictHeadline || `${coin} review completed with live Hyperliquid data`;
  const whyThisReview =
    cJson?.whyThisReview ||
    `Scout pulled live ${coin} funding (${marketSnapshot.coinRow?.fundingAprPct?.toFixed(1) ?? "0"}% APR) while Journal audited ${accountSummary.fillCount} fills (net PnL $${accountSummary.netPnlAfterCostsUsd.toFixed(2)} after fees and funding). Coach cross-checked ${retrievedContext.memories.length} retrieved Meko memories to produce this verdict.`;
  const findings: CoachFinding[] = Array.isArray(cJson?.findings) && cJson.findings.length
    ? cJson.findings.slice(0, 3)
    : [
        {
          title: "Live Funding & Position Check",
          detail: `${coin} funding is ${marketSnapshot.coinRow?.fundingAprPct?.toFixed(1) ?? "0"}% APR; account net PnL after costs is $${accountSummary.netPnlAfterCostsUsd.toFixed(2)}.`,
          severity: "info",
          citedMemoryIds: retrievedContext.memories.slice(0, 2).map((m) => m.id),
          citedMetrics: [`Funding APR ${marketSnapshot.coinRow?.fundingAprPct?.toFixed(1) ?? "0"}%`],
        },
      ];

  const coachMsgRes = await meko.conversationAddMessage({
    conversationId: coachConvId,
    agentId: "perplore-coach",
    input: input.question,
    output: `[${verdict}] ${verdictHeadline} — ${whyThisReview}`,
    reasoning: cJson?.reasoning || "Synthesized Scout market snapshot, Journal deterministic PnL, and Meko memory.",
    plan: cJson?.plan || "Monitor funding and enforce stated risk limits before adding size.",
    seed: coachSeed,
    metadata: { runId, coin, verdict, findingsCount: findings.length },
  });
  const coachMsgId = extractId(coachMsgRes, ["message_id", "id"]);

  await meko.trackTokenUsage({
    conversationId: coachConvId,
    name: "perplore-coach",
    model: coachLlm.model,
    inputTokens: coachLlm.usage.promptTokens,
    outputTokens: coachLlm.usage.completionTokens,
    totalTokens: coachLlm.usage.totalTokens,
    messageId: coachMsgId || undefined,
  }).catch(() => {});

  const coachMemoriesWritten: AgentStepTrace["memoriesWritten"] = [];
  if (cJson?.lessonMemoryText && cJson.lessonMemoryText.trim().length > 15) {
    const lessonRes = await meko.memoryAdd({
      conversationId: coachConvId,
      agentId: "perplore-coach",
      runId,
      text: cJson.lessonMemoryText.trim(),
      metadata: {
        kind: "review_lesson",
        account: accountSummary.accountLabel,
        coin,
        verdict,
        writer: "perplore-coach",
        run_id: runId,
        observed_at: coachStartedAt,
        status: "active",
      },
    });
    const newId = extractId(lessonRes, ["memory_id", "id"]) || `mem_coach_${Date.now().toString(36)}`;
    coachMemoriesWritten.push({ id: newId, action: "add", text: cJson.lessonMemoryText.trim() });
  }

  steps.push({
    agent: "perplore-coach",
    label: "Coach",
    status: input.resumeFrom ? "resumed" : "completed",
    conversationId: coachConvId,
    messageId: coachMsgId || undefined,
    seed: coachSeed,
    startedAt: coachStartedAt,
    completedAt: new Date().toISOString(),
    durationMs: Date.now() - tCoach,
    model: coachLlm.model,
    tokens: {
      prompt: coachLlm.usage.promptTokens,
      completion: coachLlm.usage.completionTokens,
      total: coachLlm.usage.totalTokens,
    },
    summary: `[${verdict}] ${verdictHeadline}`,
    reasoning: cJson?.reasoning || "Combined Scout, Journal, and Meko context.",
    plan: cJson?.plan || "Review findings before next trade.",
    memoriesRead: [
      ...retrievedContext.memories.map((m) => m.id),
      ...steps.flatMap((s) => s.memoriesWritten.map((m) => m.id)),
    ],
    memoriesWritten: coachMemoriesWritten,
    dataSources: [{ source: "meko:context_search", fetchedAt: coachStartedAt }],
  });

  const promptTokens = steps.reduce((a, s) => a + s.tokens.prompt, 0);
  const completionTokens = steps.reduce((a, s) => a + s.tokens.completion, 0);

  const trace: ReviewTraceArtifact = {
    schemaVersion: "perplore.trace.v1",
    runId,
    sessionId,
    createdAt: new Date().toISOString(),
    accountLabel: accountSummary.accountLabel,
    accountType,
    coin,
    question: input.question,
    userRuleInput: input.userRule || undefined,
    resumedFrom: input.resumeFrom ? input.resumeFrom.runId : undefined,
    verdict,
    verdictHeadline,
    whyThisReview,
    findings,
    marketSnapshot,
    accountSummary,
    retrievedContext,
    steps,
    mekoCalls: [...meko.metrics],
    totals: {
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
      totalDurationMs: Date.now() - runStart,
      mekoCallsCount: meko.metrics.length,
    },
    previousTraceHash: input.previousTraceHash,
  };

  // Save versioned Decision Trace JSON + Markdown Audit Report to Meko Artifacts
  const auditMd = buildAuditMarkdown(trace);
  const [traceArtRes, auditArtRes] = await Promise.all([
    meko.artifactPut({
      conversationId: coachConvId,
      agentId: "perplore-coach",
      filename: `perplore-trace-${coin.toLowerCase()}-${runId.slice(0, 8)}.json`,
      contentType: "application/json",
      contentText: JSON.stringify(trace, null, 2),
    }),
    meko.artifactPut({
      conversationId: coachConvId,
      agentId: "perplore-coach",
      filename: `perplore-audit-${coin.toLowerCase()}-${runId.slice(0, 8)}.md`,
      contentType: "text/markdown",
      contentText: auditMd,
    }),
  ]);

  trace.traceArtifactHash = extractId(traceArtRes, ["content_hash", "hash", "artifact_hash"]);
  trace.auditReportHash = extractId(auditArtRes, ["content_hash", "hash", "artifact_hash"]);
  trace.mekoCalls = [...meko.metrics];
  trace.totals.mekoCallsCount = meko.metrics.length;

  return { status: "completed", trace };
}

function buildPartialTrace(
  runId: string,
  sessionId: string,
  accountSummary: AccountSummary,
  accountType: "hyperliquid_public" | "csv_import",
  coin: string,
  input: RunReviewInput,
  marketSnapshot: ReviewTraceArtifact["marketSnapshot"],
  retrievedContext: ReviewTraceArtifact["retrievedContext"],
  steps: AgentStepTrace[],
  meko: MekoClient,
  runStart: number
): ReviewTraceArtifact {
  const promptTokens = steps.reduce((a, s) => a + s.tokens.prompt, 0);
  const completionTokens = steps.reduce((a, s) => a + s.tokens.completion, 0);
  return {
    schemaVersion: "perplore.trace.v1",
    runId,
    sessionId,
    createdAt: new Date().toISOString(),
    accountLabel: accountSummary.accountLabel,
    accountType,
    coin,
    question: input.question,
    userRuleInput: input.userRule,
    verdict: "INSUFFICIENT_DATA",
    verdictHeadline: `Interrupted before ${input.simulateFailureBefore} — ready to resume cleanly`,
    whyThisReview: `Execution paused before ${input.simulateFailureBefore}. Completed agent steps (${steps.map((s) => s.label).join(", ")}) are already persisted in Meko with idempotent seeds. Click Resume Run to finish without duplicating prior Meko turns.`,
    findings: [],
    marketSnapshot,
    accountSummary,
    retrievedContext,
    steps,
    mekoCalls: [...meko.metrics],
    totals: {
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
      totalDurationMs: Date.now() - runStart,
      mekoCallsCount: meko.metrics.length,
    },
  };
}

export async function runMemoryComparison(
  meko: MekoClient,
  llmCfg: LlmConfig,
  input: { coin: string; accountAddress: string; question: string }
) {
  const coin = input.coin.toUpperCase();
  const [hlMarkets, hlAccount] = await Promise.all([
    fetchHyperliquidMarkets([coin]),
    fetchHyperliquidAccount(input.accountAddress, 30),
  ]);
  const coinRow = hlMarkets.rows[0] || null;
  const acct = analyzeHyperliquidAccount(hlAccount);

  // Pull retrieved Meko context (compact) vs full history dump (baseline)
  const conv = await meko.conversationCreate({
    agentId: "perplore-coach",
    runId: crypto.randomUUID(),
    sessionId: `cmp_${Date.now().toString(36)}`,
    title: `Compare Meko vs Stateless — ${coin}`,
  });
  const convId = extractId(conv, ["conversation_id", "id"]);

  const [ctxRaw, allMemsRaw] = await Promise.all([
    meko.contextSearch({
      conversationId: convId,
      agentId: "perplore-coach",
      query: `${coin} trader rules funding risk ${input.accountAddress}`,
      limit: 5,
    }),
    meko.memoryGetAll({ conversationId: convId, pageSize: 50 }),
  ]);

  const retrieved = normalizeMemoriesFromSearch(ctxRaw).memories;
  const allMems = normalizeMemoriesFromSearch(allMemsRaw).memories;

  const basePayload = {
    coin,
    markPx: coinRow?.markPx,
    fundingAprPct: coinRow ? Number(coinRow.fundingAprPct.toFixed(2)) : null,
    openInterestUsd: coinRow ? Math.round(coinRow.openInterestUsd) : null,
    openPositions: acct.openPositions.slice(0, 4),
    netPnlAfterCostsUsd: Number(acct.netPnlAfterCostsUsd.toFixed(2)),
    totalFeesUsd: Number(acct.totalFeesUsd.toFixed(2)),
    question: input.question,
  };

  const sys = `You are a perp trading coach. Answer concisely in JSON: {"verdict":"WITHIN_RULES|WATCH|CONFLICTS_WITH_RULES|INSUFFICIENT_DATA","headline":"...","summary":"2 sentences","rulesApplied":["list of trader rules you applied"]}`;

  const [withMeko, withoutMeko] = await Promise.all([
    callLlmJson<any>(
      llmCfg,
      sys,
      JSON.stringify({
        ...basePayload,
        retrievedMekoMemories: retrieved.map((m) => `[${m.id}] ${m.text}`),
      }),
      500
    ),
    callLlmJson<any>(
      llmCfg,
      sys,
      JSON.stringify({
        ...basePayload,
        note: "Stateless session: no persistent memory of prior sessions or trader rules.",
      }),
      500
    ),
  ]);

  // Also compute hypothetical full-history prompt token estimate (if dumping all memories)
  const fullHistoryChars = allMems.reduce((a, m) => a + m.text.length + 24, 0);
  const retrievedChars = retrieved.reduce((a, m) => a + m.text.length + 24, 0);

  return {
    coin,
    account: input.accountAddress,
    question: input.question,
    fetchedAt: new Date().toISOString(),
    withMeko: {
      verdict: withMeko.json?.verdict || "WATCH",
      headline: withMeko.json?.headline || "Reviewed with Meko memory",
      summary: withMeko.json?.summary || withMeko.rawText,
      rulesApplied: withMeko.json?.rulesApplied || [],
      memoriesRetrieved: retrieved.length,
      promptTokens: withMeko.usage.promptTokens,
      completionTokens: withMeko.usage.completionTokens,
      totalTokens: withMeko.usage.totalTokens,
      latencyMs: withMeko.latencyMs,
    },
    withoutMeko: {
      verdict: withoutMeko.json?.verdict || "WATCH",
      headline: withoutMeko.json?.headline || "Stateless review (no memory)",
      summary: withoutMeko.json?.summary || withoutMeko.rawText,
      rulesApplied: withoutMeko.json?.rulesApplied || [],
      memoriesRetrieved: 0,
      promptTokens: withoutMeko.usage.promptTokens,
      completionTokens: withoutMeko.usage.completionTokens,
      totalTokens: withoutMeko.usage.totalTokens,
      latencyMs: withoutMeko.latencyMs,
    },
    contextEfficiency: {
      totalMemoriesInDatapack: allMems.length,
      retrievedMemoriesCount: retrieved.length,
      fullDumpEstimatedTokens: Math.ceil(fullHistoryChars / 4),
      mekoRetrievedEstimatedTokens: Math.ceil(retrievedChars / 4),
      contextCompressionPct:
        fullHistoryChars > 0
          ? Math.max(0, Math.round((1 - retrievedChars / fullHistoryChars) * 100))
          : 0,
    },
  };
}
