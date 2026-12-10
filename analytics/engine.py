import json
import math
import statistics
import sys
from datetime import datetime, timezone


def _metric(value, window, observations, computed_at, sufficient=True, limitation=None):
    return {
        "value": value,
        "window": window,
        "observations": observations,
        "computedAt": computed_at,
        "sufficient": sufficient,
        "limitation": limitation,
    }


def _safe_return(start_price, end_price):
    if start_price is None or end_price is None or start_price <= 0 or end_price <= 0:
        return None
    return (end_price - start_price) / start_price


def compute_rsi_wilder(closes, period=14):
    if len(closes) < period + 1:
        return None
    gains = []
    losses = []
    for i in range(1, len(closes)):
        diff = closes[i] - closes[i - 1]
        gains.append(max(diff, 0.0))
        losses.append(max(-diff, 0.0))

    avg_gain = sum(gains[:period]) / period
    avg_loss = sum(losses[:period]) / period
    for i in range(period, len(gains)):
        avg_gain = (avg_gain * (period - 1) + gains[i]) / period
        avg_loss = (avg_loss * (period - 1) + losses[i]) / period

    if avg_loss == 0:
        return 100.0 if avg_gain > 0 else 50.0
    rs = avg_gain / avg_loss
    return round(100.0 - (100.0 / (1.0 + rs)), 2)


def compute_ema_series(closes, period=20):
    if len(closes) < period:
        return []
    k = 2.0 / (period + 1)
    ema = sum(closes[:period]) / period
    series = [None] * (period - 1) + [round(ema, 2)]
    for price in closes[period:]:
        ema = (price - ema) * k + ema
        series.append(round(ema, 2))
    return series


def compute_macd(closes, fast=12, slow=26, signal=9):
    if len(closes) < slow + signal:
        return None
    ema_fast = []
    ema_slow = []
    kf = 2.0 / (fast + 1)
    ks = 2.0 / (slow + 1)
    ef = sum(closes[:fast]) / fast
    es = sum(closes[:slow]) / slow
    for i, c in enumerate(closes):
        if i < fast - 1:
            ema_fast.append(None)
        elif i == fast - 1:
            ema_fast.append(ef)
        else:
            ef = (c - ef) * kf + ef
            ema_fast.append(ef)

        if i < slow - 1:
            ema_slow.append(None)
        elif i == slow - 1:
            ema_slow.append(es)
        else:
            es = (c - es) * ks + es
            ema_slow.append(es)

    macd_vals = []
    for f_v, s_v in zip(ema_fast, ema_slow):
        if f_v is not None and s_v is not None:
            macd_vals.append(f_v - s_v)
    if len(macd_vals) < signal:
        return None

    ksig = 2.0 / (signal + 1)
    sig_val = sum(macd_vals[:signal]) / signal
    for m in macd_vals[signal:]:
        sig_val = (m - sig_val) * ksig + sig_val
    macd_line = macd_vals[-1]
    hist = macd_line - sig_val
    trend = "bullish" if hist > 0 and macd_line > 0 else "bearish" if hist < 0 and macd_line < 0 else "bullish_crossover" if hist > 0 else "bearish_crossover" if hist < 0 else "neutral"
    return {
        "macdLine": round(macd_line, 2),
        "signalLine": round(sig_val, 2),
        "histogram": round(hist, 2),
        "trend": trend,
    }


def compute_var_cvar(daily_returns, confidence=0.95):
    rets = sorted(x["ret"] for x in daily_returns if x.get("ret") is not None)
    if len(rets) < 20:
        return None, None
    tail_idx = max(0, min(len(rets) - 1, int(math.floor((1.0 - confidence) * len(rets)))))
    var_val = rets[tail_idx]
    tail_slice = rets[: tail_idx + 1]
    cvar_val = sum(tail_slice) / len(tail_slice)
    return round(abs(var_val) * 100, 2), round(abs(cvar_val) * 100, 2)


