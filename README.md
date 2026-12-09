# SIGNAL//DESK — Less noise. More evidence.

**SIGNAL//DESK** is an autonomous, evidence-first AI research desk for Indian equities (NSE). It fetches permitted market observations, computes deterministic quantitative metrics in Python, coordinates four independent analyst agents and a Research Judge over a shared immutable evidence packet, commits versioned 20-trading-session forecasts against NIFTY 50, defends against unverified rumours and prompt injections, and sizes a virtual paper portfolio under hard deterministic risk limits.

> **Research & Educational Simulation Only:** SIGNAL//DESK is not SEBI-registered investment advice. It executes paper portfolio simulations only—there is no brokerage integration, no real order execution, no real money, and no promised returns.

---

## Architecture & Data Flow

1. **Market Data Adapter (`server/providers/marketData.js`)**
   - Fetches near-live delayed equity & NIFTY 50 quotes via the official **NSE Market Data MCP** (`https://mcp.nseindia.in/cmmkt/mcp`) and historical OHLCV + corporate actions via **NSE Bhavcopy MCP** (`https://mcp.nseindia.in/bhavcopy/cm/mcp`), with Yahoo Finance (`YAHOO_FINANCE_FALLBACK`) strictly as a labelled fallback and an explicit labelled demo fixture only when requested.
   - Records raw payload, normalized observation, SHA-256 hash, `sourceTimestamp`, `receivedAt`, `delaySeconds`, and `freshness` (`fresh`, `delayed`, `stale`, `unknown`). Forecasts never silently run on stale data without explicit acknowledgement.
2. **Evidence Vault & Security Guard (`server/security/guard.js`, `server/services/evidence.js`)**
   - Deduplicates evidence by canonical URL and SHA-256 content hash while preserving conflicting directional evidence.
   - SSRF-safe URL fetching blocks loopback/private/link-local/metadata IPs, revalidates redirects, enforces 512 KB size limits, sanitizes HTML, and flags prompt injections (`quarantined_injection`) and unverified hype (`unverified_rumour`).
3. **Deterministic Analytics & Risk (`analytics/engine.py`, `analytics/risk.py`)**
   - Pure Python 3.11 deterministic calculations for returns, annualized volatility, SMA-20/50, 14-day Wilder RSI, volume anomaly, max drawdown, NIFTY 50 excess return, beta, corporate-action distortion warnings, position sizing, hard limit enforcement, and stress tests.
4. **Multi-Agent Research & Judge (`server/agents/researchDesk.js`)**
   - Runs **Fundamental Analyst**, **Quant Analyst**, **Skeptic & News Analyst**, and **Manipulation Sentinel** in parallel over `<UNTRUSTED_EVIDENCE_DATA>` + trusted quant metrics, followed by the **Research Judge**.
   - Server validates structured JSON, retries once on malformed output, marks uncited factual claims `UNSUPPORTED`, and prevents unverified rumours or quarantined injections from moving the committed forecast.
5. **Immutable Forecast Ledger & Paper Portfolio (`server/services/forecastLedger.js`, `server/db/database.js`)**
   - Persists every run, agent report, forecast version, paper portfolio snapshot, and audit event in SQLite (`node:sqlite`).

---

## Stack & Language Declarations

- **Frontend**: React 19 (JavaScript `.jsx` only — no TypeScript), Tailwind CSS v4, custom responsive SVG charts, Server-Sent Events (`EventSource`).
- **Backend**: Node.js 22 + Express (JavaScript `.js` only — no TypeScript), built-in `node:sqlite`.
- **Deterministic Analytics & Risk**: Python 3.11 (`analytics/engine.py`, `analytics/risk.py`).
- **AI Provider & Models**: Server-side `@google/genai` SDK using `gemini-4-hydrogen` (primary) and `gemini-3.1-flash-lite` (fallback).
- **AI Coding Assistant Disclosure**: Built with assistance from Google AI Studio Build coding agent.

---

## Deterministic vs. LLM-Generated

- **100% Deterministic (Python / Node)**: Price normalization, delay & freshness classification, returns, volatility, SMAs, RSI-14, volume ratios, drawdown, beta, corporate action checks, SHA-256 hashing, SSRF checks, claim-citation verification, portfolio weights, position sizing, limit enforcement, stress-test losses, and Brier scores.
- **LLM-Generated (Server-Side Gemini)**: Qualitative synthesis of evidence by the 4 analyst personas, counterargument framing, and the Research Judge's plain-language summary, thesis, and proposed probability (subject to server-side evidence sufficiency and manipulation guardrails).

---

## Setup & Verification

1. Copy `.env.example` to `.env` and configure `GEMINI_API_KEY` (and optional `STALE_THRESHOLD_SECONDS`, `MODEL_PRIMARY`, `MODEL_FALLBACK`).
2. Install dependencies: `npm install`
3. Run development server (serves React + Express API on port 3000): `npm run dev`
4. Build production bundle: `npm run build`
5. Run automated tests:
   - JavaScript unit/integration tests: `node --test tests/*.test.js`
   - Python analytics & risk tests: `python3 -m unittest discover -s analytics/tests`

---

## Known Limitations & Degraded Modes

- **Market Hours**: Outside NSE cash trading hours (09:15–15:30 IST), exchange quotes naturally exceed the 15-minute `fresh` threshold and are labelled `STALE`. Users must explicitly confirm running an analysis against end-of-day/stale baselines.
- **Unadjusted Historical Closes**: NSE Bhavcopy daily closes are unadjusted for splits/bonuses; corporate actions are retrieved separately and surfaced as distortion warnings.
- **Calibration**: Out-of-sample Brier calibration is withheld (`Not enough resolved forecasts`) until at least 10 committed 20-trading-session forecasts have resolved.
- **Prompt Injection Defense**: Pattern-based injection detection is paired with structural `<UNTRUSTED_EVIDENCE_DATA>` isolation and deterministic forecast clamping; regex detection alone is never claimed as an infallible defense.
