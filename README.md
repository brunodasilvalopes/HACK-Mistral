# Amont

**Le problème.** L'été, quand un fleuve dépasse le seuil thermique d'une centrale nucléaire (28 °C à Golfech),
la centrale doit baisser ou couper sa production, et le prix de l'électricité monte. Un data center acheté en
partie au prix du marché paie ce pic sans l'avoir vu venir.

**L'idée.** Amont prévoit jusqu'à 10 jours la température du fleuve (backtest J+1…J+10 ; agents et dashboard J+1…J+7) et la probabilité de dépasser le seuil, traduit ce
risque en prix et en euros pour le site du client, et prépare trois actions (bloquer le prix chez le fournisseur,
décaler les calculs, proposer un effacement). **Rien ne part sans validation humaine** : `agents.approve` (CLI
`amont approve` ou bouton *Valider* via `POST /decision`, sur un run stocké au statut `proposal`) est la seule
écriture dans `amont.approvals`, et les messages du dashboard partent dans une sandbox (`sandbox/outbox.jsonl`).
La probabilité affichée en mode branché porte sur le **seuil proxy 25 °C** (station amont) ; le seuil
réglementaire aval de Golfech est 28 °C (voir « Ce qui est mesuré »).

## Architecture

| Brique | Rôle |
|---|---|
| **Timestral-28M** (Mistral) | toutes les prévisions de température (q10…q90, 10 jours), sur `vps-ts` |
| **Mistral Large 4** | agents orchestrateur et rédacteur ; données, prévision et critique sont du code (ordre imposé) |
| **ClickHouse** | mesures Hub'Eau, météo GFS, prévisions (`amont.forecasts` avec `created_at` et `model_size`), backtest, runs, approbations |
| **Langfuse** | traces OpenTelemetry de chaque analyse (durée, coût par run) et scores `brier_h1…h7` |
| **Dashboard** (`web/`, Next.js) | connexion, profil du site, prix prévu jour par jour, agents en direct, plan à valider puis envoyer (sandbox), preuves |
| **API** (`src/amont/server.py`) | `bin/amont serve` : `POST /run` (les 5 agents), `/decision` (approve), `/outbox` (sandbox) |

## Lancer le projet

```
# back-end (Python ≥ 3.9, bibliothèque standard) ; secrets dans ~/.config/amont/.env (voir .env.example)
AMONT_PYTHON=/opt/anaconda3/bin/python3 bin/amont serve --port 8000     # API du dashboard
ssh -N -L 18123:127.0.0.1:8123 vps-ts                                    # ClickHouse réel (sinon mode fixture déclaré)

# front
cd web && npm install
echo "NEXT_PUBLIC_API_URL=http://localhost:8000" > .env.local           # sans ce fichier : données simulées, déclarées à l'écran
npm run dev                                                              # http://localhost:3000
```

Démo (≈ 2 min) : date du 8 juillet → **Analyser** → onglet *Agents en direct* (plan de l'orchestrateur, SQL,
prévision Timestral, critique, rédacteur, trace Langfuse avec durée et coût) → décision chiffrée (risque, coût sans
rien faire, avec le plan, économie et fourchette) → **Valider le plan** → *Messages prêts* → **Envoyer** (sandbox).

## Ce qui a été codé aujourd'hui (5 déc. 2026)

Tout le dépôt a été écrit pendant le hackathon : chargeurs Hub'Eau et Open-Meteo, schéma et vues ClickHouse,
intégration Timestral, backtest, cinq agents, traçage Langfuse, validation humaine (détail ci-dessous), **le
dashboard `web/`** et **l'API `bin/amont serve`**. Seul le code de Timestral (Mistral, Apache-2.0) est tiers.

**Ce qui est mesuré, ce qui est simulé.** Le backtest (onglet *Preuves*) reprend les vrais résultats du run
`bt-aad4adbc9fac` : étés 2022–2023, 244 émissions par échéance, contexte strictement antérieur à chaque émission
(données non vues). Sans `NEXT_PUBLIC_API_URL`, le dashboard tourne sur des données **simulées** (affiché « Données
simulées ») ; les montants en euros sont toujours un **scénario** calculé sur l'exposition saisie.

