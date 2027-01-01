# MoveNet en local (fonctionnement hors ligne)

Modèle de pose de Google (`singlepose-lightning`, version 4, licence Apache 2.0), lu par `src/scripts/vision/pose.mjs`
avec TensorFlow.js sur WebGPU. Il est servi par l'application et mis en cache par `src/sw.mjs` au premier lancement.

| Fichier | Taille |
|---|---|
| `singlepose-lightning/model.json` | 0,2 Mo |
| `singlepose-lightning/group1-shard1of2.bin` | 4,2 Mo |
| `singlepose-lightning/group1-shard2of2.bin` | 0,5 Mo |

Provenance : https://www.kaggle.com/models/google/movenet/tfJs/singlepose-lightning/4 (télécharger l'archive et
extraire ses trois fichiers dans `singlepose-lightning/`).
