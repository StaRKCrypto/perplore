import React, { useState } from "react";
import type { ReviewTraceArtifact } from "../types";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  Play,
  ShieldAlert,
  HelpCircle,
} from "lucide-react";
import { downloadTextFile } from "../lib/format";

interface Props {
  trace: ReviewTraceArtifact | null;
  interrupted: boolean;
  onResume: () => void;
  resuming: boolean;
  onDownloadAudit: (hash: string) => void;
}

const VERDICT_META = {
  WITHIN_RULES: {
    label: "WITHIN RULES",
    color: "text-emerald-300 border-emerald-400/40 bg-emerald-500/10",
    Icon: CheckCircle2,
  },
  WATCH: {
    label: "WATCH",
    color: "text-amber-300 border-amber-400/40 bg-amber-500/10",
    Icon: Eye,
  },
  CONFLICTS_WITH_RULES: {
    label: "CONFLICTS WITH RULES",
    color: "text-rose-300 border-rose-400/40 bg-rose-500/10",
    Icon: ShieldAlert,
  },
  INSUFFICIENT_DATA: {
    label: "INSUFFICIENT DATA",
    color: "text-zinc-300 border-zinc-500/40 bg-zinc-500/10",
    Icon: HelpCircle,
  },
} as const;

const AGENT_COLORS: Record<string, string> = {
  "perplore-scout": "border-sky-400/35 bg-sky-500/[0.05] text-sky-300",
  "perplore-journal": "border-violet-400/35 bg-violet-500/[0.05] text-violet-300",
  "perplore-coach": "border-[#C8FF00]/35 bg-[#C8FF00]/[0.05] text-[#C8FF00]",
};

