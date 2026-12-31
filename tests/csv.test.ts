import { describe, it, expect } from "vitest";
import { parsePerpCsvToSummary } from "../src/lib/csv";

describe("Perp CSV parser", () => {
  it("parses Hyperliquid-style fills and funding rows deterministically", () => {
    const csv = [
      "time,coin,dir,px,sz,closedPnl,fee",
      "2026-12-30 10:00:00,SOL,Close Long,185.5,10,120.5,2.5",
      "2026-12-30 11:00:00,ETH,Close Short,3400,1,-45.0,3.0",
      "2026-12-30 12:00:00,SOL,Funding,0,0,-8.5,0",
    ].join("\n");

    const res = parsePerpCsvToSummary(csv, "hyperliquid_export.csv");
    expect(res.source).toBe("Hyperliquid CSV");
    expect(res.fillCount).toBe(2);
    expect(res.grossRealizedPnlUsd).toBeCloseTo(75.5, 4);
    expect(res.totalFeesUsd).toBeCloseTo(5.5, 4);
    expect(res.netFundingUsd).toBeCloseTo(-8.5, 4);
    expect(res.netPnlAfterCostsUsd).toBeCloseTo(61.5, 4);
  });
});
