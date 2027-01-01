// En-têtes HTTP du site, lus dans netlify.toml (bloc « /* ») : `npm run preview` envoie exactement les mêmes
// que le site en ligne. Une page bloquée par la politique de sécurité se voit donc avant la mise en ligne.

/** @param {string} toml  contenu de netlify.toml @returns {Record<string,string>} */
export function siteHeaders(toml) {
  const block = toml.split(/^\[\[headers\]\]\s*$/m).find((b) => /^\s*for\s*=\s*"\/\*"\s*$/m.test(b));
  const values = block?.split(/^\s*\[headers\.values\]\s*$/m)[1]?.split(/^\[/m)[0];
  if (!values) throw new Error('netlify.toml : bloc [[headers]] pour "/*" introuvable');
  return Object.fromEntries([...values.matchAll(/^\s*([\w-]+)\s*=\s*"(.*)"\s*$/gm)].map((m) => [m[1], m[2]]));
}
