import unittest
from analytics.risk import evaluate_portfolio_risk


class TestRiskEngine(unittest.TestCase):
    def test_valid_allocation_and_cash_accounting(self):
        res = evaluate_portfolio_risk({
            "candidate": {
                "symbol": "RELIANCE",
                "sector": "Energy & Retail",
                "price": 1300.0,
                "probability_outperform": 0.68,
                "stance": "bullish",
                "daily_vol": 0.018,
                "run_id": "run_1",
            },
            "existing_positions": [],
            "current_drawdown": 0.01,
        })
        self.assertEqual(res["allocationDecision"]["status"], "accepted")
        self.assertGreater(res["allocationDecision"]["allocatedQuantity"], 0)
        self.assertLessEqual(res["allocationDecision"]["allocatedWeight"], 0.20)
        self.assertAlmostEqual(res["cash"] + res["equityValue"], res["virtualCapital"], places=2)

    def test_rejects_drawdown_breach(self):
        res = evaluate_portfolio_risk({
            "candidate": {
                "symbol": "TCS",
                "sector": "IT Services",
                "price": 3500.0,
                "probability_outperform": 0.75,
                "stance": "bullish",
            },
            "current_drawdown": 0.13,
        })
        self.assertEqual(res["allocationDecision"]["status"], "rejected")
        self.assertIn("DRAWDOWN_LIMIT_BREACHED", res["allocationDecision"]["riskFlags"])

    def test_rejects_zero_price_and_insufficient_cash(self):
        zero_res = evaluate_portfolio_risk({
            "candidate": {
                "symbol": "INFY",
                "sector": "IT Services",
                "price": 0,
                "probability_outperform": 0.70,
                "stance": "bullish",
            }
        })
        self.assertEqual(zero_res["allocationDecision"]["status"], "rejected")
        self.assertIn("INVALID_PRICE", zero_res["allocationDecision"]["riskFlags"])

        cash_res = evaluate_portfolio_risk({
            "candidate": {
                "symbol": "MARUTI",
                "sector": "Automobiles",
                "price": 12000.0,
                "probability_outperform": 0.70,
                "stance": "bullish",
            },
            "existing_positions": [
                {"symbol": "RELIANCE", "sector": "Energy", "quantity": 100, "current_price": 2000.0},
                {"symbol": "TCS", "sector": "IT Services", "quantity": 200, "current_price": 3000.0},
            ],
        })
        # 800,000 already invested = 80% max total invested cap reached
        self.assertEqual(cash_res["allocationDecision"]["status"], "rejected")
        self.assertIn("MAX_TOTAL_EXPOSURE_LIMIT", cash_res["allocationDecision"]["riskFlags"])

    def test_rejects_sector_limit_breach(self):
        res = evaluate_portfolio_risk({
            "candidate": {
                "symbol": "WIPRO",
                "sector": "IT Services",
                "price": 500.0,
                "probability_outperform": 0.70,
                "stance": "bullish",
            },
            "existing_positions": [
                {"symbol": "TCS", "sector": "IT Services", "quantity": 100, "current_price": 2000.0},
                {"symbol": "INFY", "sector": "IT Services", "quantity": 100, "current_price": 1500.0},
            ],
        })
        self.assertEqual(res["allocationDecision"]["status"], "rejected")
        self.assertIn("SECTOR_EXPOSURE_LIMIT", res["allocationDecision"]["riskFlags"])

    def test_rejects_daily_loss_and_cash_buffer_breach(self):
        daily_res = evaluate_portfolio_risk({
            "candidate": {
                "symbol": "TCS",
                "sector": "IT Services",
                "price": 3500.0,
                "probability_outperform": 0.72,
                "stance": "bullish",
            },
            "current_daily_loss_pct": 0.035,
        })
        self.assertEqual(daily_res["allocationDecision"]["status"], "rejected")
        self.assertIn("DAILY_LOSS_LIMIT_BREACHED", daily_res["allocationDecision"]["riskFlags"])

        buf_res = evaluate_portfolio_risk({
            "policy": {"maxTotalInvested": 0.90, "minCashBuffer": 0.25},
            "candidate": {
                "symbol": "SBIN",
                "sector": "Financials",
                "price": 800.0,
                "probability_outperform": 0.72,
                "stance": "bullish",
            },
            "existing_positions": [
                {"symbol": "RELIANCE", "sector": "Energy", "quantity": 375, "current_price": 2000.0},
            ],
        })
        self.assertEqual(buf_res["allocationDecision"]["status"], "rejected")
        self.assertIn("MIN_CASH_BUFFER_BREACHED", buf_res["allocationDecision"]["riskFlags"])

    def test_atr_stop_widening(self):
        res = evaluate_portfolio_risk({
            "candidate": {
                "symbol": "HAL",
                "sector": "Industrials",
                "price": 5000.0,
                "probability_outperform": 0.68,
                "stance": "bullish",
                "daily_vol": 0.012,
                "atr_pct": 3.2,
            }
        })
        self.assertEqual(res["allocationDecision"]["status"], "accepted")
        self.assertEqual(res["allocationDecision"]["stopPct"], 0.048)
        self.assertEqual(res["allocationDecision"]["stopPrice"], 4760.0)


if __name__ == "__main__":
    unittest.main()
