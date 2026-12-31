import { adminFetch } from "./lib/admin";
import React, { useEffect, useState, useCallback } from "react";
import {
  Activity,
  Brain,
  FileSpreadsheet,
  GitBranch,
  Layers,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload,
  Wallet,
} from "lucide-react";
import type {
  AccountSummary,
  ComparisonResult,
  MemoryItem,
  PerpMarketRow,
  ReviewTraceArtifact,
  VenueFunding,
} from "./types";
import { MarketStrip } from "./components/MarketStrip";
import { MemoryGraph } from "./components/MemoryGraph";
import { AgentStream } from "./components/AgentStream";
import { MemoryView } from "./components/MemoryView";
import { TracesView } from "./components/TracesView";
import { parsePerpCsvToSummary } from "./lib/csv";
import { downloadTextFile, fmtPrice, fmtUsd, shortAddr } from "./lib/format";

type Tab = "desk" | "memory" | "traces";
type MobilePane = "account" | "graph" | "coach";

export default function App() {
  const [tab, setTab] = useState<Tab>("desk");
  const [mobilePane, setMobilePane] = useState<MobilePane>("coach");

  // Live Market & Health
  const [health, setHealth] = useState<any>(null);
  const [marketRows, setMarketRows] = useState<PerpMarketRow[]>([]);
  const [marketFetchedAt, setMarketFetchedAt] = useState<string>("");
  const [activeAddresses, setActiveAddresses] = useState<{ address: string; coin: string; notionalUsd: number; side: string }[]>([]);
  const [selectedCoin, setSelectedCoin] = useState<string>("SOL");
  const [crossVenue, setCrossVenue] = useState<VenueFunding[]>([]);
  const [polymarkets, setPolymarkets] = useState<{ question: string; yesPct: number | null; volumeUsd: number }[]>([]);

  // Account & CSV
  const [addressInput, setAddressInput] = useState<string>("");
  const [accountSummary, setAccountSummary] = useState<AccountSummary | null>(null);
  const [accountMode, setAccountMode] = useState<"hyperliquid" | "csv">("hyperliquid");
  const [loadingAccount, setLoadingAccount] = useState(false);
  const [accountError, setAccountError] = useState<string>("");

  // Review Form & Active Trace
  const [question, setQuestion] = useState<string>(
    "Does this account's current exposure and fee/funding drag fit our stated risk rules?"
  );
  const [userRule, setUserRule] = useState<string>("");
  const [simulateInterrupt, setSimulateInterrupt] = useState(false);
  const [runningReview, setRunningReview] = useState(false);
  const [reviewError, setReviewError] = useState<string>("");
  const [activeTrace, setActiveTrace] = useState<ReviewTraceArtifact | null>(null);
  const [isInterrupted, setIsInterrupted] = useState(false);

  // Meko Memories & Traces Archive
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [datapack, setDatapack] = useState<any>(null);
  const [loadingMemories, setLoadingMemories] = useState(false);
  const [traces, setTraces] = useState<any[]>([]);
  const [audits, setAudits] = useState<any[]>([]);
  const [loadingTraces, setLoadingTraces] = useState(false);
  const [comparison, setComparison] = useState<ComparisonResult | null>(null);
  const [comparing, setComparing] = useState(false);
  const [toast, setToast] = useState<string>("");

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3500);
  };

  const loadAccount = useCallback(async (addr: string) => {
    if (!/^0x[a-fA-F0-9]{40}$/.test(addr.trim())) {
      setAccountError("Enter a valid public 0x address (42 chars).");
      return;
    }
    setLoadingAccount(true);
    setAccountError("");
    setAccountMode("hyperliquid");
    try {
      const res = await fetch(`/api/account/${addr.trim()}`);
      const d: any = await res.json();
      if (!d.ok) throw new Error(d.error || "Failed to load account");
      setAccountSummary(d.summary);
      setAddressInput(addr.trim());
    } catch (e: any) {
      setAccountError(e?.message || "Could not load account");
    } finally {
      setLoadingAccount(false);
    }
  }, []);

  const loadMemories = useCallback(async (q?: string) => {
    setLoadingMemories(true);
    try {
      const url = q ? `/api/memories?q=${encodeURIComponent(q)}` : "/api/memories";
      const res = await fetch(url);
      const d: any = await res.json();
      if (d.ok) {
        setMemories(d.memories || []);
        setDatapack(d.datapack || null);
      }
    } finally {
      setLoadingMemories(false);
    }
  }, []);

  const loadTraces = useCallback(async () => {
    setLoadingTraces(true);
    try {
      const res = await fetch("/api/traces");
      const d: any = await res.json();
      if (d.ok) {
        setTraces(d.traces || []);
        setAudits(d.audits || []);
      }
    } finally {
      setLoadingTraces(false);
    }
  }, []);

  // Initial boot: fetch health, live market + whale addresses, memories, and saved traces
  useEffect(() => {
    (async () => {
      try {
        const [hRes, mRes] = await Promise.all([fetch("/api/health"), fetch("/api/market")]);
        const h: any = await hRes.json();
        const m: any = await mRes.json();
        if (h.ok) setHealth(h);
        if (m.ok) {
          setMarketRows(m.rows || []);
          setMarketFetchedAt(m.fetchedAt || "");
          setActiveAddresses(m.activeAddresses || []);
          if (m.activeAddresses?.[0]?.address) {
            loadAccount(m.activeAddresses[0].address);
          }
        }
      } catch {}
    })();
    loadMemories();
    loadTraces();
  }, [loadAccount, loadMemories, loadTraces]);

  // Fetch cross-venue funding & Polymarket context whenever selectedCoin changes
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`/api/market/${selectedCoin}`);
        const d: any = await res.json();
        if (d.ok) {
          setCrossVenue(d.crossVenue || []);
          setPolymarkets(d.polymarket?.markets || []);
        }
      } catch {}
    })();
  }, [selectedCoin]);

  function handleCsvFile(file: File) {
    setAccountError("");
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const summary = parsePerpCsvToSummary(String(reader.result || ""), file.name);
        setAccountSummary(summary);
        setAccountMode("csv");
        showToast(`Parsed ${summary.fillCount} fills from ${file.name}`);
      } catch (e: any) {
        setAccountError(e?.message || "CSV parse error");
      }
    };
    reader.readAsText(file);
  }

  async function handleRunReview(resume = false) {
    setRunningReview(true);
    setReviewError("");
    try {
      const payload: any = {
        coin: selectedCoin,
        question: question.trim() || "Review exposure against trader rules",
        userRule: userRule.trim() || undefined,
        previousTraceHash: activeTrace?.traceArtifactHash,
      };
      if (accountMode === "csv" && accountSummary) {
        payload.csvSummary = accountSummary;
      } else if (addressInput.trim()) {
        payload.accountAddress = addressInput.trim();
      }
      if (!resume && simulateInterrupt) {
        payload.simulateFailureBefore = "coach";
      }
      if (resume && activeTrace) {
        payload.resumeFrom = {
          runId: activeTrace.runId,
          sessionId: activeTrace.sessionId,
          completedSteps: activeTrace.steps,
          retrievedContext: activeTrace.retrievedContext,
          marketSnapshot: activeTrace.marketSnapshot,
          accountSummary: activeTrace.accountSummary,
        };
      }

      const res = await fetch("/api/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d: any = await res.json();
      if (!d.ok) throw new Error(d.error || "Review failed");

      setActiveTrace(d.trace);
      setIsInterrupted(d.status === "interrupted");
      if (d.status === "completed") {
        setUserRule("");
        showToast("Review completed & persisted to Meko");
        loadMemories();
        loadTraces();
      } else {
        showToast("Run paused before Coach — ready to resume from Meko checkpoint");
      }
    } catch (e: any) {
      setReviewError(e?.message || "Review failed");
    } finally {
      setRunningReview(false);
    }
  }

  async function handleReplayTrace(hash: string) {
    try {
      const res = await fetch(`/api/traces/${encodeURIComponent(hash)}`);
      const d: any = await res.json();
      if (!d.ok || !d.json) throw new Error(d.error || "Could not parse trace");
      setActiveTrace(d.json);
      setIsInterrupted(false);
      setSelectedCoin(d.json.coin || "SOL");
      setTab("desk");
      showToast(`Replayed trace ${d.json.runId?.slice(0, 8)} from Meko`);
    } catch (e: any) {
      showToast(e?.message || "Replay failed");
    }
  }

  async function handleDownloadAudit(hash: string) {
    try {
      const res = await fetch(`/api/traces/${encodeURIComponent(hash)}`);
      const d: any = await res.json();
      if (!d.ok || !d.raw) throw new Error(d.error || "Audit not found");
      downloadTextFile(`perplore-audit-${hash.slice(0, 10)}.md`, d.raw, "text/markdown;charset=utf-8");
      showToast("Downloaded Meko Audit Report (.md)");
    } catch (e: any) {
      showToast(e?.message || "Download failed");
    }
  }

  async function handleRunCompare() {
    const addr = addressInput.trim() || activeAddresses[0]?.address;
    if (!addr) {
      showToast("Load a public Hyperliquid address first");
      return;
    }
    setComparing(true);
    try {
      const res = await fetch("/api/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ coin: selectedCoin, accountAddress: addr, question }),
      });
      const d: any = await res.json();
      if (!d.ok) throw new Error(d.error || "Comparison failed");
      setComparison(d.comparison);
      showToast("Completed live Meko vs Stateless A/B comparison");
    } catch (e: any) {
      showToast(e?.message || "Comparison failed");
    } finally {
      setComparing(false);
    }
  }

  const selectedRow = marketRows.find((r) => r.coin === selectedCoin) || marketRows[0] || null;

  return (
    <div className="min-h-screen bg-[#08090B] bg-grid-obsidian text-zinc-100">
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#08090B]/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#C8FF00]/40 bg-[#C8FF00]/10 shadow-[0_0_24px_rgba(200,255,0,0.16)]">
              <Brain className="h-5 w-5 text-[#C8FF00]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-base font-bold tracking-tight text-white">PerpLore</h1>
                <span className="rounded-full border border-amber-400/35 bg-amber-500/10 px-2 py-0.5 font-mono-num text-[10px] font-medium text-amber-300">
                  MEKO SHARED MEMORY
                </span>
              </div>
              <p className="hidden text-[11px] text-zinc-400 sm:block">
                Read-only perp journal & research desk · Scout, Journal & Coach show their work
              </p>
            </div>
          </div>

          {/* View Switcher */}
          <nav className="flex items-center gap-1 rounded-xl border border-white/[0.08] bg-white/[0.02] p-1">
            {(
              [
                { id: "desk", label: "Review Desk", Icon: Layers },
                { id: "memory", label: `Memory (${datapack?.memory_count ?? memories.length})`, Icon: Brain },
                { id: "traces", label: `Traces (${traces.length})`, Icon: GitBranch },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  tab === id
                    ? "bg-[#C8FF00] text-black shadow-sm"
                    : "text-zinc-400 hover:bg-white/[0.05] hover:text-white"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </nav>

          {/* Status Pill */}
          <div className="hidden items-center gap-2 text-[11px] md:flex">
            <span className="flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              Read-Only
            </span>
            {health?.mekoConnected && (
              <span className="font-mono-num rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-zinc-300">
                {health.llmModel}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Live Hyperliquid Market Strip */}
      <MarketStrip
        rows={marketRows}
        selectedCoin={selectedCoin}
        onSelectCoin={setSelectedCoin}
        fetchedAt={marketFetchedAt}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-4 right-4 z-50 rounded-xl border border-[#C8FF00]/40 bg-[#10131A]/95 px-4 py-2.5 text-xs font-medium text-[#C8FF00] shadow-2xl backdrop-blur">
          {toast}
        </div>
      )}

      {/* MAIN CONTENT */}
      {tab === "desk" && (
        <main className="mx-auto max-w-[1600px] p-4">
          {/* Mobile Pane Switcher (<1024px) */}
          <div className="mb-3 grid grid-cols-3 gap-1 rounded-xl border border-white/10 bg-white/[0.02] p-1 lg:hidden">
            {(
              [
                { id: "account", label: "Account & Data" },
                { id: "graph", label: "Memory Graph" },
                { id: "coach", label: "Agent Review" },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                onClick={() => setMobilePane(p.id)}
                className={`rounded-lg py-1.5 text-xs font-medium ${
                  mobilePane === p.id ? "bg-white/10 text-white" : "text-zinc-400"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-12">
            {/* LEFT COLUMN: Account, Live Positions, Accounting & Cross-Venue */}
            <section className={`space-y-4 lg:col-span-3 ${mobilePane === "account" ? "block" : "hidden lg:block"}`}>
              <div className="panel-card rounded-2xl p-4">
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Wallet className="h-4 w-4 text-violet-400" />
                    <h2 className="font-display text-sm font-semibold text-white">Public Account / CSV</h2>
                  </div>
                  <label className="flex cursor-pointer items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-[11px] text-zinc-300 hover:bg-white/[0.08]">
                    <Upload className="h-3 w-3" />
                    CSV
                    <input
                      type="file"
                      accept=".csv,text/csv"
                      className="hidden"
                      onChange={(e) => e.target.files?.[0] && handleCsvFile(e.target.files[0])}
                    />
                  </label>
                </div>

                {/* Public Address Input */}
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={addressInput}
                    onChange={(e) => setAddressInput(e.target.value)}
                    placeholder="0x… public Hyperliquid address"
                    className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#08090B] px-3 py-2 font-mono-num text-[11px] text-white placeholder-zinc-500 focus:border-violet-400/60 focus:outline-none"
                  />
                  <button
                    onClick={() => loadAccount(addressInput)}
                    disabled={loadingAccount}
                    className="rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2 text-xs font-medium text-white hover:bg-white/[0.12] disabled:opacity-50"
                  >
                    {loadingAccount ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : "Load"}
                  </button>
                </div>

                {accountError && <p className="mt-2 text-[11px] text-rose-400">{accountError}</p>}

                {/* Live Active Whale Quick-Picks */}
                {activeAddresses.length > 0 && (
                  <div className="mt-3">
                    <div className="mb-1.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                      Live Hyperliquid Active Traders
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {activeAddresses.slice(0, 4).map((a) => (
                        <button
                          key={a.address}
                          onClick={() => loadAccount(a.address)}
                          className={`rounded-lg border px-2 py-1 font-mono-num text-[10px] transition ${
                            addressInput === a.address && accountMode === "hyperliquid"
                              ? "border-violet-400/60 bg-violet-500/15 text-violet-200"
                              : "border-white/[0.07] bg-white/[0.02] text-zinc-400 hover:text-white"
                          }`}
                        >
                          {shortAddr(a.address)} · {a.coin}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Deterministic Accounting Card */}
                {accountSummary && (
                  <div className="mt-4 space-y-3 border-t border-white/[0.08] pt-3.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="flex items-center gap-1.5 text-zinc-400">
                        <FileSpreadsheet className="h-3.5 w-3.5 text-violet-400" />
                        {accountMode === "csv" ? accountSummary.source : "30d Hyperliquid Ledger"}
                      </span>
                      <span className="font-mono-num text-zinc-500">{accountSummary.fillCount} fills</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-xl bg-[#08090B] p-2.5">
                        <div className="text-[10px] text-zinc-500">Net PnL (After Costs)</div>
                        <div
                          className={`mt-0.5 font-mono-num text-sm font-bold ${
                            accountSummary.netPnlAfterCostsUsd >= 0 ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {fmtUsd(accountSummary.netPnlAfterCostsUsd)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#08090B] p-2.5">
                        <div className="text-[10px] text-zinc-500">Account Equity</div>
                        <div className="mt-0.5 font-mono-num text-sm font-bold text-white">
                          {fmtUsd(accountSummary.accountValueUsd, true)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#08090B] p-2.5">
                        <div className="text-[10px] text-zinc-500">Fees Paid</div>
                        <div className="mt-0.5 font-mono-num text-xs font-semibold text-amber-300">
                          {fmtUsd(-Math.abs(accountSummary.totalFeesUsd))}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#08090B] p-2.5">
                        <div className="text-[10px] text-zinc-500">Net Funding</div>
                        <div
                          className={`mt-0.5 font-mono-num text-xs font-semibold ${
                            accountSummary.netFundingUsd >= 0 ? "text-emerald-400" : "text-rose-400"
                          }`}
                        >
                          {fmtUsd(accountSummary.netFundingUsd)}
                        </div>
                      </div>
                    </div>

                    {/* Open Positions */}
                    {accountSummary.openPositions.length > 0 && (
                      <div>
                        <div className="mb-1.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                          Live Open Positions ({accountSummary.openPositions.length})
                        </div>
                        <div className="space-y-1.5">
                          {accountSummary.openPositions.slice(0, 4).map((p) => (
                            <div
                              key={p.coin + p.side}
                              className="flex items-center justify-between rounded-lg border border-white/[0.06] bg-[#08090B] px-2.5 py-1.5 text-[11px]"
                            >
                              <div className="flex items-center gap-1.5">
                                <span className="font-display font-semibold text-white">{p.coin}</span>
                                <span
                                  className={`rounded px-1 py-0.5 font-mono-num text-[9px] font-semibold ${
                                    p.side === "LONG" ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"
                                  }`}
                                >
                                  {p.side} {p.leverage}x
                                </span>
                              </div>
                              <div className="text-right font-mono-num">
                                <div className="text-zinc-200">{fmtUsd(p.notionalUsd, true)}</div>
                                <div className={p.unrealizedPnlUsd >= 0 ? "text-[10px] text-emerald-400" : "text-[10px] text-rose-400"}>
                                  {fmtUsd(p.unrealizedPnlUsd)}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Behavioral Flags */}
                    {accountSummary.behavioralFlags.length > 0 && (
                      <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-2.5 text-[11px] text-amber-200">
                        <div className="mb-1 font-semibold text-amber-300">Deterministic Flags</div>
                        <ul className="list-disc space-y-0.5 pl-4">
                          {accountSummary.behavioralFlags.map((fl, i) => (
                            <li key={i}>{fl}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Cross-Venue Funding & Polymarket Card */}
              <div className="panel-card rounded-2xl p-4">
                <div className="mb-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Activity className="h-4 w-4 text-sky-400" />
                    <h2 className="font-display text-sm font-semibold text-white">{selectedCoin} Cross-Venue Funding</h2>
                  </div>
                  {selectedRow && <span className="font-mono-num text-xs text-zinc-300">{fmtPrice(selectedRow.markPx)}</span>}
                </div>
                <div className="space-y-1.5">
                  {crossVenue.map((v) => (
                    <div
                      key={v.venue}
                      className="flex items-center justify-between rounded-lg bg-[#08090B] px-2.5 py-1.5 text-xs"
                    >
                      <span className="text-zinc-300">{v.venue}</span>
                      {v.available && v.fundingAprPct !== null ? (
                        <span
                          className={`font-mono-num font-medium ${
                            v.fundingAprPct > 25 ? "text-amber-300" : v.fundingAprPct < 0 ? "text-sky-300" : "text-zinc-200"
                          }`}
                        >
                          {v.fundingAprPct >= 0 ? "+" : ""}
                          {v.fundingAprPct.toFixed(1)}% APR
                        </span>
                      ) : (
                        <span className="text-[10px] text-zinc-500">{v.note || "Unavailable"}</span>
                      )}
                    </div>
                  ))}
                </div>

                {polymarkets.length > 0 && (
                  <div className="mt-3 border-t border-white/[0.08] pt-3">
                    <div className="mb-1.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                      Polymarket Live Context
                    </div>
                    <div className="space-y-1.5">
                      {polymarkets.slice(0, 2).map((pm, i) => (
                        <div key={i} className="rounded-lg bg-[#08090B] p-2 text-[11px]">
                          <div className="line-clamp-2 text-zinc-300">{pm.question}</div>
                          <div className="mt-1 flex justify-between font-mono-num text-[10px] text-zinc-500">
                            <span className="text-[#C8FF00]">YES {pm.yesPct !== null ? `${pm.yesPct}%` : "—"}</span>
                            <span>Vol {fmtUsd(pm.volumeUsd, true)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* CENTER COLUMN: Shared Memory Graph & Evidence Chain */}
            <section className={`space-y-4 lg:col-span-5 ${mobilePane === "graph" ? "block" : "hidden lg:block"}`}>
              <MemoryGraph trace={activeTrace} liveMemories={memories} running={runningReview} />

              {/* Recent Saved Traces Quick Strip */}
              {traces.length > 0 && (
                <div className="panel-card rounded-2xl p-4">
                  <div className="mb-2.5 flex items-center justify-between">
                    <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-zinc-300">
                      Recent Meko Decision Traces ({traces.length})
                    </h3>
                    <button onClick={() => setTab("traces")} className="text-[11px] text-[#C8FF00] hover:underline">
                      View All →
                    </button>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {traces.slice(0, 4).map((t: any) => {
                      const hash = t.content_hash || t.hash;
                      return (
                        <button
                          key={hash}
                          onClick={() => handleReplayTrace(hash)}
                          className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-[#08090B] px-3 py-2 text-left text-[11px] hover:border-[#C8FF00]/40"
                        >
                          <span className="truncate font-mono-num text-zinc-200">{t.filename}</span>
                          <span className="ml-2 shrink-0 text-[10px] text-[#C8FF00]">Replay</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* RIGHT COLUMN: Review Controls & Agent Stream */}
            <section className={`space-y-4 lg:col-span-4 ${mobilePane === "coach" ? "block" : "hidden lg:block"}`}>
              <div className="panel-card rounded-2xl p-4">
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-[#C8FF00]" />
                    <h2 className="font-display text-sm font-semibold text-white">Run Scout → Journal → Coach</h2>
                  </div>
                  <select
                    value={selectedCoin}
                    onChange={(e) => setSelectedCoin(e.target.value)}
                    className="rounded-lg border border-white/15 bg-[#08090B] px-2.5 py-1 font-mono-num text-xs font-semibold text-white focus:border-[#C8FF00]/60 focus:outline-none"
                  >
                    {(marketRows.length ? marketRows.slice(0, 20).map((r) => r.coin) : ["BTC", "ETH", "SOL", "HYPE"]).map(
                      (c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div className="space-y-2.5">
                  <div>
                    <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                      Review Question
                    </label>
                    <textarea
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      rows={2}
                      className="w-full rounded-xl border border-white/10 bg-[#08090B] px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-[#C8FF00]/60 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                      Optional: Teach Journal a New Rule (Persists in Meko Across Sessions)
                    </label>
                    <input
                      type="text"
                      value={userRule}
                      onChange={(e) => setUserRule(e.target.value)}
                      placeholder='e.g. "I avoid holding longs when annualized funding is above 30%"'
                      className="w-full rounded-xl border border-white/10 bg-[#08090B] px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-violet-400/60 focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-400">
                      <input
                        type="checkbox"
                        checked={simulateInterrupt}
                        onChange={(e) => setSimulateInterrupt(e.target.checked)}
                        className="rounded border-white/20 bg-black accent-[#C8FF00]"
                      />
                      Test Checkpoint Resume (pause before Coach)
                    </label>
                  </div>

                  {reviewError && <p className="text-xs text-rose-400">{reviewError}</p>}

                  <button
                    onClick={() => handleRunReview(false)}
                    disabled={runningReview}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#C8FF00] px-4 py-2.5 text-xs font-bold text-black shadow-[0_0_24px_rgba(200,255,0,0.2)] transition hover:bg-[#d8ff4d] disabled:opacity-50"
                  >
                    {runningReview ? (
                      <>
                        <RefreshCw className="h-4 w-4 animate-spin" />
                        Agents Running & Syncing Meko…
                      </>
                    ) : (
                      <>
                        <Play className="h-4 w-4 fill-current" />
                        Run Multi-Agent Review
                      </>
                    )}
                  </button>
                </div>
              </div>

              <AgentStream
                trace={activeTrace}
                interrupted={isInterrupted}
                onResume={() => handleRunReview(true)}
                resuming={runningReview}
                onDownloadAudit={handleDownloadAudit}
              />
            </section>
          </div>
        </main>
      )}

      {tab === "memory" && (
        <MemoryView
          memories={memories}
          datapack={datapack}
          loading={loadingMemories}
          onRefresh={loadMemories}
          defaultAccount={addressInput || accountSummary?.accountLabel || "owner"}
          defaultCoin={selectedCoin}
          onAddRule={async (account, coin, ruleText) => {
            const res = await adminFetch("/api/memories/rule", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ account, coin, ruleText }),
            });
            const d: any = await res.json();
            if (!d.ok) throw new Error(d.error);
            showToast("Rule saved to Meko shared memory");
            await loadMemories();
          }}
          onUpdateMemory={async (id, text) => {
            const res = await adminFetch(`/api/memories/${encodeURIComponent(id)}`, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ text }),
            });
            const d: any = await res.json();
            if (!d.ok) throw new Error(d.error);
            showToast("Memory updated in Meko");
            await loadMemories();
          }}
          onPromoteMemory={async (id) => {
            const res = await adminFetch(`/api/memories/${encodeURIComponent(id)}/promote`, { method: "POST" });
            const d: any = await res.json();
            if (!d.ok) throw new Error(d.error);
            showToast("Memory promoted to collective memory");
            await loadMemories();
          }}
          onDeleteMemory={async (id) => {
            const res = await adminFetch(`/api/memories/${encodeURIComponent(id)}`, { method: "DELETE" });
            const d: any = await res.json();
            if (!d.ok) throw new Error(d.error);
            showToast("Memory removed from Meko");
            await loadMemories();
          }}
        />
      )}

      {tab === "traces" && (
        <TracesView
          traces={traces}
          audits={audits}
          loading={loadingTraces}
          onRefresh={loadTraces}
          onReplayTrace={handleReplayTrace}
          onDownloadAudit={handleDownloadAudit}
          comparison={comparison}
          comparing={comparing}
          onRunCompare={handleRunCompare}
        />
      )}

      {/* Footer */}
      <footer className="mt-8 border-t border-white/[0.06] py-5 text-center text-[11px] text-zinc-500">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2 px-4">
          <span>
            PerpLore · Built by StaRK Systems for ContextCon (Challenge 07: Show Your Work) · Powered by Meko
          </span>
          <span>
            Read-only educational research · Zero wallets, signing, or trading execution ·{" "}
            <a
              href="https://github.com/StaRKCrypto/perplore"
              target="_blank"
              rel="noreferrer"
              className="text-zinc-300 underline hover:text-[#C8FF00]"
            >
              GitHub (MIT)
            </a>
          </span>
        </div>
      </footer>
    </div>
  );
}
