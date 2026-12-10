import unittest
from analytics.engine import compute_analytics


def make_bars(closes, start_day=1):
    bars = []
    for i, c in enumerate(closes):
        day = start_day + i
        bars.append({
            "date": f"2026-10-{day:02d}",
            "open": c,
            "high": c * 1.01,
            "low": c * 0.99,
            "close": c,
            "volume": 1000000 + (i * 10000),
        })
    return bars


class TestAnalyticsEngine(unittest.TestCase):
    def test_deterministic_returns_sma_rsi_and_benchmark(self):
        # 25 trading days of steady upward trend vs flat benchmark
        stock_closes = [100 + i * 2 for i in range(25)]
        bench_closes = [20000 + i * 10 for i in range(25)]
        res = compute_analytics({
            "symbol": "TESTCO",
            "stock_bars": make_bars(stock_closes),
            "benchmark_bars": make_bars(bench_closes),
            "corporate_actions": [],
        })
        self.assertTrue(res["dataSufficient"])
        self.assertEqual(res["observationCount"], 25)
        self.assertTrue(res["metrics"]["return20d"]["sufficient"])
        # 20 sessions ago: index -21 is index 4 -> close 108; latest index 24 -> close 148
        expected_20d = round((148 - 108) / 108, 4)
        self.assertEqual(res["metrics"]["return20d"]["value"], expected_20d)
        self.assertTrue(res["metrics"]["sma20"]["sufficient"])
        self.assertFalse(res["metrics"]["sma50"]["sufficient"])
        self.assertTrue(res["metrics"]["rsi14"]["sufficient"])
        self.assertGreater(res["metrics"]["rsi14"]["value"], 70.0)
        self.assertTrue(res["metrics"]["benchmarkRelative20d"]["sufficient"])
        self.assertGreater(res["metrics"]["benchmarkRelative20d"]["value"]["excessReturn20d"], 0.0)
        self.assertIsNotNone(res["metrics"]["benchmarkRelative20d"]["value"]["excessReturn1d"])
        self.assertIsNotNone(res["metrics"]["benchmarkRelative20d"]["value"]["excessReturn5d"])
        self.assertTrue(res["metrics"]["atr14"]["sufficient"])
        self.assertGreater(res["metrics"]["atr14"]["value"]["atrPct"], 0.0)
        self.assertTrue(res["benchmarkReturns"]["return5d"]["sufficient"])
        self.assertTrue(res["benchmarkReturns"]["return20d"]["sufficient"])
        self.assertTrue(res["metrics"]["betaVsNifty50"]["sufficient"])

    def test_insufficient_history_never_fabricates_metrics(self):
        res = compute_analytics({
            "symbol": "TINY",
            "stock_bars": make_bars([100, 102, 101]),
            "benchmark_bars": make_bars([20000, 20050, 20020]),
        })
        self.assertFalse(res["dataSufficient"])
        self.assertFalse(res["metrics"]["return20d"]["sufficient"])
        self.assertIsNone(res["metrics"]["return20d"]["value"])
        self.assertFalse(res["metrics"]["rsi14"]["sufficient"])
        self.assertIsNone(res["metrics"]["rsi14"]["value"])
        self.assertFalse(res["metrics"]["betaVsNifty50"]["sufficient"])
        self.assertIsNone(res["metrics"]["betaVsNifty50"]["value"])

    def test_corporate_action_warning_detected(self):
        closes = [1000, 1010, 505, 510]
        bars = make_bars(closes)
        res = compute_analytics({
            "symbol": "SPLITCO",
            "stock_bars": bars,
            "benchmark_bars": make_bars([20000, 20010, 20020, 20030]),
            "corporate_actions": [{"exDate": "2026-10-03", "actionType": "BONUS", "purpose": "Bonus 1:1"}],
        })
        self.assertEqual(len(res["corporateActionWarnings"]), 1)
        self.assertIn("Bonus 1:1", res["corporateActionWarnings"][0])


if __name__ == "__main__":
    unittest.main()
