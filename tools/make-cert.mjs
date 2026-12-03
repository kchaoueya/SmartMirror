// Certificat HTTPS local pour `npm run dev:https` / `npm run preview:https` : npm run cert
//
// Crée certs/dev-cert.pem et certs/dev-key.pem avec mkcert, valables pour localhost ET toutes les adresses
// IPv4 de ce PC (Wi-Fi, Ethernet, cartes virtuelles). Sans les adresses IP, ouvrir https://192.168.x.x:5173
// donne NET::ERR_CERT_COMMON_NAME_INVALID. À relancer quand l'adresse Wi-Fi du PC change.
// mkcert doit être installé : https://github.com/FiloSottile/mkcert (Windows : choco install mkcert).
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { networkInterfaces } from 'node:os';

const ips = Object.values(networkInterfaces()).flat()
  .filter((a) => a && a.family === 'IPv4' && !a.internal)
  .map((a) => a.address);
const names = ['localhost', '127.0.0.1', '::1', ...new Set(ips)];

try {
  execFileSync('mkcert', ['-version'], { stdio: 'ignore' });
} catch {
  console.error('mkcert est introuvable. Installez-le (Windows : « choco install mkcert »), puis relancez npm run cert.\n'
    + 'Sans mkcert, npm run dev:https utilise un certificat auto-signé : accepter l\'avertissement du navigateur.');
  process.exit(1);
}
mkdirSync('certs', { recursive: true });
// -install : ajoute l'autorité mkcert de ce PC au magasin de certificats (une fois ; sans effet ensuite).
execFileSync('mkcert', ['-install'], { stdio: 'inherit' });
execFileSync('mkcert', ['-cert-file', 'certs/dev-cert.pem', '-key-file', 'certs/dev-key.pem', ...names], { stdio: 'inherit' });
console.log(`\nCertificat créé pour : ${names.join(', ')}`);
console.log('Relancez npm run dev:https. Sur CE PC : aucun avertissement. Sur un autre appareil : accepter l\'avertissement.');
