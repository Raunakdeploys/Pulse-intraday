import json
import math
import sys
from datetime import datetime, timezone

DEFAULT_POLICY = {
    "virtualCapital": 1000000.0,
    "maxSingleStockWeight": 0.20,
    "maxSectorWeight": 0.35,
    "maxTotalInvested": 0.80,
    "minCashBuffer": 0.20,
    "maxDailyLossPct": 0.03,
    "maxPortfolioDrawdown": 0.12,
    "riskBudgetPerPosition": 0.015,
    "minForecastProbability": 0.52,
    "stressSingleStockShock": -0.10,
    "stressBroadMarketShock": -0.15,
}


def evaluate_portfolio_risk(payload):
    now = datetime.now(timezone.utc).isoformat()
    policy = {**DEFAULT_POLICY, **(payload.get("policy") or {})}
    virtual_capital = float(policy["virtualCapital"])
    existing_positions = payload.get("existing_positions") or []
    candidate = payload.get("candidate") or {}
    current_drawdown = float(payload.get("current_drawdown") or 0.0)
    current_daily_loss_pct = float(payload.get("current_daily_loss_pct") or 0.0)

    symbol = str(candidate.get("symbol", "")).upper()
    sector = str(candidate.get("sector") or "Equities")
    price = candidate.get("price")
    prob = candidate.get("probability_outperform")
    stance = candidate.get("stance") or "neutral"
    daily_vol = candidate.get("daily_vol")
    stale_blocked = bool(candidate.get("stale_blocked", False))
    run_id = candidate.get("run_id")

    # Normalize existing positions excluding candidate symbol (rebalance/resize candidate cleanly)
    retained = []
    for pos in existing_positions:
        p_sym = str(pos.get("symbol", "")).upper()
        if p_sym == symbol:
            continue
        qty = int(pos.get("quantity") or 0)
        curr_p = float(pos.get("current_price") or pos.get("entry_price") or 0)
        if qty > 0 and curr_p > 0:
            mv = round(qty * curr_p, 2)
            retained.append({
                "instrument_id": pos.get("instrument_id") or f"inst_{p_sym.lower()}",
                "symbol": p_sym,
                "sector": pos.get("sector") or "Equities",
                "quantity": qty,
                "entry_price": float(pos.get("entry_price") or curr_p),
                "current_price": curr_p,
                "market_value": mv,
                "weight": round(mv / virtual_capital, 4),
                "stop_or_exit_rule": pos.get("stop_or_exit_rule") or "Hard stop -6.0% from entry",
                "rationale": pos.get("rationale") or "Retained existing paper allocation.",
                "status": "active",
                "risk_flags": pos.get("risk_flags") or [],
            })

    retained_equity = sum(p["market_value"] for p in retained)
    retained_cash = round(virtual_capital - retained_equity, 2)

    sector_exposure = {}
    for p in retained:
        sector_exposure[p["sector"]] = sector_exposure.get(p["sector"], 0.0) + p["weight"]

    decision_reasons = []
    risk_flags = []
    allocation_status = "accepted"

    # Hard rejection checks
    if current_drawdown >= policy["maxPortfolioDrawdown"]:
        allocation_status = "rejected"
        risk_flags.append("DRAWDOWN_LIMIT_BREACHED")
        decision_reasons.append(
            f"Portfolio drawdown {current_drawdown*100:.2f}% reached/exceeded max limit {policy['maxPortfolioDrawdown']*100:.1f}%. New risk halted."
        )
    elif current_daily_loss_pct >= policy["maxDailyLossPct"]:
        allocation_status = "rejected"
        risk_flags.append("DAILY_LOSS_LIMIT_BREACHED")
        decision_reasons.append(
            f"Daily paper loss {current_daily_loss_pct*100:.2f}% reached/exceeded daily limit {policy['maxDailyLossPct']*100:.1f}%. New risk halted."
        )
    elif stale_blocked:
        allocation_status = "rejected"
        risk_flags.append("STALE_MARKET_DATA")
        decision_reasons.append("Market quote is stale and unacknowledged; allocation refused.")
    elif price is None or not isinstance(price, (int, float)) or not math.isfinite(price) or price <= 0:
        allocation_status = "rejected"
        risk_flags.append("INVALID_PRICE")
        decision_reasons.append("Missing or non-positive market price; deterministic sizing impossible.")
    elif stance == "insufficient_evidence" or prob is None:
        allocation_status = "rejected"
        risk_flags.append("INSUFFICIENT_EVIDENCE")
        decision_reasons.append("Research Judge returned insufficient evidence; paper capital held in cash.")
    elif float(prob) < policy["minForecastProbability"]:
        allocation_status = "rejected"
        risk_flags.append("LOW_CONVICTION_NO_EDGE")
        decision_reasons.append(
            f"Forecast outperformance probability ({float(prob)*100:.1f}%) is below minimum threshold ({policy['minForecastProbability']*100:.1f}%). No paper position opened."
        )

    new_position = None
    if allocation_status == "accepted":
        price = float(price)
        prob = float(prob)
        vol_est = float(daily_vol) if isinstance(daily_vol, (int, float)) and daily_vol > 0 else 0.025
        raw_atr_pct = candidate.get("atr_pct")
        atr_est = (float(raw_atr_pct) / 100.0) if isinstance(raw_atr_pct, (int, float)) and raw_atr_pct > 0 else 0.0
        stop_pct = min(0.08, max(0.03, 2.0 * vol_est, 1.5 * atr_est))

        # Volatility-adjusted risk budget sizing
        risk_budget_inr = virtual_capital * policy["riskBudgetPerPosition"]
        conviction_scalar = min(1.0, max(0.25, (prob - 0.50) / 0.25))
        raw_target_notional = (risk_budget_inr / stop_pct) * conviction_scalar

        # Deterministic caps including explicit minimum cash buffer
        max_single_inr = virtual_capital * policy["maxSingleStockWeight"]
        sector_used_weight = sector_exposure.get(sector, 0.0)
        sector_headroom_inr = max(0.0, (policy["maxSectorWeight"] - sector_used_weight) * virtual_capital)
        total_invested_headroom_inr = max(0.0, (policy["maxTotalInvested"] * virtual_capital) - retained_equity)
        min_cash_inr = virtual_capital * float(policy.get("minCashBuffer", 0.20))
        cash_buffer_headroom_inr = max(0.0, retained_cash - min_cash_inr)

        capped_notional = min(
            raw_target_notional,
            max_single_inr,
            sector_headroom_inr,
            total_invested_headroom_inr,
            cash_buffer_headroom_inr,
        )

        if sector_headroom_inr <= 0:
            allocation_status = "rejected"
            risk_flags.append("SECTOR_EXPOSURE_LIMIT")
            decision_reasons.append(
                f"Sector '{sector}' already at {sector_used_weight*100:.1f}% (limit {policy['maxSectorWeight']*100:.1f}%)."
            )
        elif total_invested_headroom_inr <= 0:
            allocation_status = "rejected"
            risk_flags.append("MAX_TOTAL_EXPOSURE_LIMIT")
            decision_reasons.append(
                f"Total invested exposure already at {retained_equity / virtual_capital * 100:.1f}% (limit {policy['maxTotalInvested']*100:.1f}%)."
            )
        elif cash_buffer_headroom_inr < price:
            allocation_status = "rejected"
            risk_flags.append("MIN_CASH_BUFFER_BREACHED")
            decision_reasons.append(
                f"Cash buffer headroom INR {cash_buffer_headroom_inr:,.2f} above minimum cash reserve ({policy.get('minCashBuffer', 0.20)*100:.0f}%) is below 1 share price INR {price:,.2f}."
            )
        else:
            qty = math.floor(capped_notional / price)
            if qty <= 0:
                allocation_status = "rejected"
                risk_flags.append("POSITION_BELOW_ONE_SHARE")
                decision_reasons.append(
                    f"Allowed notional INR {capped_notional:,.2f} cannot buy 1 whole share at INR {price:,.2f}."
                )
            else:
                mv = round(qty * price, 2)
                weight = round(mv / virtual_capital, 4)
                stop_price = round(price * (1.0 - stop_pct), 2)
                if capped_notional < raw_target_notional:
                    risk_flags.append("SIZE_CAPPED_BY_LIMIT")
                    decision_reasons.append(
                        f"Risk-budget size INR {raw_target_notional:,.0f} capped to INR {mv:,.0f} ({weight*100:.2f}% weight) by portfolio limits."
                    )
                else:
                    decision_reasons.append(
                        f"Sized {qty} paper shares at INR {price:,.2f} ({weight*100:.2f}% weight) using {policy['riskBudgetPerPosition']*100:.2f}% risk budget and {stop_pct*100:.1f}% volatility stop."
                    )

                new_position = {
                    "instrument_id": candidate.get("instrument_id") or f"inst_{symbol.lower()}",
                    "symbol": symbol,
                    "sector": sector,
                    "quantity": qty,
                    "entry_price": price,
                    "current_price": price,
                    "market_value": mv,
                    "weight": weight,
                    "stop_price": stop_price,
                    "stop_pct": round(stop_pct, 4),
                    "stop_or_exit_rule": f"Stop-loss at INR {stop_price:,.2f} (-{stop_pct*100:.1f}%); invalidate if probability drops below 50%",
                    "rationale": f"Run {run_id}: {prob*100:.1f}% 20-session NIFTY 50 outperformance probability.",
                    "status": "active",
                    "risk_flags": risk_flags,
                }

    final_positions = retained + ([new_position] if new_position else [])
    equity_value = round(sum(p["market_value"] for p in final_positions), 2)
    cash = round(virtual_capital - equity_value, 2)
    total_value = round(cash + equity_value, 2)

    # Sector breakdown
    final_sector_weights = {}
    for p in final_positions:
        final_sector_weights[p["sector"]] = round(
            final_sector_weights.get(p["sector"], 0.0) + p["weight"], 4
        )

    # Deterministic adverse stress tests
    single_shock = float(policy["stressSingleStockShock"])
    broad_shock = float(policy["stressBroadMarketShock"])
    largest_pos_mv = max((p["market_value"] for p in final_positions), default=0.0)
    stress_single_loss = round(largest_pos_mv * abs(single_shock), 2)
    stress_broad_loss = round(equity_value * abs(broad_shock), 2)
    stress_broad_drawdown = round(stress_broad_loss / total_value, 4) if total_value > 0 else 0.0

    return {
        "computedAt": now,
        "paperTradingOnly": True,
        "virtualCapital": virtual_capital,
        "cash": cash,
        "cashWeight": round(cash / virtual_capital, 4) if virtual_capital > 0 else 1.0,
        "minCashBuffer": float(policy.get("minCashBuffer", 0.20)),
        "equityValue": equity_value,
        "investedWeight": round(equity_value / virtual_capital, 4) if virtual_capital > 0 else 0.0,
        "totalValue": total_value,
        "currentDrawdown": current_drawdown,
        "currentDailyLossPct": current_daily_loss_pct,
        "allocationDecision": {
            "symbol": symbol,
            "status": allocation_status,
            "riskFlags": risk_flags,
            "reasons": decision_reasons,
            "allocatedQuantity": new_position["quantity"] if new_position else 0,
            "allocatedValue": new_position["market_value"] if new_position else 0.0,
            "allocatedWeight": new_position["weight"] if new_position else 0.0,
            "stopPrice": new_position["stop_price"] if new_position else None,
            "stopPct": new_position["stop_pct"] if new_position else None,
        },
        "positions": final_positions,
        "sectorWeights": final_sector_weights,
        "policy": policy,
        "stressTest": {
            "singleStockShockPct": single_shock,
            "largestPositionLoss": stress_single_loss,
            "broadMarketShockPct": broad_shock,
            "broadPortfolioLoss": stress_broad_loss,
            "resultingDrawdown": stress_broad_drawdown,
            "breachesMaxDrawdown": stress_broad_drawdown >= policy["maxPortfolioDrawdown"],
        },
    }


if __name__ == "__main__":
    raw_input = sys.stdin.read()
    payload = json.loads(raw_input) if raw_input.strip() else {}
    result = evaluate_portfolio_risk(payload)
    sys.stdout.write(json.dumps(result))
