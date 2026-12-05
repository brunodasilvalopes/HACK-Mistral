"""Prévision Timestral : contexte sans fuite (jours < issue_date), covariable GFS previous_day(h+1), stockage.

Chemin visé : UDF ClickHouse `timestralForecast` (sql/forecast_timestral.sql). Repli : timestral appelé en Python
puis INSERT (run_kind = 'python'), déclaré comme tel. Sans timestral installé, on refuse : aucune prévision inventée.
"""

import hashlib
import math
import os
import re
import uuid
from datetime import timedelta

from amont.quantiles import LEVELS

NAN = float("nan")


class ForecastUnavailable(RuntimeError):
    pass


# Poids épinglés à un commit Hugging Face (jamais une branche). 28M : commit du 2026-10-19, lu sur
# https://huggingface.co/api/models/mistralai/Timestral-28M (champ « sha ») le 2026-12-05.
PINNED_REVISIONS = {"28M": "49b26409ac87b5935539a5d8ffe7f397b720db47"}
MODELS = {"28M": "mistralai/Timestral-28M"}  # taille → dépôt Hugging Face
_SHA = re.compile(r"^[0-9a-f]{40}$")


def model_revision(size):
    """Commit des poids : AMONT_TIMESTRAL_<size>_REVISION s'il est défini (40 hex obligatoires), sinon l'épinglé."""
    env = "AMONT_TIMESTRAL_%s_REVISION" % size
    rev = os.environ.get(env, PINNED_REVISIONS[size])
    if not _SHA.match(rev):
        raise ForecastUnavailable("%s doit être un commit complet (40 hex), pas « %s » : jamais une branche" % (env, rev))
    return rev


def build_context(daily, issue_date, length=365):
    """daily : {date: temp_mean_c}. Renvoie (jours, valeurs) sur les `length` jours < issue_date, NaN si trou."""
    days = [issue_date - timedelta(days=length - i) for i in range(length)]
    vals = [daily.get(d, NAN) for d in days]
    vals = [NAN if v is None else float(v) for v in vals]
    return days, vals


def build_known_covariate(weather_index, issue_date, context_days, horizon=10):
    """Ligne connue sur contexte + horizon. Contexte : NaN (pas de covariable passée au J1).
    Horizon h : prévision GFS émise la veille de D pour D+h, lue dans previous_day(h+1) ; NaN au-delà de J+6."""
    from amont.openmeteo import covariate_value

    row = [NAN] * len(context_days)
    for h in range(1, horizon + 1):
        row.append(covariate_value(weather_index, issue_date, h))
    return row


def _load_forecaster(size):
    try:
        from timestral import TimestralForecaster  # noqa: WPS433 (import paresseux, paquet tiers non approuvé au J1)
    except ImportError as exc:
        raise ForecastUnavailable(
            "timestral n'est pas installé : vet-repo a rendu DO_NOT_INSTALL, en attente de l'accord de Bruno "
            "(voir DECISIONS.md)") from exc
    repo, rev = MODELS[size], model_revision(size)
    return TimestralForecaster.from_pretrained(repo, revision=rev)


def timestral_quantiles(contexts, known, horizon, size):
    """contexts : liste de séries ; known : liste de lignes ou None. Renvoie [série][h] → 21 quantiles."""
    forecaster = _load_forecaster(size)
    import numpy as np

    ctx = np.array(contexts, dtype=float)[:, None, :]
    kwargs = {}
    if known is not None:
        kwargs["known_covariates"] = np.array(known, dtype=float)[:, None, :]
    out = forecaster.forecast(ctx, prediction_length=horizon, clip_nonnegative=False, **kwargs)
    q = out.quantiles.detach().cpu().numpy() if hasattr(out.quantiles, "detach") else np.asarray(out.quantiles)
    return [[list(map(float, q[b, 0, h, :])) for h in range(horizon)] for b in range(q.shape[0])]


def forecast_rows(quantiles_by_h, plant, issue_date, model_size, model_revision, run_id, run_kind,
                  context_days, sql_sha256, covariate="gfs_global previous_day(h+1)"):
    rows = []
    for h, qv in enumerate(quantiles_by_h, start=1):
        if any(math.isnan(v) for v in qv):
            raise ValueError("quantiles NaN à l'échéance %d" % h)
        rows.append({
            "run_id": run_id, "run_kind": run_kind, "plant": plant, "method": "timestral",
            "model_name": MODELS.get(model_size, model_size), "model_size": model_size,
            "model_revision": model_revision, "issue_date": issue_date.isoformat(),
            "target_date": (issue_date + timedelta(days=h)).isoformat(), "horizon": h,
            "quantile_levels": LEVELS, "quantile_values": qv, "context_days": context_days,
            "covariate": covariate, "sql_sha256": sql_sha256,
        })
    return rows


def new_run_id():
    return uuid.uuid4().hex[:12]


def sha256_text(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()
