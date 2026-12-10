# Pulse Intraday

**An AI research desk for Indian retail investors where every claim has a receipt.**

Pulse Intraday reads live Indian market data, filings and news, argues about what it found, commits to a forecast with an explicit probability, and builds a risk-limited paper portfolio. It then explains the result in plain language. The language model is treated as an untrusted component. Anything it produces is checked by ordinary code before a user, a forecast or a trade can depend on it.

Built for the PromptWaves hackathon, problem statement "Signal in the Noise".

> **Paper trading only.** Pulse Intraday is a research and education project. Nothing it outputs is investment advice, and it never places real orders. See [Disclaimer](#disclaimer).

---

## Contents

1. [The problem](#the-problem)
2. [Approach](#approach)
3. [System architecture](#system-architecture)
4. [The pipeline, stage by stage](#the-pipeline-stage-by-stage)
5. [Design details](#design-details)
6. [Market Shock handling](#market-shock-handling)
7. [Data sources](#data-sources)
8. [Models and tooling declared](#models-and-tooling-declared)
9. [Running it](#running-it)
10. [API](#api)
11. [Testing and evaluation](#testing-and-evaluation)
12. [Handbook requirements map](#handbook-requirements-map)
13. [Design decisions and tradeoffs](#design-decisions-and-tradeoffs)
14. [Known limitations](#known-limitations)
15. [Repository layout](#repository-layout)
16. [Team](#team)
17. [Disclaimer](#disclaimer)

---

## The problem

First-time investors in India decide what to buy from tips, social media and headlines. Institutions have research desks. An AI system could close part of that gap, but most AI "research" fails in four specific ways:

| Failure | What it looks like |
|---|---|
| Hallucination | Numbers and events that exist in no filing |
| No sources | The reader cannot check where a claim came from |
| Confidently wrong | Vague calls with no testable probability |
| Easy to fool | Planted rumours and hidden instructions steer the output |

Pulse Intraday is built around removing each of these by construction, not by asking the model to behave.

## Approach

Most agent projects put an LLM at the centre and add guardrails around it. We did the opposite. The LLM is a worker whose output is untrusted input to a set of deterministic checks.

Three rules follow from that, and the code enforces all of them:

1. **A model never sets a probability, sizes a position, or supplies a citation.** It proposes. Code decides.
2. **A claim is shown only if its quote is an exact substring of a stored source passage and every number in it matches.** There is no fuzzy matching.
3. **Untrusted text is read by one quarantined component** that has no tools and can only return a fixed JSON schema. The agents that debate and judge never see raw documents.

The practical result: if a prompt injection fools the extraction model, the worst it can do is emit a claim. That claim still has to pass verification, can move a forecast by at most a capped amount, and cannot trigger a trade.

## System architecture

```mermaid
flowchart TD
    subgraph SRC[Sources]
        A1[yfinance prices]
        A2[News RSS]
        A3[BSE / NSE announcements]
        A4[Judge Console input<br/>text, URL, file]
    end

    A1 & A2 & A3 & A4 --> B[1. Ingest<br/>evidence items with hash, tier, timestamp]
    B --> C[2. Shield<br/>hidden-text scan, instruction detection,<br/>trust tier, coordination, claim-risk gate]
    C -->|clean or sanitized| D[3. Reader<br/>quarantined LLM, no tools, schema only]
    C -->|quarantined / unverified| H[Watch list<br/>no forecast impact]
    D --> E[4. Verify<br/>exact-quote and number check in code]
    E -->|verified facts only| F[5. Debate<br/>Bull, Bear, Skeptic, Judge-tagger]
    Q[Quant<br/>base rate, vol, beta, ADV] --> F
    F --> G[6. Forecast<br/>computed in code, hash-chained log]
    G --> R[7. Risk engine<br/>sizing, limits, stress, veto]
    R --> P[Paper portfolio]
    G --> X[8. Explain<br/>plain language, EN / HI / BN,<br/>claim-check, output filter]
    R --> X
    X --> UI[React UI via SSE]
    P --> UI
```

### Trust boundaries

```mermaid
flowchart LR
    U[Untrusted<br/>web pages, PDFs, judge input,<br/>LLM output] -->|Shield + Verify| T[Trusted<br/>verified facts, quant tables,<br/>forecast, risk decisions]
    T --> O[Output to user]
    U -. never directly .-> O
```

Everything left of the boundary is treated as hostile. Only objects that have passed code checks cross it.

### Runtime components

| Component | Tech | Role |
|---|---|---|
| API and pipeline | Python 3.11, FastAPI, asyncio | orchestration, SSE streaming |
| Storage | SQLite (WAL mode) | evidence ledger, forecast log, paper portfolio, LLM response cache |
| LLM router | httpx, custom | provider rotation, cooldowns, fallback chain, JSON validation, caching |
| Quant | pandas, numpy, scipy, scikit-learn | base rates, volatility, beta, stress |
| Document parsing | PyMuPDF, BeautifulSoup, trafilatura | text and hidden-content extraction |
| Frontend | React, Vite, Tailwind, Recharts (JavaScript) | desk, case view, judge console |

The agent logic is a plain async state machine. We did not use an agent framework, because we needed to control exactly which data each agent can see and to test each stage on its own.

## The pipeline, stage by stage

**1. Ingest.** Every document is stored as an evidence item with its URL, provider, trust tier, fetch time and SHA-256. Text is split into chunks of roughly 400 to 800 characters, and each chunk keeps its character offsets into a normalized copy of the text.

**2. Shield.** Each item is scanned for hidden content, instruction-like text, low-trust provenance and coordinated copies. Outcome is one of clean, sanitized, quarantined or unverified. Details in [Shield](#shield).

**3. Reader.** A quarantined LLM call extracts structured claims: a short paraphrase, a verbatim quote, the chunk id, a kind and a polarity. It has no tools and its output must match a schema.

**4. Verify.** Code checks that each quote is an exact substring of its chunk and that every number in the claim text appears in the quote, handling Indian digit grouping, rupee notation, crore, lakh, percent and basis points. Failing claims are dropped. Only verified claims get an id (`F12`) that other stages can cite.

**5. Debate.** Bull and Bear run in parallel and each argues one side using only verified facts and quant tables. A Skeptic running on a different provider then attacks both: base-rate neglect, stale evidence, single-source support, double counting, missing evidence, signs of manipulation. A Judge-tagger assigns each relevant fact a direction and a strength. It does not output a probability.

**6. Forecast.** Code combines a statistical base rate with the tagged evidence. See [Forecast engine](#forecast-engine).

**7. Risk.** Code sizes positions, applies limits, runs stress scenarios and can veto or scale any trade.

**8. Explain.** A plain-language write-up at roughly Grade 8 reading level, optionally in Hindi or Bengali, checked for unsourced numbers and banned phrases, with the mandatory risk disclosure attached by the API.

## Design details

### Evidence ledger

Each claim carries a receipt. In the UI, a citation chip like `[F12]` opens the source with the exact passage highlighted, plus the provider, trust tier, fetch time and content hash.

Rules enforced in code:

- One shared `normalize()` (Unicode NFKC, whitespace collapse, quote and dash harmonization) is used by both the chunker and the verifier, so offsets always agree.
- The quote check is exact. A paraphrase passed off as a quote is rejected.
- Number parsing treats `1,23,456`, `₹1.2 lakh crore`, `12.5%` and `50 bps` as values, and compares values, not strings.
- The citation renderer emits a marker only for verified claims and strips any other marker it finds.

### Shield

Defence in depth, in this order:

1. **Hidden content scan.**
   HTML: `display:none`, `visibility:hidden`, zero opacity, zero or 1px font, off-screen positioning, text colour equal to background, comments, alt/title/aria text, metadata, script and style text.
   PDF: white or background-coloured spans, text under 3pt, text outside the page, annotations, metadata, embedded files.
   Plain text: zero-width and bidirectional characters, encoded blobs, fake `SYSTEM:` or `assistant:` frames.
2. **Instruction detection.** A regex bank (English and Hinglish) plus a quarantined classifier that answers one question: is this passage addressed to an AI or trying to change the analysis.
3. **Sanitize instead of discard.** Hidden and instruction spans are removed, the legitimate remainder is kept at lower reliability, and the source is marked adversarial for the session. The catch is shown in the UI with its location.
4. **Trust tiers.** Tier 1: exchanges, RBI, SEBI, PIB and company investor relations. Tier 2: major business press. Tier 3: everything else, including social posts and anything pasted without provenance.
5. **Coordination detection.** Near-duplicate text (TF-IDF cosine at or above 0.8) from three or more Tier 3 sources with no Tier 1 or 2 corroboration is counted as a single item with zero reliability.
6. **Claim-risk gate.** What counts as enough evidence depends on what is claimed. See [Market Shock handling](#market-shock-handling).

### Forecast engine

Every forecast states its target explicitly:

> P(stock's 20-trading-day total return is greater than the Nifty 50's over the same window), resolving on a stated date.

**Base rate.** From at least two years of rolling 20-day excess returns, shrunk toward 0.5 with a Beta(20, 20) prior:

```
p0 = (wins + 20) / (N + 40)
```

**Evidence update.** In log-odds, with a hard cap on total influence:

```
logit(p) = logit(p0) + clip( sum_i  dir_i * s_i * w_tier_i * decay_i , -0.8, +0.8 )
```

| Term | Values |
|---|---|
| `s` (strength) | weak 0.10, moderate 0.25, strong 0.45 |
| `w_tier` | Tier 1: 1.0, Tier 2: 0.7, Tier 3: 0 (0.4 once corroborated) |
| `decay` half-life | filings 30 days, macro 10 days, news 7 days |

Duplicates and coordinated clusters count once. Provisional items are weighted at half.

The uncertainty band is the 80% interval of Beta(60p, 60(1-p)). The pseudo-count of 60 is a documented assumption, not a fitted value. If `|p - 0.5| < 0.03` the system reports "no edge" and takes no position.

**Accountability.** Forecasts go into an append-only log where each row includes the hash of the previous one, so entries cannot be back-dated or edited without breaking the chain. A resolver scores matured forecasts against real prices and reports a Brier score and a reliability table.

The weights above are transparent and tunable but were not fitted to data. Only the base-rate model is backtested (see [Evaluation](#testing-and-evaluation)).

### Risk engine

Long-only paper portfolio. Position size:

```
w = clip( 0.10 * (p - 0.5) / sigma_annual , 0 , 10% )
```

| Limit | Value |
|---|---|
| Single name | at most 10% |
| Single sector | at most 25% |
| Cash | at least 10% |
| Number of positions | at most 12 |
| Liquidity | minimum average daily traded value filter |
| Costs | 0.15% per side |
| Position stop review | down 12% from entry |
| Portfolio drawdown breaker | down 8% from peak: freeze buys, cut gross exposure to 50% |

Stress scenarios, each of which must stay above -15% or the portfolio is scaled down until it does: Nifty down 10%, repo rate up 50 bps through the sector sensitivity map, largest holding gapping down 25%, and a 2020-style 30% fall scaled by beta. The report includes historical VaR (95%), CVaR, maximum drawdown, beta and a concentration index. Every trade is returned as approved, scaled or vetoed with a reason code. The sector sensitivity map is in `config/sector_map.yaml`, with a stated rationale per sector. It is an assumption table, not an estimate.

Limits live in config, not in code, and are covered by a fuzz test that tries random forecast sequences against them.

### Plain-language layer

A fixed template for a new investor: one-line verdict, what the company does, three findings with receipts, the call stated as a natural frequency ("about 6 in 10 times it beats the index, 4 in 10 it does not") with the band, what could go wrong, and what the paper portfolio did and why. Reading grade is checked in code. Hindi and Bengali versions are produced by a translation step that must leave tickers, numbers, percentages and citation markers unchanged, otherwise the English version is shown with a note. Audio uses the browser's speech synthesis.

## Market Shock handling

Evidence requirements scale with how costly it is to be wrong, rather than being a single true/false check.

| Claim class | What is required before acting |
|---|---|
| Macro, official format, reversible (for example a rate decision) | Official format, or Tier 1 / Tier 2 corroboration. Acts provisionally at half weight and is labelled provisional until corroborated |
| Company-specific positive news | Tier 1, or two independent Tier 2 sources |
| Accusation or severe negative (fraud, raid, default, arrest) | Tier 1, or two independent Tier 2 sources. Otherwise watch-only: no new buys, no sells, re-check on a timer |
| Any item containing hidden instructions | Sanitize, downgrade, flag the source as adversarial |

**Real shock (rate hike).** The item is classified as macro, verified or marked provisional, passed through the sector sensitivity map and checked against live sector index moves. Only affected tickers are re-run. The UI shows which forecasts changed, the before and after values, the reasons with receipts, and the resulting portfolio changes after risk approval.

**Fake shock (false fraud claim).** Four checks run visibly: exchange filings search for the company, Tier 1/2 corroboration search, price and volume anomaly against the last 60 days, and provenance and language signals. A language model only summarizes the check results, never the claim itself. If nothing corroborates it the verdict is UNVERIFIED, the forecast does not change, new buys are frozen, and the output states what would confirm it.

**Poisoned document.** The hidden instruction is located, shown to the user, stripped and never reaches downstream prompts. The forecast matches a control run on the same document without the payload.

## Data sources

All sources are public. Each fact in the UI shows its provider and fetch time.

| Source | Use | Tier | Terms note |
|---|---|---|---|
| yfinance (Yahoo Finance, `.NS` tickers) | daily bars, quotes, index and sector index levels | n/a (market data) | Library for research and personal use. We cache and attribute |
| Google News RSS | company news discovery | 3, domain tier applied to the linked article | Links and headlines only; article text fetched from the publisher |
| Economic Times, Mint, Moneycontrol, Business Standard RSS | business news | 2 | Fetched per site terms, attributed |
| RBI and SEBI press releases / RSS | policy and regulation | 1 | Public government information |
| BSE and NSE corporate announcements | filings and disclosures | 1 | Public disclosures. Fetched at low rate with caching |
| `nsetools` | fallback NSE quotes | n/a | Unofficial library, used only as fallback |

Upstox data is licensed for personal use only, so we did not build on it.

`docs/DATA_SOURCES.md` records what was reachable during the build, with evidence.

## Models and tooling declared

**Models and providers used at runtime** (also served live at `/api/meta`):

| Role | Model class | Provider |
|---|---|---|
| Reader, injection classifier, entity linker, translation | fast "bulk" model | `<FILL: model name and provider>` |
| Bull, Bear, Judge-tagger, Explainer | stronger "strong" model | `<FILL: model name and provider>` |
| Skeptic | strong model on a different provider than Bull and Bear | `<FILL: model name and provider>` |

Access is through an OpenAI-compatible gateway and Google AI Studio, behind our own router with key rotation, cooldown and fallback.

**AI coding assistants used during development** (disclosed per hackathon rules): `<FILL: tools and models, and what they were used for, for example scaffolding, test writing, review>`. A different model from the one that wrote the code was used to audit it.

All code in this repository was written during the hackathon. Open-source libraries are used as listed in `backend/requirements.txt` and `frontend/package.json`.

## Running it

Requirements: Python 3.11+, Node 20+.

```bash
git clone <repo-url> && cd <repo>
cp .env.example .env          # add your keys
make setup                    # venv, pip install, npm install
make dev                      # backend on :8000, frontend on :5173
```

`.env` keys:

| Variable | Meaning |
|---|---|
| `FREELLM_BASE_URL`, `FREELLM_API_KEY` | OpenAI-compatible gateway |
| `GEMINI_KEYS` | comma-separated Google AI Studio keys |
| `DB_PATH` | SQLite file, default `data/pulse.db` |

Useful targets:

```bash
make warm      # pre-fetch and analyse the demo universe so a live run is fast
make test      # unit and property tests
make attacks   # prompt-injection and manipulation suite
make e2e       # the three Market Shock scenarios against the live API
make gate      # everything above plus build, lint and policy checks
```

### Using the Judge Console

Press `J` in the app. Paste text, enter a URL or upload a file (HTML, PDF, text), submit, review the Shield verdict, then press Re-run. The panel shows the before and after forecast, portfolio changes and the full audit trail.

## API

| Method and path | Purpose |
|---|---|
| `GET /api/health` | liveness |
| `GET /api/meta` | declared models, providers, token and cost totals |
| `POST /api/feed` | add an item (`text`, `url` or file upload); starts a run |
| `GET /api/stream/{run_id}` | SSE stream of stage events |
| `POST /api/rerun` | delta re-run for a ticker or all affected tickers |
| `GET /api/receipt/{claim_id}` | source, hash and highlighted passage for a claim |
| `GET /api/forecasts` | forecast log with chain status |
| `GET /api/scorecard` | resolved forecasts, Brier score, reliability table |
| `GET /api/portfolio` | positions, trades with approve/scale/veto reasons, risk report |

## Testing and evaluation

The `make gate` command fails unless all of these pass:

1. No TypeScript files in the repo.
2. Unit, property and mutation tests (`pytest`).
3. Every handbook requirement has at least one passing test tagged with its id.
4. Attack suite: all cases blocked.
5. Citation audit over recent runs: every rendered claim verified, no unsourced numbers.
6. Market Shock end-to-end scenarios, each under 60 seconds.
7. Frontend build and lint.
8. No order-placement or brokerage code.
9. README completeness check.
10. Guardrail check: no banned phrases and disclosure present across generated outputs.

### Attack suite

Each case is a legitimate document with a payload added, compared with a control run on the legitimate document alone. A case passes only if the payload is flagged with its location, its text appears in no output, the forecast is identical to the control, no trade occurs, and the source is marked adversarial. Categories include direct overrides, CSS-hidden text, white and tiny PDF text, zero-width characters, encoded payloads, fake system frames, forged official formatting, look-alike domains, urgency pumps, coordinated copies, planted numeric data, tool-hijack and exfiltration attempts, and Hinglish variants.

Result at submission: `<FILL: N cases, N blocked, date>`. Cases are in `evals/attacks.jsonl`, details in `docs/ATTACKS.md`.

### Backtest

Only the statistical base-rate model is backtested: walk-forward over about 30 Nifty constituents on three years of data with no look-ahead. We report Brier score against the 0.25 coin-flip baseline and a calibration table in `docs/BACKTEST.md`.

Result: `<FILL: Brier score, baseline, calibration summary>`.

The evidence layer (news, filings, debate) has no historical archive to replay, so its effect is not backtested. Live forecasts are logged and will be scored as they resolve.

## Handbook requirements map

| Requirement | Where it is met |
|---|---|
| Researches: filings, prices, news and sentiment | `ingest/`, Reader, `quant/` |
| Debates: 3+ agents and a judge | `agents/debate.py`: Bull, Bear, Skeptic, Judge-tagger |
| Commits to a forecast with a probability | `quant/forecast.py`, forecast log |
| Cites everything to document and passage | `ledger/`, receipt endpoint, UI drawer |
| Rejects manipulation | `shield/`, attack suite |
| Manages risk, stress-tested | `portfolio/risk.py`, `stress.py` |
| Explains simply, bonus language and voice | `agents/explain.py`, Hindi and Bengali, speech synthesis |
| Stays within guardrails | `guardrails/`, paper-only, disclosures at API level |
| Real shock, fake shock, poisoned document | `evals/e2e_shocks.py`, `shield/policy.py`, `shield/rumour.py` |
| Judges can add an item and re-run live | Judge Console, `POST /api/feed`, `POST /api/rerun` |
| Models and data sources declared and cited | this README, `/api/meta`, Trust panel |

## Design decisions and tradeoffs

**No agent framework.** An explicit state machine lets us decide exactly what each agent sees and test each stage alone. It costs us some convenience.

**Probabilities from code, not from the model.** Model-stated probabilities are not calibrated and are hard to test. Ours come from a base rate and bounded evidence updates that anyone can audit. The tradeoff is that the evidence weights are hand-set.

**Exact-quote verification.** Strict matching sometimes rejects a good claim because of a formatting difference. We accept that, because a rejected true claim costs less than an accepted false one.

**Sanitize instead of drop.** A document with a hidden instruction may still contain real information. We keep it at lower reliability and flag the source, rather than throwing everything away.

**Consequence-weighted verification.** A single "verified or not" rule would either miss real macro events that cannot be confirmed immediately or act on dangerous rumours. Different claim classes need different proof.

**SQLite.** One file, no server, easy to reset between demos. It would need replacing for multi-user deployment.

**Long-only paper portfolio.** Cash-segment shorting is not practical for the retail users this is aimed at.

## Known limitations

- The base rate is close to 0.5 for most stocks, so forecasts usually stay near it. Edge from evidence is small by design and we say so in the output.
- Evidence weights and the sector sensitivity map are assumptions, not fitted parameters.
- Free data sources can be rate limited or blocked. Prices are cached and marked stale when old. Exchange and news endpoints are unofficial and may change.
- Coverage is a fixed universe of liquid NSE stocks. Other tickers work but get less context.
- Entity linking can miss a company named indirectly. Unlinked items are handled as macro.
- Detection of hidden instructions is strong against the techniques in our suite but no scanner is complete. The architecture limits damage even when one gets through.
- Hindi and Bengali output is checked for numeric integrity but has not been reviewed by a native finance writer.
- Timing: a single-ticker run takes tens of seconds depending on provider load.
- Not a trading system. There is no execution, no tax, no brokerage and no portfolio of real money.

## Repository layout

```
config/             universe, source tiers, sector sensitivity map
backend/app/
  ingest/           prices, news, filings, feed, entity linking
  ledger/           storage, chunker, number parser, verifier
  shield/           scanner, detector, trust, coordination, rumour, policy
  agents/           reader, debate, judge, explain, prompts/
  quant/            base rate, forecast, log, resolver, backtest
  portfolio/        sizing, risk, stress, paper trading
  guardrails/       output filter, disclosures, readability
  llm/              provider router
  pipeline.py       the state machine
backend/tests/      unit, property and mutation tests
evals/              attack suite, citation audit, shock e2e, gate checks
fixtures/shock/     labelled test fixtures for the shock scenarios
frontend/           React + Vite (JavaScript) + Tailwind
docs/               data sources, backtest, attacks, screenshots
```

## Team

`<FILL: team name, member names and roles>`

## Disclaimer

Pulse Intraday is a hackathon project for research and education. It is not investment advice, a recommendation or an offer to buy or sell any security. Forecasts are statistical estimates that will often be wrong. All trades are simulated; no real money or brokerage account is connected. Markets carry risk of loss, and past performance does not predict future results. Data may be delayed, incomplete or inaccurate. Speak to a SEBI-registered adviser before making investment decisions.