def compute_atr(bars, period=14):
    if len(bars) < period + 1:
        return None
    trs = []
    for i in range(1, len(bars)):
        h = bars[i]["high"]
        l = bars[i]["low"]
        prev_c = bars[i - 1]["close"]
        tr = max(h - l, abs(h - prev_c), abs(l - prev_c))
        trs.append(max(0.0, tr))
    if len(trs) < period:
        return None
    atr = sum(trs[:period]) / period
    for tr in trs[period:]:
        atr = (atr * (period - 1) + tr) / period
    last_close = bars[-1]["close"]
    atr_pct = round((atr / last_close) * 100.0, 2) if last_close > 0 else None
    return {"atr": round(atr, 2), "atrPct": atr_pct}


def compute_max_drawdown(bars):
    if len(bars) < 2:
        return None, None, None
    peak = bars[0]["close"]
    peak_date = bars[0]["date"]
    max_dd = 0.0
    dd_peak_date = peak_date
    dd_trough_date = bars[0]["date"]
    for bar in bars:
        c = bar["close"]
        if c > peak:
            peak = c
            peak_date = bar["date"]
        if peak > 0:
            dd = (peak - c) / peak
            if dd > max_dd:
                max_dd = dd
                dd_peak_date = peak_date
                dd_trough_date = bar["date"]
    return round(max_dd, 4), dd_peak_date, dd_trough_date


