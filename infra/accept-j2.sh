#!/bin/sh
# Acceptation J2, sur vps-ts : backtest chronométré puis requêtes de contrôle (tout calculé par ClickHouse).
# Usage depuis le Mac : rsync (voir README) puis `ssh vps-ts sh ~/amont/app/infra/accept-j2.sh`.
set -eu
R="sh $HOME/amont/app/infra/run-on-vps.sh"
$R init-db
start=$(date +%s)
$R backtest --plant golfech --model 28M
echo "DURÉE backtest : $(( $(date +%s) - start )) s (critère < 120 s)"
$R sql "SELECT method, horizon, n, round(value, 3) AS mae FROM amont.backtest_scores WHERE plant='golfech' AND metric='mae' ORDER BY method, horizon"
$R sql "SELECT method, horizon, n, round(value, 3) AS pinball FROM amont.backtest_scores WHERE plant='golfech' AND metric='pinball' ORDER BY method, horizon"
$R sql "SELECT threshold_kind, horizon, round(brier_timestral, 4) AS brier_timestral, round(brier_persistence, 4) AS brier_persistence, n, n_pos FROM amont.brier_by_horizon WHERE plant='golfech'"
$R sql "SELECT start_day, end_day, n_days, round(peak_c, 2) AS peak, round(prev_day_c, 2) AS veille, onset_clean, lead_timestral_days AS lead_t, fa_timestral_at_lead AS fa_t, alerts_timestral_at_lead AS al_t, lead_persistence_days AS lead_p, fa_persistence_at_lead AS fa_p, alerts_persistence_at_lead AS al_p FROM amont.lead_time WHERE plant='golfech' ORDER BY start_day"
$R sql "SELECT method, horizon, n, alerts, hits, false_alarms, misses FROM amont.proxy_alerts WHERE plant='golfech' AND horizon IN (1, 3, 5, 7, 10) ORDER BY method, horizon"
$R sql "SELECT * FROM amont.plant_status"
$R sql "SELECT method, horizon, n, round(mae, 3) AS mae, last_target FROM amont.backtest_scores_asof(as_of='2023-08-20') WHERE plant='golfech' AND horizon IN (1, 5, 10) ORDER BY method, horizon"
$R sql "SELECT count() AS rows, uniqExact(plant, day) AS uniq FROM amont.river_temp_daily FINAL"
