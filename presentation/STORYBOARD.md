# Amont — storyboard de la vidéo (2 min 30 après l'intro de 30 s)

Rendu Blender 5.3 / EEVEE, 1920×1080, 25 fps, 3 750 images, sans son. Tout est généré par
`presentation/blender/build_scene.py` (scène, animation, caméra, textes) ; `presentation/blender/render.py` rend.
Les minutages sont donnés en secondes depuis le début de cette vidéo (et, entre crochets, dans le fichier de l'acte).
Montage complet : `renders/finals/amont_presentation_3min.mp4` = intro fournie (`MPEG-4 movie.mp4`, 29,36 s, non
modifiée) + ces 150 s ; ajouter 29,36 s aux minutages ci-dessous pour les retrouver dans ce fichier.

Texte parlé suggéré : environ 75 mots par tranche de 30 s, à dire **par-dessus** les titres (les titres à l'écran
restent courts, la voix développe).

---

## Acte 1 — Le problème (0–30 s, `act1_probleme.mp4`)

| Temps | Plan | Ce qu'on voit | Texte à l'écran |
|---|---|---|---|
| 0–6 s | Plan large, léger travelling (ouverture en fondu depuis le noir, 1 s, pour enchaîner sur le logo de l'intro) | Prairie, collines, Garonne bleue, centrale de Golfech (2 tours, panaches), pylônes vers le datacenter, soleil, nuages. Étiquettes « Centrale de Golfech », « Garonne », « Datacenter ». | **Le fleuve refroidit la centrale** — Golfech, sur la Garonne |
| 6–14,4 s | Grue vers la rivière | Le soleil grossit et rayonne, le ciel jaunit, l'herbe sèche, la rivière vire du bleu à l'orange. Thermomètre à droite qui monte jusqu'au repère « seuil 28 °C » (qui clignote). | **Le soleil cogne, le fleuve chauffe** — Au-delà du seuil, la centrale doit réduire sa production |
| 14,4–18,4 s | Centrale | Les panaches faiblissent (×0,3), la lueur des câbles baisse. | **La centrale ralentit** — Le panache faiblit, l'offre d'électricité baisse |
| 18,4–22 s | Pylônes | Une flèche rouge « prix de l'électricité » grandit au-dessus de la ligne (qualitative, sans valeur). | **… et le prix de l'électricité flambe** — Moins d'offre au moment où tout le monde climatise |
| 22–25,6 s | Datacenter | Baies lumineuses qui passent du bleu au rouge-orange et clignotent, ventilateurs à 4× la vitesse. | **Le datacenter tourne à fond, au mauvais moment** — Les gros consommateurs le découvrent trop tard |
| 25,6–30 s | Vue aérienne sur la rivière | Trois cartes : « Hub'Eau · température de la Garonne », « Météo GFS · prévisions d'air · Open-Meteo », « Seuils des centrales · Golfech : 28 °C (arrêté de 2006) ». | **Notre pari : l'eau comme signal avancé** — Trois sources publiques, collectées et figées |

**Voix (≈ 80 mots)** — « Golfech, sur la Garonne : la centrale prend l'eau du fleuve pour se refroidir.
Quand une vague de chaleur arrive, le fleuve chauffe. Au-delà du seuil réglementaire, 28 degrés pour Golfech,
la centrale doit réduire sa production. Moins d'offre, au pire moment : le prix de l'électricité peut flamber.
Et un datacenter qui entraîne un modèle, lui, tourne à fond… et découvre la facture trop tard. Notre pari :
la température de l'eau est un signal avancé. On a collecté trois sources publiques. »

---

## Acte 2 — Comment ça marche (30–90 s, `act2_fonctionnement.mp4`)

La caméra suit l'eau : du capteur dans la rivière, un flux lumineux monte vers une « couche de données » flottant
au-dessus de la vallée, où chaque étape apparaît sur une plateforme.

| Temps [acte] | Plan | Ce qu'on voit | Texte à l'écran |
|---|---|---|---|
| 30–36 s [0–6] | Au ras de l'eau | Bouée jaune dans la Garonne, ondes, étiquette « Capteur · Hub'Eau » ; des impulsions partent dans un flux lumineux. | **1. Mesurer le fleuve** — Température de la Garonne · Hub'Eau, station St-Aignan |
| 36–44 s [6–14] | Grue qui monte avec le flux | Le flux monte dans le ciel ; un satellite « Météo GFS · Open-Meteo » envoie son propre flux (jaune). | **2. Ajouter la météo prévue** — Prévisions de température de l'air GFS · Open-Meteo |
| 44–52 s [14–22] | Plateforme ClickHouse | Les deux flux entrent dans un bloc de colonnes jaunes qui se remplissent ; un flux repart. | **3. Tout stocker dans ClickHouse** — Données figées, provenance, chaque prévision datée |
| 52–64 s [22–34] | Panneau Timestral | Courbe médiane qui se dessine de J+1 à J+10, fourchette q10–q90 qui s'élargit, ligne de seuil en tirets, barres P(T > seuil). Mention « illustration (forme, pas une vraie prévision) ». | **4. Timestral prévoit J+1 … J+10** — Fourchette q10–q90 et probabilité de dépasser le seuil |
| 64–70 s [34–40] | Chaîne d'agents | Cinq cubes violets s'allument dans l'ordre : Orchestrateur → Données → Prévision → Critique → Rédacteur ; points de trace « chaque étape tracée dans Langfuse ». | **5. Cinq agents Mistral, dans un ordre imposé** — Les nombres viennent du SQL, jamais du LLM |
| 70–76 s [40–46] | Même plan | Pastilles J+1…J+7 au-dessus de la Critique : J+1 à J+5 vertes, J+6 et J+7 rouges ; panneau stop. | **La Critique bloque l'incertain** — Échéances trop incertaines : refusées, pas maquillées |
| 76–84 s [46–54] | Plateforme humain | Personnage, étiquette « amont approve », grande coche verte qui se dessine. | **6. Un humain valide** — Aucune action sans « amont approve » |
| 84–90 s [54–60] | Écran | Tableau de bord stylisé : en-tête « Amont · Golfech · Garonne », graphique de prévision, cartes « Risque J+1 … J+10 », « Échéances admises », « Décision humaine ». | **7. Le tableau de bord** — Prévision, décision, trace complète |

**Voix (≈ 155 mots)**
- [0–14] « Tout part de l'eau. Hub'Eau publie la température de la Garonne, mesurée à St-Aignan, en amont.
  On y ajoute la météo prévue : la température de l'air des prévisions GFS, via Open-Meteo, telle qu'elle était
  prévue à l'époque, sans tricher avec le futur. »
- [14–34] « Tout est stocké dans ClickHouse, avec la provenance de chaque fichier et la date de chaque prévision.
  Puis Timestral, le modèle de séries temporelles de Mistral, prévoit la température du fleuve de J+1 à J+10 :
  une médiane, une fourchette, et la probabilité de dépasser le seuil. »
- [34–46] « Cinq agents Mistral Large travaillent dans un ordre imposé par le code. Les nombres viennent du SQL,
  jamais du modèle de langage. Et la Critique peut bloquer : ici, J+6 et J+7, trop incertaines, sont refusées. »
- [46–60] « Rien ne part sans un humain : c'est lui qui valide, avec amont approve. Tout est tracé dans
  Langfuse, et le résultat arrive sur le tableau de bord. »

---

## Acte 3 — Résultats et valeur (90–150 s, `act3_resultats.mp4`)

| Temps [acte] | Plan | Ce qu'on voit | Texte à l'écran |
|---|---|---|---|
| 90–100 s [0–10] | Studio clair | Barres qui montent : MAE à J+1 **0,63 °C** (Timestral) contre **0,90 °C** (persistance) ; Brier à J+1, seuil proxy 25 °C : **0,036** contre **0,082**. Légende, « plus bas = meilleur ». | **Testé sur les étés 2022 et 2023** — Backtest Golfech · 244 émissions par échéance |
| 100–108 s [10–18] | Studio, glissé latéral | MAE par échéance J+1, J+3, J+5, J+7, J+10, Timestral vs persistance, valeurs du tableau du README (0,632/0,905 ; 0,924/1,370 ; 1,083/1,664 ; 1,227/1,845 ; 1,495/2,110). | **Meilleur que la persistance, de J+1 à J+10** — Erreur moyenne plus basse à chaque échéance |
| 108–114 s [18–24] | Studio | « Limites assumées » : station proxy amont, 28 °C jamais atteint en 2022–2023 ; début de l'épisode d'août 2023 non anticipé ; euros non calculés. | **Et ce qu'on ne sait pas encore** — Dit à l'écran, pas caché |
| 114–118 s [24–28] | Datacenter + panneau | Courbe orange « risque de pic (prévu par Amont) » qui se dessine, pic vers J+6/J+7. Mention « scénario illustratif · aucun prix calculé ». | **Amont voit venir le pic de risque** — Probabilité de dépassement, jour par jour |
| 118–122 s [28–32] | Même plan | La courbe bleue « charge du datacenter » monte sur J+1…J+4 ; le datacenter s'illumine. | **Pousser la charge quand c'est calme** — Entraînements lancés avant la vague de chaleur |
| 122–132 s [32–42] | Même plan | La charge baisse pendant le pic, zone verte « acheter en avance » sur J+3…J+5 ; le datacenter s'atténue. | **Réduire ou acheter en avance avant le pic** — Proposition validée par un humain |
| 132–138 s [42–48] | Plan large, paysage redevenu calme | Rivière bleue, panaches normaux. | **Décider à l'avance, pas dans l'urgence** — Électricité, fleuve, centrale : tout est lié |
| 138–144 s [48–54] | Carte titre (même identité que la fin de l'intro) | L'anneau de 8 petits carrés apparaît carré par carré, puis « **A M O N T** » en capitales espacées et « **ANTICIPER L'ÉLECTRICITÉ, EN AMONT.** ». | — |
| 144–150 s [54–60] | Fond sobre (tenu ≈ 4 s) | Le titre s'efface ; « Place à la démo : le tableau de bord en direct », « Amont · hackathon Mistral · 5 déc. 2026 ». | — |

**Voix (≈ 150 mots)**
- [0–18] « On l'a testé sur les étés 2022 et 2023 : 244 prévisions par échéance. À un jour, Timestral se trompe en
  moyenne de 0,63 degré, contre 0,90 pour la persistance, qui recopie la dernière mesure. Le score de Brier passe
  de 0,082 à 0,036. Et il fait mieux à toutes les échéances, jusqu'à dix jours. »
- [18–24] « Nos limites, on les dit : la station est en amont, le seuil de 28 degrés n'y a jamais été atteint, et le
  début de la vague d'août 2023 n'a pas été anticipé. »
- [24–42] « Pour un datacenter, la valeur est simple. Amont voit venir le risque de pic. On pousse les
  entraînements quand c'est calme ; avant le pic, on réduit, ou on achète son électricité en avance. Toujours avec
  un humain qui valide. »
- [42–60] « Décider à l'avance, pas dans l'urgence. Amont : anticiper l'électricité, en amont. Place à la démo. »

---

## Ce qui est réel, ce qui est illustratif

**Chiffres réels** (README.md du dépôt, backtest du 5 déc. 2026, run `bt-aad4adbc9fac`, étés 2022–2023,
n = 244 émissions par échéance) : MAE J+1 0,632 vs 0,905 °C (affichés 0,63 / 0,90 comme dans le README) ; MAE
J+3 0,924/1,370, J+5 1,083/1,664, J+7 1,227/1,845, J+10 1,495/2,110 ; Brier proxy J+1 0,0360 vs 0,0820 (affichés
0,036 / 0,082) ; seuil réglementaire 28 °C et seuil proxy 25 °C (`config/plants.csv`, arrêté du 18 sept. 2006) ;
station St-Aignan 05152000 ; ordre des 5 agents ; Critique bloquant J+6 et J+7 (fourchette 4,38 et 4,49 °C
> 4 °C, run `--as-of 2023-08-20` du README) ; `amont approve` ; Langfuse.

**Illustratif / stylisé** (aucune valeur chiffrée affichée) : le thermomètre (il ne montre que le repère du seuil,
pas une mesure), la couleur de la rivière, l'affaiblissement des panaches, la flèche de prix, le datacenter « à
fond », la forme de la courbe Timestral et des barres P(T > seuil) (étiquetée « illustration »), l'écran du tableau
de bord (maquette, pas une capture du vrai dashboard), les courbes risque / charge et la zone « acheter en avance »
(étiquetées « scénario illustratif · aucun prix calculé »). Aucun euro ni €/MWh n'apparaît.

## Hypothèses et points à vérifier

1. « Moins d'offre au moment où tout le monde climatise » (acte 1, 18,4–22 s) : affirmation qualitative
   générale (demande de climatisation en canicule), non sourcée dans le dépôt. À garder ou à remplacer par
   « Moins d'offre, au mauvais moment ».
2. La centrale « ralentit » quand le fleuve dépasse le seuil : c'est le principe du seuil réglementaire (réduction
   de production). L'affaiblissement visible du panache est une image, pas une mesure.
3. Le seuil de 28 °C porte sur l'aval (moyenne journalière) ; la série mesurée est un proxy amont. Le thermomètre
   de l'acte 1 ne prétend pas montrer une température mesurée.
4. Le texte parlé de l'acte 3 dit « jusqu'à dix jours » : le README dit « meilleur à toutes les échéances
   J+1…J+10 » (MAE et Brier proxy) ; seules J+1, 3, 5, 7, 10 sont affichées.
5. « Mistral Large » : le README parle de « cinq agents Mistral Large 4 en ordre imposé », mais précise que
   `forecast` est déterministe et que `critic` applique des règles en code (seuls l'orchestrateur et le
   rédacteur appellent `mistral-large-4` d'après la section J3). L'écran dit « Agents Mistral Large · ordre
   imposé » : à nuancer à l'oral si un juré pose la question.
6. La carte « Seuils des centrales » ne montre que Golfech (seule centrale couverte, Bugey non branché).
