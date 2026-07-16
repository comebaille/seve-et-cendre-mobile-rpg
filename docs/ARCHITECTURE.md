# Architecture de Sève & Cendre

Sève & Cendre est une tranche verticale PWA mobile, volontairement sans backend. La simulation tourne dans Phaser, l’interface tactile reste en HTML/CSS, et les données persistantes sont isolées du moteur de rendu.

## Frontières

- `game/scenes` orchestre la session et les transitions de quête.
- `game/actors` possède les états locaux du joueur, des ennemis et du boss.
- `game/combat` contient les calculs purs et les contrats de dégâts.
- `game/world` construit la carte déterministe et expose les tests de visibilité/collision.
- `game/save` valide, sauvegarde et restaure une progression versionnée.
- `input` transforme clavier ou gestes en quatre intentions de jeu sans exposer le DOM au gameplay.
- `ui` est le seul module autorisé à modifier les panneaux HTML.

Le jeu utilise une résolution logique fixe de 480 × 270, des sprites 16 × 16 agrandis en pixels entiers et un budget fermé d’acteurs. Les contrôles tactiles reposent sur Pointer Events afin de gérer le multi-touch, `pointercancel` et la capture de pointeur avec le même chemin de code.

## Flux de session

1. Le menu choisit nouvelle partie ou sauvegarde validée.
2. La scène charge le checkpoint, reconstruit seulement les rencontres inachevées et rend la main.
3. Chaque Braise-Cœur acquise provoque un autosave.
4. Trois braises ouvrent l’autel, puis la bénédiction ouvre le sanctuaire et active le checkpoint du boss.
5. La victoire sauvegarde l’état `complete` avant d’afficher la conclusion.

## Robustesse

- Les sauvegardes courante et précédente sont conservées séparément.
- Les attaques de groupe utilisent deux jetons maximum pour préserver la lisibilité.
- L’IA perd sa cible derrière un mur et possède un déblocage latéral temporisé.
- Le service worker met en cache les réponses même lorsqu’elles portent un nom haché généré par Vite.
- Le build GitHub Pages emploie des URLs relatives et exécute types, tests et build avant déploiement.
