export const GLOSSARY_TERMS = [
  {
    key: 'RSI',
    aliases: ['RSI-14', 'Wilder RSI-14', 'RSI'],
    term: 'RSI',
    fullName: 'Relative Strength Index (14-Day Wilder)',
    category: 'Momentum',
    whatIsIt:
      'A bounded momentum oscillator (0 to 100) comparing average upward price closes to average downward price closes over 14 trading sessions.',
    simpleMeaning:
      'Measures how fast and consistently a stock has been moving up or down recently. Above 70 often indicates stretched buying; below 30 suggests heavy selling.',
    formula: 'RSI = 100 − [100 / (1 + Avg Gain / Avg Loss)] over 14 sessions (Wilder smoothing).',
    whyCare:
      'Helps avoid chasing a stock right after an extreme short-term sprint, or spotting when selling pressure may be cooling off.',
  },
  {
    key: 'MACD',
    aliases: ['MACD'],
    term: 'MACD',
    fullName: 'Moving Average Convergence Divergence (12, 26, 9)',
    category: 'Trend & Momentum',
    whatIsIt:
      'The difference between a 12-session and 26-session Exponential Moving Average, compared against a 9-session signal EMA.',
    simpleMeaning:
      'Shows whether short-term price speed is accelerating above or slowing below the medium-term trend.',
    formula: 'MACD Line = EMA(12) − EMA(26); Signal = EMA(9) of MACD; Histogram = MACD − Signal.',
    whyCare:
      'Positive or rising MACD histograms confirm strengthening upward momentum, while negative crossovers warn that trend strength is fading.',
  },
  {
    key: 'SMA',
    aliases: ['SMA', 'SMA-20', 'SMA-50'],
    term: 'SMA',
    fullName: 'Simple Moving Average',
    category: 'Trend',
    whatIsIt:
      'The unweighted arithmetic mean of closing prices over a fixed lookback window (such as 20 or 50 trading sessions).',
    simpleMeaning:
      'A smoothed trend line showing the average price investors paid over the past month (20 sessions) or quarter (50 sessions).',
    formula: 'SMA(N) = (Close₁ + Close₂ + … + Closeₙ) / N.',
    whyCare:
      'Stocks trading above their SMA-20 and SMA-50 are generally in healthier uptrends; falling below them often signals weakening support.',
  },
  {
    key: 'EMA',
    aliases: ['EMA', 'EMA-20'],
    term: 'EMA',
    fullName: 'Exponential Moving Average',
    category: 'Trend',
    whatIsIt:
      'A weighted moving average that applies exponentially higher weight to the most recent closing prices.',
    simpleMeaning:
      'Like an SMA, but reacts faster to recent price changes so you spot new trend turns earlier.',
    formula: 'EMAₜ = Closeₜ × k + EMAₜ₋₁ × (1 − k), where k = 2 / (N + 1).',
    whyCare:
      'Helps compare whether recent price action is pulling away from or slipping under its short-term baseline.',
  },
  {
    key: 'Relative volume',
    aliases: ['Relative volume', 'Volume Ratio', 'RVOL'],
    term: 'Relative volume',
    fullName: 'Relative Volume vs 20-Session Average',
    category: 'Participation',
    whatIsIt:
      'The latest session’s traded share volume divided by the rolling 20-session average daily volume.',
    simpleMeaning:
      'Tells you how busy today’s trading was compared to a normal day. 1.0× is normal; 2.0× is twice the usual crowd.',
    formula: 'Relative Volume = Latest Session Volume / Mean Volume of Prior 20 Sessions.',
    whyCare:
      'Big price moves on high volume carry stronger conviction from large institutions; moves on low volume are easier to reverse.',
  },
  {
    key: 'Beta',
    aliases: ['Beta', 'Beta vs NIFTY 50'],
    term: 'Beta',
    fullName: 'Market Sensitivity (Beta vs NIFTY 50)',
    category: 'Risk',
    whatIsIt:
      'The covariance of the stock’s daily returns with NIFTY 50 daily returns divided by the variance of NIFTY 50 returns.',
    simpleMeaning:
      'Shows how jumpy the stock is compared to the overall market. A Beta of 1.2 means when NIFTY moves 1%, this stock typically moves about 1.2%.',
    formula: 'Beta = Cov(R_stock, R_NIFTY50) / Var(R_NIFTY50).',
    whyCare:
      'High-Beta stocks amplify both market rallies and market sell-offs, requiring tighter position sizing.',
  },
  {
    key: 'Volatility',
    aliases: ['Volatility', '20D Volatility', 'Annualized Volatility'],
    term: 'Volatility',
    fullName: 'Annualized Price Volatility',
    category: 'Risk',
    whatIsIt:
      'The standard deviation of daily percentage returns scaled by √252 trading sessions per year.',
    simpleMeaning:
      'Measures how bumpy the stock’s daily ride is. Low volatility feels steadier; high volatility means wider daily swings.',
    formula: 'Annualized Volatility = StdDev(Daily Returns) × √252.',
    whyCare:
      'Higher volatility widens the risk of hitting a stop-loss on normal noise, so our risk engine automatically sizes volatile stocks smaller.',
  },
  {
    key: 'Drawdown',
    aliases: ['Drawdown', 'Max Drawdown', 'Max DD'],
    term: 'Drawdown',
    fullName: 'Peak-to-Trough Drawdown',
    category: 'Risk',
    whatIsIt:
      'The largest percentage decline from a historical high close to a subsequent low close within the observed window.',
    simpleMeaning:
      'Shows the worst drop from a peak you would have sat through if you bought at the top during this period.',
    formula: 'Drawdown = (Trough Close − Prior Peak Close) / Prior Peak Close.',
    whyCare:
      'Protects against underestimating downside pain; portfolio risk caps halt new trades if total drawdown hits 12%.',
  },
  {
    key: 'P/E',
    aliases: ['P/E', 'PE Ratio'],
    term: 'P/E',
    fullName: 'Price-to-Earnings Ratio',
    category: 'Valuation',
    whatIsIt:
      'Current share price divided by trailing or forward Earnings Per Share (EPS).',
    simpleMeaning:
      'How many rupees investors are currently paying for ₹1 of the company’s annual profit.',
    formula: 'P/E = Share Price / Earnings Per Share (EPS).',
    whyCare:
      'A high P/E means investors expect fast future profit growth—leaving less margin for disappointment if earnings slow.',
  },
  {
    key: 'P/B',
    aliases: ['P/B', 'PB Ratio'],
    term: 'P/B',
    fullName: 'Price-to-Book Ratio',
    category: 'Valuation',
    whatIsIt:
      'Market share price divided by net book value (shareholders’ equity) per share.',
    simpleMeaning:
      'Compares the stock’s price tag to the company’s net accounting assets (assets minus liabilities).',
    formula: 'P/B = Share Price / Book Value per Share.',
    whyCare:
      'Especially critical for banks and asset-heavy businesses where balance-sheet book value anchors valuation.',
  },
  {
    key: 'ROE',
    aliases: ['ROE'],
    term: 'ROE',
    fullName: 'Return on Equity',
    category: 'Profitability',
    whatIsIt:
      'Net profit generated over a period divided by average shareholders’ equity, expressed as a percentage.',
    simpleMeaning:
      'Measures how efficiently the company turns shareholders’ money into profit.',
    formula: 'ROE = (Net Profit / Shareholders’ Equity) × 100%.',
    whyCare:
      'Consistently high ROE (often 15%+) without excessive debt signals a durable business moat.',
  },
  {
    key: 'ROA',
    aliases: ['ROA'],
    term: 'ROA',
    fullName: 'Return on Assets',
    category: 'Profitability',
    whatIsIt:
      'Net income divided by total assets on the balance sheet, expressed as a percentage.',
    simpleMeaning:
      'Shows how much profit the company earns from every ₹100 of total assets (including borrowed funds).',
    formula: 'ROA = (Net Profit / Total Assets) × 100%.',
    whyCare:
      'For banks, ROA above 1.0%–1.5% indicates healthy core lending profitability without relying purely on high leverage.',
  },
  {
    key: 'NIM',
    aliases: ['NIM'],
    term: 'NIM',
    fullName: 'Net Interest Margin',
    category: 'Banking Quality',
    whatIsIt:
      'Interest income earned on loans minus interest paid on deposits, divided by average interest-earning assets.',
    simpleMeaning:
      'A bank’s core lending spread—the gap between what it charges borrowers and what it pays depositors.',
    formula: 'NIM = (Interest Earned − Interest Expended) / Average Earning Assets.',
    whyCare:
      'Shrinking NIM signals rising deposit costs or intense loan pricing pressure that can squeeze bank profits.',
  },
  {
    key: 'GNPA',
    aliases: ['GNPA', 'GNPA & NNPA', 'NNPA'],
    term: 'GNPA & NNPA',
    fullName: 'Gross & Net Non-Performing Assets',
    category: 'Banking Asset Quality',
    whatIsIt:
      'GNPA is the percentage of total loans overdue by 90+ days before provisions; NNPA is the unprovided bad-loan share remaining after provisions.',
    simpleMeaning:
      'Shows what fraction of a bank’s loans are going bad (GNPA) and how much remains unprotected after setting aside reserves (NNPA).',
    formula: 'GNPA % = Gross Bad Loans / Gross Advances; NNPA % = (Gross Bad Loans − Provisions) / Net Advances.',
    whyCare:
      'Rising GNPA/NNPA warns of credit stress and future profit hits from loan write-offs.',
  },
  {
    key: 'VaR & CVaR',
    aliases: ['VaR', 'CVaR', 'VaR & CVaR'],
    term: 'VaR & CVaR',
    fullName: 'Value at Risk & Conditional Value at Risk (95% 1-Day)',
    category: 'Tail Risk',
    whatIsIt:
      '95% 1-Day VaR is the 5th-percentile worst historical daily loss threshold; CVaR (Expected Shortfall) is the average loss across all days worse than VaR.',
    simpleMeaning:
      'VaR tells you what a "bad 1-in-20 day" drop looks like; CVaR tells you how bad the average crash day is when things get even worse than that.',
    formula: 'VaR₉₅ = |5th percentile daily return|; CVaR₉₅ = Mean(|returns ≤ −VaR₉₅|).',
    whyCare:
      'Captures tail-risk losses better than average volatility alone so sudden gap-downs do not blow up the paper portfolio.',
  },
  {
    key: 'Relative strength',
    aliases: ['Relative strength', 'RS vs NIFTY'],
    term: 'Relative strength',
    fullName: 'Relative Strength vs Benchmark',
    category: 'Market Comparison',
    whatIsIt:
      'The performance ratio or spread between a stock’s cumulative return and a benchmark index (NIFTY 50) over the same aligned dates.',
    simpleMeaning:
      'Checks whether this stock is actually winning or lagging compared to just owning the overall market.',
    formula: 'Relative Return = Stock Return(T) − NIFTY 50 Return(T) over identical trading dates.',
    whyCare:
      'Even a rising stock can be a poor choice if NIFTY 50 is rising faster with lower risk.',
  },
  {
    key: 'Mean reversion',
    aliases: ['Mean reversion'],
    term: 'Mean reversion',
    fullName: 'Mean Reversion Tendency',
    category: 'Market Behaviour',
    whatIsIt:
      'The statistical tendency for extreme short-term price deviations from a moving average or historical range to drift back toward the mean.',
    simpleMeaning:
      'When a price stretches unusually far above or below its usual average without new news, it often snaps partway back.',
    formula: 'Deviation = (Price − SMA) / SMA or Z-score relative to rolling standard deviation.',
    whyCare:
      'Explains why stretched RSI readings (>70) make new entries riskier unless supported by fresh earnings or volume catalysts.',
  },
  {
    key: 'Benchmark outperformance',
    aliases: ['Benchmark outperformance', 'Outperform NIFTY 50'],
    term: 'Benchmark outperformance',
    fullName: 'Benchmark Outperformance (vs NIFTY 50)',
    category: 'Forecast Target',
    whatIsIt:
      'The event where a stock’s total return over the 20-session horizon exceeds the NIFTY 50 index return over the exact same sessions.',
    simpleMeaning:
      'Did the stock beat India’s main 50-stock index over 4 weeks? Positive excess return means yes.',
    formula: 'Outperformance = (Stock Return₂₀D − NIFTY 50 Return₂₀D) > 0.',
    whyCare:
      'Our Research Judge forecasts the exact probability of beating NIFTY 50 rather than guessing raw price targets.',
  },
];