def compute_analytics(payload):
    computed_at = datetime.now(timezone.utc).isoformat()
    symbol = str(payload.get("symbol", "")).upper()
    raw_stock = payload.get("stock_bars") or []
    raw_bench = payload.get("benchmark_bars") or []
    corp_actions = payload.get("corporate_actions") or []

    # Clean, deduplicate by date, sort chronologically
    stock_by_date = {}
    for b in raw_stock:
        d = b.get("date")
        c = b.get("close")
        if d and isinstance(c, (int, float)) and math.isfinite(c) and c > 0:
            raw_turn = b.get("turnover")
            turnover_val = float(raw_turn) if isinstance(raw_turn, (int, float)) and math.isfinite(raw_turn) and raw_turn >= 0 else None
            stock_by_date[d] = {
                "date": d,
                "open": float(b.get("open") or c),
                "high": float(b.get("high") or c),
                "low": float(b.get("low") or c),
                "close": float(c),
                "volume": float(b.get("volume") or 0.0),
                "turnover": turnover_val,
            }
    stock_bars = [stock_by_date[k] for k in sorted(stock_by_date.keys())]

    bench_by_date = {}
    for b in raw_bench:
        d = b.get("date")
        c = b.get("close")
        if d and isinstance(c, (int, float)) and math.isfinite(c) and c > 0:
            bench_by_date[d] = {"date": d, "close": float(c)}
    bench_bars = [bench_by_date[k] for k in sorted(bench_by_date.keys())]

    raw_sector = payload.get("sector_bars") or []
    sector_index_name = payload.get("sector_index_name") or None
    sector_by_date = {}
    for b in raw_sector:
        d = b.get("date")
        c = b.get("close")
        if d and isinstance(c, (int, float)) and math.isfinite(c) and c > 0:
            sector_by_date[d] = {"date": d, "close": float(c)}

    n = len(stock_bars)
    closes = [b["close"] for b in stock_bars]
    volumes = [b["volume"] for b in stock_bars]

    daily_returns = []
    for i in range(1, n):
        r = _safe_return(closes[i - 1], closes[i])
        if r is not None:
            daily_returns.append({"date": stock_bars[i]["date"], "ret": r})

    # Period returns
    def period_return_metric(sessions, label):
        if n > sessions:
            r = _safe_return(closes[-1 - sessions], closes[-1])
            return _metric(round(r, 4), f"{sessions} trading sessions", sessions + 1, computed_at, True)
        return _metric(
            None,
            f"{sessions} trading sessions",
            n,
            computed_at,
            False,
            f"Need {sessions + 1} trading bars; only {n} available.",
        )

    ret_1d = period_return_metric(1, "1D")
    ret_5d = period_return_metric(5, "5D")
    ret_20d = period_return_metric(20, "20D")
    ret_60d = period_return_metric(60, "60D")
    ret_period = (
        _metric(
            round(_safe_return(closes[0], closes[-1]), 4),
            f"{stock_bars[0]['date']} to {stock_bars[-1]['date']}",
            n,
            computed_at,
            True,
        )
        if n >= 2
        else _metric(None, "full window", n, computed_at, False, "Fewer than 2 bars available.")
    )

    # Volatility (20D & 60D annualized)
    def vol_metric(lookback):
        rets = [x["ret"] for x in daily_returns[-lookback:]]
        if len(rets) >= min(lookback, 10) and len(daily_returns) >= lookback:
            daily_vol = statistics.stdev(rets)
            ann_vol = daily_vol * math.sqrt(252)
            return _metric(
                round(ann_vol, 4),
                f"{lookback}D annualized (daily={round(daily_vol, 4)})",
                len(rets),
                computed_at,
                True,
            ), daily_vol
        return _metric(
            None,
            f"{lookback}D annualized",
            len(rets),
            computed_at,
            False,
            f"Need {lookback} daily returns; only {len(rets)} available.",
        ), None

    vol_20d, daily_vol_20d = vol_metric(20)
    vol_60d, _ = vol_metric(60)

    atr_val = compute_atr(stock_bars, 14)
    atr_14 = (
        _metric(atr_val, "14-day Wilder ATR", n, computed_at, True)
        if atr_val is not None
        else _metric(None, "14-day Wilder ATR", n, computed_at, False, f"Need at least 15 OHLC bars; only {n} available.")
    )

    # Moving averages
    def sma_metric(window):
        if n >= window:
            sma = sum(closes[-window:]) / window
            dist = (closes[-1] - sma) / sma
            return _metric(
                {"sma": round(sma, 2), "priceVsSmaPct": round(dist, 4)},
                f"SMA-{window}",
                window,
                computed_at,
                True,
            )
        return _metric(
            None,
            f"SMA-{window}",
            n,
            computed_at,
            False,
            f"Need {window} closing prices; only {n} available.",
        )

    sma_20 = sma_metric(20)
    sma_50 = sma_metric(50)

    ema20_series = compute_ema_series(closes, 20)
    if ema20_series and ema20_series[-1] is not None:
        ema_val = ema20_series[-1]
        ema_dist = (closes[-1] - ema_val) / ema_val if ema_val > 0 else 0.0
        ema_20 = _metric({"ema": ema_val, "priceVsEmaPct": round(ema_dist, 4)}, "EMA-20", 20, computed_at, True)
    else:
        ema_20 = _metric(None, "EMA-20", n, computed_at, False, f"Need 20 closing prices; only {n} available.")

    macd_val = compute_macd(closes)
    macd_metric = (
        _metric(macd_val, "MACD (12, 26, 9)", n, computed_at, True)
        if macd_val is not None
        else _metric(None, "MACD (12, 26, 9)", n, computed_at, False, f"Need 35 closing prices; only {n} available.")
    )

    var95_pct, cvar95_pct = compute_var_cvar(daily_returns, 0.95)
    var_cvar_metric = (
        _metric(
            {"var95DailyPct": var95_pct, "cvar95DailyPct": cvar95_pct},
            f"Historical 95% 1-Day VaR & CVaR ({len(daily_returns)} sessions)",
            len(daily_returns),
            computed_at,
            True,
        )
        if var95_pct is not None
        else _metric(None, "Historical 95% 1-Day VaR & CVaR", len(daily_returns), computed_at, False, f"Need 20 daily returns; only {len(daily_returns)} available.")
    )

    if n >= 5:
        recent20 = stock_bars[-20:]
        recent60 = stock_bars[-60:]
        last_b = stock_bars[-1]
        pivot = round((last_b["high"] + last_b["low"] + last_b["close"]) / 3.0, 2)
        res60 = round(max(b["high"] for b in recent60), 2)
        dist_60h_pct = round(((last_b["close"] - res60) / res60) * 100.0, 2) if res60 > 0 else None
        support_resistance = {
            "support20d": round(min(b["low"] for b in recent20), 2),
            "resistance20d": round(max(b["high"] for b in recent20), 2),
            "support60d": round(min(b["low"] for b in recent60), 2),
            "resistance60d": res60,
            "distanceFrom60dHighPct": dist_60h_pct,
            "pivot": pivot,
            "s1": round(2 * pivot - last_b["high"], 2),
            "r1": round(2 * pivot - last_b["low"], 2),
            "windowSessions": {"shortTerm": len(recent20), "mediumTerm": len(recent60)},
            "methodology": "20-session and 60-session rolling swing low/high extremes paired with classic floor-trader Pivot (H+L+C)/3 and S1/R1 levels.",
            "confirmationRule": "Require daily closing-price confirmation over 1-2 sessions rather than intraday wicks before declaring level breakdown/breakout.",
        }
    else:
        support_resistance = None

    # RSI-14
    rsi_val = compute_rsi_wilder(closes, 14)
    rsi_14 = (
        _metric(rsi_val, "14-day Wilder RSI", n, computed_at, True)
        if rsi_val is not None
        else _metric(None, "14-day Wilder RSI", n, computed_at, False, f"Need at least 15 closes; only {n} available.")
    )

    # Volume vs 20D rolling average
    valid_vols = [v for v in volumes if v > 0]
    if len(valid_vols) >= 21 and volumes[-1] > 0:
        avg_20_vol = sum(volumes[-21:-1]) / 20.0
        vol_ratio = round(volumes[-1] / avg_20_vol, 2) if avg_20_vol > 0 else None
        vol_anomaly = vol_ratio is not None and vol_ratio >= 2.0
        volume_metric = _metric(
            {
                "latestVolume": int(volumes[-1]),
                "avg20dVolume": int(round(avg_20_vol)),
                "ratio": vol_ratio,
                "anomalyFlag": vol_anomaly,
            },
            "20-session rolling volume average",
            20,
            computed_at,
            True,
        )
    else:
        volume_metric = _metric(
            None,
            "20-session rolling volume average",
            len(valid_vols),
            computed_at,
            False,
            "Insufficient non-zero volume history for 20D baseline.",
        )

    # Max drawdown
    mdd_val, mdd_peak, mdd_trough = compute_max_drawdown(stock_bars)
    max_drawdown = (
        _metric(
            {"drawdown": mdd_val, "peakDate": mdd_peak, "troughDate": mdd_trough},
            f"{stock_bars[0]['date']} to {stock_bars[-1]['date']}",
            n,
            computed_at,
            True,
        )
        if mdd_val is not None
        else _metric(None, "window max drawdown", n, computed_at, False, "Need at least 2 bars.")
    )

    # Benchmark alignment (NIFTY 50)
    aligned_dates = [b["date"] for b in stock_bars if b["date"] in bench_by_date]
    aligned_count = len(aligned_dates)

    def aligned_excess(sessions):
        if aligned_count <= sessions:
            return None
        s_s = stock_by_date[aligned_dates[-1 - sessions]]["close"]
        s_e = stock_by_date[aligned_dates[-1]]["close"]
        b_s = bench_by_date[aligned_dates[-1 - sessions]]["close"]
        b_e = bench_by_date[aligned_dates[-1]]["close"]
        sr_val = _safe_return(s_s, s_e)
        br_val = _safe_return(b_s, b_e)
        if sr_val is None or br_val is None:
            return None
        return round(sr_val - br_val, 4)

    excess_1d = aligned_excess(1)
    excess_5d = aligned_excess(5)
    excess_60d = aligned_excess(60)

    if aligned_count >= 21:
        s_start = stock_by_date[aligned_dates[-21]]["close"]
        s_end = stock_by_date[aligned_dates[-1]]["close"]
        b_start = bench_by_date[aligned_dates[-21]]["close"]
        b_end = bench_by_date[aligned_dates[-1]]["close"]
        s_20 = _safe_return(s_start, s_end)
        b_20 = _safe_return(b_start, b_end)
        rel_20 = round(s_20 - b_20, 4) if (s_20 is not None and b_20 is not None) else None
        benchmark_rel_20d = _metric(
            {
                "stockReturn20d": round(s_20, 4),
                "benchmarkReturn20d": round(b_20, 4),
                "excessReturn20d": rel_20,
                "excessReturn1d": excess_1d,
                "excessReturn5d": excess_5d,
                "excessReturn60d": excess_60d,
            },
            "20 aligned trading sessions vs NIFTY 50",
            21,
            computed_at,
            True,
        )
    else:
        benchmark_rel_20d = _metric(
            None,
            "20 aligned trading sessions vs NIFTY 50",
            aligned_count,
            computed_at,
            False,
            f"Need 21 aligned stock/NIFTY 50 dates; only {aligned_count} available.",
        )

    # Beta vs NIFTY 50 (only if >= 20 aligned daily return pairs)
    aligned_s_rets = []
    aligned_b_rets = []
    for i in range(1, len(aligned_dates)):
        d_prev = aligned_dates[i - 1]
        d_curr = aligned_dates[i]
        sr = _safe_return(stock_by_date[d_prev]["close"], stock_by_date[d_curr]["close"])
        br = _safe_return(bench_by_date[d_prev]["close"], bench_by_date[d_curr]["close"])
        if sr is not None and br is not None:
            aligned_s_rets.append(sr)
            aligned_b_rets.append(br)

    if len(aligned_s_rets) >= 20:
        mean_s = sum(aligned_s_rets) / len(aligned_s_rets)
        mean_b = sum(aligned_b_rets) / len(aligned_b_rets)
        cov = sum((s - mean_s) * (b - mean_b) for s, b in zip(aligned_s_rets, aligned_b_rets)) / (len(aligned_s_rets) - 1)
        var_b = sum((b - mean_b) ** 2 for b in aligned_b_rets) / (len(aligned_b_rets) - 1)
        if var_b > 1e-12:
            beta_metric = _metric(
                round(cov / var_b, 3),
                f"{len(aligned_s_rets)} aligned return sessions vs NIFTY 50",
                len(aligned_s_rets),
                computed_at,
                True,
            )
        else:
            beta_metric = _metric(None, "rolling beta", len(aligned_s_rets), computed_at, False, "Benchmark variance is zero.")
    else:
        beta_metric = _metric(
            None,
            "rolling beta vs NIFTY 50",
            len(aligned_s_rets),
            computed_at,
            False,
            f"Need 20 aligned daily return pairs; only {len(aligned_s_rets)} available.",
        )

    # Corporate action distortion check
    ca_warnings = []
    ca_dates = {ca.get("exDate"): ca for ca in corp_actions if ca.get("exDate")}
    for dr in daily_returns:
        if abs(dr["ret"]) >= 0.15:
            matched = ca_dates.get(dr["date"])
            if matched:
                ca_warnings.append(
                    f"Single-day price move of {round(dr['ret']*100, 1)}% on {dr['date']} coincides with NSE corporate action ({matched.get('purpose', matched.get('actionType'))})."
                )

    # Benchmark historical performance (1D, 5D, 20D, 60D NIFTY 50 returns)
    bench_closes = [b["close"] for b in bench_bars]
    nb = len(bench_closes)

    def bench_period_return(sessions):
        if nb > sessions:
            r = _safe_return(bench_closes[-1 - sessions], bench_closes[-1])
            return _metric(round(r, 4), f"{sessions} trading sessions (NIFTY 50)", sessions + 1, computed_at, True)
        return _metric(None, f"{sessions} trading sessions (NIFTY 50)", nb, computed_at, False, f"Need {sessions + 1} benchmark bars; only {nb} available.")

    benchmark_returns = {
        "return1d": bench_period_return(1),
        "return5d": bench_period_return(5),
        "return20d": bench_period_return(20),
        "return60d": bench_period_return(60),
    }

    # Optional NSE Sector Index relative comparison (20D)
    sector_aligned = [b["date"] for b in stock_bars if b["date"] in sector_by_date]
    if len(sector_aligned) >= 21 and sector_index_name:
        s_ret = _safe_return(stock_by_date[sector_aligned[-21]]["close"], stock_by_date[sector_aligned[-1]]["close"])
        sec_ret = _safe_return(sector_by_date[sector_aligned[-21]]["close"], sector_by_date[sector_aligned[-1]]["close"])
        sector_rel_20d = _metric(
            {
                "sectorIndex": sector_index_name,
                "stockReturn20d": round(s_ret, 4),
                "sectorReturn20d": round(sec_ret, 4),
                "excessReturnVsSector20d": round(s_ret - sec_ret, 4) if (s_ret is not None and sec_ret is not None) else None,
            },
            f"20 aligned trading sessions vs {sector_index_name}",
            21,
            computed_at,
            True,
        )
    else:
        sector_rel_20d = None

    # Precompute rolling SMA-20, SMA-50, and EMA-20 lookup by date
    rolling_by_date = {}
    for idx, sb in enumerate(stock_bars):
        s20_val = round(sum(closes[idx - 19 : idx + 1]) / 20.0, 2) if idx >= 19 else None
        s50_val = round(sum(closes[idx - 49 : idx + 1]) / 50.0, 2) if idx >= 49 else None
        e20_val = ema20_series[idx] if idx < len(ema20_series) else None
        rolling_by_date[sb["date"]] = {"sma20": s20_val, "sma50": s50_val, "ema20": e20_val}

    # Normalized chart series (indexed to 100 at first aligned date)
    chart_series = []
    if aligned_dates:
        s0 = stock_by_date[aligned_dates[0]]["close"]
        b0 = bench_by_date[aligned_dates[0]]["close"]
        for i, d in enumerate(aligned_dates):
            sb = stock_by_date[d]
            bb = bench_by_date[d]
            prev_c = stock_by_date[aligned_dates[i - 1]]["close"] if i > 0 else None
            d_chg = round(sb["close"] - prev_c, 2) if prev_c else None
            d_ret_pct = round(((sb["close"] - prev_c) / prev_c) * 100.0, 4) if prev_c else None
            ma = rolling_by_date.get(d, {})
            chart_series.append({
                "date": d,
                "high": sb["high"],
                "low": sb["low"],
                "close": sb["close"],
                "volume": int(sb["volume"]),
                "turnover": sb["turnover"],
                "dailyChange": d_chg,
                "dailyReturnPct": d_ret_pct,
                "sma20": ma.get("sma20"),
                "sma50": ma.get("sma50"),
                "ema20": ma.get("ema20"),
                "benchmarkClose": bb["close"],
                "stockIndexed": round((sb["close"] / s0) * 100.0, 2),
                "benchmarkIndexed": round((bb["close"] / b0) * 100.0, 2),
            })
    else:
        for i, sb in enumerate(stock_bars):
            prev_c = stock_bars[i - 1]["close"] if i > 0 else None
            d_chg = round(sb["close"] - prev_c, 2) if prev_c else None
            d_ret_pct = round(((sb["close"] - prev_c) / prev_c) * 100.0, 4) if prev_c else None
            ma = rolling_by_date.get(sb["date"], {})
            chart_series.append({
                "date": sb["date"],
                "high": sb["high"],
                "low": sb["low"],
                "close": sb["close"],
                "volume": int(sb["volume"]),
                "turnover": sb["turnover"],
                "dailyChange": d_chg,
                "dailyReturnPct": d_ret_pct,
                "sma20": ma.get("sma20"),
                "sma50": ma.get("sma50"),
                "ema20": ma.get("ema20"),
                "benchmarkClose": None,
                "stockIndexed": round((sb["close"] / closes[0]) * 100.0, 2) if closes else 100.0,
                "benchmarkIndexed": None,
            })

    # Plain-language deterministic explanation
    summary_parts = []
    if n >= 2:
        summary_parts.append(
            f"Across {n} trading sessions ({stock_bars[0]['date']} to {stock_bars[-1]['date']}), {symbol} closed at INR {closes[-1]:,.2f}."
        )
    if ret_20d["sufficient"]:
        summary_parts.append(f"20-session return is {ret_20d['value']*100:+.2f}%.")
    if benchmark_rel_20d["sufficient"]:
        ex = benchmark_rel_20d["value"]["excessReturn20d"] * 100
        direction = "outperformed" if ex >= 0 else "trailed"
        summary_parts.append(
            f"Over 20 aligned sessions, {symbol} {direction} NIFTY 50 by {abs(ex):.2f} percentage points."
        )
    if vol_20d["sufficient"]:
        summary_parts.append(f"20-day annualized volatility stands at {vol_20d['value']*100:.1f}%.")
    if atr_14["sufficient"]:
        summary_parts.append(f"14-day ATR is INR {atr_val['atr']:,.2f} ({atr_val['atrPct']}% of spot).")
    if rsi_14["sufficient"]:
        summary_parts.append(f"14-day Wilder RSI is {rsi_14['value']}.")
    if ca_warnings:
        summary_parts.extend(ca_warnings)

    data_sufficient = n >= 15 and ret_5d["sufficient"]

    return {
        "symbol": symbol,
        "computedAt": computed_at,
        "observationCount": n,
        "alignedBenchmarkCount": aligned_count,
        "dataSufficient": data_sufficient,
        "latestClose": closes[-1] if closes else None,
        "latestDate": stock_bars[-1]["date"] if stock_bars else None,
        "dailyVol20d": round(daily_vol_20d, 6) if daily_vol_20d is not None else None,
        "supportResistance": support_resistance,
        "metrics": {
            "return1d": ret_1d,
            "return5d": ret_5d,
            "return20d": ret_20d,
            "return60d": ret_60d,
            "returnPeriod": ret_period,
            "volatility20d": vol_20d,
            "volatility60d": vol_60d,
            "atr14": atr_14,
            "sma20": sma_20,
            "sma50": sma_50,
            "ema20": ema_20,
            "macd": macd_metric,
            "rsi14": rsi_14,
            "volumeVs20d": volume_metric,
            "maxDrawdown": max_drawdown,
            "varCvar": var_cvar_metric,
            "benchmarkRelative20d": benchmark_rel_20d,
            "betaVsNifty50": beta_metric,
            "sectorRelative20d": sector_rel_20d,
        },
        "benchmarkReturns": benchmark_returns,
        "latestTurnover": stock_bars[-1]["turnover"] if stock_bars else None,
        "corporateActionWarnings": ca_warnings,
        "chartSeries": chart_series,
        "plainLanguageSummary": " ".join(summary_parts) if summary_parts else "Insufficient historical observations to compute deterministic analytics.",
    }


if __name__ == "__main__":
    raw_input = sys.stdin.read()
    payload = json.loads(raw_input) if raw_input.strip() else {}
    result = compute_analytics(payload)
    sys.stdout.write(json.dumps(result))
