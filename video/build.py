import pathlib, html
V = pathlib.Path(__file__).parent
CSS = """body{margin:0;width:1280px;height:720px;background:#0b0b0b;color:#f5f5f5;font-family:-apple-system,Helvetica,Arial,sans-serif;display:flex;flex-direction:column;justify-content:center;padding:0 90px;box-sizing:border-box}
h1{font-size:64px;margin:0 0 18px;color:#f5c400} h2{font-size:44px;margin:0 0 26px;color:#f5c400}
p,li{font-size:28px;line-height:1.45;margin:6px 0} .s{color:#bdbdbd;font-size:24px} ul{padding-left:30px;margin:0}
.flow{display:flex;gap:14px;align-items:center;flex-wrap:wrap;margin:10px 0 26px}.b{border:2px solid #f5c400;border-radius:8px;padding:12px 16px;font-size:22px}.a{color:#f5c400;font-size:28px}
pre{font-family:Menlo,monospace;font-size:19px;line-height:1.5;background:#161616;border-left:4px solid #f5c400;padding:16px 20px;margin:0;white-space:pre}
table{border-collapse:collapse;font-size:26px}td,th{padding:8px 22px;border-bottom:1px solid #333;text-align:left}th{color:#f5c400}.y{color:#f5c400;font-weight:700}"""
S = [
("""<h1>Amont</h1><p>Prévoir quand un fleuve devient trop chaud pour refroidir une centrale,<br>et dire à l'acheteur d'électricité quoi faire avant que les prix montent.</p>
<p class="s">22 juin 2026 : Golfech s'arrête, la Garonne approche 28 °C. Hackathon Ahead of Time · Mistral × ClickHouse</p>""",
 "Voici Amont. Quand un fleuve devient trop chaud, les centrales qui l'utilisent pour se refroidir doivent ralentir ou s'arrêter, et l'électricité devient plus chère. Amont prévoit ce risque plusieurs jours à l'avance, et propose une action à l'acheteur d'électricité."),
("""<h2>Comment ça marche</h2><div class="flow"><span class="b">Hub'Eau + Open-Meteo</span><span class="a">→</span><span class="b">ClickHouse</span><span class="a">→</span><span class="b">Timestral</span><span class="a">→</span><span class="b">Risque en SQL</span><span class="a">→</span><span class="b">5 agents Mistral Large 4</span><span class="a">→</span><span class="b">Humain</span></div>
<ul><li>Timestral fait toutes les prévisions : 21 quantiles, météo prévue en covariable</li><li>ClickHouse stocke tout : près de 35 000 prévisions, date et taille du modèle</li><li>Les chiffres sont calculés en SQL, jamais par un LLM</li><li>Langfuse trace chaque run, avec son coût</li></ul>""",
 "Les températures du fleuve et la météo prévue sont chargées dans ClickHouse. Timestral prévoit la température à dix jours, avec vingt et un quantiles. Le risque de dépasser le seuil est calculé en SQL. Cinq agents Mistral Large 4 organisent, vérifient et rédigent, et tout est tracé dans Langfuse."),
("""<h2>Backtest : étés 2022 et 2023, Garonne à Golfech</h2><table><tr><th>Échéance</th><th>Timestral</th><th>Persistance</th></tr>
<tr><td>J+1</td><td class="y">0,63 °C</td><td>0,90 °C</td></tr><tr><td>J+3</td><td class="y">0,92 °C</td><td>1,37 °C</td></tr><tr><td>J+7</td><td class="y">1,23 °C</td><td>1,85 °C</td></tr><tr><td>J+10</td><td class="y">1,50 °C</td><td>2,11 °C</td></tr></table>
<p class="s">Erreur moyenne, 244 prévisions par échéance, sans aucune donnée future. Brier à J+1 : 0,036 contre 0,082.</p>""",
 "Le backtest porte sur les étés 2022 et 2023, sans jamais lire de donnée future. Timestral, sans aucun entraînement, bat la persistance à toutes les échéances : 0,63 degré d'erreur à un jour, contre 0,90. Et le score de Brier est deux fois meilleur."),
("""<h2>Démo : la question posée le 20 août 2023</h2><pre>$ amont ask "Quel risque pour Golfech la semaine prochaine ?"
plan : orchestrator → data → forecast → critic → writer
J+1  q50 26.0 °C [25.0 ; 27.1]  P(&gt;25 °C) 90 %   OK
J+3  q50 26.5 °C [25.0 ; 28.0]  P(&gt;25 °C) 90 %   OK
J+5  q50 24.6 °C [22.6 ; 26.4]  P(&gt;25 °C) 39 %   OK
J+6  fourchette 4,4 °C &gt; 4 °C              BLOQUÉ
J+7  fourchette 4,5 °C &gt; 4 °C              BLOQUÉ
statut : proposition · coût 0,004 $
Valider : amont approve &lt;run&gt; --by bruno</pre>""",
 "On rejoue la canicule d'août 2023. L'orchestrateur fait le plan, l'agent Données lit ClickHouse en lecture seule, l'agent Prévision reprend la prévision Timestral. La Critique bloque les jours six et sept, car l'incertitude est trop grande. Le Rédacteur écrit la proposition, et rien ne se passe sans validation humaine."),
("""<h2>Observabilité et contrôle humain</h2><ul><li>Chaque run est une trace Langfuse : agent, outils, garde-fou, appels Mistral</li><li>Coût par run affiché : environ 0,004 $</li><li>Scores Brier attachés à chaque trace</li><li>Validation humaine dans la table approvals, hors de la boucle LLM</li><li>Aucun outil d'envoi : l'agent propose, il n'agit jamais seul</li></ul>""",
 "Chaque run apparaît dans Langfuse, avec chaque agent, chaque appel à Mistral, sa latence et son coût, environ quatre dixièmes de centime. La décision humaine est écrite hors de la boucle du modèle : l'agent propose, il n'agit jamais seul."),
("""<h2>Ce qu'on assume, et la suite</h2><ul><li>Pas de température 2026 en open data : backtest honnête sur 2022 et 2023</li><li>Timestral n'anticipe pas le tout début de la vague d'août 2023</li><li>Suite : Bugey et les autres centrales, scénario en euros, prêt pour l'été 2027</li></ul><p class="s">github.com/brunodasilvalopes/HACK-Mistral</p>""",
 "Nous assumons nos limites : il n'existe pas de température 2026 en données ouvertes, donc le backtest porte sur 2022 et 2023, et Timestral rate le tout début de la vague d'août. La suite : toutes les centrales en bord de fleuve, prêtes pour l'été 2027. Merci."),
]
for i, (body, voice) in enumerate(S, 1):
    (V / ("s%d.html" % i)).write_text("<!doctype html><meta charset=utf-8><style>%s</style><body>%s</body>" % (CSS, body), encoding="utf-8")
    (V / ("s%d.txt" % i)).write_text(voice, encoding="utf-8")
print(len(S))
