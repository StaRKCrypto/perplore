/**
 * Live end-to-end QA & 10-trace generator against https://perplore-stark.pages.dev
 * Uses 100% real live Hyperliquid public traders & market data.
 */

const BASE = process.env.PERPLORE_URL || "https://perplore-stark.pages.dev";

async function req(path, opts = {}) {
  const res = await fetch(BASE + path, {
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { throw new Error(path + " non-JSON: " + text.slice(0, 200)); }
  if (!res.ok || json.ok === false) {
    throw new Error(path + " HTTP " + res.status + ": " + (json.error || text.slice(0, 200)));
  }
  return json;
}

const market = await req("/api/market");
const addrs = (market.activeAddresses || []).map((a) => a.address);
if (addrs.length === 0) throw new Error("No live Hyperliquid addresses found");
console.log("Live addresses discovered:", addrs.length, "Top coins:", market.rows.slice(0, 6).map((r) => r.coin).join(", "));

const scenarios = [
  {
    name: "1. Establish trader rule (SOL)",
    coin: "SOL",
    accountAddress: addrs[0],
    question: "Audit my SOL exposure and funding carry against my risk discipline.",
    userRule: "Never hold leveraged longs above 10x or when annualized funding exceeds 20% APR, and pause after 2 rapid re-entries.",
  },
  {
    name: "2. Cross-session recall check (SOL, fresh session)",
    coin: "SOL",
    accountAddress: addrs[0],
    question: "Fresh session check: does this account still comply with my previously stated rules?",
  },
  {
    name: "3. Checkpoint interrupt + Resume test (BTC)",
    coin: "BTC",
    accountAddress: addrs[1 % addrs.length],
    question: "Evaluate BTC leverage, fee drag, and whale positioning.",
    testResume: true,
  },
  { name: "4. ETH funding & cross-venue audit", coin: "ETH", accountAddress: addrs[2 % addrs.length], question: "Compare ETH Hyperliquid funding vs Bybit/OKX/Binance and audit account costs." },
  { name: "5. HYPE crowding & tilt check", coin: "HYPE", accountAddress: addrs[3 % addrs.length], question: "Check HYPE funding APR, OI crowding, and rapid re-entry behavior." },
  { name: "6. BTC macro + Polymarket context", coin: "BTC", accountAddress: addrs[0], question: "How do current BTC funding and Polymarket odds affect open positions?" },
  { name: "7. ETH fee drag review", coin: "ETH", accountAddress: addrs[4 % addrs.length], question: "Is trading fee drag eroding gross realized PnL on this account?" },
  { name: "8. SOL updated regime check", coin: "SOL", accountAddress: addrs[5 % addrs.length], question: "Has SOL funding or whale flow shifted relative to earlier Meko memory?" },
  { name: "9. XRP / alt perp liquidity audit", coin: "XRP", accountAddress: addrs[1 % addrs.length], question: "Review XRP funding APR and open interest against trader risk rules." },
  { name: "10. DOGE carry & volatility check", coin: "DOGE", accountAddress: addrs[2 % addrs.length], question: "Assess DOGE funding carry and net PnL after costs." },
];

let prevHash = undefined;
const results = [];

for (const sc of scenarios) {
  const t0 = Date.now();
  if (sc.testResume) {
    const paused = await req("/api/review", {
      method: "POST",
      body: JSON.stringify({
        coin: sc.coin,
        accountAddress: sc.accountAddress,
        question: sc.question,
        previousTraceHash: prevHash,
        simulateFailureBefore: "coach",
      }),
    });
    if (paused.status !== "interrupted") throw new Error("Expected interrupted status");
    console.log(`  [PAUSED] ${sc.name} after ${paused.trace.steps.length} steps (Scout+Journal)`);

    const resumed = await req("/api/review", {
      method: "POST",
      body: JSON.stringify({
        coin: sc.coin,
        accountAddress: sc.accountAddress,
        question: sc.question,
        previousTraceHash: prevHash,
        resumeFrom: {
          runId: paused.trace.runId,
          sessionId: paused.trace.sessionId,
          completedSteps: paused.trace.steps,
          retrievedContext: paused.trace.retrievedContext,
          marketSnapshot: paused.trace.marketSnapshot,
          accountSummary: paused.trace.accountSummary,
        },
      }),
    });
    prevHash = resumed.trace.traceArtifactHash;
    results.push({
      name: sc.name,
      verdict: resumed.trace.verdict,
      retrieved: resumed.trace.retrievedContext.memories.length,
      tokens: resumed.trace.totals.totalTokens,
      ms: Date.now() - t0,
      resumed: true,
      hash: prevHash?.slice(0, 12),
    });
    console.log(`  [OK RESUMED] ${sc.name} -> ${resumed.trace.verdict} (retrieved:${resumed.trace.retrievedContext.memories.length}, tok:${resumed.trace.totals.totalTokens}, ${Date.now()-t0}ms)`);
  } else {
    const out = await req("/api/review", {
      method: "POST",
      body: JSON.stringify({
        coin: sc.coin,
        accountAddress: sc.accountAddress,
        question: sc.question,
        userRule: sc.userRule,
        previousTraceHash: prevHash,
      }),
    });
    prevHash = out.trace.traceArtifactHash;
    results.push({
      name: sc.name,
      verdict: out.trace.verdict,
      retrieved: out.trace.retrievedContext.memories.length,
      kb: out.trace.retrievedContext.knowledgeSnippets.length,
      tokens: out.trace.totals.totalTokens,
      ms: Date.now() - t0,
      hash: prevHash?.slice(0, 12),
    });
    console.log(`  [OK] ${sc.name} -> ${out.trace.verdict} (mem:${out.trace.retrievedContext.memories.length}, kb:${out.trace.retrievedContext.knowledgeSnippets.length}, tok:${out.trace.totals.totalTokens}, ${Date.now()-t0}ms)`);
  }
}

console.log("\n--- RUNNING LIVE WITH-MEKO VS STATELESS COMPARISON ---");
const cmp = await req("/api/compare", {
  method: "POST",
  body: JSON.stringify({
    coin: "SOL",
    accountAddress: addrs[0],
    question: "Does this account follow my stated rules on funding and leverage?",
  }),
});
console.log("Compare With Meko:", cmp.comparison.withMeko.verdict, "rulesApplied:", cmp.comparison.withMeko.rulesApplied, "tokens:", cmp.comparison.withMeko.totalTokens);
console.log("Compare Stateless:", cmp.comparison.withoutMeko.verdict, "rulesApplied:", cmp.comparison.withoutMeko.rulesApplied, "tokens:", cmp.comparison.withoutMeko.totalTokens);
console.log("Context efficiency:", cmp.comparison.contextEfficiency);

console.log("\n--- VERIFYING /api/traces, /api/memories, /api/health ---");
const [traces, memories, health] = await Promise.all([
  req("/api/traces"),
  req("/api/memories"),
  req("/api/health"),
]);
console.log("Saved trace artifacts:", traces.traces.length, "Audit reports:", traces.audits.length);
console.log("Total Meko memories:", memories.memories.length);
console.log("Health datapack metrics:", JSON.stringify(health.metrics?.data || health.datapack));
