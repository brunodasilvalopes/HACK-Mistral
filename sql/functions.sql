-- P(T > thr) par interpolation linéaire de la CDF entre quantiles voisins (référence : src/amont/quantiles.py).
-- Queues plafonnées : thr < q01 → 0.99 ; thr ≥ q99 → 0.01.
CREATE OR REPLACE FUNCTION amont_p_exceed AS (lv, qv, thr) ->
    if(thr < qv[1], 1 - lv[1],
    if(thr >= qv[length(qv)], 1 - lv[length(lv)],
       1 - (lv[arrayLastIndex(x -> x <= thr, qv)]
            + if(qv[arrayLastIndex(x -> x <= thr, qv) + 1] > qv[arrayLastIndex(x -> x <= thr, qv)],
                 (thr - qv[arrayLastIndex(x -> x <= thr, qv)])
                 / (qv[arrayLastIndex(x -> x <= thr, qv) + 1] - qv[arrayLastIndex(x -> x <= thr, qv)]), 0)
              * (lv[arrayLastIndex(x -> x <= thr, qv) + 1] - lv[arrayLastIndex(x -> x <= thr, qv)]))));