const TERM_LOOKUP = new Map();
for (const entry of GLOSSARY_TERMS) {
  TERM_LOOKUP.set(entry.key.toLowerCase(), entry);
  TERM_LOOKUP.set(entry.term.toLowerCase(), entry);
  for (const alias of entry.aliases || []) {
    TERM_LOOKUP.set(alias.toLowerCase(), entry);
  }
}

export function lookupGlossaryTerm(name) {
  if (!name) return null;
  return TERM_LOOKUP.get(String(name).trim().toLowerCase()) || null;
}

export function unwrapMetricNumber(val) {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof val === 'object' && val.sufficient && typeof val.value === 'number' && Number.isFinite(val.value)) {
    return val.value;
  }
  return null;
}

export function buildFourQuestionMetrics({ symbol, quote, analytics, riskData }) {
  const m = analytics?.metrics || {};
  const obs = analytics?.observationCount ?? 0;

  const ret20 = m.return20d?.sufficient ? m.return20d.value * 100 : m.returnsPct?.['20d'] ?? null;
  const excess20 = m.benchmarkRelative20d?.sufficient
    ? m.benchmarkRelative20d.value.excessReturn20d * 100
    : m.excessReturnVsNifty20dPct ?? null;
  const rsi14 = unwrapMetricNumber(m.rsi14);
  const volRatio = m.volumeVs20d?.sufficient ? m.volumeVs20d.value.ratio : null;
  const latestVol = m.volumeVs20d?.sufficient ? m.volumeVs20d.value.latestVolume : quote?.volume ?? null;
  const avgVol = m.volumeVs20d?.sufficient ? m.volumeVs20d.value.avg20dVolume : null;
  const vol20 = m.volatility20d?.sufficient ? m.volatility20d.value * 100 : m.annualizedVolatility20dPct ?? null;
  const beta = unwrapMetricNumber(m.betaVsNifty50);
  const maxDd = m.maxDrawdown?.sufficient
    ? m.maxDrawdown.value.drawdown * 100
    : typeof m.maxDrawdownPct === 'number'
      ? Math.abs(m.maxDrawdownPct)
      : null;
  const sma20 = m.sma20?.sufficient ? m.sma20.value.sma : typeof m.sma20 === 'number' ? m.sma20 : null;
  const sma50 = m.sma50?.sufficient ? m.sma50.value.sma : typeof m.sma50 === 'number' ? m.sma50 : null;
  const macdVal = m.macd?.sufficient ? m.macd.value : null;
  const varVal = m.varCvar?.sufficient ? m.varCvar.value : null;

  const list = [];

  // 1. Relative Performance vs NIFTY 50
  list.push({
    id: 'benchmark_outperformance',
    glossaryKey: 'Benchmark outperformance',
    label: '20-Session vs NIFTY 50',
    valueText: excess20 !== null ? `${excess20 >= 0 ? '+' : ''}${excess20.toFixed(2)} pts` : 'Insufficient',
    period: '20 aligned sessions',
    tone: excess20 === null ? 'neutral' : excess20 >= 0 ? 'positive' : 'negative',
    whatIsIt: 'The stock’s 20-session percentage return minus NIFTY 50’s return over the exact same trading dates.',
    whatIsValue:
      excess20 !== null
        ? `${excess20 >= 0 ? '+' : ''}${excess20.toFixed(2)} percentage points (${ret20 !== null ? `${symbol} ${ret20 >= 0 ? '+' : ''}${ret20.toFixed(2)}%` : ''})`
        : `Unavailable (${analytics?.alignedBenchmarkCount ?? 0} aligned dates)`,
    whatDoesItMean:
      excess20 === null
        ? 'Not enough overlapping trading days with NIFTY 50 yet to measure fair outperformance.'
        : excess20 >= 0
          ? `${symbol} beat the NIFTY 50 market index by ${excess20.toFixed(2)}% over the last 4 weeks.`
          : `${symbol} lagged behind the NIFTY 50 index by ${Math.abs(excess20).toFixed(2)}% over the last 4 weeks.`,
    whyShouldICare:
      excess20 === null
        ? 'Without aligned dates, we cannot claim whether the stock is leading or lagging the market.'
        : excess20 >= 0
          ? 'Relative strength shows buyers preferred this stock over the broad index, though durability still depends on volume and fundamentals.'
          : 'Lagging the market means capital parked here recently earned less than a simple index fund unless a turnaround catalyst exists.',
    whatItCannotProve: 'Past 20-day outperformance or lag alone cannot prove the next 20 days will repeat the same trend or deliver positive absolute profits.',
    howCalculated: 'Stock 20D return (%) minus NIFTY 50 20D return (%) on date-matched closing bars.',
  });

  // 2. Relative Volume
  list.push({
    id: 'relative_volume',
    glossaryKey: 'Relative volume',
    label: 'Relative Volume',
    valueText: volRatio !== null ? `${volRatio.toFixed(2)}×` : 'Insufficient',
    period: 'Latest vs 20D avg',
    tone: volRatio === null ? 'neutral' : volRatio >= 1.5 ? 'info' : 'neutral',
    whatIsIt: 'Latest session traded volume divided by the 20-session average daily volume.',
    whatIsValue:
      volRatio !== null
        ? `${volRatio.toFixed(2)}× (${latestVol?.toLocaleString('en-IN')} vs ${avgVol?.toLocaleString('en-IN')} avg)`
        : 'Insufficient non-zero volume baseline',
    whatDoesItMean:
      volRatio === null
        ? 'Volume history is incomplete, so trading participation cannot be compared reliably.'
        : volRatio < 0.75
          ? `About ${Math.round(volRatio * 100)}% of the usual shares changed hands — a quiet session.`
          : volRatio > 1.5
            ? `Trading activity was ${volRatio.toFixed(2)}× busier than normal, showing strong market participation.`
            : 'Trading activity was close to its normal 20-session pace.',
    whyShouldICare:
      volRatio !== null && volRatio < 0.75
        ? 'Price moves on lower-than-usual volume have weaker confirmation and do not independently prove institutional buying or selling.'
        : 'Volume confirms whether big market participants are backing the price move or sitting on the sidelines.',
    whatItCannotProve: 'Low total volume does NOT prove institutions are absent; NSE delivery volume and bulk/block filings are required to see institutional flows.',
    howCalculated: 'Latest Daily Volume ÷ Mean Volume of the preceding 20 trading sessions.',
  });

  // 3. RSI-14
  list.push({
    id: 'rsi_14',
    glossaryKey: 'RSI',
    label: 'RSI (14-Day)',
    valueText: rsi14 !== null ? rsi14.toFixed(1) : 'Insufficient',
    period: `${obs} sessions`,
    tone: rsi14 === null ? 'neutral' : rsi14 >= 70 ? 'warning' : rsi14 <= 30 ? 'info' : rsi14 >= 55 ? 'positive' : 'neutral',
    whatIsIt: '14-session Wilder Relative Strength Index measuring upward vs downward price momentum on a 0–100 scale.',
    whatIsValue: rsi14 !== null ? `${rsi14.toFixed(1)} / 100` : 'Need ≥ 15 closing bars',
    whatDoesItMean:
      rsi14 === null
        ? 'Not enough price sessions to measure momentum.'
        : rsi14 >= 70
          ? 'The stock has climbed rapidly and is in "overbought" territory where short-term cool-offs often appear.'
          : rsi14 >= 55
            ? 'Healthy upward momentum—buyers have been in control without hitting extreme overheating yet.'
            : rsi14 <= 30
              ? 'Heavy recent selling pushed momentum into "oversold" territory—some buyers may watch for stabilization.'
              : 'Balanced momentum; neither buyers nor sellers are dominating excessively.',
    whyShouldICare:
      rsi14 !== null && rsi14 >= 65
        ? 'Approaching upper momentum levels means entries need discipline; indicator alone does not guarantee a pullback.'
        : 'Helps time whether momentum supports the thesis or warns of exhaustion.',
    whatItCannotProve: 'RSI > 70 or < 30 cannot prove an immediate reversal; strong trends often stay stretched for weeks.',
    howCalculated: 'Wilder 14-period smoothed ratio of average positive daily closes to negative daily closes.',
  });

  // 4. Volatility (20D Annualized)
  list.push({
    id: 'volatility_20d',
    glossaryKey: 'Volatility',
    label: '20D Volatility',
    valueText: vol20 !== null ? `${vol20.toFixed(1)}%` : 'Insufficient',
    period: 'Annualized (20D)',
    tone: vol20 === null ? 'neutral' : vol20 >= 35 ? 'warning' : 'neutral',
    whatIsIt: 'Annualized standard deviation of daily returns over the past 20 trading sessions.',
    whatIsValue: vol20 !== null ? `${vol20.toFixed(1)}% annualized` : 'Need 20 daily returns',
    whatDoesItMean:
      vol20 === null
        ? 'Insufficient return sessions to measure daily swing size.'
        : vol20 >= 35
          ? 'Wide daily price swings—expect larger ups and downs than a typical blue-chip stock.'
          : vol20 <= 18
            ? 'Relatively calm daily price movement compared to typical Indian equities.'
            : 'Moderate daily price swings typical for active large-cap NSE stocks.',
    whyShouldICare:
      'Higher volatility automatically shrinks our allowed paper position size and widens stop-loss buffers so normal swings do not trigger premature exits.',
    whatItCannotProve: 'Historical volatility cannot predict whether future moves will be upward or downward, nor capture overnight earnings gaps.',
    howCalculated: 'Sample standard deviation of 20 daily % returns × √252 trading days.',
  });

  // 5. Beta vs NIFTY 50
  list.push({
    id: 'beta',
    glossaryKey: 'Beta',
    label: 'Beta vs NIFTY 50',
    valueText: beta !== null ? `${beta.toFixed(2)}×` : 'Insufficient',
    period: `${analytics?.alignedBenchmarkCount ?? 0} aligned bars`,
    tone: beta === null ? 'neutral' : beta > 1.25 ? 'warning' : 'info',
    whatIsIt: 'Statistical sensitivity of the stock’s daily returns to movements in the NIFTY 50 index.',
    whatIsValue: beta !== null ? `${beta.toFixed(2)}` : 'Need ≥ 20 aligned pairs',
    whatDoesItMean:
      beta === null
        ? 'Not enough aligned NIFTY 50 days to calculate market sensitivity.'
        : beta > 1.15
          ? `Moves faster than the market—if NIFTY swings 1%, ${symbol} tends to move ~${beta.toFixed(2)}%.`
          : beta < 0.85
            ? `More defensive than the market—tends to swing less than NIFTY 50 during broad moves.`
            : 'Moves roughly in step with the broader NIFTY 50 index.',
    whyShouldICare:
      'Helps anticipate how much this stock could drop in a broad -15% market stress scenario.',
    whatItCannotProve: 'Beta measures index sensitivity, not company-specific risks like quarterly earnings misses or regulatory shocks.',
    howCalculated: 'Covariance(Stock daily returns, NIFTY 50 daily returns) ÷ Variance(NIFTY 50 daily returns).',
  });

  // 6. Max Drawdown
  list.push({
    id: 'drawdown',
    glossaryKey: 'Drawdown',
    label: 'Max Drawdown',
    valueText: maxDd !== null ? `-${maxDd.toFixed(1)}%` : 'Insufficient',
    period: 'Observed window',
    tone: maxDd === null ? 'neutral' : maxDd >= 15 ? 'negative' : 'neutral',
    whatIsIt: 'Largest percentage fall from a closing peak to a subsequent closing trough in the sample.',
    whatIsValue:
      maxDd !== null
        ? `-${maxDd.toFixed(1)}%${m.maxDrawdown?.value?.peakDate ? ` (${m.maxDrawdown.value.peakDate} → ${m.maxDrawdown.value.troughDate})` : ''}`
        : 'Need ≥ 2 bars',
    whatDoesItMean:
      maxDd === null
        ? 'Insufficient bars to measure peak-to-trough drop.'
        : `At its worst point in this window, the stock fell ${maxDd.toFixed(1)}% from its recent peak.`,
    whyShouldICare:
      'Shows realistic downside pain before recovery; our paper portfolio enforces a hard 12% portfolio drawdown limit.',
    whatItCannotProve: 'A small past drawdown in a calm market cannot guarantee future drawdowns stay shallow during severe crashes.',
    howCalculated: 'Maximum of (Peak Close − Subsequent Trough Close) ÷ Peak Close across all bars.',
  });

  // 7. Moving Averages (SMA-20 / SMA-50)
  const lastPrice = quote?.lastPrice ?? analytics?.latestClose ?? null;
  list.push({
    id: 'moving_averages',
    glossaryKey: 'SMA',
    label: 'Price vs SMA-20 / 50',
    valueText: sma20 !== null ? `₹${sma20.toLocaleString('en-IN')}` : 'Insufficient',
    period: '20D & 50D averages',
    tone:
      lastPrice && sma20
        ? lastPrice >= sma20 && (!sma50 || sma20 >= sma50)
          ? 'positive'
          : lastPrice < sma20
            ? 'negative'
            : 'neutral'
        : 'neutral',
    whatIsIt: '20-session and 50-session Simple Moving Averages of closing prices.',
    whatIsValue:
      sma20 !== null
        ? `SMA-20: ₹${sma20.toLocaleString('en-IN')}${sma50 ? ` · SMA-50: ₹${sma50.toLocaleString('en-IN')}` : ''}`
        : 'Need ≥ 20 closing bars',
    whatDoesItMean:
      sma20 === null
        ? 'Not enough closing bars to draw moving average trend lines.'
        : lastPrice >= sma20
          ? `Price is trading above its 20-day average (₹${sma20.toLocaleString('en-IN')}), signaling an intact short-term uptrend.`
          : `Price is below its 20-day average (₹${sma20.toLocaleString('en-IN')}), meaning recent sellers have had the upper hand.`,
    whyShouldICare:
      'Moving averages act as dynamic trend guides—reclaiming them improves trend odds, while staying below warns against fighting downtrends.',
    whatItCannotProve: 'Price sitting above SMA-20 alone does not confirm a durable uptrend without volume and fundamental backing.',
    howCalculated: 'Simple average of the last 20 and 50 daily closing prices.',
  });

  // 8. MACD / VaR
  if (varVal) {
    list.push({
      id: 'var_cvar',
      glossaryKey: 'VaR & CVaR',
      label: '1-Day VaR / CVaR (95%)',
      valueText: `-${varVal.var95DailyPct}% / -${varVal.cvar95DailyPct}%`,
      period: `${m.varCvar?.observations ?? obs} returns`,
      tone: varVal.cvar95DailyPct >= 4 ? 'warning' : 'neutral',
      whatIsIt: 'Historical 95% 1-day Value at Risk and Conditional Value at Risk (Expected Shortfall).',
      whatIsValue: `VaR: -${varVal.var95DailyPct}% · CVaR: -${varVal.cvar95DailyPct}%`,
      whatDoesItMean: `In a typical bad 1-in-20 trading day, losses reached ${varVal.var95DailyPct}%; on the worst 5% of days combined, the average drop was ${varVal.cvar95DailyPct}%.`,
      whyShouldICare: 'Helps stress-test whether your stop-loss and position size can survive a sudden negative shock.',
      whatItCannotProve: 'Historical VaR/CVaR cannot predict unprecedented black-swan gap-downs or circuit-breaker halts.',
      howCalculated: 'Empirical 5th percentile of historical daily returns (VaR) and mean of returns in that worst 5% tail (CVaR).',
    });
  } else if (macdVal) {
    list.push({
      id: 'macd',
      glossaryKey: 'MACD',
      label: 'MACD (12, 26, 9)',
      valueText: `${macdVal.macdLine >= 0 ? '+' : ''}${macdVal.macdLine}`,
      period: 'Trend momentum',
      tone: macdVal.histogram >= 0 ? 'positive' : 'negative',
      whatIsIt: 'Moving Average Convergence Divergence comparing 12-day and 26-day EMAs against a 9-day signal line.',
      whatIsValue: `MACD ${macdVal.macdLine} · Signal ${macdVal.signalLine} · Hist ${macdVal.histogram}`,
      whatDoesItMean:
        macdVal.histogram >= 0
          ? 'Short-term momentum is above the signal line, indicating positive trend acceleration.'
          : 'Short-term momentum sits below the signal line, indicating cooling or downward pressure.',
      whyShouldICare: 'Confirms whether trend momentum agrees with the Bull or Bear thesis.',
      whatItCannotProve: 'MACD is lagging and often produces false crossovers in sideways, range-bound markets.',
      howCalculated: 'EMA(12) − EMA(26) compared to its 9-period EMA signal line.',
    });
  }

  return list;
}

