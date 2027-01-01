// Tests des pastilles de couleur (ui.mjs, F06) : contraste de la coche et navigation au clavier. Lancer : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readableOn, radioKeyIndex } from '../ui/ui.mjs';

test('readableOn : coche noire sur une pastille claire, blanche sur une pastille sombre', () => {
  for (const hex of ['#ffffff', '#ece7dc', '#b9b9b9', '#d4a62a', '#8fb3d9', '#7a7d4a']) assert.equal(readableOn(hex), '#000', hex);
  for (const hex of ['#000000', '#2b3a5c', '#2f5d50']) assert.equal(readableOn(hex), '#fff', hex);
});

test('radioKeyIndex : flèches en boucle, Début / Fin, autres touches ignorées', () => {
  assert.equal(radioKeyIndex(0, 'ArrowRight', 4), 1);
  assert.equal(radioKeyIndex(3, 'ArrowRight', 4), 0);
  assert.equal(radioKeyIndex(0, 'ArrowLeft', 4), 3);
  assert.equal(radioKeyIndex(2, 'ArrowUp', 4), 1);
  assert.equal(radioKeyIndex(2, 'ArrowDown', 4), 3);
  assert.equal(radioKeyIndex(2, 'Home', 4), 0);
  assert.equal(radioKeyIndex(1, 'End', 4), 3);
  assert.equal(radioKeyIndex(1, 'Enter', 4), null);
  assert.equal(radioKeyIndex(1, 'Tab', 4), null);
});