---

Prévoir, quelques jours à l'avance, la probabilité que le fleuve dépasse le seuil thermique d'une centrale
nucléaire, avec **Timestral** (Mistral) appelé depuis **ClickHouse**, des agents Mistral tracés dans **Langfuse**, et
une validation humaine obligatoire avant toute action.

> État au J2 (5 déc. 2026, 14:58, après correctif d'alignement) : backtest Golfech 2022–2023 mesuré, Timestral-28M
> bat la persistance à toutes les échéances (MAE et Brier proxy, n = 244), **mais n'anticipe pas** le début de
> l'épisode d'août 2023 (délai 0) ; voir « Backtest (J2) » et « Limites (J2) ».
> J3 (15:25) : cinq agents Mistral Large 4 en ordre imposé, Critique bloquant, `amont approve`, **traces réelles dans
> Langfuse** (OpenTelemetry) avec coût par run et scores. Run de référence : `ask-b263c7ec8f9b`, trace
> `b356e8a6e4034672a43fdc3efc0815cf`, 9 observations (agent, outils, garde-fou, 2 générations), 0,0034 $, validé
> par un humain.

## Démo en 3 minutes

1. **La question** : `bin/amont ask "Quel risque pour Golfech la semaine prochaine ?" --as-of 2023-08-20`
   (rejeu de la canicule d'août 2023 ; aucune donnée postérieure au 20 août n'est lue).
2. **Le plan de l'orchestrateur** (Mistral Large 4) : `orchestrator → data → forecast → critic → writer`, affiché en tête.
3. **Le SQL et la prévision** : la requête de l'agent Données (lecture seule) et le run Timestral-28M stocké dans
   `amont.forecasts` (`created_at`, `model_size`) ; `bin/amont sql "SELECT … FROM amont.risk …"`.
4. **La décision avec sa fourchette** : q10–q50–q90 et P(T > seuil) par échéance ; la Critique **bloque** J+6 et J+7
   (fourchette > 4 °C) ; le Rédacteur ne reprend que des nombres calculés en SQL.
5. **La trace Langfuse** du run, avec latence et coût ; puis `bin/amont approve <run_id> --by bruno` (seule écriture
   dans `amont.approvals`).

Chiffres du backtest (étés 2022–2023, 244 émissions par échéance) : MAE Timestral 0,63 °C à J+1 contre 0,90 °C pour la
persistance, et meilleur à toutes les échéances J+1…J+10 ; Brier (seuil proxy 25 °C) 0,036 contre 0,082 à J+1.

## Ce qui a été construit pendant le hackathon (5 déc. 2026)

Tout ce dépôt : cadrage, chargeurs Hub'Eau et Open-Meteo, schéma ClickHouse (base `amont`, ~35 000 prévisions),
intégration Timestral (serveur `vps-ts`, CPU), backtest et vues SQL, cinq agents Mistral, traçage Langfuse en
OpenTelemetry, validation humaine. Seul le code de Timestral (Mistral, Apache-2.0) est tiers ; les SDK Mistral,
Langfuse et clickhouse-connect ne sont **pas** utilisés (appels HTTP en bibliothèque standard).

**Limites assumées** : pas de série de température 2026 (backtest 2022–2023 sur un proxy amont) ; Timestral appelé en
Python sur le serveur puis inséré dans ClickHouse (pas d'UDF SQL) ; une seule série de fleuve ; Bugey et le scénario
en euros non branchés ; Timestral n'anticipe pas le début de l'épisode d'août 2023 (délai 0).

## Ce qui est mesuré, et ce qui ne l'est pas

- Série d'eau : **Garonne à St-Aignan (05152000)**, Hub'Eau, 2021-06-01 → 2023-10-10, moyenne journalière.
  C'est un **proxy amont** (avant la confluence du Tarn) ; le seuil réglementaire de Golfech (28 °C) porte sur
  l'aval après mélange. Maxima journaliers mesurés : 26,2 °C (2022), 26,8 °C (2023) ; 20 jours > 25 °C en 2022–2023.
- **Pas de série 2026** dans Hub'Eau près de Golfech ni de Bugey : rien n'est fabriqué. Les arrêts 2026 sont saisis
  dans `data/outages.csv` (seules les lignes validées par Bruno comptent).
- Covariable : prévisions d'air GFS d'Open-Meteo Previous Runs, `lead_days` 1 à 7 ; l'échéance h utilise
  `previous_day(h+1)` (run émis la veille de l'émission), donc J+1…J+6 seulement. Timestral prévoit le pas qui
  suit le contexte (le jour D) : on lui demande 11 pas (D…D+10), la position du jour D+i porte l'air du jour D+i,
  et on ne stocke que D+1…D+10 (`horizon` = 1…10).

## Démarrage

```
export AMONT_PYTHON=/opt/anaconda3/bin/python3          # un Python ≥ 3.9 ; pytest et numpy pour les tests/prévision
bin/amont load --plant golfech                           # relit data/raw (figé) et charge ClickHouse (exigé)
bin/amont load --plant golfech --files-only              # fichiers data/derived seulement, sans ClickHouse
bin/amont init-db                                        # si CLICKHOUSE_HOST est défini : schéma + amont_p_exceed
bin/amont forecast --plant golfech --as-of 2023-08-20 --model 28M
$AMONT_PYTHON -m pytest -q
bin/amont accept-j1 --run                                # acceptation J1 en une commande (voir Limites)
```

Codes de sortie : `0` fait ; `2` saisie invalide (centrale absente de `config/plants.csv`, date hors format
AAAA-MM-JJ) ; `3` Timestral indisponible ou révision non épinglée ; `4` ClickHouse non joignable (rien n'est
chargé ni stocké) ; `5` contexte trop pauvre (rien n'est lancé ni stocké). `amont load` sans `--files-only` rend
`4` si les tables ne sont pas chargées. `amont forecast` vérifie ClickHouse **avant** de lancer Timestral, pour ne
pas calculer une prévision qui ne serait pas stockée.

`amont forecast` **refuse** (code `5`) une émission dont le contexte a moins de 60 jours mesurés sur les 90 derniers,
ou dont la dernière mesure date de plus de 2 jours : Timestral remplace les NaN par 0 et rendrait une « prévision »
à 0 °C (ex. émission 2026-07-15, la série Hub'Eau s'arrêtant le 2023-10-10). `context_days` = jours **mesurés** sur
les 365 du contexte, `context_last_obs` = date de la dernière mesure. `--covariate gfs` (défaut) donne au modèle
l'air GFS sur le contexte (`previous_day1`, run émis la veille, sans fuite) et sur l'horizon (`previous_day(h+1)`) ;
`--covariate none` prévoit sans météo, pour la comparaison du J2.

Les CSV de `data/derived/` sont identiques octet pour octet quel que soit le Python ≥ 3.9 (moyennes en
`math.fsum`, testé en comparant le Python d'Anaconda et `/usr/bin/python3`).

ClickHouse : auto-hébergé sur `vps-ts` (conteneur `amont-clickhouse`, `infra/clickhouse/compose.yaml`,
127.0.0.1 seulement), atteint depuis le Mac par `ssh -N -L 18123:127.0.0.1:8123 vps-ts` et
`CLICKHOUSE_HOST=http://127.0.0.1:18123` (identifiants dans `~/.config/amont/ch.env`, jamais affichés).

**Prévisions Timestral : sur `vps-ts`** (torch et timestral sont dans `~/amont/.venv` là-bas, pas sur le Mac).
Repli 1.1 du plan, assumé : Timestral appelé en Python, résultats insérés dans ClickHouse (`run_kind = 'python'`).

```
rsync -a --delete --exclude .git --exclude __pycache__ --exclude docs ./ vps-ts:amont/app/
ssh vps-ts sh ~/amont/app/infra/run-on-vps.sh forecast --plant golfech --as-of 2023-08-20 --model 28M
ssh vps-ts 'AMONT_VETTED_TSV=$HOME/amont/vetted-timestral.tsv sh ~/amont/app/infra/run-on-vps.sh accept-j1 --run --vps local'
```

`infra/run-on-vps.sh` charge `~/.config/amont/clickhouse.env` du serveur sans l'afficher, vise
`http://127.0.0.1:8123` et tourne en `nice -n 10`. Le registre vet-repo étant sur le Mac, on copie sur le serveur
ses seules lignes `mistralai/timestral` (`vetted-timestral.tsv`) pour que `accept-j1` puisse le lire.

## Backtest (J2) : Timestral contre la persistance, Golfech, étés 2022 et 2023

```
rsync -a --delete --exclude .git --exclude __pycache__ --exclude docs ./ vps-ts:amont/app/
ssh vps-ts sh ~/amont/app/infra/accept-j2.sh     # init-db, backtest chronométré, requêtes de contrôle
```

`amont backtest --plant golfech --model 28M [--years 2023]` : 244 émissions (chaque jour du 1er juin au 30 sept.
2022 et 2023), contexte 365 jours `< issue_date`, covariable GFS (`previous_day1` sur le contexte,
`previous_day(h+1)` sur l'horizon, NaN de J+7 à J+10), **un seul lot Timestral-28M** ; persistance = dernière mesure
avant D. 4 880 lignes dans `amont.forecasts` (`run_kind = 'backtest'`, même `run_id`). Tous les scores sont
calculés par ClickHouse (`sql/views.sql`) sur le dernier run de backtest.

Mesuré le 5 déc. 2026 à 14:57 sur vps-ts (run `bt-aad4adbc9fac`, **13 s** dont 12,8 s de Timestral, 0 émission
écartée, n = 244 à chaque échéance) :

| Échéance | MAE Timestral | MAE persistance | Brier proxy Timestral | Brier proxy persistance |
|---|---|---|---|---|
| J+1 | 0,632 °C | 0,905 °C | 0,0360 | 0,0820 |
| J+3 | 0,924 | 1,370 | 0,0517 | 0,1230 |
| J+5 | 1,083 | 1,664 | 0,0688 | 0,1311 |
| J+7 | 1,227 | 1,845 | 0,0812 | 0,1393 |
| J+10 | 1,495 | 2,110 | 0,0799 | 0,1557 |

- Seuil **proxy** (25 °C, station amont) : n_pos = 20 jours cibles sur 244. Seuil **réglementaire** (28 °C, aval) :
  **n_pos = 0** (jamais atteint par la station proxy) ; le Brier « reg » ne mesure donc que l'absence de fausse
  alerte (persistance 0, Timestral 0,0004 à 0,0138) et ne prouve rien sur la détection.
- Épisodes proxy (`proxy_episodes`) **avec hystérésis** : un épisode commence au 1er jour > 25 °C et ne finit
  qu'après un jour < 24,5 °C ; `onset_clean = 1` si la veille du début était < 24,5 °C (vraie montée). 5 épisodes
  dans la fenêtre. Délai (`lead_time`) = plus grand h tel que `p_proxy ≥ 0,5` à **toutes** les échéances 1…h
  pour le premier jour (0 = pas anticipé), avec à côté les fausses alertes / alertes de la méthode à cette
  échéance sur tout le backtest (`proxy_alerts`).
  - **Épisode du 14 au 25 août 2023** (12 jours, pic 26,8 °C, veille 24,34 °C, montée nette) : **délai 0 pour
    Timestral comme pour la persistance**. Timestral donnait p = 0,04 à J+1 et au plus 0,48 (J+9) pour le
    14 août (mesuré 25,04 °C). L'ancien chiffre « 7 jours contre 4 » (épisode « du 19 août ») était faux : vague
    déjà en cours depuis le 14, et sorties Timestral décalées d'un jour (corrigé).
  - 12 août 2022 (1 jour, montée nette) : 0 pour les deux. Épisodes à montée lente (veille entre 24,5 et
    25 °C, `onset_clean = 0`) : 16–19 juin 2022, Timestral 4 jours (15 fausses alertes sur 31 alertes à J+4) ;
    16–19 juillet 2022, Timestral 10 jours (13 / 21 à J+10) ; 11 juillet 2023 : 0. Persistance : 0 partout.
  - Alertes au seuil proxy (p ≥ 0,5), sur 244 cibles dont 20 positives : J+1 Timestral 16 touches, 7 fausses
    alertes, 4 manqués ; persistance 10 / 10 / 10. J+7 : Timestral 12 / 20 / 8 ; persistance 3 / 17 / 17.
- Vues : `risk` (`p_reg`, `p_proxy` pour toute prévision), `bt_eval`, `backtest_scores`, `backtest_scores_asof(as_of=…)`
  (cibles `< as_of` seulement, pour le Critique), `brier_by_horizon`, `proxy_episodes`, `proxy_alerts`, `lead_time` (+ arrêts
  validés, délai NULL faute de série 2026), `plant_status` (`no_series` sans station ou sans mesure), `scenario_eur`.

## Agents (J3) : cinq agents, Critique bloquant, validation humaine

```
rsync -a --delete --exclude .git --exclude __pycache__ --exclude docs ./ vps-ts:amont/app/
ssh vps-ts 'sh ~/amont/app/infra/run-on-vps.sh ask "Quel risque pour Golfech la semaine prochaine ?" --as-of 2023-08-20'
ssh vps-ts 'sh ~/amont/app/infra/run-on-vps.sh ask "Golfech risque-t-il un dépassement ?" --as-of 2022-06-10'
ssh vps-ts 'sh ~/amont/app/infra/run-on-vps.sh approve <run_id> --by bruno [--refuse] [--comment "…"]'
bin/amont ask "…" --as-of 2023-08-20 --offline --no-llm     # fixture synthétique, rien n'est stocké
```

`amont ask` enchaîne, **dans un ordre imposé par le code** (le LLM ne choisit pas les outils) :

1. `orchestrator` — Mistral Large 4 (`mistral-large-4`, `reasoning_effort=low`), plan en JSON ; seule la centrale
   est reprise (validée contre `config/plants.csv`), l'ordre et les échéances J+1…J+7 sont fixés en code. Si le
   LLM **ou** la question vise une centrale absente de `config/plants.csv` (Bugey avant le J4, Tricastin…), le run
   finit en `needs_human` « centrale non couverte », sans requête ni réponse sur une autre centrale.
2. `data` — un SELECT filtré (`check_sql` : une requête, SELECT seul, **chaque** table des listes FROM/JOIN
   — jointure par virgule comprise — et toute référence `amont.x` doivent être autorisées ; aucune fonction
   de table `url`/`file`/`remote`/`s3`…, rien qui contienne `timestral`), exécuté avec `readonly=1`.
3. `forecast` — déterministe : la **dernière** prévision Timestral stockée pour (centrale, émission) dans `risk`
   (q10/q50/q90, `p_reg`, `p_proxy`) et les scores de `backtest_scores_asof(as_of)` (cibles `< as_of`).
4. `critic` — règles en code, échéance par échéance : bloque si aucun score antérieur, si n < 30, si MAE Timestral
   ≥ MAE persistance, ou si q90 − q10 > 4 °C ; refuse tout score dont la cible est `≥ as_of`. Sortie dans un span
   `guardrail`. `needs_human` si aucune échéance ne passe, sinon `proposal` sur les seules échéances admises.
5. `writer` — Mistral Large 4 sur les échéances admises ; chaque nombre du texte doit figurer dans le payload, les
   euros exigent le mot « scénario », un texte vide est refusé ; sinon gabarit déterministe.

Sorties : 5 lignes par `trace_id` dans `amont.agent_outputs` (modèle, tokens, coût), 1 ligne dans `amont.runs`.
Coût calculé en code (`cost.py`, 0,7 $ / 2,1 $ par million de tokens) et passé en `costDetails` des générations ;
plafond cumulé `AMONT_MISTRAL_BUDGET` (défaut 40 $, cumul lu dans `agent_outputs`). Scores attachés à la trace :
`brier_h1`…`brier_h7` (Brier proxy de Timestral sur les cibles `< as_of`). **Aucun outil d'envoi** ;
`amont approve` est la seule écriture dans `amont.approvals` (refus code 2 si le run est inconnu, si l'on approuve
un run qui n'est pas une `proposal` — le refus `--refuse` reste permis — ou si le run a déjà une décision). En mode
`--offline`, rien n'est stocké et la CLI ne propose donc pas de `approve`.

Langfuse : OpenTelemetry en HTTP (`POST {LANGFUSE_HOST}/api/public/otel/v1/traces`, OTLP JSON, auth Basic) et scores
par `POST /api/public/scores` ; l'ancienne API d'ingestion est coupée sur Langfuse Cloud depuis le 19 nov. 2026, et le SDK
est classé DO_NOT_INSTALL. Sans les trois clés, traceur **no-op déclaré** ; `--dump-trace fichier.json` écrit
le lot qui serait envoyé (secrets masqués par `redact`).

Mesuré le 5 déc. 2026 vers 15:10 sur vps-ts (vrai ClickHouse, vrai Mistral, prévisions du backtest
`bt-81f7bf313498`) :

- `--as-of 2023-08-20` → `proposal`, échéances J+1…J+5 admises (MAE Timestral < persistance, n ≥ 30), J+6 et J+7
  bloquées (fourchette 4,38 et 4,49 °C > 4 °C). Texte Mistral vérifié contre le payload. Coût 0,0029 $.
- `--as-of 2022-06-10` → `needs_human` : historique trop court à toutes les échéances (n = 8 à 2 < 30). 0,0012 $.
- `agent_outputs` : 5 lignes pour chacun des deux `trace_id` ; `approve ask-7cd028eb6068 --by bruno` : approvals
  0 → 1 ; run inconnu refusé (code 2).
- Lot Langfuse (`--dump-trace`) : 1 trace, 6 spans (`orchestrator`, `data`, `forecast`, `critic`, `guardrail`,
  `writer`), 2 générations avec `costDetails`, 7 scores `brier_h*` ; ni la clé Mistral ni le mot de passe
  ClickHouse n'y figurent (0 occurrence).

Corrections du testeur, mesurées vers 15:30 sur vps-ts : « Et pour Bugey, risque cette semaine ? » →
`needs_human`, « centrale non couverte : bugey (centrales couvertes : golfech) » (run `ask-78d531aba2c8`) ;
Golfech → `proposal` (run `ask-bc3bd2c305d6`) ; `approve` du run bloqué refusé (code 2), `approve` de la
proposition +1 ligne, second `approve` du même run refusé (code 2, « déjà décidé »).

## Limites (J3)

- **Langfuse branché à 15:25** : traces réelles acceptées par Langfuse Cloud (runs `ask-b263c7ec8f9b` et
  `ask-1008462784ba` : 9 observations dont 2 générations Mistral avec coût, 7 scores `brier_h*`).
- Pas d'utilisateur ClickHouse `amont_agent` dédié : la protection de l'agent `data` est le filtre `check_sql` plus
  le réglage `readonly=1` par requête (testé contre le vrai ClickHouse : INSERT et `url()` refusés).
- Le seuil de fourchette (4 °C) et n ≥ 30 sont fixés sans holdout ; le `brier_h*` attaché est historique (cibles
  `< as_of`), pas le Brier de ce run.
- Le Rédacteur peut retomber sur le gabarit (nombre arrondi non présent tel quel dans le payload) : c'est voulu.

## Données et licences

| Source | Fichier figé | Licence |
|--------|--------------|---------|
| Hub'Eau température (05152000) | `data/raw/hubeau_05152000_2021-06-01_2023-10-10.json.gz` | Licence Ouverte Etalab 2.0 |
| Open-Meteo Previous Runs (gfs_global) | `data/raw/openmeteo_prev_gfs_global_golfech_2021-06-01_2023-10-10.json.gz` | CC BY 4.0 |

Le sha256 de chaque fichier est dans `data/derived/provenance_golfech.json` (et la table `amont.provenance`).
Ce sha identifie **le fichier figé**, pas la réponse de l'API : un `--refresh` d'Open-Meteo donne un autre JSON
brut (autre sha) mais les mêmes CSV dérivés. Hub'Eau : une mesure par (jour, heure) ; 2 doublons sont écartés
sur 2021–2023, probablement aux passages à l'heure d'hiver (effet négligeable).
Poids Timestral : `mistralai/Timestral-28M`, épinglés au commit Hugging Face
`49b26409ac87b5935539a5d8ffe7f397b720db47` (2026-10-19) ; `AMONT_TIMESTRAL_28M_REVISION` ne peut le remplacer
que par un autre commit complet (40 hex), jamais par une branche. Licence Modified MIT (à relire avant usage). Piste non retenue : Timestral-209M.

## Limites (J1)

- **État à 14:50 : ACCEPTATION J1 : OUI** (code 0), lancée sur `vps-ts` avec le vrai ClickHouse et le vrai
  Timestral-28M : river_temp_daily 122 jours d'été en 2022 et en 2023, weather_forecast 862 jours pour chaque
  lead_days 1 à 7, provenance 2 lignes avec licence, `amont_p_exceed` SQL = Python (q50 = 28 → 0,5), forecasts
  +10 puis +10 lignes du jour (28M), 8123 sur 127.0.0.1 seulement. pytest sur le Mac contre ce ClickHouse :
  60 réussis, 0 ignoré.
- timestral et torch sont installés sur `vps-ts` (`~/amont/.venv`) par le noyau, avec l'accord de Bruno
  (`vet-approve` sur a534bdb) ; rien n'est installé sur le Mac. `safetensors` n'y est pas : timestral ne peut pas
  tourner sur le Mac sans un nouveau vet-repo.
- Le conteneur en service a été tiré par le tag `26.8` (version 26.8.55.16, poussée la veille) avant l'épinglage :
  le compose épingle désormais `26.8.41.14@sha256:4fcc05a5…` et publie aussi 9000 sur 127.0.0.1 ; il faut le
  relancer (sudo, sur `vps-ts`) pour que l'image en service soit celle épinglée.
- Langfuse et Mistral : pas de clés au J1 (branchés au J3, 15:25).

## Limites (J2)

- Backtest sur **2022–2023 seulement**, une station **proxy amont** ; zero-shot (aucune donnée `>= issue_date`), mais les
  hyperparamètres (seuil 0,5 du délai, 365 jours de contexte) ont été choisis avant de voir les scores, sans holdout.
- **Pas encore de comparaison avec et sans covariable** sur le backtest (promise dans DECISIONS) : le gain mesuré
  est celui de « Timestral-28M + air GFS » contre la persistance, pas celui de la covariable seule.
- Seuil réglementaire jamais atteint : aucune preuve de détection à 28 °C.
- Les scores de backtest sont dans ClickHouse ; Langfuse reçoit les runs d'agents (J3) avec leurs scores `brier_h*`.
- La prévision tourne en Python sur vps-ts puis est insérée (repli 1.1), pas en UDF ClickHouse.
- **Lignes antérieures au correctif d'alignement** (`created_at` < 2026-12-05 13:55 UTC, `run_kind` python ou
  backtest) : sorties Timestral décalées d'un jour (la prévision du jour D enregistrée pour D+1). Elles restent dans
  `amont.forecasts` (ajout seul) ; `bt_eval` ne lit que le dernier backtest, mais `risk` les montre encore :
  le J3 doit filtrer sur le dernier `run_id`. Émission 2023-08-20 corrigée : run `aa86b2323344`.
- Délai : le seuil 0,5, l'hystérésis 0,5 °C et le trou maximal de 3 jours sont fixés sans holdout ; 5 épisodes
  seulement, dont 2 à montée nette : aucune conclusion statistique sur l'anticipation.
