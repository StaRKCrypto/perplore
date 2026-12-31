/**
 * Deterministic Perpetual Futures Accounting & Behavioral Pattern Engine.
 * Works identically on live Hyperliquid fills/funding and imported CSV ledgers.
 */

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

export interface NormalizedFill {
  time: number;
  coin: string;
  side: "LONG" | "SHORT";
  dir: string;
  px: number;
  sz: number;
  notionalUsd: number;
  closedPnl: number;
  fee: number;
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

export function analyzeHyperliquidAccount(raw: {
  address: string;
  source: string;
  fetchedAt: string;
  state: any;
  fills: any[];
  funding: any[];
}): AccountSummary {
  const marginSummary = raw.state?.marginSummary || raw.state?.crossMarginSummary || {};
  const accountValueUsd = Number.isFinite(Number(marginSummary.accountValue))
    ? Number(marginSummary.accountValue)
    : null;
  const totalMarginUsedUsd = Number.isFinite(Number(marginSummary.totalMarginUsed))
    ? Number(marginSummary.totalMarginUsed)
    : null;

  const openPositions: OpenPosition[] = [];
  for (const item of raw.state?.assetPositions || []) {
    const p = item?.position;
    if (!p) continue;
    const szi = Number(p.szi || 0);
    if (!szi) continue;
    const notionalUsd = Math.abs(Number(p.positionValue || 0));
    openPositions.push({
      coin: String(p.coin || "").toUpperCase(),
      side: szi > 0 ? "LONG" : "SHORT",
      size: Math.abs(szi),
      notionalUsd,
      entryPx: Number(p.entryPx || 0),
      unrealizedPnlUsd: Number(p.unrealizedPnl || 0),
      leverage: Number(p.leverage?.value || 0),
      liquidationPx: p.liquidationPx ? Number(p.liquidationPx) : null,
      marginUsedUsd: Number(p.marginUsed || 0),
    });
  }
  openPositions.sort((a, b) => b.notionalUsd - a.notionalUsd);

  const fills: NormalizedFill[] = (raw.fills || []).map((f) => {
    const px = Number(f.px || 0);
    const sz = Math.abs(Number(f.sz || 0));
    return {
      time: Number(f.time || 0),
      coin: String(f.coin || "").toUpperCase(),
      side: f.side === "B" ? "LONG" : "SHORT",
      dir: String(f.dir || ""),
      px,
      sz,
      notionalUsd: px * sz,
      closedPnl: Number(f.closedPnl || 0),
      fee: Number(f.fee || 0),
    };
  });

  const netFundingUsd = (raw.funding || []).reduce((acc, item) => {
    const usdc = Number(item?.delta?.usdc ?? item?.usdc ?? 0);
    return acc + (Number.isFinite(usdc) ? usdc : 0);
  }, 0);

  return computeSummary({
    accountLabel: raw.address,
    source: raw.source,
    fetchedAt: raw.fetchedAt,
    accountValueUsd,
    totalMarginUsedUsd,
    openPositions,
    fills,
    netFundingUsd,
  });
}

export function computeSummary(input: {
  accountLabel: string;
  source: string;
  fetchedAt: string;
  accountValueUsd: number | null;
  totalMarginUsedUsd: number | null;
  openPositions: OpenPosition[];
  fills: NormalizedFill[];
  netFundingUsd: number;
}): AccountSummary {
  const sorted = [...input.fills].sort((a, b) => a.time - b.time);

  let totalVolumeUsd = 0;
  let grossRealizedPnlUsd = 0;
  let totalFeesUsd = 0;
  const closedPnls: number[] = [];
  const coinMap = new Map<string, { coin: string; fills: number; volumeUsd: number; netPnlUsd: number }>();

  // Tilt detection: opening/re-entering same coin within 15 minutes after a realized loss > $25
  const lastLossByCoin = new Map<string, number>();
  let rapidReentryCount = 0;

  for (const f of sorted) {
    totalVolumeUsd += f.notionalUsd;
    grossRealizedPnlUsd += f.closedPnl;
    totalFeesUsd += f.fee;

    const c = coinMap.get(f.coin) || { coin: f.coin, fills: 0, volumeUsd: 0, netPnlUsd: 0 };
    c.fills += 1;
    c.volumeUsd += f.notionalUsd;
    c.netPnlUsd += f.closedPnl - f.fee;
    coinMap.set(f.coin, c);

    if (f.closedPnl !== 0) {
      closedPnls.push(f.closedPnl);
      if (f.closedPnl < -25) {
        lastLossByCoin.set(f.coin, f.time);
      }
    } else {
      const prevLossTime = lastLossByCoin.get(f.coin);
      if (prevLossTime && f.time - prevLossTime > 0 && f.time - prevLossTime <= 15 * 60 * 1000) {
        rapidReentryCount += 1;
        lastLossByCoin.delete(f.coin);
      }
    }
  }

  const wins = closedPnls.filter((x) => x > 0);
  const losses = closedPnls.filter((x) => x < 0);
  const winRatePct = closedPnls.length > 0 ? (wins.length / closedPnls.length) * 100 : null;
  const avgWinUsd = wins.length > 0 ? wins.reduce((a, b) => a + b, 0) / wins.length : null;
  const avgLossUsd = losses.length > 0 ? losses.reduce((a, b) => a + b, 0) / losses.length : null;
  const largestLossUsd = losses.length > 0 ? Math.min(...losses) : null;
  const netPnlAfterCostsUsd = grossRealizedPnlUsd - totalFeesUsd + input.netFundingUsd;
  const feeDragPctOfGross =
    Math.abs(grossRealizedPnlUsd) > 1 ? (totalFeesUsd / Math.abs(grossRealizedPnlUsd)) * 100 : null;

  const topCoins = [...coinMap.values()]
    .sort((a, b) => b.volumeUsd - a.volumeUsd)
    .slice(0, 6);

  const behavioralFlags: string[] = [];
  if (rapidReentryCount >= 2) {
    behavioralFlags.push(`${rapidReentryCount} rapid re-entries within 15m of a >$25 loss (tilt risk)`);
  }
  if (totalFeesUsd > 50 && grossRealizedPnlUsd > 0 && totalFeesUsd > grossRealizedPnlUsd * 0.35) {
    behavioralFlags.push(`Fee drag consumed ${((totalFeesUsd / grossRealizedPnlUsd) * 100).toFixed(1)}% of gross realized gains`);
  }
  if (input.netFundingUsd < -100) {
    behavioralFlags.push(`Net funding outflow of $${Math.abs(input.netFundingUsd).toFixed(2)} over window`);
  }
  const highLev = input.openPositions.filter((p) => p.leverage >= 10);
  if (highLev.length > 0) {
    behavioralFlags.push(`High leverage active (${highLev.map((p) => `${p.coin} ${p.leverage}x`).join(", ")})`);
  }

  return {
    accountLabel: input.accountLabel,
    source: input.source,
    fetchedAt: input.fetchedAt,
    accountValueUsd: input.accountValueUsd,
    totalMarginUsedUsd: input.totalMarginUsedUsd,
    openPositions: input.openPositions,
    fillCount: sorted.length,
    closedTradeCount: closedPnls.length,
    totalVolumeUsd,
    grossRealizedPnlUsd,
    totalFeesUsd,
    netFundingUsd: input.netFundingUsd,
    netPnlAfterCostsUsd,
    winRatePct,
    avgWinUsd,
    avgLossUsd,
    largestLossUsd,
    rapidReentryCount,
    feeDragPctOfGross,
    topCoins,
    behavioralFlags,
  };
}
