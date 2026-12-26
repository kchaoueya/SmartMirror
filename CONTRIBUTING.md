# Contribuer à SmartMirror AR

Ce guide décrit comment travailler sur le dépôt. Le planning des tâches est dans [`docs/PLANNING.md`](docs/PLANNING.md).

## Installation

```bash
npm install
npm run dev        # http://localhost:5173
```

Il faut un navigateur compatible WebGPU (Chrome/Edge récents) et une webcam.

## Qui modifie quoi

Chaque personne possède ses fichiers. Elle peut donc avancer sans bloquer les autres.

| Personne | Fichiers |
|---|---|
| Salma | `src/scripts/vision/*`, `src/pages/tests/*`, `src/scripts/pages-tests/*`, `tools/*` |
| Tasnim | `src/scripts/render/*`, `src/pages/*` (boutique), `src/assets/*` |
| Eya | `src/scripts/main.mjs`, `src/scripts/state.mjs`, `src/scripts/ui/*`, `src/scripts/metrics/*`, `src/index.html`, `src/styles/styles.css`, `src/sw.mjs`, `docs/*` |

`src/scripts/contracts.mjs` définit les données échangées entre modules. On ne le modifie **qu'avec l'accord des trois**.

## Où ranger un nouveau fichier

L'arborescence est décrite dans le [README](README.md#parcourir-le-projet). En bref : tout le site est dans `src/`
(racine servie par Vite) ; le JavaScript dans `src/scripts/`, les pages HTML dans `src/pages/`, les images et
bibliothèques dans `src/assets/`. Un fichier qui doit être servi tel quel (sans être renommé par Vite) doit être
ajouté à la liste `STATIC` de `vite.config.mjs`.

## Règles Git

1. **Identité** : configurer `git config user.name` et `user.email` avec le **même e-mail que son compte GitHub**. Sinon, les commits ne sont pas attribués.
2. **Branches** : `main` reste stable. On travaille sur `feat/<prenom>-<sujet>` (ex. `feat/salma-optical-flow`).
3. **Pull requests** : relues par une autre personne avant la fusion. **Pas de squash merge** : il écraserait l'historique individuel.
4. **Au moins 3 commits par personne et par semaine**, petits et cohérents. Pas un seul gros commit le jeudi soir.
5. **Messages** : `type(module): description`, par exemple `feat(vision): suivi LK entre deux inférences` ou `fix(render): fuite de texture au changement de haut`.
   Types : `feat`, `fix`, `docs`, `refactor`, `test`, `chore`.
6. **Intégration hebdomadaire** : chaque vendredi, fusion sur `main`, démonstration interne, puis tag `sN`.
7. Ne jamais committer les vidéos de participants ni de gros fichiers binaires inutiles (voir `.gitignore`).

## Dépendances

Les versions sont fixées (voir le [README](README.md#versions-fixées)). On ne met pas à jour une dépendance sans en parler à l'équipe.
