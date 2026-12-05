-- Schéma Amont (ClickHouse). Appliqué par `amont init-db` (jamais de secret ici).
CREATE DATABASE IF NOT EXISTS amont;

CREATE TABLE IF NOT EXISTS amont.plants (
    plant String, lat Float64, lon Float64, station_code String,
    threshold_reg_c Nullable(Float64), threshold_proxy_c Nullable(Float64),
    season_start String, season_end String, reg_source String,
    loaded_at DateTime DEFAULT now()
) ENGINE = ReplacingMergeTree(loaded_at) ORDER BY plant;

-- Vide au départ : seules les lignes de data/outages.csv avec validated_by y entrent.
CREATE TABLE IF NOT EXISTS amont.outages (
    plant String, unit String, start_ts String, end_ts String, kind String, reason String,
    announced_ts String, source_url String, source_url_2 String, status String, validated_by String, note String,
    loaded_at DateTime DEFAULT now()
) ENGINE = MergeTree ORDER BY (plant, start_ts);

CREATE TABLE IF NOT EXISTS amont.provenance (
    source String, url String, sha256 String, license String, file String, n_records UInt64,
    fetched_at DateTime DEFAULT now()
) ENGINE = ReplacingMergeTree(fetched_at) ORDER BY (source, sha256);

CREATE TABLE IF NOT EXISTS amont.river_temp_daily (
    plant String, station_code String, day Date,
    temp_mean_c Float64, temp_min_c Float64, temp_max_c Float64, n_obs UInt16,
    loaded_at DateTime DEFAULT now()
) ENGINE = ReplacingMergeTree(loaded_at) ORDER BY (plant, station_code, day);

CREATE TABLE IF NOT EXISTS amont.weather_forecast (
    plant String, model String, valid_day Date, lead_days UInt8,
    temp_mean_c Float64, temp_max_c Float64, n_hours UInt8,
    loaded_at DateTime DEFAULT now()
) ENGINE = ReplacingMergeTree(loaded_at) ORDER BY (plant, model, valid_day, lead_days);

-- Ajout seul : chaque appel crée de nouvelles lignes (created_at, run_id).
CREATE TABLE IF NOT EXISTS amont.forecasts (
    run_id String, run_kind LowCardinality(String), created_at DateTime64(3) DEFAULT now64(3),
    plant String, method LowCardinality(String), model_name String, model_size LowCardinality(String),
    model_revision String, issue_date Date, target_date Date, horizon UInt8,
    quantile_levels Array(Float64), quantile_values Array(Float64),
    q10 Float64 MATERIALIZED quantile_values[3], q50 Float64 MATERIALIZED quantile_values[11],
    q90 Float64 MATERIALIZED quantile_values[19],
    context_days UInt16, covariate String, sql_sha256 String, context_last_obs Nullable(Date)
) ENGINE = MergeTree ORDER BY (plant, method, issue_date, horizon, created_at);
-- context_days = nombre de jours MESURÉS dans les 365 du contexte (avant le 2026-12-05 14:50 : toujours 365,
-- longueur de la fenêtre). context_last_obs = date de la dernière mesure (NULL sur les lignes antérieures).
ALTER TABLE amont.forecasts ADD COLUMN IF NOT EXISTS context_last_obs Nullable(Date);

CREATE TABLE IF NOT EXISTS amont.backtest_scores (
    plant String, method String, model_size String, horizon UInt8, metric String, value Float64, n UInt32,
    period String, computed_at DateTime DEFAULT now()
) ENGINE = MergeTree ORDER BY (plant, method, horizon, metric);

-- Écrite seulement par `amont approve` (humain), jamais par un agent.
CREATE TABLE IF NOT EXISTS amont.approvals (
    run_id String, decision LowCardinality(String), decided_by String, comment String,
    decided_at DateTime DEFAULT now()
) ENGINE = MergeTree ORDER BY (run_id, decided_at);

CREATE TABLE IF NOT EXISTS amont.agent_outputs (
    run_id String, trace_id String, agent String, step UInt8, input String, output String,
    model String, input_tokens UInt32, output_tokens UInt32, cost_usd Float64,
    created_at DateTime64(3) DEFAULT now64(3)
) ENGINE = MergeTree ORDER BY (run_id, step);

CREATE TABLE IF NOT EXISTS amont.runs (
    run_id String, trace_id String, question String, as_of Date, status LowCardinality(String),
    cost_usd Float64, created_at DateTime64(3) DEFAULT now64(3)
) ENGINE = MergeTree ORDER BY (created_at, run_id);

CREATE TABLE IF NOT EXISTS amont.scenario_assumptions (
    assumption_id String, plant String, mw Float64, hours Float64, price_low_eur_mwh Float64,
    price_high_eur_mwh Float64, note String, loaded_at DateTime DEFAULT now()
) ENGINE = ReplacingMergeTree(loaded_at) ORDER BY assumption_id;
