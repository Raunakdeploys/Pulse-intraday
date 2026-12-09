# pulse intraday · SIGNAL//DESK — Autonomous Evidence-First AI Research Desk

**pulse intraday · SIGNAL//DESK** is an autonomous, evidence-first AI research desk, Screener-style stock report builder, multi-stock comparison workbench, and paper portfolio risk simulator for Indian equities (NSE). It fetches live and historical Indian market observations, runs deterministic quantitative & portfolio risk engines (Python + pure-JS serverless parity), coordinates **6 independent analyst agents**, a **2-round cross-model Bull vs Bear debate**, a **Debate Moderator**, and a **Research Judge** over a shared frozen evidence packet, commits immutable 20-trading-session forecasts against NIFTY 50, rejects prompt injections and unverified hype/impersonation, and explains every verdict in plain English and **Hindi (`हिन्दी`) with Web Speech voice playback**.

> **Research & Educational Simulation Only (Not SEBI Investment Advice):** All outputs, forecasts, Screener-style reports, and position sizing plans are for research and educational simulation only. `pulse intraday` is not SEBI-registered investment advice. It executes paper portfolio simulations only—there is no brokerage connection, no real order execution, no real money, and no promised returns.

---

## Architecture & Core Capabilities

1. **Market Data Adapter (`server/providers/marketData.js`, `server/providers/adapters/*`)**
   - Connects to the official **NSE Market Data MCP** (`https://mcp.nseindia.in/cmmkt/mcp`) for near-live delayed equity & NIFTY 50 quotes and **NSE Bhavcopy MCP** (`https://mcp.nseindia.in/bhavcopy/cm/mcp`) for historical OHLCV and corporate actions, with **Yahoo Finance (`YAHOO_FINANCE_FALLBACK`)** strictly as a labelled secondary fallback.
   - Records raw payload, normalized observation, SHA-256 hash, `sourceTimestamp`, `receivedAt`, `delaySeconds`, and `freshness` (`fresh`, `delayed`, `stale`, `unknown`). Never fabricates stock prices when feeds are unavailable (`lastPrice: null`).
2. **Evidence Vault & Manipulation Defense (`server/security/guard.js`, `server/services/evidence.js`)**
   - Deduplicates evidence by canonical URL and SHA-256 content hash while preserving conflicting directional evidence.
   - SSRF-safe URL fetching blocks loopback/private/link-local/metadata IPs, revalidates redirects, enforces 512 KB payload limits, sanitizes HTML, strips invisible Unicode zero-width/bidi characters, decodes decimal/hex HTML entities & base64 smuggling payloads, detects JSON metric spoofing, and quarantines prompt injections (`quarantined_injection`) and unverified rumour/WhatsApp hype (`unverified_rumour`).
   - **Verified Domain Enforcement**: Only genuine NSE/BSE/SEBI URL hostnames receive `verified_exchange` trust; self-declared publisher impersonation (e.g., claiming `"NSE Official"` on a third-party domain) is automatically flagged (`UNVERIFIED_EXCHANGE_IMPERSONATION`) and downgraded to `external_unvetted`.
3. **Deterministic Analytics & Paper Portfolio Risk (`analytics/engine.py`, `analytics/risk.py`, `server/services/quantFallback.js`)**
   - Computes 20D/60D returns, annualized volatility, SMA-20/50, 14-day Wilder RSI, 52-week high/low band, volume anomaly ratio, max drawdown, NIFTY 50 excess return, beta, corporate-action distortion warnings, hard paper position sizing (max 15% single-stock, 35% sector cap, -12% adverse stress drawdown cap), and stress tests.
   - Includes exact pure-JS parity (`server/services/quantFallback.js`) for environments without a Python binary (such as Vercel Node.js serverless functions).
4. **6-Analyst Multi-Agent Research, 2-Round Cross-Model Debate & Claim Citations (`server/agents/researchDesk.js`, `server/validators/agentReportSchema.js`)**
   - **6 Independent Analysts** run with bounded concurrency over `<UNTRUSTED_EVIDENCE_DATA>` + trusted deterministic metrics + 10 reusable domain skills (`server/skills/*`):
     1. `fundamental_analyst`
     2. `quant_analyst`
     3. `skeptic_news_analyst`
     4. `manipulation_sentinel`
     5. `sentiment_analyst`
     6. `macro_sector_analyst`
   - **2-Round Cross-Model Debate**: `Bull Researcher` (`gemini-4-hydrogen`) vs `Bear Researcher` (`gemini-3.1-flash-lite`), followed by 1 rebuttal round each, a **Debate Moderator**, and the **Research Judge**.
   - **Claim & Passage Citation Verification**: Server validates structured JSON, retries once on malformed schema, verifies `citedPassage` against frozen document excerpts (`passageVerified`), rejects unknown evidence IDs, marks uncited factual claims `UNSUPPORTED`, and clamps manipulated or insufficient-evidence forecasts.