export function buildEvidenceQualityStats({ evidence = [], analystReports = [], debateRecord = null, analytics = null }) {
  const verifiedFacts = evidence.filter(
    (e) => e.trust_status === 'verified_exchange' || e.trust_status === 'cited_news'
  ).length;

  const metricObj = analytics?.metrics || {};
  const verifiedCalculations = Object.values(metricObj).filter(
    (v) => v && typeof v === 'object' && v.sufficient === true
  ).length;

  let supportedInferences = 0;
  let unsupportedClaims = 0;
  for (const rep of analystReports || []) {
    for (const c of rep.claims || []) {
      if (c.unsupported) unsupportedClaims += 1;
      else if ((c.evidenceIds || []).length > 0) supportedInferences += 1;
    }
  }
  if (Array.isArray(debateRecord?.unsupportedClaims)) {
    unsupportedClaims = Math.max(unsupportedClaims, debateRecord.unsupportedClaims.length);
  }

  const unverifiedOrQuarantined = evidence.filter(
    (e) => e.trust_status === 'quarantined_injection' || e.trust_status === 'unverified_rumour'
  ).length;

  const contestedClaims = (debateRecord?.disputedClaims || []).length;

  return {
    verifiedFacts,
    verifiedCalculations,
    supportedInferences,
    contestedClaims,
    unsupportedClaims: unsupportedClaims + unverifiedOrQuarantined,
    quarantinedCount: evidence.filter((e) => e.trust_status === 'quarantined_injection').length,
    totalItems:
      verifiedFacts +
      verifiedCalculations +
      supportedInferences +
      contestedClaims +
      unsupportedClaims +
      unverifiedOrQuarantined,
  };
}
