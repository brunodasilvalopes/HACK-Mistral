# Développement — Amont

Projet du hackathon Mistral (5 déc. 2026) : prévoir le risque que la température d'un fleuve dépasse le seuil d'une
centrale (Golfech d'abord, puis Bugey), avec **Timestral** pour toutes les prévisions, **ClickHouse** pour tout
stocker (prévisions avec `created_at` et `model_size`), **Langfuse** pour tout tracer, un backtest, et **aucune action
dans le monde réel sans humain** (table `approvals` écrite seulement par `amont approve`).

## Règles du dépôt

- Français pour les docs et les commits ; code et identifiants en anglais. Commits avec `git commit -F <fichier>`.
- Les nombres (prévisions, probabilités, scores, euros) sont calculés en SQL ou en code, **jamais par un LLM**.
- Contexte de prévision : toujours `day < issue_date`. Covariable météo : `previous_day(h+1)` (run émis avant D).
- Trous = NaN, jamais 0. Aucune température 2026 fabriquée (pas de série Hub'Eau : voir DECISIONS.md).
- Seuils : `threshold_reg_c` (réglementaire aval) et `threshold_proxy_c` (proxy amont) dans `config/plants.csv`,
  toujours libellés comme tels.
- Secrets lus dans l'environnement ou `~/.config/amont/.env` (hors dépôt, chmod 600) : `MISTRAL_API_KEY`,
  `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_HOST`, `CLICKHOUSE_HOST`, `CLICKHOUSE_USER`,
  `CLICKHOUSE_PASSWORD`. Jamais affichés, jamais écrits dans le dépôt, les traces ou `agent_outputs`.
- Code tiers (timestral, torch, clickhouse-connect, mistralai, langfuse, image Docker) : `vet-repo` puis accord de
  Bruno et `vet-approve` avant toute installation ; jamais `VET_BYPASS`. Le socle n'utilise que la bibliothèque
  standard tant que rien n'est approuvé.
- Aucun outil d'envoi (mail, SMS, webhook) dans les agents.
- `vps-ts` : services arrêtés par `docker compose stop` ou `systemctl stop`, jamais `pkill` ; ClickHouse publié sur
  `127.0.0.1` seulement.

## Commandes

```
AMONT_PYTHON=/opt/anaconda3/bin/python3 bin/amont load --plant golfech      # exige ClickHouse (sinon code 4)
AMONT_PYTHON=/opt/anaconda3/bin/python3 bin/amont load --plant golfech --files-only   # data/derived seulement
AMONT_PYTHON=/opt/anaconda3/bin/python3 bin/amont forecast --plant golfech --as-of 2023-08-20 --model 28M
/opt/anaconda3/bin/python3 -m pytest -q
AMONT_PYTHON=/opt/anaconda3/bin/python3 bin/amont accept-j1 --run   # critères du J1 ; code 4 ou 3 tant que bloqué
ssh vps-ts 'sh ~/amont/app/infra/run-on-vps.sh ask "Quel risque pour Golfech ?" --as-of 2023-08-20'   # 5 agents
ssh vps-ts 'sh ~/amont/app/infra/run-on-vps.sh approve <run_id> --by bruno'   # seule écriture dans approvals
```

Docs : `README.md`, `DECISIONS.md`.
