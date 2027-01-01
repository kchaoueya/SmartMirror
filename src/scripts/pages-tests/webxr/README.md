# Labo WebXR

Page de test : `src/pages/tests/webxr-lab.html`. Elle essaie, une par une, les fonctionnalités de la
WebXR Device API demandées par l'encadrant. L'application (miroir, boutique) n'est pas modifiée.

## Contenu du dossier

| Fichier | Rôle |
|---|---|
| `lab.mjs` | La page : support du navigateur, cartes, vérification groupée, journal, rapport |
| `xr-session.mjs` | Ouvre une session `immersive-ar` pour une fonctionnalité (Three.js en WebGL) |
| `helpers.mjs` | Objets 3D communs (anneau de visée, cube) |
| `marker.mjs` | Motif généré pour `image-tracking` (aucune photo) |
| `features/*.mjs` | Une fonctionnalité par fichier ; `features/index.mjs` donne la liste |

## Fonctionnalités et verdict pour SmartMirror AR

| Fonctionnalité | Verdict | Sur le Samsung A32 (Chrome + ARCore), résultat attendu |
|---|---|---|
| anchors | possible | fonctionne |
| light-estimation | **oui** | fonctionne |
| depth-sensing | **oui** | fonctionne si le téléphone est dans la liste « Depth API » d'ARCore |
| hand-tracking | non | session **refusée** (casques seulement) |
| dom-overlay | **oui** | fonctionne |
| plane-detection | possible | peut demander `chrome://flags` → « WebXR Incubations » |
| mesh-detection | non | session **refusée** (Meta Quest 3 seulement) |
| image-tracking | non | demande `chrome://flags` → « WebXR Incubations » |
| hit-test | possible | fonctionne |
| layers | possible | souvent absent sur téléphone : la carte affiche pourquoi |

« Refusée » est un résultat valable : il prouve que la fonctionnalité n'existe pas sur ce matériel.

## Tester sur le téléphone

WebXR exige **HTTPS** et la **caméra arrière** (`immersive-ar`).

1. Sur le téléphone : Chrome à jour et l'application « Services Google Play pour la RA » (ARCore).
2. Ouvrir la page :
   - **en local** : `npm run dev:https` sur le PC (même Wi-Fi), puis sur le téléphone
     `https://<IP-du-PC>:5173/pages/tests/webxr-lab.html` (accepter l'avertissement du certificat) ;
   - **en ligne**, une fois la branche fusionnée dans `main` : `/pages/tests/webxr-lab.html` sur le site Netlify.
3. Toucher « Vérifier toutes les fonctionnalités » : une seule session demande tout et coche ce qui est accordé.
4. Toucher « Tester » sur chaque carte, suivre la consigne, puis « Quitter ».
5. « Copier le rapport » et le coller dans le compte rendu.

Pour `image-tracking` : afficher le motif (section dépliable de la page) sur l'écran du PC, mesurer sa largeur
à la règle et la saisir **avant** de toucher « Tester ».

## Tester sur PC sans téléphone

L'extension navigateur « Immersive Web Emulator » (Meta) simule un casque : utile pour vérifier que les pages
s'ouvrent et que `hand-tracking` / `layers` fonctionnent, mais elle ne simule pas la caméra ni ARCore
(pas de hit-test, profondeur ou lumière réels).

## Ajouter une fonctionnalité

Créer `features/<id>.mjs` sur le modèle des autres (voir l'en-tête de `features/index.mjs`) et l'ajouter
à la liste `FEATURES`. Le test `src/scripts/tests/webxr-lab.test.mjs` vérifie la liste.
