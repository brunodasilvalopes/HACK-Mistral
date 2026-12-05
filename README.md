# Amont

Prévoir, quelques jours à l'avance, la probabilité que le fleuve dépasse le seuil thermique d'une centrale
nucléaire, avec **Timestral** (Mistral) appelé depuis **ClickHouse**, des agents Mistral tracés dans **Langfuse**, et
une validation humaine obligatoire avant toute action.

> État au J1 (5 déc. 2026, 14:10) : données Golfech chargées et figées ; **prévision Timestral non encore produite**
> (code tiers non approuvé, voir « Limites »).

## Ce qui est mesuré, et ce qui ne l'est pas

- Série d'eau : **Garonne à St-Aignan (05152000)**, Hub'Eau, 2021-06-01 → 2023-10-10, moyenne journalière.
  C'est un **proxy amont** (avant la confluence du Tarn) ; le seuil réglementaire de Golfech (28 °C) porte sur
  l'aval après mélange. Maxima journaliers mesurés : 26,2 °C (2022), 26,8 °C (2023) ; 20 jours > 25 °C en 2022–2023.
- **Pas de série 2026** dans Hub'Eau près de Golfech ni de Bugey : rien n'est fabriqué. Les arrêts 2026 sont saisis
  dans `data/outages.csv` (seules les lignes validées par Bruno comptent).
- Covariable : prévisions d'air GFS d'Open-Meteo Previous Runs, `lead_days` 1 à 7 ; l'échéance h utilise
  `previous_day(h+1)` (run émis la veille de l'émission), donc J+1…J+6 seulement.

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
- Langfuse et Mistral : pas de clés au J1 ; le traçage est un no-op déclaré.
