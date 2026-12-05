import math
from datetime import date

import pytest

from amont import hubeau


def rec(day, hour, value):
    return {"date_mesure_temp": day, "heure_mesure_temp": hour, "resultat": value}


def test_daily_mean_and_n_obs():
    records = [rec("2022-08-01", "00:00:00", 20.0), rec("2022-08-01", "01:00:00", 22.0),
               rec("2022-08-01", "02:00:00", None), rec("2022-08-02", "00:00:00", 25.5)]
    rows = hubeau.daily_from_hourly(records)
    assert [r["day"] for r in rows] == [date(2022, 8, 1), date(2022, 8, 2)]
    assert rows[0]["temp_mean_c"] == pytest.approx(21.0)
    assert rows[0]["n_obs"] == 2
    assert rows[0]["temp_max_c"] == pytest.approx(22.0)
    assert rows[1]["n_obs"] == 1


def test_duplicate_hours_counted_once():
    records = [rec("2022-08-01", "00:00:00", 20.0), rec("2022-08-01", "00:00:00", 20.0)]
    rows = hubeau.daily_from_hourly(records)
    assert rows[0]["n_obs"] == 1


def test_every_request_respects_page_size_limit():
    urls = hubeau.plan_requests("05152000", date(2021, 6, 1), date(2023, 10, 10))
    assert len(urls) >= 5
    for url, (start, end) in urls:
        q = hubeau.parse_query(url)
        assert int(q["page"]) * int(q["size"]) <= hubeau.MAX_ROWS
        assert (end - start).days + 1 <= 200
    # windows are contiguous and cover the whole period
    windows = [w for _, w in urls]
    assert windows[0][0] == date(2021, 6, 1)
    assert windows[-1][1] == date(2023, 10, 10)
    for (a, b), (c, d) in zip(windows, windows[1:]):
        assert (c - b).days == 1


def test_build_url_refuses_beyond_limit():
    with pytest.raises(ValueError):
        hubeau.build_url("05152000", date(2022, 1, 1), date(2022, 1, 2), page=2, size=20000)


def test_window_overflow_is_an_error():
    payload = {"count": 25000, "data": []}
    with pytest.raises(RuntimeError):
        hubeau.check_complete(payload)
