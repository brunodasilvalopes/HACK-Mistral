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


class ContextInsufficient(ValueError):
    """Contexte trop pauvre en mesures : on refuse plutôt que de laisser Timestral prévoir à partir de zéros."""


# Garde-fous du contexte (correctif adversaire J1) : Timestral remplace les NaN par 0, donc un contexte vide
# produirait une « prévision » à 0 °C. On exige assez de mesures récentes et une dernière mesure fraîche.
MIN_RECENT_OBS, RECENT_WINDOW, MAX_STALENESS_DAYS = 60, 90, 2


def check_context(days, vals, issue_date, min_recent=MIN_RECENT_OBS, window=RECENT_WINDOW,
                  max_staleness=MAX_STALENESS_DAYS):
    """Renvoie {observed, observed_recent, last_obs} ou lève ContextInsufficient."""
    obs = [d for d, v in zip(days, vals) if not math.isnan(v)]
    recent = [d for d in obs if d >= issue_date - timedelta(days=window)]
    last = max(obs) if obs else None
    if len(recent) < min_recent:
        raise ContextInsufficient(
            "contexte trop pauvre pour l'émission %s : %d jours mesurés sur les %d derniers (minimum %d), "
            "%d sur %d au total, dernière mesure %s" % (issue_date, len(recent), window, min_recent, len(obs),
                                                        len(days), last or "aucune"))
    if (issue_date - last).days > max_staleness:
        raise ContextInsufficient(
            "dernière mesure le %s, soit %d jours avant l'émission %s (maximum %d)"
            % (last, (issue_date - last).days, issue_date, max_staleness))
    return {"observed": len(obs), "observed_recent": len(recent), "last_obs": last}


COVARIATE_LABEL = "gfs_global ctx previous_day1 + step D+i previous_day(i+1)"


def build_known_covariate(weather_index, issue_date, context_days, horizon=10):
    """Ligne connue sur contexte + (horizon + 1) pas futurs.
    Timestral prévoit les pas QUI SUIVENT le contexte : le contexte finit à D-1, donc le pas 0 est le jour D et le
    pas i le jour D+i (i = 0…horizon). La covariable est lue par position : la position T+i porte l'air du jour D+i.
    Contexte (jour d < D) : GFS previous_day1 du jour d, run émis en d-1 ≤ D-2, donc connu à D, sans fuite.
    Pas i : prévision GFS émise la veille de D pour D+i, lue dans previous_day(i+1) ; NaN dès D+7.
    NaN si absent, jamais 0."""
    from amont.openmeteo import covariate_value

    row = [weather_index.get((d, 1), NAN) if d < issue_date else NAN for d in context_days]
    for i in range(0, horizon + 1):
        row.append(covariate_value(weather_index, issue_date, i))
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
    """contexts : séries finissant à D-1 ; known : lignes de build_known_covariate (contexte + horizon + 1) ou None.
    Le 1er pas prévu par Timestral est le jour qui suit le contexte (D). On demande donc horizon + 1 pas
    (D, D+1, …, D+horizon) et on renvoie les pas 1…horizon : [série][h-1] → 21 quantiles du jour D+h."""
    forecaster = _load_forecaster(size)
    import numpy as np

    steps = horizon + 1
    ctx = np.array(contexts, dtype=float)[:, None, :]
    kwargs = {}
    if known is not None:
        kc = np.array(known, dtype=float)[:, None, :]
        if kc.shape[-1] != ctx.shape[-1] + steps:
            raise ValueError("covariable : %d positions, attendu contexte %d + %d pas (D…D+%d)"
                             % (kc.shape[-1], ctx.shape[-1], steps, horizon))
        kwargs["known_covariates"] = kc
    out = forecaster.forecast(ctx, prediction_length=steps, clip_nonnegative=False, **kwargs)
    q = out.quantiles.detach().cpu().numpy() if hasattr(out.quantiles, "detach") else np.asarray(out.quantiles)
    return [[list(map(float, q[b, 0, s, :])) for s in range(1, steps)] for b in range(q.shape[0])]


def forecast_rows(quantiles_by_h, plant, issue_date, model_size, model_revision, run_id, run_kind,
                  context_days, sql_sha256, covariate=COVARIATE_LABEL, context_last_obs=None):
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
            "context_last_obs": context_last_obs.isoformat() if context_last_obs else None,
        })
    return rows


def new_run_id():
    return uuid.uuid4().hex[:12]


def sha256_text(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()
