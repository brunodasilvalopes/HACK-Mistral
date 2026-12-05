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

-- Épisodes mesurés au seuil proxy : jours consécutifs avec temp_mean_c > threshold_proxy_c.
CREATE OR REPLACE VIEW amont.proxy_episodes AS
SELECT plant, min(day) AS episode_start, max(day) AS episode_end, count() AS n_days, max(temp_mean_c) AS peak_c,
       any(threshold_proxy_c) AS threshold_proxy_c
FROM (
    SELECT d.plant AS plant, d.day AS day, d.temp_mean_c AS temp_mean_c, p.threshold_proxy_c AS threshold_proxy_c,
           toInt64(toUInt32(d.day)) - row_number() OVER (PARTITION BY d.plant ORDER BY d.day) AS grp
    FROM (SELECT plant, day, temp_mean_c FROM amont.river_temp_daily FINAL) AS d
    INNER JOIN (SELECT * FROM amont.plants FINAL) AS p ON p.plant = d.plant
    WHERE p.threshold_proxy_c IS NOT NULL AND d.temp_mean_c > p.threshold_proxy_c
)
GROUP BY plant, grp;

-- lead_time : pour chaque épisode couvert par le backtest, la plus longue échéance à laquelle chaque méthode
-- annonçait p_proxy ≥ 0,5 pour le premier jour (0 = pas anticipé). Plus les arrêts validés (sans série : NULL).
CREATE OR REPLACE VIEW amont.lead_time AS
SELECT e.plant AS plant, 'proxy_episode' AS kind, e.episode_start AS start_day, e.episode_end AS end_day,
       e.n_days AS n_days, e.peak_c AS peak_c, e.threshold_proxy_c AS threshold_c,
       toNullable(maxIf(b.horizon, b.method = 'timestral' AND b.p_proxy >= 0.5)) AS lead_timestral_days,
       toNullable(maxIf(b.horizon, b.method = 'persistence' AND b.p_proxy >= 0.5)) AS lead_persistence_days,
       '' AS note
FROM amont.proxy_episodes AS e
INNER JOIN amont.bt_eval AS b ON b.plant = e.plant AND b.target_date = e.episode_start
GROUP BY e.plant, e.episode_start, e.episode_end, e.n_days, e.peak_c, e.threshold_proxy_c
UNION ALL
SELECT plant, 'outage' AS kind, toDate(parseDateTimeBestEffortOrZero(start_ts)) AS start_day,
       toDate(parseDateTimeBestEffortOrZero(end_ts)) AS end_day, toUInt64(0) AS n_days, toFloat64(0) AS peak_c,
       toFloat64(0) AS threshold_c, CAST(NULL AS Nullable(UInt8)) AS lead_timestral_days,
       CAST(NULL AS Nullable(UInt8)) AS lead_persistence_days,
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
