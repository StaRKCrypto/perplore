import { describe, it, expect } from "vitest";
import { computeSummary } from "../functions/lib/accounting";

describe("Deterministic perp accounting", () => {
  it("calculates net PnL after fees & funding and detects rapid tilt re-entries", () => {
    const base = 1_767_100_000_000;
    const summary = computeSummary({
      accountLabel: "0x1234567890abcdef1234567890abcdef12345678",
      source: "https://api.hyperliquid.xyz/info",
      fetchedAt: "2026-12-31T00:00:00.000Z",
      accountValueUsd: 50000,
      totalMarginUsedUsd: 10000,
      openPositions: [
        {
          coin: "SOL",
          side: "LONG",
          size: 100,
          notionalUsd: 18000,
          entryPx: 180,
          unrealizedPnlUsd: 450,
          leverage: 12,
          liquidationPx: 165,
          marginUsedUsd: 1500,
        },
      ],
      fills: [
        { time: base, coin: "SOL", side: "LONG", dir: "Close Long", px: 180, sz: 10, notionalUsd: 1800, closedPnl: -120, fee: 4 },
        { time: base + 5 * 60_000, coin: "SOL", side: "LONG", dir: "Open Long", px: 179, sz: 10, notionalUsd: 1790, closedPnl: 0, fee: 4 },
        { time: base + 20 * 60_000, coin: "SOL", side: "LONG", dir: "Close Long", px: 175, sz: 10, notionalUsd: 1750, closedPnl: -40, fee: 4 },
        { time: base + 24 * 60_000, coin: "SOL", side: "LONG", dir: "Open Long", px: 174, sz: 10, notionalUsd: 1740, closedPnl: 0, fee: 4 },
        { time: base + 60 * 60_000, coin: "BTC", side: "SHORT", dir: "Close Short", px: 90000, sz: 0.1, notionalUsd: 9000, closedPnl: 300, fee: 6 },
      ],
      netFundingUsd: -35,
    });

    expect(summary.grossRealizedPnlUsd).toBe(140);
    expect(summary.totalFeesUsd).toBe(22);
    expect(summary.netFundingUsd).toBe(-35);
    expect(summary.netPnlAfterCostsUsd).toBe(83);
    expect(summary.rapidReentryCount).toBe(2);
    expect(summary.behavioralFlags.some((f) => f.includes("tilt"))).toBe(true);
    expect(summary.behavioralFlags.some((f) => f.includes("High leverage"))).toBe(true);
  });
});
