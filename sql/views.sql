-- Vues Amont (J2). Appliquées par `amont init-db` après schema.sql et functions.sql. Tous les nombres sont en SQL.
-- Seuils : threshold_reg_c (réglementaire, aval) et threshold_proxy_c (proxy amont), toujours libellés ainsi.
-- Persistance : p = 1 si la dernière mesure (q50) dépasse le seuil, sinon 0. Timestral : amont_p_exceed.

-- risk : toutes les prévisions stockées, p_reg et p_proxy (NULL si le seuil manque).
CREATE OR REPLACE VIEW amont.risk AS
SELECT f.run_id AS run_id, f.run_kind AS run_kind, f.created_at AS created_at, f.plant AS plant, f.method AS method,
       f.model_size AS model_size, f.issue_date AS issue_date, f.target_date AS target_date, f.horizon AS horizon,
       f.q10 AS q10, f.q50 AS q50, f.q90 AS q90, f.quantile_levels AS quantile_levels,
       f.quantile_values AS quantile_values, p.threshold_reg_c AS threshold_reg_c,
       p.threshold_proxy_c AS threshold_proxy_c,
       if(isNull(p.threshold_reg_c), NULL,
          if(f.method = 'persistence', toFloat64(f.q50 > assumeNotNull(p.threshold_reg_c)),
             amont_p_exceed(f.quantile_levels, f.quantile_values, assumeNotNull(p.threshold_reg_c)))) AS p_reg,
       if(isNull(p.threshold_proxy_c), NULL,
          if(f.method = 'persistence', toFloat64(f.q50 > assumeNotNull(p.threshold_proxy_c)),
             amont_p_exceed(f.quantile_levels, f.quantile_values, assumeNotNull(p.threshold_proxy_c)))) AS p_proxy
FROM amont.forecasts AS f
INNER JOIN (SELECT * FROM amont.plants FINAL) AS p ON p.plant = f.plant;

-- bt_eval : dernier run de backtest de chaque centrale, joint à la mesure du jour cible (FINAL : sans doublon).
CREATE OR REPLACE VIEW amont.bt_eval AS
SELECT r.plant AS plant, r.method AS method, r.model_size AS model_size, r.run_id AS run_id,
       r.issue_date AS issue_date, r.target_date AS target_date, r.horizon AS horizon, r.q50 AS q50,
       o.temp_mean_c AS obs,
       arrayAvg((l, q) -> greatest(l * (o.temp_mean_c - q), (l - 1) * (o.temp_mean_c - q)),
                r.quantile_levels, r.quantile_values) AS pinball,
       r.p_reg AS p_reg, r.p_proxy AS p_proxy,
       toFloat64(o.temp_mean_c > r.threshold_reg_c) AS y_reg, toFloat64(o.temp_mean_c > r.threshold_proxy_c) AS y_proxy
FROM amont.risk AS r
INNER JOIN (SELECT plant, day, temp_mean_c FROM amont.river_temp_daily FINAL) AS o
    ON o.plant = r.plant AND o.day = r.target_date
WHERE r.run_kind = 'backtest'
  AND r.run_id IN (SELECT argMax(run_id, created_at) FROM amont.forecasts WHERE run_kind = 'backtest' GROUP BY plant);

-- backtest_scores_asof(as_of) : mêmes scores, en ne gardant que les cibles < as_of (le Critique ne voit pas le futur).
CREATE OR REPLACE VIEW amont.backtest_scores_asof AS
SELECT plant, method, horizon, count() AS n, avg(abs(q50 - obs)) AS mae, avg(pinball) AS pinball,
       avg(pow(p_proxy - y_proxy, 2)) AS brier_proxy, avg(pow(p_reg - y_reg, 2)) AS brier_reg,
       max(target_date) AS last_target
FROM amont.bt_eval
WHERE target_date < {as_of:Date}
GROUP BY plant, method, horizon;

-- brier_by_horizon : deux seuils × 10 échéances ; n et n_pos (jours cibles au-dessus du seuil, mesurés).
CREATE OR REPLACE VIEW amont.brier_by_horizon AS
SELECT plant, t.1 AS threshold_kind, horizon,
       avgIf(pow(t.2 - t.3, 2), method = 'timestral') AS brier_timestral,
       avgIf(pow(t.2 - t.3, 2), method = 'persistence') AS brier_persistence,
       countIf(method = 'timestral') AS n, countIf(method = 'timestral' AND t.3 = 1) AS n_pos
