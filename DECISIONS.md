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
