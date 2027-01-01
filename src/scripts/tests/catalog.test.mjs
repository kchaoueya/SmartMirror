// Tests du schéma de catalog.json (S3). Lancer : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateCatalog } from '../ui/ui.mjs';

const good = (over = {}) => ({
  id: 'tshirt', name: 'T-shirt', texture: '/assets/garments/tshirt.png',
  size: [1024, 1024], fit: { ks: 1.35, kh: 1.25, dc: 0.12, db: 0.1 }, ...over,
});

test('le catalog.json du projet est valide (5 hauts d\'origine + VITON-HD, aucun avertissement)', () => {
  const json = JSON.parse(readFileSync(new URL('../../assets/garments/catalog.json', import.meta.url), 'utf8'));
  const { catalog, warnings } = validateCatalog(json);
  const ids = catalog.garments.map((g) => g.id);
  assert.deepEqual(ids.slice(0, 5), ['tshirt-strass', 'tshirt-raye', 'pull-gris', 'pull-jaune', 'sweat']);
  assert.deepEqual(warnings, []);
  // Vêtements VITON-HD : rangés à part (publiables avec citation), crédités, avec ancres.
  for (const g of catalog.garments.slice(5)) {
    assert.match(g.texture, /^\/assets\/garments\/vitonhd\//, g.id);
    assert.equal(g.source?.dataset, 'VITON-HD', g.id);
    assert.ok(g.anchors, `${g.id} : ancres`);
    assert.ok(['tshirt', 'pull', 'chemise', 'veste'].includes(g.category), g.id);
  }
});

test('valeurs par défaut : size 1024×1024, colors []', () => {
  const { catalog } = validateCatalog({ garments: [{ ...good(), size: undefined, colors: undefined }] });
  assert.deepEqual(catalog.garments[0].size, [1024, 1024]);
  assert.deepEqual(catalog.garments[0].colors, []);
  assert.equal(catalog.version, 1);
});

test('un vêtement mal décrit est écarté avec un avertissement, les autres restent', () => {
  const { catalog, warnings } = validateCatalog({
    garments: [
      good(),
      good({ id: 'tshirt' }),                                // id en double
      good({ id: 'x', fit: { ks: 1.3, kh: -1, dc: 0, db: 0 } }), // kh négatif
      good({ id: 'y', texture: '' }),                        // texture manquante
      good({ id: 'z', size: [1024] }),                       // size incomplet
    ],
  });
  assert.deepEqual(catalog.garments.map((g) => g.id), ['tshirt']);
  assert.equal(warnings.length, 4);
  assert.match(warnings[0], /id en double/);
  assert.match(warnings[1], /fit/);
});

test('catalogue sans vêtement utilisable → erreur', () => {
  assert.throws(() => validateCatalog({}), /garments/);
  assert.throws(() => validateCatalog({ garments: [] }), /vide/);
  assert.throws(() => validateCatalog({ garments: [{ id: 'a' }] }), /vide/);
});

test('anchors : facultatif, 4 points [x, y] dans l\'ordre épaules puis ourlet', () => {
  const anchors = [[282, 277], [763, 277], [720, 812], [323, 812]];
  const { catalog, warnings } = validateCatalog({
    garments: [
      good({ id: 'ok', anchors }),
      good({ id: 'trois', anchors: anchors.slice(0, 3) }),
      good({ id: 'inverse', anchors: [anchors[1], anchors[0], anchors[2], anchors[3]] }), // épaules inversées
      good({ id: 'texte', anchors: [['a', 1], ...anchors.slice(1)] }),
    ],
  });
  assert.deepEqual(catalog.garments.map((g) => g.id), ['ok']);
  assert.deepEqual(catalog.garments[0].anchors, anchors);
  assert.equal(warnings.length, 3);
  assert.ok(warnings.every((w) => /anchors/.test(w)));
});

test('sleeves : facultatif, 2 points, et seulement avec des ancres', () => {
  const anchors = [[282, 277], [763, 277], [720, 812], [323, 812]];
  const sleeves = [[180, 632], [856, 651]];
  const { catalog, warnings } = validateCatalog({
    garments: [
      good({ id: 'ok', anchors, sleeves }),
      good({ id: 'sans-ancres', sleeves }),
      good({ id: 'un-seul', anchors, sleeves: [sleeves[0]] }),
    ],
  });
  assert.deepEqual(catalog.garments.map((g) => g.id), ['ok']);
  assert.equal(warnings.length, 2);
  assert.ok(warnings.every((w) => /sleeves/.test(w)));
});

test('skeleton : facultatif ; invalide → avertissement, vêtement gardé avec le squelette par défaut', () => {
  const joints = ['shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'wristL', 'wristR', 'hipL', 'hipR'];
  const skeleton = Object.fromEntries(joints.map((k, i) => [k, [0.1 + i * 0.1, 0.5]]));
  const { catalog, warnings } = validateCatalog({
    garments: [
      good({ id: 'ok', skeleton, category: 'tshirt' }),
      good({ id: 'hors-bornes', skeleton: { ...skeleton, wristL: [1.2, 0.5] } }),
      good({ id: 'incomplet', skeleton: { shoulderL: [0.3, 0.2] } }),
      good({ id: 'categorie', category: 42 }),
    ],
  });
  assert.deepEqual(catalog.garments.map((g) => g.id), ['ok', 'hors-bornes', 'incomplet']);
  assert.deepEqual(catalog.garments[0].skeleton, skeleton);
  assert.equal(catalog.garments[1].skeleton, undefined);
  assert.equal(catalog.garments[2].skeleton, undefined);
  assert.equal(warnings.length, 3);
  assert.match(warnings[0], /skeleton/);
  assert.match(warnings[2], /category/);
});

test('source : facultatif (crédits VITON-HD) ; mal formé → avertissement, vêtement gardé sans source', () => {
  const source = { dataset: 'VITON-HD', id: '00013_00', license: 'CC BY-NC 4.0 (research, citation required)' };
  const { catalog, warnings } = validateCatalog({
    garments: [
      good({ id: 'ok', source }),
      good({ id: 'sans-id', source: { dataset: 'VITON-HD' } }),
      good({ id: 'texte', source: 'VITON-HD' }),
    ],
  });
  assert.deepEqual(catalog.garments.map((g) => g.id), ['ok', 'sans-id', 'texte']);
  assert.deepEqual(catalog.garments[0].source, source);
  assert.equal(catalog.garments[1].source, undefined);
  assert.equal(catalog.garments[2].source, undefined);
  assert.equal(warnings.length, 2);
  assert.ok(warnings.every((w) => /source/.test(w)));
});

test('couleurs (F06) : les trois hauts unis ont au moins 3 couleurs valides et uniques', () => {
  const json = JSON.parse(readFileSync(new URL('../../assets/garments/catalog.json', import.meta.url), 'utf8'));
  const { catalog } = validateCatalog(json);
  for (const id of ['pull-col-roule-noir', 'pull-gris', 'tshirt-rose']) {
    const g = catalog.garments.find((x) => x.id === id);
    assert.ok(g.colors.length >= 3, `${id} : ${g.colors.length} couleurs`);
    assert.equal(new Set(g.colors.map((c) => c.id)).size, g.colors.length, `${id} : ids uniques`);
    for (const c of g.colors) assert.match(c.hex, /^#[0-9a-f]{6}$/i, `${id} / ${c.id}`);
  }
});

test('couleurs : une couleur mal décrite est écartée avec un avertissement, le haut reste', () => {
  const colors = [
    { id: 'rose', name: 'Rose', hex: '#d8a5a8' },
    { id: 'rose', name: 'Doublon', hex: '#000000' },   // id en double
    { id: 'original', name: 'Réservé', hex: '#ffffff' }, // id réservé à la photo d'origine
    { id: 'bleu', name: 'Bleu', hex: 'bleu' },          // hex invalide
    { id: 'vert', hex: '#00ff00' },                     // nom manquant
  ];
  const { catalog, warnings } = validateCatalog({ garments: [good({ colors })] });
  assert.deepEqual(catalog.garments[0].colors.map((c) => c.id), ['rose']);
  assert.equal(warnings.length, 4);
  const notList = validateCatalog({ garments: [good({ colors: 'rose' })] });
  assert.deepEqual(notList.catalog.garments[0].colors, []);
  assert.equal(notList.warnings.length, 1);
});

test('recolorDetail : gardé s’il est dans (0, 4], sinon supprimé avec un avertissement', () => {
  assert.equal(validateCatalog({ garments: [good({ recolorDetail: 2 })] }).catalog.garments[0].recolorDetail, 2);
  for (const bad of [0, -1, 9, 'fort']) {
    const { catalog, warnings } = validateCatalog({ garments: [good({ recolorDetail: bad })] });
    assert.equal(catalog.garments[0].recolorDetail, undefined, String(bad));
    assert.equal(warnings.length, 1);
  }
});
