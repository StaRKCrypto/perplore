/**
 * Client-side Perpetual Futures CSV Parser & Deterministic PnL Accounting.
 * Ported & simplified from StaRKCrypto PerpLedger (Hyperliquid, Lighter, Nado, dYdX, Generic CSV).
 * Runs 100% in the browser — raw CSV never leaves the browser unless user submits a summary for review.
 */

import type { AccountSummary } from "../types";

const MAX_CSV_BYTES = 2 * 1024 * 1024; // 2 MB cap

const norm = (h: string) => String(h || "").toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]/g, "");

const ALIASES: Record<string, string[]> = {
  time: ["time", "timestamp", "date", "datetime", "createdat", "executedat", "filledat", "tradetime", "utc", "blocktime"],
  coin: ["coin", "symbol", "market", "asset", "instrument", "ticker", "pair", "product", "contract"],
  side: ["side", "dir", "direction", "action", "type"],
  px: ["px", "price", "fillprice", "execprice", "avgprice"],
  sz: ["sz", "size", "qty", "quantity", "amount", "filledsize"],
  pnl: ["closedpnl", "realizedpnl", "pnl", "profit", "netpnl", "rpnl"],
  fee: ["fee", "fees", "commission", "tradingfee", "feepaid"],
  funding: ["funding", "fundingpayment", "fundingfee", "usdc"],
};