export const AgentStream: React.FC<Props> = ({ trace, interrupted, onResume, resuming, onDownloadAudit }) => {
  const [openStep, setOpenStep] = useState<string | null>(null);

  if (!trace) {
    return (
      <div className="panel-card rounded-2xl p-6 text-center">
        <p className="font-display text-sm font-semibold text-white">Check a position against your rules</p>
        <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
          Pick any live Hyperliquid trader or import your CSV ledger, enter a question or trading rule, and run{" "}
          <span className="text-sky-300">Scout</span> → <span className="text-violet-300">Journal</span> →{" "}
          <span className="text-[#C8FF00]">Coach</span> with shared Meko memory.
        </p>
      </div>
    );
  }

  const vm = VERDICT_META[trace.verdict] || VERDICT_META.WATCH;
  const VerdictIcon = vm.Icon;

  return (
    <div className="space-y-3">
      {/* Verdict Card */}
      <div className={`rounded-2xl border p-4 ${vm.color}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2">
            <VerdictIcon className="h-5 w-5 shrink-0" />
            <div>
              <div className="font-mono-num text-[10px] font-semibold uppercase tracking-widest opacity-85">
                Coach Verdict · {trace.coin}
              </div>
              <h3 className="font-display text-base font-bold text-white">{trace.verdictHeadline}</h3>
            </div>
          </div>
          <span className="font-mono-num rounded-full border border-current/30 px-2.5 py-0.5 text-[11px] font-semibold">
            {vm.label}
          </span>
        </div>

        {/* Interruption Resume Banner */}
        {interrupted && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/40 bg-black/40 p-3 text-xs text-amber-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <span>Paused before Coach. Scout and Journal have saved their work, and resuming will continue from there.</span>
            </div>
            <button
              onClick={onResume}
              disabled={resuming}
              className="flex items-center gap-1.5 rounded-lg bg-[#C8FF00] px-3 py-1.5 text-xs font-semibold text-black hover:bg-[#d8ff4d] disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {resuming ? "Resuming…" : "Resume from Checkpoint"}
            </button>
          </div>
        )}

        {/* Findings */}
        {trace.findings.length > 0 && (
          <div className="mt-3 space-y-2">
            {trace.findings.map((f, i) => (
              <div key={i} className="rounded-xl border border-white/[0.08] bg-[#090B0E]/85 p-3 text-xs text-zinc-200">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display font-semibold text-white">{f.title}</span>
                  <span
                    className={`font-mono-num rounded px-1.5 py-0.5 text-[10px] uppercase ${
                      f.severity === "conflict"
                        ? "bg-rose-500/20 text-rose-300"
                        : f.severity === "warn"
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-sky-500/20 text-sky-300"
                    }`}
                  >
                    {f.severity}
                  </span>
                </div>
                <p className="mt-1 leading-relaxed text-zinc-300">{f.detail}</p>
                <div className="mt-2 flex flex-wrap gap-1.5 font-mono-num text-[10px]">
                  {f.citedMemoryIds.map((id) => (
                    <span key={id} title={id} className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                      memory {id.length > 16 ? id.slice(0, 8) + "…" + id.slice(-4) : id}
                    </span>
                  ))}
                  {f.citedMetrics.map((m, mi) => (
                    <span key={mi} className="rounded bg-white/[0.06] px-1.5 py-0.5 text-zinc-300">
                      {m}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Artifact Export Actions */}
        {!interrupted && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
            {trace.auditReportHash && (
              <button
                onClick={() => onDownloadAudit(trace.auditReportHash!)}
                className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-black/70"
              >
                <Download className="h-3.5 w-3.5 text-[#C8FF00]" />
                Download audit report
              </button>
            )}
            <button
              onClick={() =>
                downloadTextFile(
                  `perplore-trace-${trace.coin.toLowerCase()}-${trace.runId.slice(0, 8)}.json`,
                  JSON.stringify(trace, null, 2),
                  "application/json"
                )
              }
              className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/40 px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-black/70"
            >
              <Download className="h-3.5 w-3.5" />
              Trace JSON
            </button>
            {trace.traceArtifactHash && (
              <span className="ml-auto font-mono-num text-[10px] opacity-75">
                Meko hash: {trace.traceArtifactHash.slice(0, 12)}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Step-by-Step Agent Trace Accordion */}
      <div className="space-y-2">
        {trace.steps.map((s) => {
          const isOpen = openStep === s.seed;
          return (
            <div key={s.seed} className={`rounded-xl border p-3 transition ${AGENT_COLORS[s.agent] || "border-white/10"}`}>
              <button
                aria-expanded={isOpen}
              onClick={() => setOpenStep(isOpen ? null : s.seed)}
                className="flex w-full items-center justify-between gap-2 text-left"
              >
                <div className="flex items-center gap-2">
                  <span className="font-display text-xs font-bold uppercase tracking-wider">{s.label}</span>
                  <span className="font-mono-num text-[10px] text-zinc-400">
                    {s.durationMs}ms · {s.tokens.total} tok
                  </span>
                  {s.memoriesWritten.length > 0 && (
                    <span className="rounded bg-[#C8FF00]/15 px-1.5 py-0.5 font-mono-num text-[10px] text-[#C8FF00]">
                      +{s.memoriesWritten.length} mem
                    </span>
                  )}
                </div>
                {isOpen ? <ChevronUp className="h-4 w-4 text-zinc-400" /> : <ChevronDown className="h-4 w-4 text-zinc-400" />}
              </button>
              <p className="mt-1.5 text-xs leading-relaxed text-zinc-200">{s.summary}</p>
              {isOpen && (
                <div className="mt-2.5 space-y-2 border-t border-white/10 pt-2.5 text-[11px] text-zinc-300">
                  <div>
                    <span className="font-semibold text-zinc-400">Reasoning: </span>
                    {s.reasoning}
                  </div>
                  <div>
                    <span className="font-semibold text-zinc-400">Plan: </span>
                    {s.plan}
                  </div>
                  <div className="break-all font-mono-num text-[10px] text-zinc-400">
                    Conv: {s.conversationId} · Seed: {s.seed} · Model: {s.model}
                  </div>
                  {s.memoriesWritten.length > 0 && (
                    <div className="rounded-lg bg-black/40 p-2">
                      <div className="mb-1 text-[10px] font-semibold uppercase text-amber-300">Saved to Meko</div>
                      {s.memoriesWritten.map((m) => (
                        <div key={m.id} className="text-[11px] text-zinc-200">
                          <span className="font-mono-num text-[#C8FF00]">[{m.action.toUpperCase()}]</span> {m.text}
                          {m.previousText && (
                            <div className="mt-0.5 text-[10px] text-zinc-500 line-through">Prev: {m.previousText}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