FROM amont.bt_eval
ARRAY JOIN [('reg', p_reg, y_reg), ('proxy', p_proxy, y_proxy)] AS t
WHERE t.2 IS NOT NULL
GROUP BY plant, threshold_kind, horizon
ORDER BY plant, threshold_kind, horizon;

-- Épisodes mesurés au seuil proxy, AVEC HYSTÉRÉSIS (correctif adversaire J2) : un épisode commence au premier jour
-- > threshold_proxy_c et ne se termine qu'après un jour < threshold_proxy_c - 0,5 °C (ou un trou de plus de 3 jours
-- dans la série). Un creux à 24,8 °C entre deux jours à 25,1 °C ne crée donc pas un « nouvel » épisode.
-- episode_end = dernier jour au-dessus du seuil ; n_days = durée de début à fin ; n_days_above = jours > seuil.
-- onset_clean = 1 si la veille du début est mesurée et sous le seuil moins la marge (vraie montée, pas une vague
-- déjà proche du seuil) : seuls ces épisodes servent de chiffre de démonstration.
CREATE OR REPLACE VIEW amont.proxy_episodes AS
SELECT plant, min(day) AS episode_start, max(day) AS episode_end,
       toUInt64(dateDiff('day', min(day), max(day)) + 1) AS n_days, count() AS n_days_above,
       max(temp_mean_c) AS peak_c, any(thr) AS threshold_proxy_c, 0.5 AS hysteresis_c,
       argMin(prev_c, day) AS prev_day_c,
       toUInt8(argMin(prev_day = day - 1 AND prev_c < thr - 0.5, day)) AS onset_clean
FROM (
    SELECT plant, day, temp_mean_c, thr, prev_c, prev_day,
           sum(toUInt32(temp_mean_c < thr - 0.5 OR dateDiff('day', prev_day, day) > 3))
               OVER (PARTITION BY plant ORDER BY day ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS seg
    FROM (
        SELECT d.plant AS plant, d.day AS day, d.temp_mean_c AS temp_mean_c,
               assumeNotNull(p.threshold_proxy_c) AS thr,
               lagInFrame(d.temp_mean_c) OVER w AS prev_c, lagInFrame(d.day) OVER w AS prev_day
        FROM (SELECT plant, day, temp_mean_c FROM amont.river_temp_daily FINAL) AS d
        INNER JOIN (SELECT * FROM amont.plants FINAL) AS p ON p.plant = d.plant
        WHERE p.threshold_proxy_c IS NOT NULL
        WINDOW w AS (PARTITION BY d.plant ORDER BY d.day ROWS BETWEEN 1 PRECEDING AND CURRENT ROW)
    )
)
WHERE temp_mean_c > thr
GROUP BY plant, seg;

-- proxy_alerts : par méthode et échéance, alertes (p_proxy ≥ 0,5), touches, fausses alertes (y = 0), manqués.
CREATE OR REPLACE VIEW amont.proxy_alerts AS
SELECT plant, method, horizon, count() AS n, countIf(p_proxy >= 0.5) AS alerts,
       countIf(p_proxy >= 0.5 AND y_proxy = 1) AS hits, countIf(p_proxy >= 0.5 AND y_proxy = 0) AS false_alarms,
       countIf(p_proxy < 0.5 AND y_proxy = 1) AS misses
FROM amont.bt_eval
WHERE p_proxy IS NOT NULL
GROUP BY plant, method, horizon;

-- lead_time : pour chaque épisode couvert par le backtest, délai d'anticipation de chaque méthode sur le PREMIER
-- jour de l'épisode = plus grand h tel que p_proxy ≥ 0,5 à TOUTES les échéances 1…h (0 = pas anticipé ; une alerte
-- isolée à J+7 sans J+1…J+6 ne compte pas). À côté : fausses alertes / alertes de la méthode à cette échéance sur tout
-- le backtest (NULL si délai 0). Plus les arrêts validés (sans série : NULL).
CREATE OR REPLACE VIEW amont.lead_time AS
SELECT l.plant AS plant, 'proxy_episode' AS kind, l.start_day AS start_day, l.end_day AS end_day,
       l.n_days AS n_days, l.peak_c AS peak_c, l.threshold_c AS threshold_c,
       toNullable(l.prev_day_c) AS prev_day_c, l.onset_clean AS onset_clean,
       toNullable(l.lead_t) AS lead_timestral_days, toNullable(l.lead_p) AS lead_persistence_days,
       if(l.lead_t = 0, NULL, toNullable(ft.false_alarms)) AS fa_timestral_at_lead,
       if(l.lead_t = 0, NULL, toNullable(ft.alerts)) AS alerts_timestral_at_lead,
       if(l.lead_p = 0, NULL, toNullable(fp.false_alarms)) AS fa_persistence_at_lead,
       if(l.lead_p = 0, NULL, toNullable(fp.alerts)) AS alerts_persistence_at_lead,
       '' AS note
