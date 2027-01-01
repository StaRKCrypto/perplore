import { describe, it, expect } from "vitest";
import { detectExchangeSource, parseCSV, parsePerpCsvToSummary } from "../src/lib/csv";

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

  it("detects headers with different column names, casing, and delimiters", () => {
    const csv = [
      "Timestamp;SYMBOL;Action;FillPrice;Qty;RealizedPnL;Commission",
      "2026-12-30T10:00:00Z;btc;Buy;95000;0.1;50;1.5",
      "2026-12-30T11:00:00Z;eth;Sell;3500;2;(20.0);2.0",
    ].join("\n");

    const res = parsePerpCsvToSummary(csv, "generic.csv");
    expect(res.source).toBe("Perp CSV Import");
    expect(res.fillCount).toBe(2);
    expect(res.grossRealizedPnlUsd).toBeCloseTo(30.0, 4);
    expect(res.totalFeesUsd).toBeCloseTo(3.5, 4);
    expect(res.netPnlAfterCostsUsd).toBeCloseTo(26.5, 4);
  });

  it("detects exchange source from headers or filename regardless of case", () => {
    expect(detectExchangeSource(["Coin", "closedPnl"], "export.csv")).toBe("Hyperliquid CSV");
    expect(detectExchangeSource(["Market", "Liquidity"], "fills.csv")).toBe("dYdX CSV");
    expect(detectExchangeSource(["Symbol", "PnL"], "LIGHTER_trades.csv")).toBe("Lighter CSV");
    expect(detectExchangeSource(["Symbol", "PnL"], "nado_fills.csv")).toBe("Nado CSV");
    expect(detectExchangeSource(["Symbol", "PnL"], "custom.csv")).toBe("Perp CSV Import");
  });

  it("handles rows with missing or malformed numeric and timestamp values", () => {
    const csv = [
      "date,asset,price,size,profit,fees",
      "not-a-date,BTC,abc,—,15.5,",
      ",ETH,,2,bad-num,1.25",
    ].join("\n");

    const res = parsePerpCsvToSummary(csv);
    expect(res.fillCount).toBe(2);
    expect(res.grossRealizedPnlUsd).toBeCloseTo(15.5, 4);
    expect(res.totalFeesUsd).toBeCloseTo(1.25, 4);
    expect(res.netPnlAfterCostsUsd).toBeCloseTo(14.25, 4);
  });

  it("handles empty files and throws clear errors when headers or rows are missing", () => {
    expect(parseCSV("")).toEqual([]);
    expect(parseCSV("   \n\r\n  ")).toEqual([]);
    expect(() => parsePerpCsvToSummary("")).toThrow("header row");
    expect(() => parsePerpCsvToSummary("time,coin,px,sz")).toThrow("header row");
    expect(() => parsePerpCsvToSummary("foo,bar\n1,2")).toThrow("Could not detect");
  });
});
