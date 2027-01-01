// Propriétaire : Salma — motif pour le test « image-tracking ».
// Image GÉNÉRÉE par le code (aucune photo) : damier irrégulier très contrasté, facile à suivre pour ARCore
// (beaucoup de coins nets, aucune symétrie). Toujours le même motif : graine fixe.

/** Générateur pseudo-aléatoire déterministe (mulberry32) : le motif est identique à chaque chargement. */
export function seededRandom(seed = 20261209) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Dessine le motif dans un canvas (créé s'il n'est pas fourni).
 * @param {number} size  côté en pixels
 * @param {HTMLCanvasElement} [canvas]
 */
export function drawMarker(size = 512, canvas = document.createElement('canvas')) {
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  const rnd = seededRandom();
  g.fillStyle = '#fff';
  g.fillRect(0, 0, size, size);
  const n = 12;
  const c = size / n;
  // Cadre noir épais : délimite clairement l'image.
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, c);
  g.fillRect(0, size - c, size, c);
  g.fillRect(0, 0, c, size);
  g.fillRect(size - c, 0, c, size);
  // Cases intérieures noires au hasard, plus quelques disques : des formes différentes partout.
  for (let y = 1; y < n - 1; y++) {
    for (let x = 1; x < n - 1; x++) {
      const r = rnd();
      if (r < 0.42) g.fillRect(x * c, y * c, c, c);
      else if (r < 0.52) {
        g.beginPath();
        g.arc((x + 0.5) * c, (y + 0.5) * c, c * 0.4, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  // Coin repère rouge (orientation visible à l'œil).
  g.fillStyle = '#dc2626';
  g.fillRect(c, c, c * 1.5, c * 1.5);
  return canvas;
}
