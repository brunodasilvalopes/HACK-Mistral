# DECISIONS — Amont

Chaque entrée est datée. « Décidé par l'équipe » sauf mention contraire.

## 2026-12-05 14:03 — No-go Hub'Eau pour l'été 2026 (avant 14:05)

Il n'existe pas de série de température de l'eau pour l'été 2026 près de Golfech ni près de Bugey dans Hub'Eau.
Aucune température 2026 n'est fabriquée (ni numérisation de graphiques, ni régression sur l'air).

- Lamagistère 05117000 (aval de Golfech) : dernière mesure 2017-12-14.
  https://hubeau.eaufrance.fr/api/v1/temperature/chronique?code_station=05117000&sort=desc&size=5
- St-Aignan 05152000 (amont, avant la confluence du Tarn) : dernière mesure 2024-03-16.
  https://hubeau.eaufrance.fr/api/v1/temperature/chronique?code_station=05152000&date_debut_mesure=2022-01-01&sort=desc&size=1
- Stations de la zone : https://hubeau.eaufrance.fr/api/v1/temperature/station?bbox=0.3,43.8,1.4,44.4
- Rhône à St-Sorlin-en-Bugey 06080000 : fin 2013-08-26.

Conséquence : le backtest mesuré porte sur **St-Aignan 05152000**, série continue du 2021-06-01 au 2023-10-10,
appelée partout « proxy amont ». Le délai face à EDF n'est mesuré que sur les épisodes 2022–2023 au seuil proxy.

## 2026-12-05 14:03 — Deux seuils, deux colonnes

`config/plants.csv` porte `threshold_reg_c` (28 °C pour Golfech, seuil réglementaire aval, arrêté du 18 sept. 2006,
toujours affiché même si `n_pos = 0`) et `threshold_proxy_c` (25 °C, « seuil proxy amont, pas le seuil
réglementaire aval de 28 °C »). Maximum journalier mesuré à St-Aignan : 26,2 °C en 2022, 26,8 °C en 2023.
Le Brier, la vue `lead_time` et la démo utilisent le seuil proxy.

## 2026-12-05 14:03 — Emplacement de ClickHouse

ClickHouse auto-hébergé sur `vps-ts` en Docker avec une UDF executable `timestralForecast`, publié sur
`127.0.0.1` seulement, accès du Mac par tunnel `ssh -N -L 18123:127.0.0.1:8123 vps-ts`. Ne vaut que si le mentor
répond « non » à « Timestral est-il déjà appelable depuis le SQL du cluster partagé ? ».
UDF sur ClickHouse Cloud écartée (10 s max, 4 GiB, pas de secrets).

