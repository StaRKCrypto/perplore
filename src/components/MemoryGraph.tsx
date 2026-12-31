import React, { useState } from "react";
import type { MemoryItem, ReviewTraceArtifact } from "../types";
import { Database, Sparkles, ArrowRightLeft } from "lucide-react";

interface Props {
  trace: ReviewTraceArtifact | null;
  liveMemories: MemoryItem[];
  running: boolean;
}

export const MemoryGraph: React.FC<Props> = ({ trace, liveMemories, running }) => {
  const [selectedMem, setSelectedMem] = useState<{ id: string; text: string; writer?: string; tag: string } | null>(null);

  const written = trace?.steps.flatMap((s) =>
    s.memoriesWritten.map((m) => ({
      id: m.id,
      text: m.text,
      writer: s.label,
      tag: m.action === "update" ? "UPDATED" : "WRITTEN",
    }))
  ) || [];

  const retrieved = (trace?.retrievedContext.memories || liveMemories.slice(0, 6)).slice(0, 6).map((m) => ({
    id: m.id || m.memory_id || "mem",
    text: m.text || m.memory || m.data || "",
    writer: m.agentId || m.agent_id || m.metadata?.writer || "meko",
    tag: m.promoted ? "PROMOTED" : "RETRIEVED",
  }));

  const seen = new Set<string>();
  const cited = new Set(trace?.findings.flatMap((f) => f.citedMemoryIds) || []);
  const nodes = [...written, ...retrieved]
    .filter((n) => {
      if (seen.has(n.id)) return false;
      seen.add(n.id);
      return true;
    })
    .sort((a, b) => Number(cited.has(b.id)) - Number(cited.has(a.id)))
    .slice(0, 6);

  return (
    <div className="panel-card rounded-2xl p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
            <Database className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-display text-sm font-semibold text-white">Shared Meko Memory Graph</h2>
            <p className="text-[11px] text-zinc-400">
              Scout, Journal & Coach read and write the same memory
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-[11px]">
          <span className="rounded-full border border-sky-400/30 bg-sky-400/10 px-2 py-0.5 text-sky-300">Scout</span>
          <span className="rounded-full border border-violet-400/30 bg-violet-400/10 px-2 py-0.5 text-violet-300">Journal</span>
          <span className="rounded-full border border-[#C8FF00]/30 bg-[#C8FF00]/10 px-2 py-0.5 text-[#C8FF00]">Coach</span>
        </div>
      </div>

      {/* Interactive SVG Topology */}
      <div className="relative overflow-hidden rounded-xl border border-white/[0.06] bg-[#07080B] p-2">
        <svg viewBox="0 0 640 270" className="block h-auto w-full" role="group" aria-label="PerpLore shared memory graph">
          <defs>
            <radialGradient id="mekoGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
            </radialGradient>
            <filter id="glowSoft">
              <feGaussianBlur stdDeviation="2.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Subtle ambient glow behind Meko Hub */}
          <circle cx="320" cy="130" r="85" fill="url(#mekoGlow)" />

          {/* Agent-to-Meko edges */}
          <path
            d="M 110 56 Q 210 75 278 118"
            fill="none"
            stroke="#38BDF8"
            strokeWidth={running || trace ? 2 : 1.2}
            strokeOpacity={0.75}
            className={running || trace ? "animate-edge-flow" : ""}
          />
          <path
            d="M 110 206 Q 210 185 278 142"
            fill="none"
            stroke="#A78BFA"
            strokeWidth={running || trace ? 2 : 1.2}
            strokeOpacity={0.75}
            className={running || trace ? "animate-edge-flow" : ""}
          />
          <path
            d="M 362 130 L 520 130"
            fill="none"
            stroke="#C8FF00"
            strokeWidth={running || trace ? 2.4 : 1.4}
            strokeOpacity={0.85}
            className={running || trace ? "animate-edge-flow" : ""}
          />

          {/* Scout -> Journal handoff arc */}
          <path
            d="M 96 82 L 96 178"
            fill="none"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="1.2"
            strokeDasharray="3 3"
          />

          {/* Memory Satellite Nodes around Meko */}
          {nodes.map((n, idx) => {
            const positions = [[218, 38], [320, 28], [422, 38], [218, 232], [320, 242], [422, 232]];
            const [cx, cy] = positions[idx % positions.length];
            const isWritten = n.tag === "WRITTEN" || n.tag === "UPDATED";
            const color = isWritten ? "#C8FF00" : "#F59E0B";
            return (
              <g
                key={n.id + idx}
                className="cursor-pointer outline-none transition-opacity hover:opacity-80 focus:opacity-80"
                role="button"
                tabIndex={0}
                aria-label={"Memory " + (idx + 1) + ": " + String(n.text).slice(0, 120)}
                onClick={() => setSelectedMem(n)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedMem(n);
                  }
                }}
              >
                <title>{String(n.text)}</title>
                <line
                  x1="320"
                  y1="130"
                  x2={cx}
                  y2={cy}
                  stroke={color}
                  strokeOpacity="0.35"
                  strokeWidth="1.2"
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r="15"
                  fill="#0E1015"
                  stroke={color}
                  strokeWidth={selectedMem?.id === n.id ? 3 : 1.8}
                />
                <text
                  x={cx}
                  y={cy + 4}
                  textAnchor="middle"
                  fill={color}
                  fontSize="12"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                >
                  M{idx + 1}
                </text>
              </g>
            );
          })}

          {/* SCOUT NODE */}
          <g transform="translate(36, 30)">
            <rect width="120" height="52" rx="12" fill="#0E131D" stroke="#38BDF8" strokeOpacity="0.55" strokeWidth="1.4" />
            <text x="14" y="23" fill="#38BDF8" fontSize="11" fontWeight="700" fontFamily="Space Grotesk, sans-serif">
              01 · SCOUT
            </text>
            <text x="14" y="39" fill="#9CA3AF" fontSize="9.5" fontFamily="Inter, sans-serif">
              Funding · OI · Whales
            </text>
          </g>

          {/* JOURNAL NODE */}
          <g transform="translate(36, 180)">
            <rect width="120" height="52" rx="12" fill="#13101E" stroke="#A78BFA" strokeOpacity="0.55" strokeWidth="1.4" />
            <text x="14" y="23" fill="#A78BFA" fontSize="11" fontWeight="700" fontFamily="Space Grotesk, sans-serif">
              02 · JOURNAL
            </text>
            <text x="14" y="39" fill="#9CA3AF" fontSize="9.5" fontFamily="Inter, sans-serif">
              PnL · Tilt · Rules
            </text>
          </g>

          {/* MEKO CENTRAL HUB */}
          <g transform="translate(274, 96)">
            <rect width="92" height="68" rx="16" fill="#16130D" stroke="#F59E0B" strokeWidth="1.8" filter="url(#glowSoft)" />
            <text x="46" y="28" textAnchor="middle" fill="#F59E0B" fontSize="12" fontWeight="700" fontFamily="Space Grotesk, sans-serif">
              MEKO
            </text>
            <text x="46" y="43" textAnchor="middle" fill="#E5E7EB" fontSize="9" fontFamily="JetBrains Mono, monospace">
              {nodes.length} shown
            </text>
            <text x="46" y="56" textAnchor="middle" fill="#9CA3AF" fontSize="8" fontFamily="Inter, sans-serif">
              Shared memory
            </text>
          </g>

          {/* COACH NODE */}
          <g transform="translate(504, 102)">
            <rect width="120" height="56" rx="12" fill="#13170D" stroke="#C8FF00" strokeOpacity="0.7" strokeWidth="1.6" />
            <text x="14" y="24" fill="#C8FF00" fontSize="11" fontWeight="700" fontFamily="Space Grotesk, sans-serif">
              03 · COACH
            </text>
            <text x="14" y="40" fill="#D1D5DB" fontSize="9.5" fontFamily="Inter, sans-serif">
              Verdict · Trace · Audit
            </text>
          </g>
        </svg>

        {/* Legend / Click hint */}
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] px-2 pt-2 text-[11px] text-zinc-400">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-amber-400" /> Retrieved Memory
            </span>
            <span className="flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#C8FF00]" /> Newly Written / Updated
            </span>
          </div>
          <span className="text-zinc-500">{nodes.length ? "Select a memory to read it" : "No memories to show"}</span>
        </div>
      </div>

      {/* Selected Memory Node Drawer */}
      {selectedMem && (
        <div className="mt-3 rounded-xl border border-amber-400/30 bg-amber-500/[0.06] p-3 text-xs">
          <div className="mb-1 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
              <span className="font-mono-num text-[11px] font-semibold text-amber-300">{selectedMem.tag}</span>
              <span className="break-all font-mono-num text-[10px] text-zinc-400">ID: {selectedMem.id}</span>
            </div>
            <button onClick={() => setSelectedMem(null)} className="text-[11px] text-zinc-400 hover:text-white">
              Close
            </button>
          </div>
          <p className="leading-relaxed text-zinc-200">{selectedMem.text}</p>
        </div>
      )}

      {/* Plain-Language "Why This Review?" Evidence Chain */}
      {trace && (
        <div className="mt-3 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3.5">
          <div className="mb-1.5 flex items-center gap-2">
            <ArrowRightLeft className="h-3.5 w-3.5 text-[#C8FF00]" />
            <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-zinc-200">
              Why this review?
            </h3>
          </div>
          <p className="text-xs leading-relaxed text-zinc-300">{trace.whyThisReview}</p>
          <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10px] font-mono-num text-zinc-400">
            <span className="rounded bg-white/[0.05] px-2 py-0.5">Run: {trace.runId.slice(0, 8)}</span>
            <span className="rounded bg-white/[0.05] px-2 py-0.5">
              Retrieved: {trace.retrievedContext.memories.length} memories · {trace.retrievedContext.knowledgeSnippets.length} KB docs
            </span>
            <span className="rounded bg-white/[0.05] px-2 py-0.5">
              Meko calls: {trace.totals.mekoCallsCount}
            </span>
            <span className="rounded bg-white/[0.05] px-2 py-0.5">
              Tokens: {trace.totals.totalTokens.toLocaleString()}
            </span>
            <span className="rounded bg-white/[0.05] px-2 py-0.5">
              {(trace.totals.totalDurationMs / 1000).toFixed(1)}s
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
