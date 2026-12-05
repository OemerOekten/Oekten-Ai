// Kopiert die Web-App (../nur) nach www/ und bindet die Capacitor-Brücke ein.
import { cpSync, rmSync, readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, '..', 'nur');
const www = join(root, 'www');

rmSync(www, { recursive: true, force: true });
cpSync(src, www, {
  recursive: true,
  // Der Service Worker wird in der App nicht gebraucht, die Dateien liegen schon auf dem Gerät.
  filter: (p) => !p.endsWith('sw.js') && !p.endsWith('.DS_Store'),
});
copyFileSync(join(root, 'node_modules/@capacitor/core/dist/capacitor.js'), join(www, 'capacitor.js'));

const indexPath = join(www, 'index.html');
let html = readFileSync(indexPath, 'utf8');
const marker = '<script type="module" src="app.js"></script>';
if (!html.includes(marker)) throw new Error('app.js-Script-Tag nicht gefunden in index.html');
html = html.replace(marker, '<script src="capacitor.js"></script>\n    ' + marker);
writeFileSync(indexPath, html);
if (!existsSync(join(www, 'fonts/fonts.css'))) throw new Error('Schriften fehlen');
console.log('www/ erstellt');
