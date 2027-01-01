# Sezioni del Gestionale Taxi

Il codice dell'app è diviso in sezioni. Si lavora solo qui; poi `python3 build.py` le rimette
insieme, nell'ordine di `ORDINE.txt`, nell'unico `index.html` che viene pubblicato.

| Sezione | Cosa contiene |
|---|---|
| `00-testa.html` | intestazione della pagina, icone, immagini di avvio |
| `stile/01-base.css` | grafica di base: colori, schede, fogli, moduli |
| `stile/02-riconciliazione.css` | grafica della riconciliazione carte |
| `stile/03-vestito-apple.css` | ritocchi in stile iPhone |
| `stile/04-misure-compatte.css` | misure compatte e ultimi ritocchi |
| `stile/05-contabilita.css` | grafica della contabilità |
| `01-librerie.html` | librerie esterne (database, PDF, Excel) |
| `02-schermate.html` | tutte le schermate e i fogli (voce, impostazioni, accesso…) |
| `js/01-avvio-e-memoria.js` | partenza e memoria del telefono |
| `js/02-cloud-e-accesso.js` | cloud, sincronizzazione, accesso, assistente vocale |
| `js/03-radio-e-utilita.js` | radio, metodi di pagamento, date e importi |
| `js/04-impostazioni-e-stato.js` | impostazioni predefinite e dati in memoria |
| `js/05-intestazione-e-calendario.js` | intestazione e calendario |
| `js/06-turno-e-chilometri.js` | turno, pause e chilometri |
| `js/07-voci-e-spese.js` | voci, spese ricorrenti, grafico ore |
| `js/08-riepilogo-e-tasse-calcoli.js` | totali e calcoli per riepilogo e tasse |
| `js/09-corrispettivi-pdf.js` | registro dei corrispettivi in PDF |
| `js/10-scansioni.js` | scansioni e lettura delle foto |
| `js/11-corrispettivi-schermata.js` | schermata dei corrispettivi |
| `js/12-tasse.js` | schermata delle tasse |
| `js/13-scadenze.js` | scadenze |
| `js/14-report.js` | report personalizzati |
| `js/15-eventi-importa-pdf.js` | lettura dei PDF degli eventi e dei turni liberi |
| `js/16-posteggi.js` | posteggi, code e tempi |
| `js/17-eventi-scheda.js` | scheda "Eventi in città" |
| `js/18-schermata-principale-e-fogli.js` | schermata principale e fogli |
| `js/19-impostazioni-foglio.js` | foglio delle impostazioni |
| `js/20-backup.js` | esporta e importa i dati |
| `js/21-partenza.js` | avvio dell'app |
| `js/22-riconciliazione-carte.js` | riconciliazione dei pagamenti con carta |
| `js/23-contabilita.js` | contabilità: documenti da inviare, inviati, cartelle per anno |
| `js/25-documenti-azienda.js` | licenza, patente, carta d'identità… da inviare ai Comuni per le ZTL |
| `js/24-fatture.js` | legge l'elenco fatture (Excel/CSV) e lo abbina alle spese |
| `03-coda.html` | installazione come app, chiusura dei fogli col dito |

## Codice illeggibile

`python3 build.py` rende illeggibile il codice nell'`index.html` pubblicato (nomi accorciati, niente
commenti), con in cima l'avviso di copyright. Le sezioni qui restano in chiaro. Serve Node con il
pacchetto `terser` (`npm i terser`). Per una copia in chiaro da controllare: `python3 build.py --leggibile`.
