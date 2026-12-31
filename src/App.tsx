import { adminFetch } from "./lib/admin";
import React, { useEffect, useState, useCallback, useRef } from "react";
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
import { downloadTextFile, fmtPrice, fmtUsd, shortAddr, fmtTimeLocal, reviewLabel } from "./lib/format";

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

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const accountRequest = useRef(0);
  const [replayedAt, setReplayedAt] = useState<string | null>(null);
  const [marketError, setMarketError] = useState(false);
  const showToast = (msg: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(msg);
    toastTimer.current = setTimeout(() => setToast(""), 3500);
  };

  const loadAccount = useCallback(async (addr: string) => {
    if (!/^0x[a-fA-F0-9]{40}$/.test(addr.trim())) {
      setAccountError("Enter a valid public 0x address (42 characters).");
      return;
    }
    const request = ++accountRequest.current;
    setLoadingAccount(true);
    setAccountError("");
    try {
      const res = await fetch("/api/account/" + addr.trim());
      const d: any = await res.json();
      if (!d.ok) throw new Error(d.error || "Failed to load account");
      if (request !== accountRequest.current) return;
      setAccountMode("hyperliquid");
      setReplayedAt(null);
      setAccountSummary(d.summary);
      setAddressInput(addr.trim());
      setActiveTrace(null);
      setIsInterrupted(false);
    } catch (e: any) {
      if (request === accountRequest.current) setAccountError(e?.message || "Could not load account");
    } finally {
      if (request === accountRequest.current) setLoadingAccount(false);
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

  // Load live markets independently so a slow memory-service response doesn't hold up prices.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const h: any = await (await fetch("/api/health")).json();
        if (!cancelled && h.ok) setHealth(h);
      } catch {}
    })();
    (async () => {
      try {
        const m: any = await (await fetch("/api/market")).json();
        if (!m.ok) throw new Error("Market data unavailable");
        if (cancelled) return;
        setMarketRows(m.rows || []);
        setMarketFetchedAt(m.fetchedAt || "");
        setActiveAddresses(m.activeAddresses || []);
        if (accountRequest.current === 0 && m.activeAddresses?.[0]?.address) {
          loadAccount(m.activeAddresses[0].address);
        }
      } catch {
        if (!cancelled) setMarketError(true);
      }
    })();
    loadMemories();
    loadTraces();
    return () => { cancelled = true; };
  }, [loadAccount, loadMemories, loadTraces]);

  // Fetch cross-venue funding & Polymarket context whenever selectedCoin changes
  useEffect(() => {
    let cancelled = false;
    setCrossVenue([]);
    setPolymarkets([]);
    (async () => {
      try {
        const res = await fetch("/api/market/" + selectedCoin);
        const d: any = await res.json();
        if (d.ok && !cancelled) {
          setCrossVenue(d.crossVenue || []);
          setPolymarkets(d.polymarket?.markets || []);
        }
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [selectedCoin]);

  function handleCsvFile(file: File) {
    setAccountError("");
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const summary = parsePerpCsvToSummary(String(reader.result || ""), file.name);
        ++accountRequest.current;
        setLoadingAccount(false);
        setReplayedAt(null);
        setActiveTrace(null);
        setIsInterrupted(false);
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
    if (runningReview || loadingAccount) return;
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
        if (d.trace?.accountSummary) {
          setAccountSummary(d.trace.accountSummary);
          setReplayedAt(null);
        }
        setUserRule("");
        showToast("Review saved");
        loadMemories();
        loadTraces();
      } else {
        showToast("Review paused before Coach. Resume when you're ready.");
      }
    } catch (e: any) {
      setReviewError(e?.message || "Review failed");
    } finally {
      setRunningReview(false);
    }
  }

  async function handleReplayTrace(hash: string) {
    if (runningReview) {
      showToast("Wait for the current review to finish before opening a saved one.");
      return;
    }
    try {
      const res = await fetch("/api/traces/" + encodeURIComponent(hash));
      const d: any = await res.json();
      if (!d.ok || !d.json) throw new Error(d.error || "Could not load review");
      const saved: ReviewTraceArtifact = d.json;
      const auditName = "perplore-audit-" + String(saved.coin || "SOL").toLowerCase() + "-" + saved.runId.slice(0, 8) + ".md";
      const audit = audits.find((a: any) => a.filename === auditName);
      ++accountRequest.current;
      setLoadingAccount(false);
      setAccountError("");
      setReviewError("");
      setActiveTrace({
        ...saved,
        traceArtifactHash: saved.traceArtifactHash || hash,
        auditReportHash: saved.auditReportHash || audit?.content_hash || audit?.hash,
      });
      if (saved.accountSummary) {
        setAccountSummary(saved.accountSummary);
        setReplayedAt(saved.createdAt);
        if (saved.accountType === "csv_import") {
          setAccountMode("csv");
          setAddressInput("");
        } else {
          const addr = saved.accountLabel || saved.accountSummary.accountLabel || "";
          setAccountMode("hyperliquid");
          setAddressInput(/^0x[a-fA-F0-9]{40}$/.test(addr) ? addr : "");
        }
      }
      setQuestion(saved.question || "Review exposure against trader rules");
      setIsInterrupted(false);
      setSelectedCoin(saved.coin || "SOL");
      setMobilePane("coach");
      setTab("desk");
      window.scrollTo({ top: 0, behavior: "auto" });
    } catch {
      showToast("Couldn't open this saved review. The memory service may be busy; try again in a moment.");
    }
  }

  async function handleDownloadAudit(hash: string) {
    try {
      const res = await fetch(`/api/traces/${encodeURIComponent(hash)}`);
      const d: any = await res.json();
      if (!d.ok || !d.raw) throw new Error(d.error || "Audit not found");
      downloadTextFile(`perplore-audit-${hash.slice(0, 10)}.md`, d.raw, "text/markdown;charset=utf-8");
      showToast("Audit report downloaded");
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
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2.5 sm:flex-nowrap md:py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#C8FF00]/40 bg-[#C8FF00]/10 shadow-[0_0_24px_rgba(200,255,0,0.16)]">
              <Brain className="h-5 w-5 text-[#C8FF00]" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-display text-base font-bold tracking-tight text-white">PerpLore</h1>
                <span className="hidden whitespace-nowrap sm:inline-block rounded-full border border-amber-400/35 bg-amber-500/10 px-2 py-0.5 font-mono-num text-[10px] font-medium text-amber-300">
                  MEKO SHARED MEMORY
                </span>
              </div>
              <p className="hidden text-[11px] text-zinc-400 sm:block">
                Read-only perp journal & research desk · Scout, Journal & Coach show their work
              </p>
            </div>
          </div>

          <span className="flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-300 sm:hidden">
            <ShieldCheck className="h-3.5 w-3.5" /> Read-only
          </span>

          {/* View Switcher */}
          <nav aria-label="Main navigation" className="flex w-full items-center gap-1 rounded-xl border border-white/[0.08] bg-white/[0.02] p-1 sm:w-auto">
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
                aria-current={tab === id ? "page" : undefined}
                className={`flex items-center justify-center flex-1 sm:flex-none gap-1.5 rounded-lg px-1.5 sm:px-3 py-1.5 text-xs font-medium transition ${
                  tab === id
                    ? "bg-[#C8FF00] text-black shadow-sm"
                    : "text-zinc-400 hover:bg-white/[0.05] hover:text-white"
                }`}
              >
                <Icon className="hidden h-3.5 w-3.5 sm:block" />
                <span className="whitespace-nowrap">{label}</span>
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
                {health.llmModel === "sarvam-105b-conversations" ? "Sarvam 105B" : health.llmModel}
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
        error={marketError}
      />

      {/* Toast Notification */}
      {toast && (
        <div role="status" className="fixed bottom-4 right-4 left-4 sm:left-auto z-50 rounded-xl border border-[#C8FF00]/40 bg-[#10131A]/95 px-4 py-2.5 text-xs font-medium text-[#C8FF00] shadow-2xl backdrop-blur">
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
                    aria-label="Public Hyperliquid address"
                    value={addressInput}
                    onChange={(e) => setAddressInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !loadingAccount && !runningReview) loadAccount(addressInput); }}
                    placeholder="0x… public Hyperliquid address"
                    className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#08090B] px-3 py-2 font-mono-num text-[11px] text-white placeholder-zinc-500 focus:border-violet-400/60 focus:outline-none"
                  />
                  <button
                    onClick={() => loadAccount(addressInput)}
                    disabled={loadingAccount || runningReview}
                    aria-label="Load account"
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
                        {replayedAt ? "Account at time of review" : accountMode === "csv" ? accountSummary.source : "30d Hyperliquid Ledger"}
                      </span>
                      <span className="font-mono-num text-zinc-500">{accountSummary.fillCount} fills</span>
                    </div>

                    {replayedAt && (
                      <div className="rounded-xl border border-violet-400/25 bg-violet-500/[0.07] p-2.5 text-[11px] leading-relaxed text-violet-100">
                        Saved review from {fmtTimeLocal(replayedAt)}.{" "}
                        {accountMode === "hyperliquid" && addressInput && (
                          <button
                            type="button"
                            disabled={loadingAccount || runningReview}
                            onClick={() => loadAccount(addressInput)}
                            className="underline underline-offset-2 hover:text-white"
                          >
                            Load current account
                          </button>
                        )}
                      </div>
                    )}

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
                          {replayedAt ? "Open Positions at Review" : "Live Open Positions"} ({accountSummary.openPositions.length})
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
                        {accountSummary.openPositions.length > 4 && (
                          <details className="mt-1.5 text-[11px] text-zinc-400">
                            <summary className="cursor-pointer py-1 hover:text-white">
                              Show {accountSummary.openPositions.length - 4} more positions
                            </summary>
                            <div className="mt-1 max-h-64 space-y-1 overflow-y-auto">
                              {accountSummary.openPositions.slice(4).map((p, i) => (
                                <div key={p.coin + p.side + i} className="flex items-center justify-between rounded-lg border border-white/[0.07] px-2.5 py-1.5">
                                  <span>{p.coin} {p.side} {p.leverage}x</span>
                                  <span className="font-mono-num">{fmtUsd(p.notionalUsd, true)}</span>
                                </div>
                              ))}
                            </div>
                          </details>
                        )}
                      </div>
                    )}

                    {/* Behavioral Flags */}
                    {accountSummary.behavioralFlags.length > 0 && (
                      <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.06] p-2.5 text-[11px] text-amber-200">
                        <div className="mb-1 font-semibold text-amber-300">Things to check</div>
                        <ul className="list-disc space-y-0.5 pl-4">
                          {accountSummary.behavioralFlags.map((fl, i) => (
                            <li key={i}>{fl.replace(/[$]([0-9]+(?:[.][0-9]+)?)/g, (_, n) => fmtUsd(Number(n)))}</li>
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
                  {selectedRow && selectedRow.coin === selectedCoin && <span className="font-mono-num text-xs text-zinc-300">{fmtPrice(selectedRow.markPx)}</span>}
                </div>
                <div className="space-y-1.5">
                  {crossVenue.filter((v) => v.available && v.fundingAprPct !== null).map((v) => (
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

                {crossVenue.some((v) => !v.available || v.fundingAprPct === null) && (
                  <p className="mt-2 text-[11px] leading-relaxed text-zinc-400">
                    {crossVenue.filter((v) => !v.available || v.fundingAprPct === null).map((v) => v.venue).join(" and ")} data is currently unavailable here. Reviews use the exchanges listed above.
                  </p>
                )}

                {polymarkets.length > 0 && (
                  <div className="mt-3 border-t border-white/[0.08] pt-3">
                    <div className="mb-1.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                      Polymarket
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
              <MemoryGraph key={activeTrace ? activeTrace.runId + ":" + activeTrace.createdAt : "initial"} trace={activeTrace} liveMemories={memories} running={runningReview} />

              {/* Recent Saved Traces Quick Strip */}
              {traces.length > 0 && (
                <div className="panel-card rounded-2xl p-4">
                  <div className="mb-2.5 flex items-center justify-between">
                    <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-zinc-300">
                      Recent saved reviews ({traces.length})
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
                          <span className="truncate text-zinc-200">{reviewLabel(t.filename)}</span>
                          <span className="ml-2 shrink-0 text-[10px] text-[#C8FF00]">Open</span>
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
                    aria-label="Market to review"
                    value={selectedCoin}
                    onChange={(e) => setSelectedCoin(e.target.value)}
                    className="rounded-lg border border-white/15 bg-[#08090B] px-2.5 py-1 font-mono-num text-xs font-semibold text-white focus:border-[#C8FF00]/60 focus:outline-none"
                  >
                    {Array.from(new Set([...(marketRows.length ? marketRows.slice(0, 20).map((r) => r.coin) : ["BTC", "ETH", "SOL", "HYPE"]), selectedCoin])).map(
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
                    <label htmlFor="review-question" className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                      Review Question
                    </label>
                    <textarea
                      id="review-question"
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      rows={2}
                      className="w-full rounded-xl border border-white/10 bg-[#08090B] px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-[#C8FF00]/60 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="review-rule" className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                      Add a trading rule (optional)
                    </label>
                    <input
                      type="text"
                      id="review-rule"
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

                  {reviewError && <p role="alert" className="text-xs text-rose-400">{reviewError}</p>}

                  <button
                    onClick={() => handleRunReview(false)}
                    disabled={runningReview || loadingAccount}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#C8FF00] px-4 py-2.5 text-xs font-bold text-black shadow-[0_0_24px_rgba(200,255,0,0.2)] transition hover:bg-[#d8ff4d] disabled:opacity-50"
                  >
                    {runningReview ? (
                      <>
                        <RefreshCw className="h-4 w-4 animate-spin" />
                        Reviewing…
                      </>
                    ) : (
                      <>
                        <Play className="h-4 w-4 fill-current" />
                        Run review
                      </>
                    )}
                  </button>
                  <p className="text-[11px] leading-relaxed text-zinc-400">
                    This is a shared public demo. Your review, account details, and any rules you add will be visible to other visitors. To keep a private journal, run your own copy.
                  </p>
                </div>
              </div>

              <AgentStream
                key={activeTrace ? activeTrace.runId : "initial"}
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
            {" · "}
            <a
              href="https://stark-bot.com/blog/perplore-shared-memory-perp-journal.html"
              className="text-zinc-300 underline hover:text-[#C8FF00]"
            >
              How it works
            </a>
          </span>
        </div>
      </footer>
    </div>
  );
}
