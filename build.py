#!/usr/bin/env python3
"""Rimette insieme le sezioni di sorgenti/ in un unico index.html, nell'ordine di sorgenti/ORDINE.txt.

Si lavora sempre sulle sezioni, mai direttamente su index.html: dopo ogni modifica si lancia
    python3 build.py
e si pubblicano insieme le sezioni cambiate e il nuovo index.html.
Il telefono riceve sempre un solo file, quindi non può mescolare pezzi di versioni diverse."""
import os

QUI = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(QUI, 'sorgenti')

def main():
    with open(os.path.join(SRC, 'ORDINE.txt'), encoding='utf-8') as f:
        ordine = [r.strip() for r in f if r.strip()]
    parti = []
    for nome in ordine:
        with open(os.path.join(SRC, nome), encoding='utf-8') as f:
            parti.append(f.read())
    html = ''.join(parti)
    with open(os.path.join(QUI, 'index.html'), 'w', encoding='utf-8') as f:
        f.write(html)
    print(f'index.html ricostruito da {len(ordine)} sezioni ({len(html)//1024} KB)')

if __name__ == '__main__':
    main()
