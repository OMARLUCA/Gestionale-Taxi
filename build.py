#!/usr/bin/env python3
"""Rimette insieme le sezioni di sorgenti/ in un unico index.html, nell'ordine di sorgenti/ORDINE.txt.

Si lavora sempre sulle sezioni, mai direttamente su index.html: dopo ogni modifica si lancia
    python3 build.py
e si pubblicano insieme le sezioni cambiate e il nuovo index.html.
Il telefono riceve sempre un solo file, quindi non può mescolare pezzi di versioni diverse."""
import json, os, re, subprocess, sys

QUI = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(QUI, 'sorgenti')

AVVISO = ('/* Gestionale Taxi - Copyright (c) 2026 Omar Cazzaniga. Tutti i diritti riservati. '
          'Vietato copiare, modificare, distribuire o usare questo codice senza il permesso scritto dell\'autore. */')

def offusca(html):
    """Rende illeggibile il codice dei blocchi <script> (non quelli con src). Le sezioni restano leggibili:
    si offusca solo il file pubblicato. Con  python3 build.py --leggibile  si ottiene la versione in chiaro."""
    blocchi = list(re.finditer(r'<script>(.*?)</script>', html, re.S))
    codici = [m.group(1) for m in blocchi]
    strumento = os.path.join(QUI, 'strumenti', 'offusca.mjs')
    r = subprocess.run(['node', strumento], input=json.dumps(codici), capture_output=True, text=True, cwd=QUI)
    if r.returncode != 0:
        raise SystemExit('Offuscamento non riuscito, niente pubblicato:\n' + r.stderr[-2000:])
    nuovi = json.loads(r.stdout)
    pezzi, ultimo = [], 0
    for m, codice in zip(blocchi, nuovi):
        pezzi.append(html[ultimo:m.start()])
        pezzi.append('<script>' + AVVISO + codice + '</script>')
        ultimo = m.end()
    pezzi.append(html[ultimo:])
    return ''.join(pezzi)

PROVA = {
    'nome': 'prova',
    'prefissoMemoria': 'prova:',
    'chiaveAccesso': 'sb-prova-accesso',
    'salvataggioParziale': 'prova_salva_parziale',
    'cassettaDocumenti': 'prova-documenti',
    'tabelle': {
        'registro': 'prova_registro',
        'posteggi_comuni': 'prova_posteggi_comuni',
        'posteggi_admin': 'prova_posteggi_admin',
        'errori': 'prova_errori',
        'documenti': 'prova_documenti',
        # l'assistente vocale resta solo nella versione vera
        'telegram_codici': 'prova_non_disponibile',
        'telegram_collegamenti': 'prova_non_disponibile',
        'voce_chiavi': 'prova_non_disponibile',
    },
}
STILE_PROVA = """<style>
  /* Versione di prova: si riconosce a colpo d'occhio e non ha l'assistente vocale. */
  body::before{content:'PROVA'; position:fixed; top:calc(env(safe-area-inset-top) + 2px); left:50%;
    transform:translateX(-50%); z-index:9999; background:#c62828; color:#fff; font:700 11px/1 -apple-system,sans-serif;
    letter-spacing:.08em; padding:4px 10px; border-radius:999px; pointer-events:none;}
  #vocaleSection{display:none !important;}
</style>
"""

def costruisci_prova(html, cartella):
    """Copia di prova, completamente staccata: tabelle prova_*, memoria del telefono con chiavi sue,
    accesso suo e cassetta della cache sua. Va nel repository Gestionale-Taxi-prova."""
    import shutil
    m = re.search(r"const VERSION = 'taxi31-(v\d+)'", open(os.path.join(QUI, 'sw.js'), encoding='utf-8').read())
    PROVA['versione'] = 'prova-' + (m.group(1) if m else '?')
    testa = '<script>window.__AMBIENTE = %s;</script>\n' % json.dumps(PROVA, ensure_ascii=False) + STILE_PROVA
    html = html.replace('<meta charset="UTF-8">\n', '<meta charset="UTF-8">\n' + testa, 1)
    html = re.sub(r'<title>(.*?)</title>', r'<title>\1 PROVA</title>', html, count=1)
    os.makedirs(cartella, exist_ok=True)
    with open(os.path.join(cartella, 'index.html'), 'w', encoding='utf-8') as f:
        f.write(html)
    for nome in os.listdir(QUI):
        if nome.endswith(('.png', '.jpg')) or nome in ('supabase.min.js', 'LICENSE'):
            shutil.copy(os.path.join(QUI, nome), os.path.join(cartella, nome))
    shutil.rmtree(os.path.join(cartella, 'modelli'), ignore_errors=True)
    shutil.copytree(os.path.join(QUI, 'modelli'), os.path.join(cartella, 'modelli'))
    man = json.load(open(os.path.join(QUI, 'manifest.webmanifest'), encoding='utf-8'))
    man['name'], man['short_name'] = 'Gestionale Taxi PROVA', 'Taxi PROVA'
    json.dump(man, open(os.path.join(cartella, 'manifest.webmanifest'), 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    sw = open(os.path.join(QUI, 'sw.js'), encoding='utf-8').read()
    sw = re.sub(r"const VERSION = 'taxi31-(v\d+)';", lambda m: "const VERSION = 'taxiprova-%s';" % m.group(1), sw)
    sw = sw.replace('/^(shell|runtime)-taxi31-/', '/^(shell|runtime)-taxiprova-/')
    assert 'taxiprova-' in sw and '/^(shell|runtime)-taxiprova-/' in sw, 'sw.js di prova non preparato'
    open(os.path.join(cartella, 'sw.js'), 'w', encoding='utf-8').write(sw)
    print('versione di prova scritta in', cartella)

def main():
    with open(os.path.join(SRC, 'ORDINE.txt'), encoding='utf-8') as f:
        ordine = [r.strip() for r in f if r.strip()]
    parti = []
    for nome in ordine:
        with open(os.path.join(SRC, nome), encoding='utf-8') as f:
            parti.append(f.read())
    html = ''.join(parti)
    if '--leggibile' not in sys.argv:
        html = offusca(html)
    if '--prova' in sys.argv:
        costruisci_prova(html, sys.argv[sys.argv.index('--prova') + 1])
        return
    with open(os.path.join(QUI, 'index.html'), 'w', encoding='utf-8') as f:
        f.write(html)
    print(f'index.html ricostruito da {len(ordine)} sezioni ({len(html)//1024} KB)')

if __name__ == '__main__':
    main()