FROM (
    SELECT e.plant AS plant, e.episode_start AS start_day, e.episode_end AS end_day, e.n_days AS n_days,
           e.peak_c AS peak_c, e.threshold_proxy_c AS threshold_c, e.prev_day_c AS prev_day_c,
           e.onset_clean AS onset_clean,
           arraySort(groupArrayIf(b.horizon, b.method = 'timestral' AND b.p_proxy >= 0.5)) AS ht,
           arraySort(groupArrayIf(b.horizon, b.method = 'persistence' AND b.p_proxy >= 0.5)) AS hp,
           toUInt8(arrayCount((h, i) -> h = i, ht, arrayEnumerate(ht))) AS lead_t,
           toUInt8(arrayCount((h, i) -> h = i, hp, arrayEnumerate(hp))) AS lead_p
    FROM amont.proxy_episodes AS e
    INNER JOIN amont.bt_eval AS b ON b.plant = e.plant AND b.target_date = e.episode_start
    GROUP BY e.plant, e.episode_start, e.episode_end, e.n_days, e.peak_c, e.threshold_proxy_c, e.prev_day_c,
             e.onset_clean
) AS l
LEFT JOIN (SELECT plant, horizon, false_alarms, alerts FROM amont.proxy_alerts WHERE method = 'timestral') AS ft
    ON ft.plant = l.plant AND ft.horizon = l.lead_t
LEFT JOIN (SELECT plant, horizon, false_alarms, alerts FROM amont.proxy_alerts WHERE method = 'persistence') AS fp
    ON fp.plant = l.plant AND fp.horizon = l.lead_p
UNION ALL
SELECT plant, 'outage' AS kind, toDate(parseDateTimeBestEffortOrZero(start_ts)) AS start_day,
       toDate(parseDateTimeBestEffortOrZero(end_ts)) AS end_day, toUInt64(0) AS n_days, toFloat64(0) AS peak_c,
       toFloat64(0) AS threshold_c, CAST(NULL AS Nullable(Float64)) AS prev_day_c, toUInt8(0) AS onset_clean,
       CAST(NULL AS Nullable(UInt8)) AS lead_timestral_days, CAST(NULL AS Nullable(UInt8)) AS lead_persistence_days,
       CAST(NULL AS Nullable(UInt64)) AS fa_timestral_at_lead, CAST(NULL AS Nullable(UInt64)) AS alerts_timestral_at_lead,
       CAST(NULL AS Nullable(UInt64)) AS fa_persistence_at_lead,
       CAST(NULL AS Nullable(UInt64)) AS alerts_persistence_at_lead,
       'arrêt validé, pas de série 2026 (no_series), délai non mesurable' AS note
FROM amont.outages
WHERE validated_by != '';

-- plant_status : no_series quand la centrale n'a pas de station ou aucun jour mesuré (même règle que Python).
CREATE OR REPLACE VIEW amont.plant_status AS
SELECT p.plant AS plant, p.station_code AS station_code, ifNull(s.n_days, 0) AS n_days, s.last_day AS last_day,
       if(p.station_code = '' OR ifNull(s.n_days, 0) = 0, 'no_series', 'ok') AS status
FROM (SELECT * FROM amont.plants FINAL) AS p
LEFT JOIN (SELECT plant, toUInt64(count()) AS n_days, max(day) AS last_day
           FROM amont.river_temp_daily FINAL GROUP BY plant) AS s ON s.plant = p.plant
SETTINGS join_use_nulls = 1;

-- scenario_eur : scénario chiffré (hypothèses saisies, jamais un LLM) : MWh perdus × fourchette de prix.
CREATE OR REPLACE VIEW amont.scenario_eur AS
SELECT assumption_id, plant, mw, hours, mw * hours AS mwh, price_low_eur_mwh, price_high_eur_mwh,
       mw * hours * price_low_eur_mwh AS eur_low, mw * hours * price_high_eur_mwh AS eur_high, note
FROM amont.scenario_assumptions FINAL
