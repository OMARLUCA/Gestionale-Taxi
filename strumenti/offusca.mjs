// Rende illeggibile il codice JavaScript dell'app (nomi accorciati, spazi e commenti tolti),
// senza cambiare cosa fa. Riceve da build.py un elenco di blocchi di codice e li restituisce trasformati.
// Serve il pacchetto "terser":  npm i terser
import { minify } from 'terser';

const blocchi = JSON.parse(await new Promise(r => { let s = ''; process.stdin.on('data', d => s += d); process.stdin.on('end', () => r(s)); }));
const fuori = [];
for (const codice of blocchi) {
  const r = await minify(codice, {
    ecma: 2020,
    compress: { passes: 2, drop_debugger: true, keep_fargs: true },
    mangle: true,            // accorcia i nomi interni; quelli globali restano, perché la pagina li usa
    format: { comments: false, ascii_only: false },
  });
  fuori.push(r.code);
}
process.stdout.write(JSON.stringify(fuori));
