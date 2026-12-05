import copy
import json
import os

FIXTURE = os.path.join(os.path.dirname(__file__), "fixtures", "payload_2023-08-20.json")


def load_fixture():
    with open(FIXTURE, encoding="utf-8") as f:
        return json.load(f)


def good_payload():
    """Fixture où Timestral bat la persistance à toutes les échéances (scores synthétiques, cibles < as_of)."""
    p = load_fixture()
    p["scores"] = []
    for h in range(1, 8):
        p["scores"].append({"method": "timestral", "horizon": h, "mae": 0.5 + 0.1 * h, "n": 200,
                            "brier_proxy": 0.04, "max_target_date": "2023-08-19"})
        p["scores"].append({"method": "persistence", "horizon": h, "mae": 0.9 + 0.15 * h, "n": 200,
                            "brier_proxy": 0.1, "max_target_date": "2023-08-19"})
    return p


class FakeCH:
    """Faux ClickHouse : enregistre les requêtes et les insertions."""

    def __init__(self, runs=(), decided=()):
        self.queries, self.inserts = [], []
        self.runs = dict(runs) if isinstance(runs, dict) else {r: "proposal" for r in runs}
        self.decided = set(decided)

    def query_json(self, sql, params=None, readonly=False):
        self.queries.append((sql, dict(params or {}), readonly))
        if "FROM amont.runs" in sql:
            return [{"status": self.runs[params["rid"]]}] if params["rid"] in self.runs else []
        if "FROM amont.approvals" in sql:
            return [{"n": 1 if params["rid"] in self.decided else 0}]
        return []

    def insert_rows(self, table, rows):
        self.inserts.append((table, copy.deepcopy(rows)))
        return len(rows)


def fake_llm(text_by_call):
    calls = []

    def llm(messages, spent_before=0.0, json_mode=False, max_tokens=400):
        text = text_by_call[len(calls)]
        calls.append(messages)
        return {"text": text, "model": "mistral-large-4", "usage": {"prompt_tokens": 1000, "completion_tokens": 100},
                "cost_details": {"input": 0.0007, "output": 0.00021, "total": 0.00091}, "latency_s": 0.0}

    llm.calls = calls
    return llm