5. **Screener-Style Stock Report, Quick Audit & Multi-Stock Comparison (`server/routes/pulseApi.js`, `server/services/stockCompare.js`)**
   - **Full Research Desk Hub (`/api/analysis/run`)**: Screener-style 8-cell Key Ratios strip (Day H/L, 52W H/L, 20D Return, vs NIFTY 50, RSI-14, 20D Volatility, Beta / Max DD, Paper Action), 6-analyst cited passages, 2-round cross-model debate, immutable forecast ledger, and stress-tested paper portfolio plan.
   - **Judge Live Feed & Atomic Shock Re-Run**: Judges can submit breaking headlines, rumours, poisoned prompt-injection URLs, or Market Shock scenarios and atomically re-run the pipeline inside a single serverless invocation (`submittedFeedItem` + sync hydrated bundle).
   - **Multi-Stock Comparison (`/api/compare`)**: Cross-model adversarial comparison across 2–5 NSE tickers (`Quant Matrix` + `Bull Portfolio Advocate` vs `Bear Portfolio Skeptic` + `Portfolio Judge`).
   - **Quick Trade Audit (`/api/analyze`)**: Cross-model Bull vs Bear trade review with Screener-style deterministic `tradeReport` (Posture, Entry, Hard Stop, Target Band, Suggested Shares, Risk/Reward) and live quant snapshot.
   - **Plain-Language English + Hindi (`हिन्दी`) & Voice Playback**: All three AI analysis views (`Research Desk`, `AI Analyzer`, `Compare Stocks`) include an `EN | हिन्दी` language switch and Web Speech API (`en-IN` / `hi-IN`) voice readout.

---

## Stack, Models & Disclosures

- **Frontend**: React 19 (JavaScript `.jsx` only — no TypeScript), Tailwind CSS v4, custom SVG charts & Three.js WebGL stage.
- **Backend**: Node.js 22 + Express (JavaScript `.js` only — no TypeScript), built-in `node:sqlite`, Vercel serverless entry (`api/index.js`, `vercel.json`).
- **Deterministic Analytics & Risk**: Python 3.11 (`analytics/engine.py`, `analytics/risk.py`) with verified JS serverless fallback (`server/services/quantFallback.js`).
- **AI Provider & Models**: Server-side `@google/genai` SDK using `gemini-4-hydrogen` (primary / Bull advocate / Judge) and `gemini-3.1-flash-lite` (challenger / Bear advocate / fallback). Fails cleanly (`503 GEMINI_KEY_MISSING`) rather than faking AI responses when `GEMINI_API_KEY` is absent.
- **AI Coding Assistant Disclosure**: Built and audited with assistance from the Google AI Studio Build coding agent.

---

## Deterministic vs. LLM-Generated Boundaries

- **100% Deterministic (Python / Node)**: Quote normalization, delay & freshness classification, 52W range, returns, volatility, SMAs, RSI-14, volume anomaly, max drawdown, beta, corporate-action checks, SHA-256 hashing, SSRF & domain-trust validation, HTML/Unicode/base64 injection sanitization, claim-citation & passage verification, portfolio weights, hard-stop & share-sizing plans, stress-test drawdown, and Brier scores.
- **LLM-Generated (Server-Side Gemini)**: Qualitative synthesis across the 6 analyst personas, Bull vs Bear cross-model theses & rebuttals, Moderator synthesis, and Research Judge plain-language English/Hindi summaries and outperformance probability (strictly subject to server-side evidence sufficiency and manipulation guardrails).

---

## Setup, Deployment & Verification

1. Copy `.env.example` to `.env` and configure `GEMINI_API_KEY` (and optional `STALE_THRESHOLD_SECONDS`, `MODEL_PRIMARY`, `MODEL_FALLBACK`, `MODEL_DEBATE_ALT`).
2. Install dependencies: `npm install`
3. Run development server (serves React + Express API on port 3000): `npm run dev`
4. Build production bundle: `npm run build`
5. Run automated checks:
   - Lint: `npm run lint`
   - Full JS + Python test suites: `npm test`
6. **Vercel Deployment (`vercel.json` / `api/index.js`)**: Configured with `maxDuration: 60`, synchronous hydrated pipeline execution, SQLite persistence in `/tmp` for ephemeral Lambda execution, and atomic feed-item ingestion on re-run so judges can test live shocks without cross-Lambda state splits.

---

## Known Limitations & Degraded Modes

- **Market Hours**: Outside NSE cash trading hours (09:15–15:30 IST), exchange quotes naturally exceed the 15-minute `fresh` threshold and are labelled `STALE`. Users explicitly confirm running an analysis against end-of-day/stale baselines.
- **Unadjusted Historical Closes**: NSE Bhavcopy daily closes are unadjusted for splits/bonuses; corporate actions are retrieved separately and surfaced as distortion warnings.
- **Calibration**: Out-of-sample Brier calibration is withheld (`Not enough resolved forecasts`) until at least 10 committed 20-trading-session forecasts resolve.
- **Prompt Injection Defense**: Multi-layer Unicode/entity/base64/JSON-spoof pattern sanitization is paired with `<UNTRUSTED_EVIDENCE_DATA>` structural isolation, strict URL-domain trust classification, and deterministic forecast clamping.
