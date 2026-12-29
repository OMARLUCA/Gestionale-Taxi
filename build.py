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
    with open(os.path.join(QUI, 'index.html'), 'w', encoding='utf-8') as f:
        f.write(html)
    print(f'index.html ricostruito da {len(ordine)} sezioni ({len(html)//1024} KB)')

if __name__ == '__main__':
    main()
