"""J2 : backtest sans fuite, persistance, Brier calculé à la main, configuration des centrales (no_series)."""

import math
import random
from datetime import date, timedelta

import pytest

from amont import backtest, ch


def _river(start=date(2021, 6, 1), end=date(2023, 10, 10)):
    out, d = {}, start
    while d <= end:
        out[d] = 15.0 + (d.toordinal() % 7)
        d += timedelta(days=1)
    return out


def _weather_encoding_run_date(start=date(2021, 6, 1), end=date(2023, 10, 10)):
    """Valeur = ordinal du jour d'émission du run (valid_day - lead) : on lit la provenance dans la ligne."""
    idx, d = {}, start
    while d <= end:
        for lead in range(1, 8):
            idx[(d, lead)] = float((d - timedelta(days=lead)).toordinal())
        d += timedelta(days=1)
    return idx


def test_issue_dates_summers():
    days = backtest.issue_dates([2022, 2023])
    assert len(days) == 244 and days[0] == date(2022, 6, 1) and days[-1] == date(2023, 9, 30)


def test_no_leak():
    river, weather = _river(), _weather_encoding_run_date()
    rnd = random.Random(20261205)
    issues = sorted(rnd.sample(backtest.issue_dates([2022, 2023]), 20))
    batch = backtest.build_inputs(river, weather, issues)
    assert len(batch) == 20
    for item in batch:
        d = item["issue_date"]
        assert all(day < d for day in item["context_dates"])
        assert len(item["context"]) == 365
        # covariable : chaque valeur connue vient d'un run émis strictement avant D
        known = [v for v in item["known"] if not math.isnan(v)]
        assert known and all(v < d.toordinal() for v in known)
        # pas i = jour D+i (i = 0…10) ; i ≤ 6 : run émis la veille de D (previous_day(i+1)) ; i ≥ 7 : NaN
        hz = item["known"][365:]
        assert len(hz) == backtest.HORIZON + 1
        assert all(v == (d - timedelta(days=1)).toordinal() for v in hz[:7])
        assert all(math.isnan(v) for v in hz[7:])
        # persistance = dernière mesure avant D
        assert item["persistence"] == river[d - timedelta(days=1)]


def test_persistence_rows_and_probability():
    rows = backtest.persistence_rows(24.0, "golfech", date(2023, 8, 1), "r1")
    assert len(rows) == 10 and rows[0]["method"] == "persistence" and rows[0]["model_size"] == "none"
    assert all(v == 24.0 for v in rows[0]["quantile_values"]) and len(rows[0]["quantile_values"]) == 21
    assert backtest.prob_exceed("persistence", rows[0]["quantile_values"], 25.0) == 0.0
    assert backtest.prob_exceed("persistence", rows[0]["quantile_values"], 23.0) == 1.0


def test_brier_by_hand():
    # (p - y)^2 : (0.8-1)^2=0.04 ; (0.3-0)^2=0.09 ; (1-1)^2=0 ; (0-1)^2=1 → somme 1.13 / 4 = 0.2825
    assert backtest.brier([0.8, 0.3, 1.0, 0.0], [1, 0, 1, 1]) == pytest.approx(0.2825)
    # persistance sur un mini-jeu : seuil 25, dernières mesures 24, 26, 26 ; observées 26, 26, 24
    probs = [backtest.prob_exceed("persistence", [v] * 21, 25.0) for v in (24.0, 26.0, 26.0)]
    assert probs == [0.0, 1.0, 1.0]
    assert backtest.brier(probs, [1, 1, 0]) == pytest.approx((1 + 0 + 1) / 3)


def test_pinball_by_hand():
    # obs 20, q = 21 pour tous les niveaux : perte (l-1)*(20-21) = 1-l ; moyenne sur LEVELS = 1 - 0.5 = 0.5
    assert backtest.pinball([21.0] * 21, 20.0) == pytest.approx(0.5)


def test_plants_config_accepts_row_without_station(tmp_path):
    csv_text = ("plant,lat,lon,station_code,threshold_reg_c,threshold_proxy_c,season_start,season_end,reg_source\n"
                "golfech,44.1,0.8,05152000,28,25,06-01,09-30,x\n"
                "bugey,45.8,5.3,,26,,06-01,09-30,y\n")
    p = tmp_path / "plants.csv"
    p.write_text(csv_text, encoding="utf-8")
    plants = backtest.read_plants_file(str(p))
    assert plants["bugey"]["station_code"] == "" and plants["bugey"]["threshold_proxy_c"] is None
    assert backtest.series_status(plants["bugey"], n_days=0) == "no_series"
    assert backtest.series_status(plants["golfech"], n_days=800) == "ok"


needs_ch = pytest.mark.skipif(not ch.available(), reason="ClickHouse non joignable (CLICKHOUSE_HOST)")


