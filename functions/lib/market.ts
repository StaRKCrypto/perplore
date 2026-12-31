/**
 * Read-only live perpetual futures & prediction market data adapters.
 * Adapted from StaRKCrypto/nosana-quant-mcp (MIT License).
 * Strict host & request-type allowlist: ZERO trading, signing, or wallet endpoints.
 */

export const DATA_SOURCES = {
  hyperliquid: "https://api.hyperliquid.xyz/info",
  bybit: "https://api.bybit.com/v5/market/tickers",
  okx: "https://www.okx.com/api/v5/public/funding-rate",
  binance: "https://fapi.binance.com/fapi/v1/premiumIndex",
  polymarket: "https://gamma-api.polymarket.com/markets",
} as const;

const ALLOWED_HL_TYPES = new Set([
  "metaAndAssetCtxs",
  "clearinghouseState",
  "userFillsByTime",
  "userFunding",
  "fundingHistory",
  "recentTrades",
]);

const UA = "perplore/1.0 (+https://perplore.stark-bot.com)";

async function fetchJson<T = any>(url: string, init?: RequestInit, timeoutMs = 12_000): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "User-Agent": UA,
      Accept: "application/json",
      ...(init?.headers || {}),
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return (await res.json()) as T;
}

async function hlInfo<T = any>(body: Record<string, unknown>): Promise<T> {
  const reqType = String(body.type || "");
  if (!ALLOWED_HL_TYPES.has(reqType)) {
    throw new Error(`Disallowed Hyperliquid info request type: ${reqType}`);
  }
  return fetchJson<T>(DATA_SOURCES.hyperliquid, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export interface PerpMarketRow {
  coin: string;
  markPx: number;
  oraclePx: number | null;
  prevDayPx: number | null;
  change24hPct: number | null;
  fundingHourlyPct: number;
  fundingAprPct: number;
  openInterestUsd: number;
  dayVolumeUsd: number;
  maxLeverage: number | null;
  source: string;
  fetchedAt: string;
}

export interface VenueFunding {
  venue: "Hyperliquid" | "Bybit" | "OKX" | "Binance";
  available: boolean;
  fundingAprPct: number | null;
  intervalHours: number;
  note?: string;
  fetchedAt: string;
}

export interface WhaleTrade {
  coin: string;
  side: "LONG" | "SHORT";
  px: number;
  sz: number;
  notionalUsd: number;
  time: number;
  buyersAndSellers: string[];
}

export async function fetchHyperliquidMarkets(coins?: string[], limit = 24): Promise<{
  fetchedAt: string;
  source: string;
  totalPerps: number;
  rows: PerpMarketRow[];
}> {
  const fetchedAt = new Date().toISOString();
  const [meta, ctxs] = await hlInfo<[any, any[]]>({ type: "metaAndAssetCtxs" });
  const universe: any[] = meta?.universe || [];
  const want = coins?.length ? new Set(coins.map((c) => c.toUpperCase())) : null;

  const rows: PerpMarketRow[] = [];
  for (let i = 0; i < universe.length && i < ctxs.length; i++) {
    const u = universe[i];
    const c = ctxs[i];
    const coin = String(u.name || "").toUpperCase();
    if (!coin) continue;
    if (want && !want.has(coin)) continue;

    const markPx = num(c.markPx) ?? num(c.midPx) ?? 0;
    const oraclePx = num(c.oraclePx);
    const prevDayPx = num(c.prevDayPx);
    const funding = num(c.funding) ?? 0;
    const oiCoins = num(c.openInterest) ?? 0;
    const dayVol = num(c.dayNtlVlm) ?? 0;
    const change24hPct = prevDayPx && prevDayPx > 0 ? ((markPx - prevDayPx) / prevDayPx) * 100 : null;

    rows.push({
      coin,
      markPx,
      oraclePx,
      prevDayPx,
      change24hPct,
      fundingHourlyPct: funding * 100,
      fundingAprPct: funding * 24 * 365 * 100,
      openInterestUsd: oiCoins * markPx,
      dayVolumeUsd: dayVol,
      maxLeverage: num(u.maxLeverage),
      source: DATA_SOURCES.hyperliquid,
      fetchedAt,
    });
  }

  rows.sort((a, b) => b.dayVolumeUsd - a.dayVolumeUsd);
  return {
    fetchedAt,
    source: DATA_SOURCES.hyperliquid,
    totalPerps: universe.length,
    rows: want ? rows : rows.slice(0, limit),
  };
}

export async function fetchCrossVenueFunding(coinRaw: string, hlAprPct: number | null): Promise<VenueFunding[]> {
  const coin = coinRaw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const fetchedAt = new Date().toISOString();
  const out: VenueFunding[] = [
    {
      venue: "Hyperliquid",
      available: hlAprPct !== null,
      fundingAprPct: hlAprPct,
      intervalHours: 1,
      fetchedAt,
    },
  ];

  const [bybit, okx, binance] = await Promise.allSettled([
    fetchJson<any>(`${DATA_SOURCES.bybit}?category=linear&symbol=${coin}USDT`, undefined, 6000),
    fetchJson<any>(`${DATA_SOURCES.okx}?instId=${coin}-USDT-SWAP`, undefined, 6000),
    fetchJson<any>(`${DATA_SOURCES.binance}?symbol=${coin}USDT`, undefined, 6000),
  ]);

  if (bybit.status === "fulfilled") {
    const rate = num(bybit.value?.result?.list?.[0]?.fundingRate);
    out.push({
      venue: "Bybit",
      available: rate !== null,
      fundingAprPct: rate !== null ? rate * 3 * 365 * 100 : null,
      intervalHours: 8,
      note: rate === null ? "Pair not listed" : undefined,
      fetchedAt,
    });
  } else {
    out.push({ venue: "Bybit", available: false, fundingAprPct: null, intervalHours: 8, note: "Unavailable from edge", fetchedAt });
  }

  if (okx.status === "fulfilled") {
    const rate = num(okx.value?.data?.[0]?.fundingRate);
    out.push({
      venue: "OKX",
      available: rate !== null,
      fundingAprPct: rate !== null ? rate * 3 * 365 * 100 : null,
      intervalHours: 8,
      note: rate === null ? "Pair not listed" : undefined,
      fetchedAt,
    });
  } else {
    out.push({ venue: "OKX", available: false, fundingAprPct: null, intervalHours: 8, note: "Unavailable from edge", fetchedAt });
  }

  if (binance.status === "fulfilled") {
    const rate = num(binance.value?.lastFundingRate);
    out.push({
      venue: "Binance",
      available: rate !== null,
      fundingAprPct: rate !== null ? rate * 3 * 365 * 100 : null,
      intervalHours: 8,
      note: rate === null ? "Pair not listed" : undefined,
      fetchedAt,
    });
  } else {
    out.push({ venue: "Binance", available: false, fundingAprPct: null, intervalHours: 8, note: "Unavailable from edge", fetchedAt });
  }

  return out;
}

export async function fetchRecentWhales(coins = ["BTC", "ETH", "SOL", "HYPE"]): Promise<{
  fetchedAt: string;
  source: string;
  trades: WhaleTrade[];
  activeAddresses: { address: string; coin: string; notionalUsd: number; side: "LONG" | "SHORT" }[];
}> {
  const fetchedAt = new Date().toISOString();
  const settled = await Promise.allSettled(
    coins.map(async (coin) => {
      const list = await hlInfo<any[]>({ type: "recentTrades", coin });
      return { coin, list: Array.isArray(list) ? list : [] };
    })
  );

  const trades: WhaleTrade[] = [];
  const addrMap = new Map<string, { address: string; coin: string; notionalUsd: number; side: "LONG" | "SHORT" }>();

  for (const s of settled) {
    if (s.status !== "fulfilled") continue;
    const { coin, list } = s.value;
    for (const t of list) {
      const px = num(t.px) ?? 0;
      const sz = num(t.sz) ?? 0;
      const notionalUsd = px * sz;
      const users: string[] = Array.isArray(t.users) ? t.users.filter((u: any) => typeof u === "string" && /^0x[a-fA-F0-9]{40}$/.test(u)) : [];
      const side: "LONG" | "SHORT" = t.side === "B" ? "LONG" : "SHORT";
      trades.push({
        coin,
        side,
        px,
        sz,
        notionalUsd,
        time: Number(t.time) || Date.now(),
        buyersAndSellers: users,
      });
      for (const addr of users) {
        const prev = addrMap.get(addr);
        if (!prev || notionalUsd > prev.notionalUsd) {
          addrMap.set(addr, { address: addr, coin, notionalUsd, side });
        }
      }
    }
  }

  trades.sort((a, b) => b.notionalUsd - a.notionalUsd);
  const activeAddresses = [...addrMap.values()]
    .sort((a, b) => b.notionalUsd - a.notionalUsd)
    .slice(0, 8);

  return {
    fetchedAt,
    source: DATA_SOURCES.hyperliquid,
    trades: trades.slice(0, 12),
    activeAddresses,
  };
}

export async function fetchHyperliquidAccount(address: string, lookbackDays = 30) {
  if (!/^0x[a-fA-F0-9]{40}$/.test(address)) {
    throw new Error("Invalid EVM public address (expected 0x + 40 hex characters)");
  }
  const fetchedAt = new Date().toISOString();
  const startTime = Date.now() - lookbackDays * 24 * 60 * 60 * 1000;

  const [state, fills, funding] = await Promise.all([
    hlInfo<any>({ type: "clearinghouseState", user: address }),
    hlInfo<any[]>({ type: "userFillsByTime", user: address, startTime }),
    hlInfo<any[]>({ type: "userFunding", user: address, startTime }),
  ]);

  return {
    address,
    fetchedAt,
    source: DATA_SOURCES.hyperliquid,
    lookbackDays,
    state,
    fills: Array.isArray(fills) ? fills : [],
    funding: Array.isArray(funding) ? funding : [],
  };
}

export async function fetchPolymarketRelated(coin: string): Promise<{
  available: boolean;
  fetchedAt: string;
  markets: { question: string; yesPct: number | null; volumeUsd: number; slug: string }[];
}> {
  const fetchedAt = new Date().toISOString();
  try {
    const raw = await fetchJson<any[]>(
      `${DATA_SOURCES.polymarket}?active=true&closed=false&limit=60&order=volume24hr&ascending=false`,
      undefined,
      6000
    );
    const kw = [coin.toLowerCase(), "bitcoin", "btc", "ethereum", "eth", "solana", "sol", "crypto", "fed", "rate"];
    const matched = (Array.isArray(raw) ? raw : [])
      .filter((m) => {
        const q = String(m.question || "").toLowerCase();
        return kw.some((k) => q.includes(k));
      })
      .slice(0, 4)
      .map((m) => {
        let yesPct: number | null = null;
        try {
          const prices = typeof m.outcomePrices === "string" ? JSON.parse(m.outcomePrices) : m.outcomePrices;
          if (Array.isArray(prices) && prices[0] !== undefined) {
            yesPct = Math.round(Number(prices[0]) * 1000) / 10;
          }
        } catch {}
        return {
          question: String(m.question || ""),
          yesPct,
          volumeUsd: Number(m.volume24hr || m.volume || 0),
          slug: String(m.slug || ""),
        };
      });
    return { available: true, fetchedAt, markets: matched };
  } catch {
    return { available: false, fetchedAt, markets: [] };
  }
}
