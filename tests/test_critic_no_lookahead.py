import pytest
from agent_helpers import good_payload

from amont import agents


def test_score_on_or_after_as_of_is_refused():
    p = good_payload()
    p["scores"][3]["max_target_date"] = p["as_of"]
    with pytest.raises(agents.LookaheadError):
        agents.critic(p)


def test_scores_are_read_from_the_asof_view_with_the_issue_date():
    sql = agents.SCORES_SQL % "2023-08-20"
    assert "backtest_scores_asof(as_of = '2023-08-20')" in sql


class ScoresCH:
    def __init__(self, last_target):
        self.last_target = last_target

    def query_json(self, sql, params=None, readonly=False):
        if "amont.risk" in sql:
            return [{"horizon": h, "target_date": "2023-08-%02d" % (20 + h), "q10": 24.0, "q50": 25.0, "q90": 26.0,
                     "p_reg": 0.0, "p_proxy": 0.5, "run_id": "r1", "model_size": "28M", "threshold_reg_c": 28,
                     "threshold_proxy_c": 25} for h in range(1, 8)]
        return [{"method": m, "horizon": h, "n": "100", "mae": 1.0 if m == "timestral" else 2.0, "brier_proxy": 0.1,
                 "max_target_date": self.last_target} for m in ("timestral", "persistence") for h in range(1, 8)]


def test_payload_from_clickhouse_keeps_only_past_targets():
    p = agents.forecast_agent(ScoresCH("2023-08-19"), "golfech", "2023-08-20")
    assert all(s["max_target_date"] < p["as_of"] for s in p["scores"])
    assert agents.critic(p)["status"] == "proposal"


def test_payload_with_future_target_is_caught():
    p = agents.forecast_agent(ScoresCH("2023-08-25"), "golfech", "2023-08-20")
    with pytest.raises(agents.LookaheadError):
        agents.critic(p)
