# Amont : présentation de 2 min (intro + 3 × 30 s)

Vidéo : `presentation/renders/finals/amont_presentation_2min.mp4` (intro de 29,4 s + montage de 90 s).
Texte suggéré à dire par-dessus, environ 75 mots par bloc de 30 s.

## 0:00 – 0:29 · Intro (vidéo promo, avec son)
Ne rien dire, laisser la vidéo jouer.

## 0:29 – 0:59 · 01 Pourquoi
> Golfech est refroidie par la Garonne. L'été, la rivière chauffe : 26,8 °C mesurés en août 2023, pour un seuil
> réglementaire de 28 °C. Au-delà, la centrale doit ralentir. Moins d'offre, et le prix de l'électricité s'envole.
> Les gros consommateurs, comme les datacenters qui entraînent des LLM ou l'industrie, l'apprennent trop tard.
> Notre pari : l'eau est un signal avancé. On a croisé trois sources publiques, Hub'Eau, la météo GFS et les seuils
> des centrales, pour voir le risque dix jours avant.

## 0:59 – 1:29 · 02 Comment ça marche
> On mesure la Garonne avec Hub'Eau, on ajoute la météo prévue, et tout est stocké dans ClickHouse, chaque
> prévision datée. Timestral, le modèle de séries temporelles de Mistral, prévoit la température de J+1 à J+10, avec
> une fourchette. Ensuite, cinq agents travaillent dans un ordre imposé par le code ; Mistral Large orchestre et
> rédige, les chiffres viennent du SQL. La Critique bloque ce qui est trop incertain. Tout est tracé dans Langfuse,
> et un humain valide avant toute action.

## 1:29 – 1:59 · 03 Ce que vous gagnez
> Concrètement, pour un datacenter de 50 MW : Amont prévient deux jours avant que le prix va presque doubler, à
> 217 euros le mégawattheure au lieu de 75. Sans rien faire, c'est 212 000 euros de surcoût ; avec le plan d'Amont,
> 77 000. 135 000 euros économisés sur un seul épisode. Le plan est prêt : bloquer le prix, décaler les calculs,
> proposer un effacement. Et c'est mesuré : 0,63 °C d'erreur à un jour, contre 0,90 sans modèle.

## Ce qui est réel, ce qui est un scénario
- **Capture réelle** : toutes les vues du dashboard (`web/`, back-end `bin/amont serve` connecté), rejeu du 20 août 2023.
- **Mesuré** : 26,8 °C (max St-Aignan 2023), seuil 28 °C, backtest MAE 0,63 contre 0,90 °C à J+1, n = 244 par échéance.
- **Scénario** : les montants en euros (+212 k€, +77 k€, 135 k€, fourchette 88–182 k€) et le prix 217 €/MWh sont
  calculés par Amont sur l'exposition du site de démo (50 MW, 20 MW au marché). La vidéo le précise à l'écran.
- **Limite à connaître si on vous la pose** : le 92 % porte sur le seuil proxy amont de 25 °C, pas sur le seuil
  réglementaire de 28 °C ; et Timestral n'a pas anticipé le début de l'épisode d'août 2023 dans le backtest.
- **Illustratif** : les plans 3D (Blender) du paysage et du trajet des données.
