# Sève & Cendre

RPG pixel top-down conçu d’abord pour mobile. La tranche jouable comprend une carte complète, trois rencontres de gardiens, une bénédiction persistante, un checkpoint et le boss Cerf-Cendre.

## Jouer

[Lancer Sève & Cendre dans le navigateur](https://comebaille.github.io/seve-et-cendre-mobile-rpg/)

## Lancer le projet

```bash
npm install
npm run dev
```

Contrôles tactiles : joystick à gauche, `FRAPPE`, `RUÉE` et `AGIR` à droite. Le clavier sert uniquement au développement : flèches/WASD, `J`, `K`, `E`.

## Qualité

```bash
npm run typecheck
npm run test
npm run build
```

Le build est une PWA installable. Sur iOS : Safari → Partager → Sur l’écran d’accueil. Sur Android : Chrome → menu → Installer l’application ou Ajouter à l’écran d’accueil.

## Structure

- `src/game` : simulation, monde, acteurs, combat et sauvegarde.
- `src/input` : intentions tactiles et clavier de test.
- `src/ui` : HUD et écrans DOM accessibles.
- `docs` : architecture et contrat d’équilibrage.
- `asset-manifest.json` : provenance et couverture visuelle auditables.

Les assets Tiny Dungeon de Kenney sont distribués sous CC0. Voir [CREDITS.md](./CREDITS.md).
