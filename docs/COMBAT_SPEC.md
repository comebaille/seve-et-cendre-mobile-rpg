# Contrat IA et combat

## Combat global

- Verbes joueur : déplacement, combo de trois frappes, ruée invulnérable, interaction.
- Portées principales : frappe 30 px et arc 105° ; assistance de visée à 56 px et 36°.
- TTK cible joueur → ennemi : 2,0 à 4,5 s ; boss 65 à 100 s.
- TTK cible ennemi → joueur : 7 à 11 s sans esquive.
- Attaquants simultanés max : 2 ennemis ordinaires ; une seule attaque du boss active.
- Ligne de vue : perception à 140 px, perdue après 1,2 s derrière une tuile bloquante.
- Invulnérabilité : 160 ms pendant la ruée, 650 ms après un coup ; pas de stun-lock.

## Joueur

| Propriété | Valeur |
|---|---:|
| PV | 100 |
| Vitesse | 82 px/s |
| Combo | 16 / 18 / 24 dégâts |
| Fenêtre de combo | 550 ms |
| Ruée | 48 px en 180 ms |
| Recharge ruée | 1 150 ms |
| Bénédiction Écorce | +20 PV max |
| Bénédiction Griffe | +3 dégâts par coup |
| Bénédiction Vent | recharge ruée à 850 ms |

## Ennemis

| Rôle | Perception | Distance préférée | Mobilité | Attaque | Télégraphe | Counterplay | Recovery |
|---|---:|---:|---:|---|---:|---|---:|
| Ronceur | 132 px | 22 px | 48 px/s | morsure 12 | 420 ms | recul ou ruée traversante | 780 ms |
| Mire-feu | 148 px | 104 px | 34 px/s | braise 10 | 650 ms | briser la ligne de vue | 1 000 ms |
| Bélier moussu | 142 px | 74 px | 38 px/s | charge 18 | 780 ms | pas latéral, punition de fin | 1 250 ms |
| Cerf-Cendre | 220 px | 52 px | 44 px/s | balayage, charge, racines | 650–900 ms | lire le symbole et la forme au sol | 900–1 300 ms |

## Phases d’attaque

| Phase | Durée | Orientation verrouillée ? | Hitbox/projectile | Interruptible ? | Feedback |
|---|---:|---|---|---|---|
| Windup mêlée | 420 ms | aux 65 % | cône 105° | oui par mort | teinte ambre + `!` pulsant |
| Active mêlée | 90 ms | oui | portée 28 px | non | flash blanc, secousse réduisible |
| Recovery mêlée | 780 ms | non | aucune | oui | teinte froide, vitesse réduite |
| Windup projectile | 650 ms | aux 70 % | ligne annoncée | oui par mort | rune ambre + `!` |
| Projectile | 1 600 ms max | oui au tir | rayon 6 px, 126 px/s | détruit par mur | traînée issue de l’atlas |
| Charge | 780 ms + 320 ms | oui au départ | capsule de 14 px | non après départ | flèche au sol puis impact |

## Boss

Le Cerf-Cendre possède 420 PV. Il alterne :

- balayage de 16 dégâts, portée 40 px, télégraphe 650 ms ;
- charge de 22 dégâts à 185 px/s, télégraphe 850 ms ;
- trois racines marquées au sol, 12 dégâts, télégraphe 900 ms.

Sous 50 % de PV, ses temps morts sont multipliés par 0,82 et les racines passent à cinq, sans ajouter de renfort. Les formes, mouvements et symboles complètent toujours la couleur du télégraphe.

## Scénarios obligatoires

- Une cible jamais perçue ne déclenche aucune poursuite.
- Une cible perdue derrière un mur est recherchée brièvement puis abandonnée.
- Un ennemi immobile contre un obstacle tente un décalage latéral puis réinitialise son état.
- Un Mire-feu trop proche recule ; un Ronceur trop loin poursuit.
- Deux ennemis seulement peuvent entrer en windup/attaque simultanément.
- Dégâts et mort annulent proprement la préparation d’une attaque.
- Les trois rôles restent lisibles dans la rencontre finale avant le boss.
- Les télégraphes restent compréhensibles avec mouvements réduits et sans distinguer la teinte.
