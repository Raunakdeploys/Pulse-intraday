# SIGNAL//DESK Data Sources & Redistribution Compliance

## 1. Primary Market Data: Official NSE Market Data MCP

- **Documentation**: https://www.nse.in/nse-mcp
- **Endpoints**:
  - CM Market Live MCP: `https://mcp.nseindia.in/cmmkt/mcp` (tools: `cm_get_equity_stocks`, `cm_get_live_indices`)
  - Bhavcopy Historical MCP: `https://mcp.nseindia.in/bhavcopy/cm/mcp` (tools: `get_stock_history`, `get_index_history`, `get_corporate_actions`, `get_market_breadth`, `search_symbols`)
- **Authentication**: Public, no API key required.
- **Freshness & Semantics**:
  - NSE CM Market Live runs on an approximate **1–3 minute delayed buffer** during NSE market hours (09:15–15:30 IST) and serves the latest market-close timestamp outside trading hours.
  - SIGNAL//DESK **never** labels this feed "real-time". Every observation stores `sourceTimestamp` (converted from IST to UTC), `receivedAt`, `delaySeconds`, and classifies freshness against a configurable `STALE_THRESHOLD_SECONDS` (default 900s).
  - Historical Bhavcopy daily OHLCV closes are **unadjusted** for corporate actions; `get_corporate_actions` is fetched separately and cross-checked by `analytics/engine.py` to flag corporate-action price distortions.
- **Terms**: Research, personal, and educational use; SEBI disclaimer preserved.

## 2. Secondary Fallback: Yahoo Finance Chart API

- **Endpoints**: `https://query1.finance.yahoo.com/v8/finance/chart/{SYMBOL}.NS` and `%5ENSEI`
- **Role**: Delayed/historical reference fallback only when NSE MCP is unreachable or circuit-broken. Always labelled `YAHOO_FINANCE_FALLBACK` (`quality: partial`).

## 3. Excluded Feed: Upstox API

- **Policy Reference**: https://upstox.com/developer/api-documentation/api-usage-policy/
- **Decision**: Upstox market data terms restrict display to the account holder's private use and do not authorize public redistribution in a judge-facing web dashboard. Excluded by design.

## 4. News & Company Evidence

- **NSE Corporate Actions**: Direct primary exchange disclosures from NSE Bhavcopy MCP.
- **Cited News**: Google News RSS (`news.google.com/rss/search`, India locale) retaining publisher name, headline, publication timestamp, retrieval timestamp, canonical URL, and SHA-256 content hash.
- **User-Submitted URLs**: Fetched strictly through an SSRF-guarded server fetcher (`server/security/guard.js`) and scanned for prompt injection and unverified-rumour signals before entering the shared evidence packet.
