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
bin/amont load --plant golfech                           # relit data/raw (figé) ; --refresh pour retélécharger
bin/amont init-db                                        # si CLICKHOUSE_HOST est défini : schéma + amont_p_exceed
bin/amont forecast --plant golfech --as-of 2023-08-20 --model 28M
$AMONT_PYTHON -m pytest -q
```

ClickHouse visé : auto-hébergé sur `vps-ts` (127.0.0.1 seulement), atteint par
`ssh -N -L 18123:127.0.0.1:8123 vps-ts` et `CLICKHOUSE_HOST=http://127.0.0.1:18123`.

## Données et licences

| Source | Fichier figé | Licence |
|--------|--------------|---------|
| Hub'Eau température (05152000) | `data/raw/hubeau_05152000_2021-06-01_2023-10-10.json.gz` | Licence Ouverte Etalab 2.0 |
| Open-Meteo Previous Runs (gfs_global) | `data/raw/openmeteo_prev_gfs_global_golfech_2021-06-01_2023-10-10.json.gz` | CC BY 4.0 |

Le sha256 de chaque fichier est dans `data/derived/provenance_golfech.json` (et la table `amont.provenance`).
Poids Timestral : licence Modified MIT (à relire avant usage). Piste non retenue : Timestral-209M.

## Limites (J1)

- `vet-repo mistralai/timestral@a534bdb` a rendu **DO_NOT_INSTALL** : timestral, torch et l'image ClickHouse ne
  sont pas installés. `amont forecast` refuse proprement (code 3) au lieu d'inventer une prévision.
- Aucun ClickHouse ne tourne encore (`vps-ts` : pas d'accès au démon Docker pour l'utilisateur, aucun écouteur
  8123/9000). Les données chargées sont dans `data/derived/`.
- Langfuse et Mistral : pas de clés au J1 ; le traçage est un no-op déclaré.
