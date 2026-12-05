"""La révision des poids Timestral est un commit épinglé, jamais une branche (« main »)."""

import re

import pytest

from amont import forecast

SHA = re.compile(r"^[0-9a-f]{40}$")


def test_default_revision_is_a_pinned_commit(monkeypatch):
    monkeypatch.delenv("AMONT_TIMESTRAL_28M_REVISION", raising=False)
    rev = forecast.model_revision("28M")
    assert SHA.match(rev) and rev != "main"
    assert forecast.MODELS["28M"] == "mistralai/Timestral-28M"


@pytest.mark.parametrize("bad", ["main", "v1.0", "49b2640", ""])
def test_branch_or_short_revision_is_refused(monkeypatch, bad):
    monkeypatch.setenv("AMONT_TIMESTRAL_28M_REVISION", bad)
    with pytest.raises(forecast.ForecastUnavailable):
        forecast.model_revision("28M")


def test_override_with_full_sha_is_accepted(monkeypatch):
    monkeypatch.setenv("AMONT_TIMESTRAL_28M_REVISION", "a" * 40)
    assert forecast.model_revision("28M") == "a" * 40
