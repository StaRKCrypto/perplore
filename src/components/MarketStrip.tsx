import React from "react";
import type { PerpMarketRow } from "../types";
import { fmtPct, fmtPrice, fmtUsd } from "../lib/format";

interface Props {
  rows: PerpMarketRow[];
  selectedCoin: string;
  onSelectCoin: (coin: string) => void;
  fetchedAt?: string;
  error?: boolean;
}

export const MarketStrip: React.FC<Props> = ({ rows, selectedCoin, onSelectCoin, fetchedAt, error }) => {
  const top = rows.slice(0, 10);
  return (
    <div className="border-b border-white/[0.08] bg-[#0A0C10]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1600px] items-center gap-2 overflow-x-auto px-4 py-2 no-scrollbar">
        <div className="flex shrink-0 items-center gap-1.5 pr-2 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
          <span className="h-1.5 w-1.5 rounded-full bg-[#C8FF00] shadow-[0_0_8px_#C8FF00]" />
          <span>Hyperliquid Live</span>
        </div>
        {top.length === 0 ? (
          <span className="whitespace-nowrap text-xs text-zinc-500">{error ? "Market data unavailable. Reload to try again." : "Loading Hyperliquid markets…"}</span>
        ) : (
          top.map((r) => {
            const active = r.coin === selectedCoin;
            const fundHot = Math.abs(r.fundingAprPct) >= 25;
            return (
              <button
                key={r.coin}
                onClick={() => onSelectCoin(r.coin)}
                className={`flex shrink-0 items-center gap-2 rounded-lg border px-2.5 py-1 text-xs transition ${
                  active
                    ? "border-[#C8FF00]/60 bg-[#C8FF00]/10 text-white"
                    : "border-white/[0.07] bg-white/[0.02] text-zinc-300 hover:border-white/20 hover:bg-white/[0.05]"
                }`}
              >
                <span className="font-display font-semibold">{r.coin}</span>
                <span className="font-mono-num text-zinc-200">{fmtPrice(r.markPx)}</span>
                <span
                  className={`font-mono-num text-[11px] ${
                    (r.change24hPct ?? 0) >= 0 ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {fmtPct(r.change24hPct)}
                </span>
                <span
                  className={`font-mono-num rounded px-1 py-0.5 text-[10px] ${
                    fundHot
                      ? "bg-amber-500/15 text-amber-300"
                      : "bg-white/[0.05] text-zinc-400"
                  }`}
                  title="Annualized funding rate"
                >
                  funding {r.fundingAprPct >= 0 ? "+" : ""}
                  {r.fundingAprPct.toFixed(1)}% APR
                </span>
                <span className="hidden font-mono-num text-[10px] text-zinc-500 sm:inline">
                  OI {fmtUsd(r.openInterestUsd, true)}
                </span>
              </button>
            );
          })
        )}
        {fetchedAt && (
          <span className="ml-auto hidden shrink-0 font-mono-num text-[10px] text-zinc-500 xl:inline">
            Updated {new Date(fetchedAt).toLocaleTimeString("en-IN", { hour12: false, timeZone: "Asia/Kolkata" })} IST
          </span>
        )}
      </div>
    </div>
  );
};
