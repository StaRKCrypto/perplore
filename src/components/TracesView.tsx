import React from "react";
import type { ComparisonResult } from "../types";
import { Download, PlayCircle, Scale, FileText, RefreshCw } from "lucide-react";
import { fmtTimeLocal } from "../lib/format";

interface Props {
  traces: any[];
  audits: any[];
  loading: boolean;
  onRefresh: () => void;
  onReplayTrace: (hash: string) => void;
  onDownloadAudit: (hash: string) => void;
  comparison: ComparisonResult | null;
  comparing: boolean;
  onRunCompare: () => void;
}

export const TracesView: React.FC<Props> = ({
  traces,
  audits,
  loading,
  onRefresh,
  onReplayTrace,
  onDownloadAudit,
  comparison,
  comparing,
  onRunCompare,
}) => {
  return (
    <div className="mx-auto max-w-[1360px] space-y-5 p-4">
      {/* With-Meko vs Stateless Comparison Benchmark Card */}
      <div className="panel-card rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#C8FF00]/15 text-[#C8FF00]">
              <Scale className="h-4 w-4" />
            </div>
            <div>
              <h2 className="font-display text-sm font-semibold text-white">
                On-Demand Benchmark: With Meko Shared Memory vs Stateless Baseline
              </h2>
              <p className="text-xs text-zinc-400">
                Runs the exact same live market & account inputs with Meko retrieval vs stateless prompt
              </p>
            </div>
          </div>
          <button
            onClick={onRunCompare}
            disabled={comparing}
            className="rounded-xl bg-[#C8FF00] px-4 py-2 text-xs font-semibold text-black hover:bg-[#d8ff4d] disabled:opacity-50"
          >
            {comparing ? "Running Side-by-Side…" : "Run Live A/B Comparison"}
          </button>
        </div>

        {comparison && (
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-[#C8FF00]/35 bg-[#C8FF00]/[0.04] p-4">
              <div className="flex items-center justify-between">
                <span className="font-display text-xs font-bold uppercase tracking-wider text-[#C8FF00]">
                  With Meko Memory ({comparison.withMeko.memoriesRetrieved} retrieved)
                </span>
                <span className="font-mono-num text-[11px] text-zinc-300">
                  {comparison.withMeko.totalTokens} tok · {comparison.withMeko.latencyMs}ms
                </span>
              </div>
              <div className="mt-1.5 font-display text-sm font-semibold text-white">{comparison.withMeko.headline}</div>
              <p className="mt-1 text-xs leading-relaxed text-zinc-300">{comparison.withMeko.summary}</p>
              {comparison.withMeko.rulesApplied.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {comparison.withMeko.rulesApplied.map((r, i) => (
                    <span key={i} className="rounded bg-[#C8FF00]/15 px-2 py-0.5 text-[10px] text-[#C8FF00]">
                      ✓ {r}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
              <div className="flex items-center justify-between">
                <span className="font-display text-xs font-bold uppercase tracking-wider text-zinc-400">
                  Stateless Baseline (0 memory)
                </span>
                <span className="font-mono-num text-[11px] text-zinc-400">
                  {comparison.withoutMeko.totalTokens} tok · {comparison.withoutMeko.latencyMs}ms
                </span>
              </div>
              <div className="mt-1.5 font-display text-sm font-semibold text-zinc-200">{comparison.withoutMeko.headline}</div>
              <p className="mt-1 text-xs leading-relaxed text-zinc-400">{comparison.withoutMeko.summary}</p>
              <div className="mt-2 text-[10px] text-zinc-500">
                Context compression vs full-history dump:{" "}
                <span className="font-mono-num text-amber-300">
                  {comparison.contextEfficiency.contextCompressionPct}% smaller
                </span>{" "}
                ({comparison.contextEfficiency.retrievedMemoriesCount}/{comparison.contextEfficiency.totalMemoriesInDatapack} memories)
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Saved Meko Decision Traces Archive */}
      <div className="panel-card rounded-2xl p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="font-display text-sm font-semibold text-white">
              Meko Decision Trace Artifacts ({traces.length})
            </h2>
            <p className="text-xs text-zinc-400">
              Immutable decision traces & downloadable audit reports persisted in Meko via artifact_put
            </p>
          </div>
          <button
            onClick={onRefresh}
            className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/[0.08]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </button>
        </div>

        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {traces.length === 0 ? (
            <div className="col-span-full py-8 text-center text-xs text-zinc-500">
              No saved trace artifacts yet. Run a review in the Review Desk to create your first Meko trace.
            </div>
          ) : (
            traces.map((t: any) => {
              const hash = t.content_hash || t.hash || "";
              const fn = String(t.filename || "");
              const matchingAudit = audits.find(
                (a: any) => String(a.filename || "") === fn.replace("perplore-trace-", "perplore-audit-").replace(".json", ".md")
              );
              return (
                <div key={hash} className="rounded-xl border border-white/[0.08] bg-[#08090B] p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="h-4 w-4 shrink-0 text-amber-400" />
                      <span className="truncate font-mono-num text-xs font-medium text-zinc-100">{fn}</span>
                    </div>
                  </div>
                  <div className="mt-1.5 font-mono-num text-[10px] text-zinc-500">
                    Hash: {hash.slice(0, 16)}… · {fmtTimeLocal(t.created_at)}
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      onClick={() => onReplayTrace(hash)}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-white/[0.07] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-white/[0.14]"
                    >
                      <PlayCircle className="h-3.5 w-3.5 text-[#C8FF00]" />
                      Replay in Desk
                    </button>
                    {matchingAudit && (
                      <button
                        onClick={() => onDownloadAudit(matchingAudit.content_hash || matchingAudit.hash)}
                        className="flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1.5 text-[11px] text-zinc-300 hover:bg-white/[0.06]"
                        title="Download Audit Report (.md)"
                      >
                        <Download className="h-3.5 w-3.5" /> .md
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