@needs_ch
def test_plants_config_views_cover_new_plant_without_code_change():
    """Une ligne sans station dans amont.plants → plant_status = no_series, et risk couvre la nouvelle centrale."""
    name = "zz_test_noseries"
    try:
        ch.insert_rows("amont.plants", [{"plant": name, "lat": 0, "lon": 0, "station_code": "",
                                         "threshold_reg_c": 26.0, "threshold_proxy_c": None, "season_start": "06-01",
                                         "season_end": "09-30", "reg_source": "test"}])
        st = ch.query("SELECT status FROM amont.plant_status WHERE plant = '%s' FORMAT TSV" % name).strip()
        assert st == "no_series"
        rows = backtest.persistence_rows(27.0, name, date(2023, 8, 1), "zztest")
        for r in rows:
            r["run_kind"] = "test"
        ch.insert_rows("amont.forecasts", rows)
        got = ch.query("SELECT count(), min(p_reg), max(p_reg) FROM amont.risk WHERE plant = '%s' FORMAT TSV"
                       % name).split()
        assert got == ["10", "1", "1"]
    finally:
        ch.query("DELETE FROM amont.plants WHERE plant = '%s'" % name)
        ch.query("DELETE FROM amont.forecasts WHERE plant = '%s'" % name)


@needs_ch
def test_sql_brier_matches_python():
    """Le Brier de la vue SQL est celui recalculé en Python à partir des lignes de bt_eval."""
    n = int(ch.query("SELECT count() FROM amont.bt_eval WHERE plant = 'golfech' FORMAT TSV").strip() or 0)
    if n == 0:
        pytest.skip("pas encore de backtest en base")
    tsv = ch.query("SELECT p_proxy, y_proxy FROM amont.bt_eval WHERE plant='golfech' AND method='persistence' "
                   "AND horizon = 1 FORMAT TSV")
    pairs = [tuple(map(float, l.split("\t"))) for l in tsv.strip().splitlines()]
    want = backtest.brier([p for p, _ in pairs], [y for _, y in pairs])
    got = float(ch.query("SELECT brier_persistence FROM amont.brier_by_horizon WHERE plant='golfech' AND "
                         "threshold_kind='proxy' AND horizon=1 FORMAT TSV").strip())
    assert got == pytest.approx(want, abs=1e-9)


def _fc_row(plant, method, target, h, value, run_id):
    return {"run_id": run_id, "run_kind": "backtest", "plant": plant, "method": method, "model_name": method,
            "model_size": "28M" if method == "timestral" else "none", "model_revision": "",
            "issue_date": (target - timedelta(days=h)).isoformat(), "target_date": target.isoformat(), "horizon": h,
            "quantile_levels": backtest.LEVELS, "quantile_values": [value] * 21, "context_days": 0,
            "covariate": "", "sql_sha256": "", "context_last_obs": None}


@needs_ch
def test_episodes_hysteresis_and_lead_time_requires_consecutive_horizons():
    """Correctif adversaire J2 : un creux à 24,8 °C ne coupe pas l'épisode (hystérésis 0,5 °C) ; le délai exige
    p ≥ 0,5 à toutes les échéances 1…h ; les fausses alertes de la méthode à cette échéance sont affichées."""
    name, d0 = "zz_test_episodes", date(2030, 7, 1)
    temps = [24.0, 25.1, 25.2, 24.8, 24.9, 25.3, 24.0, 24.6, 25.5, 24.0]
    day = [d0 + timedelta(days=i) for i in range(len(temps))]
    try:
        ch.insert_rows("amont.plants", [{"plant": name, "lat": 0, "lon": 0, "station_code": "X",
                                         "threshold_reg_c": 28.0, "threshold_proxy_c": 25.0, "season_start": "06-01",
                                         "season_end": "09-30", "reg_source": "test"}])
        ch.insert_rows("amont.river_temp_daily", [{"plant": name, "station_code": "X", "day": d.isoformat(),
                                                   "temp_mean_c": t, "temp_min_c": t, "temp_max_c": t, "n_obs": 24}
                                                  for d, t in zip(day, temps)])
        rows = []
        for h in range(1, 11):  # cible = 1er jour de l'épisode A (day[1], mesuré 25,1 → y = 1)
            rows.append(_fc_row(name, "timestral", day[1], h, 26.0 if h in (1, 2, 3, 7) else 24.0, "zzbt"))
            rows.append(_fc_row(name, "persistence", day[1], h, 26.0 if h == 5 else 24.0, "zzbt"))
        rows.append(_fc_row(name, "timestral", day[6], 3, 26.0, "zzbt"))  # fausse alerte à J+3 (24,0 mesuré)
        ch.insert_rows("amont.forecasts", rows)
        ep = ch.query("SELECT episode_start, episode_end, n_days, n_days_above, onset_clean FROM amont.proxy_episodes "
                      "WHERE plant = '%s' ORDER BY episode_start FORMAT TSV" % name).strip().splitlines()
        assert ep == ["%s\t%s\t5\t3\t1" % (day[1], day[5]), "%s\t%s\t1\t1\t0" % (day[8], day[8])]
        lt = ch.query("SELECT start_day, lead_timestral_days, lead_persistence_days, fa_timestral_at_lead, "
                      "alerts_timestral_at_lead, fa_persistence_at_lead FROM amont.lead_time WHERE plant = '%s' "
                      "AND kind = 'proxy_episode' FORMAT TSV" % name).strip().splitlines()
        # Timestral : J+1…J+3 puis trou → 3 (pas 7) ; persistance : J+5 isolé → 0 ; 1 fausse alerte sur 2 à J+3.
        assert lt == ["%s\t3\t0\t1\t2\t\\N" % day[1]]
    finally:
        for table in ("plants", "river_temp_daily", "forecasts"):
            ch.query("DELETE FROM amont.%s WHERE plant = '%s'" % (table, name))
