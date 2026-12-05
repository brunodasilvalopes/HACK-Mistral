#!/bin/sh
# Lance `bin/amont <args>` sur vps-ts, à côté du ClickHouse (127.0.0.1:8123) et du venv timestral (~/amont/.venv).
# Repli Python du plan (run_kind = 'python') : timestral appelé en Python, puis INSERT dans ClickHouse.
# Identifiants lus dans ~/.config/amont/clickhouse.env (chmod 600), jamais affichés.
# Usage depuis le Mac : rsync puis `ssh vps-ts sh ~/amont/app/infra/run-on-vps.sh accept-j1 --run --no-vps`.
set -eu
APP="$HOME/amont/app"
ENV_FILE="$HOME/.config/amont/clickhouse.env"
[ -r "$ENV_FILE" ] || { echo "REFUS : $ENV_FILE illisible" >&2; exit 4; }
set -a
. "$ENV_FILE"
set +a
CLICKHOUSE_HOST="http://127.0.0.1:8123"
AMONT_PYTHON="$HOME/amont/.venv/bin/python"
export CLICKHOUSE_HOST AMONT_PYTHON
exec nice -n 10 "$APP/bin/amont" "$@"
