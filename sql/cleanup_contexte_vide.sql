-- À LANCER PAR UN HUMAIN (Bruno), pas par l'usine : supprime les « prévisions » calculées sur un contexte vide
-- avant le correctif du 2026-12-05 14:55 (voir DECISIONS.md).
--   2026-07-15 : contexte 100 % NaN → q50 = 0 °C (fabriqué) ; 2021-06-05 : 4 jours mesurés sur 365.
-- Vérifier d'abord :
--   SELECT issue_date, count(), min(q50), max(q50), max(created_at) FROM amont.forecasts
--   WHERE issue_date IN ('2026-07-15','2021-06-05') GROUP BY issue_date;   -- attendu : 10 + 10 lignes
ALTER TABLE amont.forecasts DELETE WHERE issue_date IN ('2026-07-15','2021-06-05');