export function parseCSV(text: string): string[][] {
  if (text.length > MAX_CSV_BYTES) {
    throw new Error("CSV exceeds 2 MB limit.");
  }
  const clean = text.replace(/^\uFEFF/, "");
  const firstLine = clean.split(/\r?\n/).find((l) => l.trim()) || "";
  const counts = { ",": 0, ";": 0, "\t": 0 };
  for (const ch of firstLine) if (ch in counts) counts[ch as keyof typeof counts]++;
  const delim = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0];

  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (q) {
      if (c === '"') {
        if (clean[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          q = false;
        }
      } else {
        cur += c;
      }
    } else if (c === '"') {
      q = true;
    } else if (c === delim) {
      row.push(cur);
      cur = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && clean[i + 1] === "\n") i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
    } else {
      cur += c;
    }
  }
  if (cur !== "" || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

function mapColumns(headers: string[]): Record<string, number> {
  const n = headers.map(norm);
  const map: Record<string, number> = {};
  for (const [field, al] of Object.entries(ALIASES)) {
    for (const a of al) {
      const i = n.indexOf(a);
      if (i >= 0 && !Object.values(map).includes(i)) {
        map[field] = i;
        break;
      }
    }
  }
  for (const [field, al] of Object.entries(ALIASES)) {
    if (map[field] !== undefined) continue;
    for (const a of al) {
      const i = n.findIndex((h, idx) => h.includes(a) && !Object.values(map).includes(idx));
      if (i >= 0) {
        map[field] = i;
        break;
      }
    }
  }
  return map;
}

function parseNum(v: unknown): number {
  if (v == null) return 0;
  let s = String(v).trim();
  if (!s || s === "-" || s === "—") return 0;
  let neg = false;
  if (/^\(.*\)$/.test(s)) {
    neg = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[−–]/g, "-").replace(/[^0-9eE+\-.]/g, "");
  const x = parseFloat(s);
  if (!Number.isFinite(x)) return 0;
  return neg ? -Math.abs(x) : x;
}

function parseTimeMs(v: unknown): number {
  const s = String(v || "").trim();
  if (!s) return Date.now();
  if (/^\d{10}$/.test(s)) return Number(s) * 1000;
  if (/^\d{13}$/.test(s)) return Number(s);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? Date.now() : d.getTime();
}

export function detectExchangeSource(headers: string[], filename: string): string {
  const n = headers.map(norm).join("|");
  const f = (filename || "").toLowerCase();
  if (/hyperliquid/.test(f) || n.includes("closedpnl")) return "Hyperliquid CSV";
  if (/lighter/.test(f)) return "Lighter CSV";
  if (/nado/.test(f)) return "Nado CSV";
  if (/dydx/.test(f) || n.includes("liquidity")) return "dYdX CSV";
  return "Perp CSV Import";
}

export function parsePerpCsvToSummary(csvText: string, filename = "trades.csv"): AccountSummary {
  const rows = parseCSV(csvText);
  if (rows.length < 2) throw new Error("CSV must have a header row and at least one trade row.");

  let hi = 0;
  let map: Record<string, number> = {};
  let best = -1;
  for (let i = 0; i < Math.min(rows.length, 6); i++) {
    const m = mapColumns(rows[i]);
    const c = Object.keys(m).length;
    if (c > best) {
      best = c;
      hi = i;
      map = m;
    }
  }
  if (best < 2) {
    throw new Error("Could not detect perp ledger columns (need at least coin/symbol and pnl/price/size).");
  }

  const headers = rows[hi];
  const source = detectExchangeSource(headers, filename);

  let totalVolumeUsd = 0;
  let grossRealizedPnlUsd = 0;
  let totalFeesUsd = 0;
  let netFundingUsd = 0;
  let fillCount = 0;
  const closedPnls: number[] = [];
  const coinMap = new Map<string, { coin: string; fills: number; volumeUsd: number; netPnlUsd: number }>();

  const parsedRows: { time: number; coin: string; closedPnl: number }[] = [];

  for (let i = hi + 1; i < rows.length; i++) {
    const r = rows[i];
    const coinRaw = map.coin !== undefined ? String(r[map.coin] || "PERP") : "PERP";
    const coin = coinRaw.toUpperCase().replace(/-?(USD|USDT|USDC|PERP)$/i, "").replace(/[^A-Z0-9]/g, "") || "PERP";
    const sideStr = map.side !== undefined ? String(r[map.side] || "").toLowerCase() : "";
    const px = map.px !== undefined ? Math.abs(parseNum(r[map.px])) : 0;
    const sz = map.sz !== undefined ? Math.abs(parseNum(r[map.sz])) : 0;
    const pnl = map.pnl !== undefined ? parseNum(r[map.pnl]) : 0;
    const fee = map.fee !== undefined ? Math.abs(parseNum(r[map.fee])) : 0;
    const fundingVal = map.funding !== undefined ? parseNum(r[map.funding]) : 0;
    const time = map.time !== undefined ? parseTimeMs(r[map.time]) : Date.now() + i * 1000;

    if (sideStr.includes("funding")) {
      netFundingUsd += fundingVal || pnl;
      continue;
    }

    fillCount++;
    const notional = px * sz;
    totalVolumeUsd += notional;
    grossRealizedPnlUsd += pnl;
    totalFeesUsd += fee;
    if (fundingVal && map.funding !== map.pnl) netFundingUsd += fundingVal;

    if (pnl !== 0) closedPnls.push(pnl);
    parsedRows.push({ time, coin, closedPnl: pnl });

    const c = coinMap.get(coin) || { coin, fills: 0, volumeUsd: 0, netPnlUsd: 0 };
    c.fills += 1;
    c.volumeUsd += notional;
    c.netPnlUsd += pnl - fee;
    coinMap.set(coin, c);
  }

  parsedRows.sort((a, b) => a.time - b.time);
  const lastLoss = new Map<string, number>();
  let rapidReentryCount = 0;
  for (const r of parsedRows) {
    if (r.closedPnl < -25) {
      lastLoss.set(r.coin, r.time);
    } else if (r.closedPnl === 0) {
      const prev = lastLoss.get(r.coin);
      if (prev && r.time - prev > 0 && r.time - prev <= 15 * 60 * 1000) {
        rapidReentryCount++;
        lastLoss.delete(r.coin);
      }
    }
  }

  const wins = closedPnls.filter((x) => x > 0);
  const losses = closedPnls.filter((x) => x < 0);
  const netPnlAfterCostsUsd = grossRealizedPnlUsd - totalFeesUsd + netFundingUsd;
  const behavioralFlags: string[] = [];
  if (rapidReentryCount >= 2) {
    behavioralFlags.push(`${rapidReentryCount} rapid re-entries within 15m of a >$25 loss`);
  }
  if (totalFeesUsd > 50 && grossRealizedPnlUsd > 0 && totalFeesUsd > grossRealizedPnlUsd * 0.35) {
    behavioralFlags.push(`Fee drag consumed ${((totalFeesUsd / grossRealizedPnlUsd) * 100).toFixed(1)}% of gross gains`);
  }

  return {
    accountLabel: `CSV: ${filename}`,
    source,
    fetchedAt: new Date().toISOString(),
    accountValueUsd: null,
    totalMarginUsedUsd: null,
    openPositions: [],
    fillCount,
    closedTradeCount: closedPnls.length,
    totalVolumeUsd,
    grossRealizedPnlUsd,
    totalFeesUsd,
    netFundingUsd,
    netPnlAfterCostsUsd,
    winRatePct: closedPnls.length ? (wins.length / closedPnls.length) * 100 : null,
    avgWinUsd: wins.length ? wins.reduce((a, b) => a + b, 0) / wins.length : null,
    avgLossUsd: losses.length ? losses.reduce((a, b) => a + b, 0) / losses.length : null,
    largestLossUsd: losses.length ? Math.min(...losses) : null,
    rapidReentryCount,
    feeDragPctOfGross: Math.abs(grossRealizedPnlUsd) > 1 ? (totalFeesUsd / Math.abs(grossRealizedPnlUsd)) * 100 : null,
    topCoins: [...coinMap.values()].sort((a, b) => b.volumeUsd - a.volumeUsd).slice(0, 6),
    behavioralFlags,
  };
}
