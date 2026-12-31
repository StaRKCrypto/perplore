# PerpLore Perpetual Futures Risk, Funding & Accounting Guide

Original reference compiled for PerpLore's Scout, Journal, and Coach agents.

## 1. Annualized Funding Rate Normalization
- **Hyperliquid** settles funding every **1 hour** (8,760 intervals/year):
  `Funding APR % = hourly_funding_rate * 24 * 365 * 100`
- **Bybit, OKX, and Binance** settle funding every **8 hours** (1,095 intervals/year):
  `Funding APR % = funding_8h * 3 * 365 * 100`
- **Crowding thresholds**:
  - Above **+30% APR**: Elevated long crowding; longs pay >0.082%/day (~2.5%/month) in carry cost.
  - Above **+60% APR**: Extreme long crowding; high squeeze/flush risk if spot stalls.
  - Below **-20% APR**: Crowded shorts; shorts pay heavy carry and face short-squeeze risk.

## 2. True Net PnL After Costs
Many traders only track gross realized PnL and miss hidden drag:
`Net PnL = Gross Realized PnL - Trading Fees + Net Funding Payments`
- **Fee drag warning**: If total fees exceed **35% of gross realized gains**, the trader is over-trading or paying taker fees on low-edge scalps.
- **Funding drag warning**: Holding a directional position against >30% APR funding for 10 days erodes ~0.82% of notional (8.2% of margin at 10x leverage) before price moves.

## 3. Behavioral & Risk Rules
- **Rapid Re-entry (Tilt Detection)**: Re-opening a position on the same coin within **15 minutes** of closing a realized loss exceeding $25 is a primary revenge-trading / tilt signal.
- **Leverage & Liquidation Buffer**: At 10x leverage, a ~9% adverse move approaches liquidation before funding/fees. Positions >= 10x require explicit stop discipline and low carry drag.
- **Cross-Venue Basis & Divergence**: When Hyperliquid funding diverges from Bybit/OKX/Binance by >20% APR, local orderbook crowding is elevated and mean-reversion risk increases.

## 4. Coach Verdict Rubric
- **WITHIN_RULES**: Current exposure, leverage, funding carry, and recent behavior comply with all remembered trader rules.
- **WATCH**: No explicit rule breach, but elevated funding (>25% APR), fee drag (>35%), or rapid re-entries warrant caution.
- **CONFLICTS_WITH_RULES**: Current position or planned entry directly violates a trader-stated rule stored in Meko memory (e.g., holding a long when funding APR exceeds the trader's cap).
- **INSUFFICIENT_DATA**: Account has no fills/positions or required live market data is unavailable.
