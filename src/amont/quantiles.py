"""P(T > seuil) à partir des 21 quantiles Timestral (référence Python de amont.amont_p_exceed en SQL)."""

LEVELS = [0.01] + [round(0.05 * i, 2) for i in range(1, 20)] + [0.99]


def p_exceed(values, threshold, levels=LEVELS):
    """Interpolation linéaire de la CDF entre quantiles voisins ; queues plafonnées à 1-l_min / 1-l_max."""
    if threshold < values[0]:
        return 1.0 - levels[0]
    if threshold >= values[-1]:
        return 1.0 - levels[-1]
    i = max(k for k in range(len(values)) if values[k] <= threshold)
    lo, hi = values[i], values[i + 1]
    frac = (threshold - lo) / (hi - lo) if hi > lo else 0.0
    cdf = levels[i] + frac * (levels[i + 1] - levels[i])
    return 1.0 - cdf
