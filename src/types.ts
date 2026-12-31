export interface PerpMarketRow {
  coin: string;
  markPx: number;
  oraclePx: number | null;
  prevDayPx: number | null;
  change24hPct: number | null;
  fundingHourlyPct: number;
  fundingAprPct: number;
  openInterestUsd: number;
  dayVolumeUsd: number;
  maxLeverage: number | null;
  source: string;
  fetchedAt: string;
}

export interface VenueFunding {
  venue: "Hyperliquid" | "Bybit" | "OKX" | "Binance";
  available: boolean;
  fundingAprPct: number | null;
  intervalHours: number;
  note?: string;
  fetchedAt: string;
}

export interface WhaleTrade {
  coin: string;
  side: "LONG" | "SHORT";
  px: number;
  sz: number;
  notionalUsd: number;
  time: number;
  buyersAndSellers: string[];
}

export interface OpenPosition {
  coin: string;
  side: "LONG" | "SHORT";
  size: number;
  notionalUsd: number;
  entryPx: number;
  unrealizedPnlUsd: number;
  leverage: number;
  liquidationPx: number | null;
  marginUsedUsd: number;
}

export interface AccountSummary {
  accountLabel: string;
  source: string;
  fetchedAt: string;
  accountValueUsd: number | null;
  totalMarginUsedUsd: number | null;
  openPositions: OpenPosition[];
  fillCount: number;
  closedTradeCount: number;
  totalVolumeUsd: number;
  grossRealizedPnlUsd: number;
  totalFeesUsd: number;
  netFundingUsd: number;
  netPnlAfterCostsUsd: number;
  winRatePct: number | null;
  avgWinUsd: number | null;
  avgLossUsd: number | null;
  largestLossUsd: number | null;
  rapidReentryCount: number;
  feeDragPctOfGross: number | null;
  topCoins: { coin: string; fills: number; volumeUsd: number; netPnlUsd: number }[];
  behavioralFlags: string[];
}

export interface MemoryItem {
  id: string;
  memory_id?: string;
  text: string;
  memory?: string;
  data?: string;
  agentId?: string;
  agent_id?: string;
  kind?: string;
  promoted?: boolean;
  score?: number;
  createdAt?: string;
  created_at?: string;
  metadata?: Record<string, any>;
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
  verdict: "WITHIN_RULES" | "WATCH" | "CONFLICTS_WITH_RULES" | "INSUFFICIENT_DATA";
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
  mekoCalls: { tool: string; durationMs: number; ok: boolean; error?: string }[];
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

export interface ComparisonResult {
  coin: string;
  account: string;
  question: string;
  fetchedAt: string;
  withMeko: {
    verdict: string;
    headline: string;
    summary: string;
    rulesApplied: string[];
    memoriesRetrieved: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    latencyMs: number;
  };
  withoutMeko: {
    verdict: string;
    headline: string;
    summary: string;
    rulesApplied: string[];
    memoriesRetrieved: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    latencyMs: number;
  };
  contextEfficiency: {
    totalMemoriesInDatapack: number;
    retrievedMemoriesCount: number;
    fullDumpEstimatedTokens: number;
    mekoRetrievedEstimatedTokens: number;
    contextCompressionPct: number;
  };
}