**État à 14:05 : bloqué** (voir l'entrée suivante).

## 2026-12-05 14:05 — Piste B arrêtée : code tiers non approuvé

- `vet-repo mistralai/timestral a534bdb` : verdict **DO_NOT_INSTALL** (mode LLM, score 51), ligne `blocked` dans le
  registre `vetted.tsv`. Les constats HIGH portent sur `.git/config` (YARA), `README.md` et `uv.lock` (« Supply
  Chain ») ; plusieurs constats disent que l'analyse n'a pas pu conclure (limites d'analyse atteintes). C'est
  peut-être un faux positif, mais la règle est absolue : **on n'installe pas** sans relecture et accord de Bruno
  (`vet-approve mistralai/timestral a534bdbd244d64f3d9d743f46c7bf6fc330ed4ff "<justification>"`).
- `clickhouse-connect`, `mistralai/client-python`, `langfuse-python` : analyses lancées, pas de verdict ni
  d'approbation au moment du J1.
- Aucun accord écrit de Bruno sur Q1 (périmètre de vérification, torch CPU, image Docker épinglée) à 14:05.
- Sur `vps-ts`, l'utilisateur n'a pas accès au démon Docker (`permission denied`), et aucun ClickHouse ne tourne.

Donc : pas d'image ClickHouse, pas de torch, pas de timestral. **Le go/no-go Timestral reste ouvert.** Le code est
prêt à brancher (`sql/schema.sql`, `sql/functions.sql`, `src/amont/forecast.py`) ; il refuse proprement de
s'exécuter sans timestral et sans ClickHouse, et n'invente aucune prévision.

## 2026-12-05 14:05 — Covariable météo : `previous_day(h+1)`

Pour une émission le jour D (contexte = jours < D) et l'échéance h (cible D+h), la covariable vient du run GFS
émis la veille de D : `temperature_2m_previous_day(h+1)` d'Open-Meteo Previous Runs. Previous Runs s'arrête à
`previous_day7`, donc **seules les échéances 1 à 6 ont une covariable** ; 7 à 10 sont à NaN (le plan disait « 1 à 7 »,
ce qui demanderait `previous_day8`, qui n'existe pas). Historical Forecast est écarté (quasi-analyse, fuite).

## 2026-12-05 14:05 — Timestral-28M seulement

209M n'est cité que comme piste dans le README (mémoire, temps).

## 2026-12-05 14:05 — Python de la bibliothèque standard pour le socle

Tant qu'aucun paquet tiers n'est approuvé, le socle (chargeurs Hub'Eau et Open-Meteo, client ClickHouse HTTP,
traçage, coût, payload) n'utilise que la bibliothèque standard (urllib, json, csv), compatible Python 3.9 du Mac, et
se teste avec le pytest déjà présent. Langfuse et Mistral sont importés seulement s'ils sont installés ; sinon le
traçage est un no-op déclaré.

## 2026-12-05 14:05 — `data/outages.csv` fait foi

Une seule source pour les arrêts : `data/outages.csv`. Les lignes candidates de la recherche y figurent avec
`status=à_vérifier` et `validated_by` vide ; le chargeur ignore toute ligne sans `validated_by`. Bruno complète via
Argos (deux sources par ligne). L'usine ne collecte pas ce texte.

## 2026-12-05 14:05 — Hub'Eau : découpage par fenêtres de dates

L'API refuse `page × size > 20 000`. Plutôt que de paginer au-delà, le chargeur découpe la période en fenêtres de
dates (≤ 6 mois, donc ≤ 4 400 mesures horaires) et demande la page 1 de chaque fenêtre avec `size = 20 000`. Le
test vérifie que toute requête respecte la limite.

## 2026-12-05 14:20 — Corrections après le testeur (J1)

- **Poids Timestral épinglés** : `mistralai/Timestral-28M` au commit `49b26409ac87b5935539a5d8ffe7f397b720db47`
  (lu sur https://huggingface.co/api/models/mistralai/Timestral-28M, `lastModified` 2026-10-19). La variable
  `AMONT_TIMESTRAL_28M_REVISION` n'accepte qu'un commit complet ; « main » est refusé (code 3).
- **`amont load` exige ClickHouse** et rend le code 4 s'il n'a pas chargé les tables ; `--files-only` est le choix
  explicite « fichiers seulement » (code 0).
- **`amont forecast` vérifie ClickHouse avant Timestral** : pas de calcul payé pour une prévision non stockée.
- **Moyennes en `math.fsum`** : les CSV dérivés suivis par git ne dépendent plus de la version de Python (`sum()` a
  changé en 3.12). Le recalcul en 3.13 n'a changé aucun octet des CSV ; en 3.9 non plus désormais.
- **Saisies invalides** (centrale inconnue, date hors AAAA-MM-JJ) et ClickHouse absent : message clair, sans traceback.
- **pyproject** : extra `agents` retiré (décision du noyau de 14:15 : Mistral et Langfuse en HTTP `urllib`).

Restent bloqués, hors de portée de l'usine (accord humain requis) :
- `timestral` : `vet-repo` DO_NOT_INSTALL ; il faut que Bruno relise et lance
  `vet-approve mistralai/timestral a534bdbd244d64f3d9d743f46c7bf6fc330ed4ff "<justification>"`.
- ClickHouse : aucune instance joignable (pas de `CLICKHOUSE_HOST`, pas d'accès Docker sur `vps-ts`). Il faut soit
  les identifiants du cluster du hackathon, soit l'ajout de l'utilisateur au groupe `docker` sur `vps-ts`, soit une
  image/binaire ClickHouse approuvé par `vet-repo` + Bruno.

## 2026-12-05 14:25 — Retour du testeur : trois défauts qui exigent un humain

Les trois défauts (aucune prévision Timestral stockée, aucun ClickHouse joignable, `ss` non vérifiable sur
`vps-ts`) ne peuvent pas être corrigés par l'usine sans enfreindre la règle du code tiers : il faut un accord de
Bruno. Revérifié à 14:20 : `vetted.tsv` donne toujours `blocked` pour timestral@a534bdb (et pour
clickhouse-connect) ; aucune variable `CLICKHOUSE_HOST` ni `~/.config/amont/.env` ; Docker refusé à l'utilisateur
sur `vps-ts` ; Docker du Mac arrêté et sans image ClickHouse. Le repli « timestral en Python puis INSERT » exige
lui aussi timestral installé et un ClickHouse : il ne lève rien.

Ce que l'usine a fait : `amont accept-j1 [--run]` (`src/amont/acceptance.py`), qui affiche BLOQUÉ / NON VÉRIFIÉ et
l'action de déblocage, rend 4 (ClickHouse) ou 3 (timestral) tant que c'est bloqué, et vérifie tous les critères en
SQL dès que c'est levé. Décidé par l'équipe.

Actions humaines, dans l'ordre :
1. Relire les constats de vet-repo, puis `vet-approve mistralai/timestral a534bdbd244d64f3d9d743f46c7bf6fc330ed4ff "<justification>"`.
2. ClickHouse : soit les identifiants du cluster du hackathon dans `~/.config/amont/.env`, soit
   `sudo usermod -aG docker bruno` sur `vps-ts` et une image ClickHouse épinglée passée par vet-repo.
3. Lancer `bin/amont accept-j1 --run`.

## 2026-12-05 14:50 — J1 débloqué : Timestral et ClickHouse sur vps-ts, acceptation verte

Le plan de travail notait (« INFRA PRÊTE, 14:30 (faite par le noyau, accord de Bruno) »)
que `vet-approve` a été fait sur timestral@a534bdb avec l'accord de Bruno, que timestral et torch CPU sont
installés sur `vps-ts` dans `~/amont/.venv`, et que ClickHouse tourne sur `vps-ts` (127.0.0.1:8123). Le
constructeur n'a **rien installé** lui-même (ni sur le Mac ni sur le serveur) : il utilise cette infrastructure.

- **Prévisions sur `vps-ts`, repli Python 1.1 assumé** : `infra/run-on-vps.sh` lance `bin/amont` à côté du
  ClickHouse et du venv (identifiants lus dans `~/.config/amont/clickhouse.env`, jamais affichés, `nice -n 10`).
  Pas d'UDF `timestralForecast` : Timestral est appelé en Python, puis INSERT (`run_kind = 'python'`).
- **Critère `ss`** : le conteneur ne publie que 8123 ; un 9000 non publié n'est exposé nulle part. Le critère devient
  « 8123 écoute, et 8123 comme 9000 (s'il est publié) seulement sur 127.0.0.1 ». Décidé par l'équipe,
  à revoir avec Bruno.
- **Image ClickHouse épinglée** : `clickhouse/clickhouse-server:26.8.41.14@sha256:4fcc05a5642c52250ab57a184bc0523a00ba5dcd4e8b43a918e7477b844f1048`
  (poussée le 2026-11-19, digest lu sur hub.docker.com le 2026-12-05) ; 9000 publié sur 127.0.0.1. Le conteneur
  en service (26.8.55.16, tag mobile `26.8`) reste à relancer par un humain (sudo). `accept-j1` contrôle le
  compose (digest, ports en 127.0.0.1).
- **Rechargement idempotent** (constat du noyau à 14:36 : river_temp_daily ×9 en brut) : `amont load` efface les
  arrêts de la centrale avant de les réinsérer (`outages` est un MergeTree simple) et force `OPTIMIZE … FINAL` sur
  les tables ReplacingMergeTree. Vérifié : 862 lignes brutes = 862 clés pour river_temp_daily, 6 034 = 6 034 pour
  weather_forecast.
- **`amont_p_exceed` vérifié sur le vrai ClickHouse** : dans `accept-j1` (SQL = Python) et par pytest sur le Mac à
  travers le tunnel (60 réussis, 0 ignoré).
- Sur le Mac, `safetensors` manque : timestral n'y tournerait pas sans un nouveau vet-repo ; `accept-j1` le dit.
- Une prévision concurrente (le noyau, 13:24:26 UTC) a faussé le premier comptage (0 → 20 → 30) ; la relance seule a
  donné +10 puis +10.

## 2026-12-05 14:55 — Correctifs de l'adversaire (J1) : contexte vide refusé, covariable visible sur le contexte

Décidé par l'équipe.

- **Contexte vide → refus (code 5).** `amont.forecasts` contenait une « prévision » pour l'émission 2026-07-15
  (q50 = 0,00 °C sur 10 échéances : contexte 100 % NaN, remplacé par 0 dans timestral) et une pour 2021-06-05
  (4 jours mesurés sur 365). `amont forecast` refuse désormais, avant toute inférence, si le contexte a moins de
  **60 jours mesurés sur les 90 derniers** ou si la **dernière mesure date de plus de 2 jours** avant l'émission.
  Vérifié sur vps-ts : 2026-07-15 → code 5 (0 mesure), 2021-06-05 → code 5 (4 mesures), aucune ligne insérée.
- **`context_days` = jours mesurés** (et non plus la longueur 365 de la fenêtre), plus la colonne
  `context_last_obs Nullable(Date)` (ajoutée par `ALTER TABLE … ADD COLUMN IF NOT EXISTS` dans `sql/schema.sql`,
  appliquée sur vps-ts). Les lignes antérieures à ce correctif ont `context_days = 365` et `context_last_obs` NULL.
- **Lignes polluées à supprimer par un humain** (non fait par l'usine) :
  `ALTER TABLE amont.forecasts DELETE WHERE issue_date IN ('2026-07-15','2021-06-05')` — 20 lignes, toutes créées
  avant 13:30:25 UTC ; voir `sql/cleanup_contexte_vide.sql`.
- **Covariable visible sur le contexte.** Avant, la ligne connue était NaN sur les 365 jours de contexte : timestral
  masque ce contexte, la covariable était inerte. Preuve sur vps-ts, émission 2023-08-20 : l'ancien libellé
  « gfs_global previous_day(h+1) » et `--covariate none` donnent **exactement les mêmes** q50 (25,09 ; 24,94 ;
  24,78 ; … ; 24,09). Le contexte reçoit maintenant `previous_day1` du jour d (run émis en d-1 ≤ D-2, donc sans
  fuite) ; libellé `gfs_global ctx previous_day1 + horizon previous_day(h+1)`. Sur cette seule émission, q50 avec
  covariable = 25,59 ; 25,97 ; 26,32 ; 25,79 ; 24,35 ; 22,72 ; 21,56 ; 20,88 ; 20,59 ; 20,75, mesuré = 25,75 ; 26,20 ;
  26,61 ; 26,82 ; 25,49 ; 23,90 ; 22,41 ; 21,39 ; 20,96 ; 19,55 (MAE ≈ 0,70 °C contre ≈ 2,00 °C sans covariable).
  **Une seule émission : anecdotique.** Le J2 mesure avec et sans covariable sur les mêmes émissions
  (`--covariate gfs|none`) et ne garde le libellé « Timestral + météo » que si l'écart est mesuré.

## J2 (14:47) — backtest, décidé par l'équipe

- **Persistance** = dernière mesure avant D, 21 quantiles égaux ; sa probabilité est 0 ou 1 (`q50 > seuil`), pas
  `amont_p_exceed` (qui plafonnerait à 0,01/0,99). Brier de la persistance = taux d’erreur binaire.
- **Un seul lot Timestral** (244 contextes) en Python sur vps-ts, au lieu d’un `INSERT … SELECT` par été : 14 s,
  la découpe par été est inutile. `--years 2023` reste disponible (coupe).
- `backtest_scores` garde le format long (`metric` = `mae` | `pinball`, `value`, `n`) ; recalculé (DELETE puis
  INSERT … SELECT) à chaque backtest, sur le **dernier** `run_id` de backtest de la centrale (vue `bt_eval`).
- **Délai** (`lead_time`) : plus longue échéance h où `p_proxy >= 0,5` pour le premier jour de l’épisode (seuil 0,5
  fixé avant de voir les scores). Épisode = jours consécutifs mesurés au-dessus du seuil proxy ; seuls les épisodes
  dont le premier jour est couvert par le backtest apparaissent. Arrêts validés ajoutés avec délai NULL.
- `plant_status = no_series` si `station_code` vide **ou** aucun jour mesuré (même règle en Python et en SQL).
- `scenario_eur` = `mw × hours × prix` (bas, haut) sur `scenario_assumptions` ; créée vide au J2.

## J2 (14:58) — correctifs de l'adversaire, décidé par l'équipe

- **Décalage d'un jour corrigé (critique).** timestral prévoit les `prediction_length` pas qui **suivent** le contexte
  et lit `known_covariates[..., -prediction_length:]` par position (quarantaine `mistralai__timestral@a534bdbd244d`,
  `src/timestral/forecaster.py`, docstring de `forecast` et `_assemble_rows`). Le contexte finissant à D-1, la 1re
  sortie était le jour D, enregistrée à tort pour D+1, et l'air du jour D+h était placé sur le pas D+h-1.
  Correctif : `timestral_quantiles` demande `horizon + 1` pas (D…D+10), `build_known_covariate` met l'air du jour D+i
  (`previous_day(i+1)`, run émis la veille de D) en position T+i, et seuls les pas 1…10 sont stockés
  (`target_date` = D+h, `horizon` = h). Le pas 0 (jour D) n'est pas stocké : `backtest_scores` reste à 20 lignes.
  Tests : position 365+i = ordinal de D+i ; faux forecaster qui renvoie l'indice du pas → `target_date` = dernier
  jour du contexte + indice + 1 ; contrôle de longueur de la covariable (contexte + horizon + 1).
- Effet mesuré (run `bt-aad4adbc9fac`) : MAE Timestral J+1 0,697 → 0,632 °C, J+5 1,094 → 1,083, J+10 1,497 →
  1,495 ; Brier proxy J+1 0,0385 → 0,0360, J+7 0,0723 → 0,0812. Persistance inchangée (déjà bien alignée).
  Émission 2023-08-20 (run `aa86b2323344`) : q50 = 26,02 ; 26,41 ; 26,49 ; 25,99 ; 24,60 ; 23,27 ; 22,51 ; 22,02 ;
  21,82 ; 21,77, mesuré 25,75 ; 26,20 ; 26,61 ; 26,82 ; 25,49 ; 23,90 ; 22,41 ; 21,39 ; 20,96 ; 19,55 (MAE 0,68 °C).
  Les q50 cités plus haut (25,59 ; 25,97 ; …) sont ceux de l'ancien alignement, faux d'un jour.
- **Épisodes avec hystérésis** (`proxy_episodes`) : début au 1er jour > seuil proxy, fin seulement après un jour
  < seuil − 0,5 °C ou un trou de plus de 3 jours. `onset_clean` = veille mesurée et < seuil − 0,5 °C. Les épisodes à
  montée lente restent listés (le critère d'acceptation demande une ligne par épisode) mais ne servent pas de
  chiffre de démonstration.
- **Délai** = plus grand h tel que `p_proxy ≥ 0,5` à toutes les échéances 1…h (une alerte isolée ne compte plus),
  avec à côté les fausses alertes et alertes de la méthode à cette échéance (vue `proxy_alerts`).
- **Résultat honnête** : l'épisode du 14 au 25 août 2023 (montée nette) n'est anticipé ni par Timestral ni par la
  persistance (délai 0). Le chiffre « 7 jours contre 4 » est retiré du README.
- Lignes de `amont.forecasts` créées avant 2026-12-05 13:55 UTC : alignement faux, conservées (ajout seul). Le J3
  doit lire le dernier `run_id`.

## J3 (15:10) — agents, décidé par l'équipe

- Ordre des agents imposé en code (orchestrator → data → forecast → critic → writer), pas de boucle d'outils libre :
  le LLM ne produit que le plan (dont seule la centrale est reprise) et la phrase finale.
- Critique : bloque une échéance si aucun score antérieur à as_of, si n < 30, si MAE Timestral ≥ persistance, ou si
  q90 − q10 > 4 °C. `proposal` sur les échéances admises seulement ; `needs_human` si aucune ne passe.
- Run bloqué de démonstration : émission 2022-06-10 (début du backtest, historique trop court). On ne modifie pas
  la règle pour faire passer un run.
- Mistral Large 4 raisonne avant de répondre : `reasoning_effort=low` (« none » refusé, HTTP 400), contenu en blocs
  dont on ne garde que le texte, `max_tokens` 1500 / 3000. Un texte vide est refusé (gabarit).
- Langfuse par l'API d'ingestion HTTP (SDK DO_NOT_INSTALL) ; brier_h* = Brier proxy historique (cibles < as_of).
- Pas d'utilisateur ClickHouse amont_agent : filtre SQL + `readonly=1` par requête.
- Centrale non couverte (absente de `config/plants.csv`, nommée par le LLM ou reconnue dans la question parmi les
  centrales françaises) : `needs_human`, jamais de repli sur Golfech. Question sans centrale : Golfech par défaut.
- `amont approve` : approbation réservée aux runs `proposal` ; une seule décision par run (approbation ou refus).
- `check_sql` contrôle chaque élément des listes FROM/JOIN et toute référence `amont.x` (ARRAY JOIN sur une colonne
  refusé aussi : filtre strict, l'agent data n'en a pas besoin).
