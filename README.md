# PerpLore

**A read-only perpetual futures journal & research desk where three AI agents — Scout, Journal, and Coach — share persistent memory through Meko and show their work on every decision.**

Built for **ContextCon: Remember Everything** (Challenge 07: **Show Your Work** · also competing for **Best Use of Shared Memory**).

- **Live App:** [https://tools.stark-bot.com/perplore/](https://tools.stark-bot.com/perplore/) (Cloudflare Pages mirror: [https://tools.stark-bot.com/perplore/](https://tools.stark-bot.com/perplore/))
- **Demo Video (2:50):** [Download the MP4](https://github.com/StaRKCrypto/perplore/releases/download/v1.0-contextcon/perplore-demo.mp4) · [Release page](https://github.com/StaRKCrypto/perplore/releases/tag/v1.0-contextcon)
- **License:** MIT
- **Safety:** Strictly **read-only** — zero wallet connections, zero signing, zero private keys, zero order execution, zero mock data.

<p align="center">
  <a href="https://tools.stark-bot.com/perplore/"><img src="assets/desk.png" alt="PerpLore review desk with the shared Meko memory graph" width="900"></a>
</p>

---

## Why PerpLore?

Perpetual futures traders lose money in two invisible ways:
1. **Hidden carry & execution drag:** Funding rates (annualized 30%–100%+ APR in crowded regimes), trading fees, and rapid post-loss re-entries ("tilt") quietly erode gross PnL.
2. **Stateless AI assistants forget everything:** Every new chat forgets your risk rules (*"never hold longs above 20% APR funding"*), yesterday's market regime, and your recurring behavioral leaks.

**PerpLore** fixes this by giving three specialized agents a shared **Meko** context layer backed by YugabyteDB:
- **Scout (`perplore-scout`)** pulls live Hyperliquid perps, cross-venue funding from Hyperliquid and OKX, whale prints, and Polymarket macro odds — comparing live data against prior Meko market-regime memories.
- **Journal (`perplore-journal`)** runs deterministic PnL, fee, funding, leverage, and tilt accounting on any public Hyperliquid `0x` address or client-parsed CSV ledger (Hyperliquid, Lighter, Nado, dYdX) — saving trader-stated rules and behavioral patterns into Meko.
- **Coach (`perplore-coach`)** synthesizes Scout's live market state, Journal's accounting, and Meko's retrieved cross-session memories + Knowledge Base into an auditable verdict (`WITHIN_RULES`, `WATCH`, `CONFLICTS_WITH_RULES`, or `INSUFFICIENT_DATA`) with a plain-language **"Why This Review?"** evidence chain, memory citations, and downloadable Markdown audit report.

On the live deployment, Hyperliquid and OKX provide live market data. Bybit and Binance are also queried, but currently show "Unavailable from edge"; reviews continue with the available sources.

---

## Architecture

```mermaid
flowchart LR
  U[Browser UI<br/>React + Tailwind + SVG Memory Graph] --> CF[Cloudflare Pages Functions<br/>Hono + Zod API]
  CF --> O[Multi-Agent Orchestrator]
  O --> S[01 · Scout<br/>perplore-scout]
  O --> J[02 · Journal<br/>perplore-journal]
  O --> C[03 · Coach<br/>perplore-coach]
  S --> HL[Read-Only Live Public APIs<br/>Hyperliquid · OKX · Polymarket]
  J --> HL
  S <--> M[(Meko Context Engine<br/>MCP Streamable HTTP + REST<br/>YugabyteDB Datapack)]
  J <--> M
  C <--> M
  O --> LLM[Provider-Agnostic LLM Adapter<br/>Sarvam 105B / OpenAI-Compatible]
```

---

## How PerpLore Uses Meko (Challenge 07: Show Your Work)

Every review exercises Meko end-to-end over **MCP Streamable HTTP** (`https://mcp.mekodata.ai/mcp`) and **Meko REST** (`https://api.mekodata.ai/api/v1`):

| Meko Capability | Tools / Endpoints Used | How PerpLore Uses It |
| --- | --- | --- |
| **Shared Cross-Agent Memory** | `memory_add`, `memory_search`, `memory_get_all`, `memory_update`, `memory_delete_by_id` | Scout writes `market_regime`, Journal writes `trader_rule` & `behavior_pattern`, Coach writes `review_lesson`. All 3 agents retrieve each other's memories across sessions. |
| **Collective Promotion & Corrections** | `memory_promote`, `memory_update` | Users can correct any memory inline or promote universal lessons to collective memory. Agents update superseded market regimes instead of piling up stale duplicates. |
| **Unified Hybrid Retrieval** | `context_search` | Single hybrid search per run across memories, knowledge base, and prior conversations. |
| **Knowledge Base (RAG)** | `knowledgebase_upload_document`, `knowledgebase_document_status` | Indexed original `perp-risk-accounting-guide.md` (5 chunks) covering funding normalization, fee/funding drag, and tilt thresholds. |
| **Conversations & Decision Traces** | `conversation_create`, `conversation_add_message` | Each agent logs its turn, `reasoning`, `plan`, `metadata`, and idempotent `seed` — enabling **Checkpoint Interrupt & Resume** without duplicating Meko turns. |
| **Versioned Audit Artifacts** | `artifact_put`, `artifact_get`, `GET /datapacks/{id}/artifacts` | Every completed review persists a chained Trace JSON (`perplore-trace-*.json`) and downloadable Markdown Audit Report (`perplore-audit-*.md`) in Meko. |
| **Token & Search Telemetry** | `track_token_usage`, `selflearning_status`, `GET /datapacks/{id}/metrics` | Logs real prompt/completion/total tokens per agent turn and surfaces Meko's measured token savings. |

---

## Measured Results (Live Production on Hyperliquid Data)

As of Dec 31, 2026, live multi-agent reviews on real Hyperliquid public traders & markets produced:
- **13 complete decision traces + 13 Markdown audit reports** stored as Meko artifacts
- **55 shared memories** + **1 indexed Knowledge Base guide (5 chunks)** active in the Meko datapack
- **Meko-measured token savings:** **39.5%** (33,600 tokens saved out of an 85,000-token raw baseline reported by Meko `/metrics`)
- **Earlier live A/B context comparison:** Retrieving top 5 Meko memories used **~189 context tokens** vs **~1,936 tokens** for a full-history dump across 49 memories (**90% smaller context**)
- **Checkpoint Resume:** Verified pausing before Coach and resuming from Meko state without repeating Scout/Journal turns.

---

## Local Setup & Deployment

### Prerequisites
- Node.js 20+
- A free [Meko Cloud](https://cloud.mekodata.ai) account, datapack ID, and API key (`mko_tkn_...`)
- An LLM API key: [Sarvam AI](https://www.sarvam.ai/) (`sarvam-105b-conversations`, default) or any OpenAI-compatible provider (`LLM_BASE_URL` + `LLM_API_KEY` + `LLM_MODEL`)

### 1. Clone & Install
```bash
git clone https://github.com/StaRKCrypto/perplore.git
cd perplore
npm ci
cp .env.example .dev.vars
# Edit .dev.vars with your MEKO_API_KEY, MEKO_DATAPACK_ID, and SARVAM_API_KEY (or LLM_API_KEY)
```

### 2. Run Typecheck, Tests & Build
```bash
npm run typecheck
npm test
npm run build
```

### 3. Optional: Seed the PerpLore Knowledge Base in Meko
```bash
MEKO_API_KEY=mko_tkn_... MEKO_DATAPACK_ID=... node scripts/seed-knowledge.mjs
```

### 4. Run Locally or Deploy to Cloudflare Pages
```bash
# Local full-stack (Vite build + Pages Functions API)
npx wrangler pages dev dist

# Production deploy to Cloudflare Pages
npx wrangler pages deploy dist --project-name perplore-stark --branch main
npx wrangler pages secret put MEKO_API_KEY --project-name perplore-stark
npx wrangler pages secret put SARVAM_API_KEY --project-name perplore-stark
```

---

## Managing Shared Memories

The public demo is read-only for direct memory changes. Anyone can browse memories, run reviews, and resume checkpoints; normal reviews still save their own memories. Adding, editing, promoting, or deleting memories directly requires the server-side PERPLORE_ADMIN_TOKEN. To set it on your own deployment:

```bash
npx wrangler pages secret put PERPLORE_ADMIN_TOKEN --project-name perplore-stark
```

Then open the Memory tab and select **Admin access** to enter the token.

---

## Attribution & Disclosed Reuse

Per ContextCon guidelines, reused open-source/internal utilities are disclosed here:
- Read-only Hyperliquid, Bybit, OKX, Binance, and Polymarket fetchers in `functions/lib/market.ts` are adapted from [`StaRKCrypto/nosana-quant-mcp`](https://github.com/StaRKCrypto/nosana-quant-mcp) (MIT License), stripped to read-only market endpoints only.
- Client-side perp CSV header detection and parsing in `src/lib/csv.ts` is adapted from StaRK Systems' PerpLedger parser (excluding all payments/gating/sample data).

*Disclaimer: PerpLore is an educational research and trade-journaling tool. It does not connect wallets, sign transactions, execute trades, or provide financial advice.*

## Contributing

Issues and pull requests are welcome. Good places to start:

- Improve mobile layout and keyboard navigation in the review desk.
- [#1 Add unit tests for the CSV parsing helpers in src/lib/csv.ts](https://github.com/StaRKCrypto/perplore/issues/1)
