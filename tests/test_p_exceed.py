import pytest

from amont import ch, quantiles

LEVELS = quantiles.LEVELS


def ramp(center):
    # 21 strictly increasing quantiles, q50 == center
    return [center + (i - 10) * 0.5 for i in range(21)]


def test_levels_are_the_21_timestral_levels():
    assert len(LEVELS) == 21
    assert LEVELS[0] == 0.01 and LEVELS[10] == 0.5 and LEVELS[-1] == 0.99


def test_q50_equal_threshold_gives_half():
    assert quantiles.p_exceed(ramp(28.0), 28.0) == pytest.approx(0.5)


def test_tails_are_capped():
    assert quantiles.p_exceed(ramp(28.0), 10.0) == pytest.approx(0.99)
    assert quantiles.p_exceed(ramp(28.0), 40.0) == pytest.approx(0.01)


def test_interpolation_between_neighbours():
    vals = ramp(28.0)
    mid = (vals[10] + vals[11]) / 2  # between q50 and q55
    assert quantiles.p_exceed(vals, mid) == pytest.approx(1 - 0.525)


@pytest.mark.skipif(not ch.available(), reason="ClickHouse non joignable (CLICKHOUSE_HOST absent)")
def test_sql_function_matches_python():
    for thr, expected in [(28.0, 0.5), (10.0, 0.99), (40.0, 0.01)]:
        got = float(ch.query(
            "SELECT amont_p_exceed(%s, %s, %s)" % (LEVELS, ramp(28.0), thr)).strip())
        assert got == pytest.approx(expected)
