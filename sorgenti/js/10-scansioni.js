  // ---------- Scansione corse (OCR gratuito lato client, con revisione manuale) ----------
  // Corregge gli scambi tipici dell'OCR quando il contesto è certamente numerico
  function fixDigits(s){
    return String(s)
      .replace(/[OoQ]/g,'0').replace(/[lI|!]/g,'1').replace(/[Zz]/g,'2')
      .replace(/[Ss]/g,'5').replace(/[Bb]/g,'8').replace(/[Gg]/g,'6');
  }
  const MESI_OCR = { gen:1, feb:2, mar:3, apr:4, mag:5, giu:6, lug:7, ago:8, set:9, ott:10, nov:11, dic:12 };

  function parseCorsaOcrText(text, ocrLines){
    const out = { id:'', data:'', ora:'', da:'', a:'', prezzo:'', metodo:'' };
    if(!text) return out;

    // Normalizza spazi strani e caratteri di rumore, mantenendo le righe
    const clean = text.replace(/\u00a0/g,' ').replace(/[·•]/g,' ').replace(/[ \t]+/g,' ');
    const lines = clean.split('\n').map(l=>l.trim()).filter(Boolean);
    const flat = lines.join(' \n ');

    // ---- Data: gg/mm/aaaa, gg-mm-aa, gg.mm.aaaa, "12 mar 2026" ----
    let m = flat.match(/(\d{1,2})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{2,4})/);
    if(m){
      let [ , gg, mm, yy ] = m;
      let yyyy = yy.length === 2 ? '20'+yy : yy;
      const g = parseInt(gg,10), mo = parseInt(mm,10);
      if(g>=1 && g<=31 && mo>=1 && mo<=12) out.data = `${yyyy}-${pad(mo)}-${pad(g)}`;
    }
    if(!out.data){
      m = flat.match(/\b(\d{1,2})\s+(gen|feb|mar|apr|mag|giu|lug|ago|set|ott|nov|dic)[a-z]*\.?\s+(\d{4})/i);
      if(m) out.data = `${m[3]}-${pad(MESI_OCR[m[2].toLowerCase()])}-${pad(parseInt(m[1],10))}`;
    }

    // ---- Ora: hh:mm, hh.mm, hh mm (scarta quelle impossibili) ----
    const oraCandidates = [...flat.matchAll(/\b([0-2]?\d)\s*[:.]\s*([0-5]\d)\b/g)]
      .map(x=>({ h: parseInt(fixDigits(x[1]),10), mi: parseInt(fixDigits(x[2]),10) }))
      .filter(x=> x.h>=0 && x.h<=23 && x.mi>=0 && x.mi<=59);
    if(oraCandidates.length) out.ora = `${pad(oraCandidates[0].h)}:${pad(oraCandidates[0].mi)}`;

    // ---- ID corsa: prima cerca dopo un'etichetta, poi il numero lungo isolato ----
    m = flat.match(/(?:id|corsa|ricevuta|scontrino|n[°.]?|num(?:ero)?)\s*[:#\-]?\s*([A-Z0-9\-]{4,20})/i);
    if(m && /\d/.test(m[1])) out.id = m[1].replace(/[^A-Za-z0-9\-]/g,'');
    if(!out.id){
      const idm = flat.match(/\b\d{6,12}\b/);
      if(idm) out.id = idm[0];
    }

    // ---- Prezzo: priorità alle righe con etichetta, poi al valore più alto con € ----
    const priceOf = (s)=>{
      const v = parseFloat(String(s).replace(/\s/g,'').replace(',','.'));
      return isNaN(v) ? null : v;
    };
    let prezzo = null;
    for(const l of lines){
      if(/(totale|importo|tariffa|da\s*pagare|incasso|corsa)/i.test(l)){
        const pm = l.match(/(\d{1,4}\s*[.,]\s*\d{2})/);
        const v = pm && priceOf(pm[1]);
        if(v!==null && v>0 && v<10000){ prezzo = v; break; }
      }
    }
    if(prezzo===null){
      const euro = [...flat.matchAll(/(?:€|EUR)\s*(\d{1,4}\s*[.,]\s*\d{2})|(\d{1,4}\s*[.,]\s*\d{2})\s*(?:€|EUR)/gi)]
        .map(x=> priceOf(x[1] || x[2])).filter(v=> v!==null && v>0 && v<10000);
      if(euro.length) prezzo = Math.max(...euro);
    }
    if(prezzo===null){
      // ultimo tentativo: numeri decimali che non facciano parte di una data o di un orario
      const cands = [];
      const reNum = /(^|[^\d:\/.\-])(\d{1,3}[.,]\d{2})([^\d:\/.\-]|$)/g;
      let mNum;
      while((mNum = reNum.exec(flat)) !== null){
        const v = priceOf(mNum[2]);
        if(v!==null && v>0 && v<10000) cands.push(v);
        reNum.lastIndex = mNum.index + mNum[0].length - 1;
      }
      if(cands.length) prezzo = Math.max(...cands);
    }
    if(prezzo!==null) out.prezzo = prezzo.toFixed(2).replace('.',',');

    // ---- Metodo di pagamento ----
    const metodi = [
      [/contant/i,'Contanti'], [/banc(o)?mat|debito/i,'Bancomat'], [/carta|credit|visa|mastercard|maestro/i,'Carta'],
      [/\bpos\b/i,'POS'], [/satispay/i,'Satispay'], [/paypal/i,'PayPal'], [/apple\s*pay/i,'Apple Pay'],
      [/google\s*pay/i,'Google Pay'], [/app\b|in\s*app/i,'App'], [/convenzion|buono|voucher/i,'Convenzione'],
      [/fattur/i,'Fattura'], [/bonific/i,'Bonifico']
    ];
    const payLine = lines.find(l=>/pagament|metodo|incasso/i.test(l)) || flat;
    for(const [re, label] of metodi){ if(re.test(payLine)){ out.metodo = label; break; } }
    if(!out.metodo){ for(const [re, label] of metodi){ if(re.test(flat)){ out.metodo = label; break; } } }

    // ---- Indirizzi: prima le etichette esplicite, poi il riconoscimento della via ----
    const stripLabel = (s)=> s.replace(/^(da|a|partenza|destinazione|origine|arrivo|prelievo|pick[\s-]?up|drop[\s-]?off)\s*[:\-]?\s*/i,'').trim();
    const viaRe = /((?:via|v\.le|viale|corso|c\.so|piazza|p\.zza|piazzale|largo|lungo\w+|strada|str\.|vicolo|salita|borgo|circonvallazione|stazione|aeroporto|porto|ospedale|hotel|albergo)\s+[A-Za-zÀ-ù'’.\- ]{2,40}(?:,?\s*\d{1,4}[A-Za-z]?)?)/i;
    // Nomi di comune/città seguiti dalla sigla provincia (es. "Peschiera Borromeo, MI"): non hanno
    // un prefisso di via, ma su queste ricevute sono un formato di indirizzo altrettanto comune
    // (spesso la destinazione, quando è un comune diverso da Milano).
    const comuneRe = /([A-ZÀ-Ù][a-zà-ù'’\-]+(?:\s+[A-ZÀ-Ù][a-zà-ù'’\-]+){0,3}\s*,\s*[A-Z]{2})\b/;
    function matchIndirizzo(t){
      const mv = (t||'').match(viaRe);
      if(mv) return mv[1].trim().replace(/\s{2,}/g,' ');
      const mc = (t||'').match(comuneRe);
      if(mc) return mc[1].trim().replace(/\s{2,}/g,' ');
      return null;
    }

    let da = '', a = '';
    for(const l of lines){
      if(!da && /^(da|partenza|origine|prelievo|pick[\s-]?up)\b/i.test(l)) da = stripLabel(l);
      else if(!a && /^(a|destinazione|arrivo|drop[\s-]?off)\b/i.test(l)) a = stripLabel(l);
    }
    if(!da || !a){
      // Se ho le righe con posizione (dall'OCR strutturato), ordino gli indirizzi per posizione
      // verticale REALE nella foto: più affidabile dell'ordine del testo, che può risultare
      // mescolato quando la foto ha elementi sovrapposti (dita, sfondo, altri pannelli).
      let addrs = [];
      if(ocrLines && ocrLines.length){
        const found = [];
        ocrLines.forEach(ln=>{
          const str = matchIndirizzo(ln.text);
          if(str) found.push({ str, y: (ln.bbox && typeof ln.bbox.y0==='number') ? ln.bbox.y0 : 0 });
        });
        found.sort((x,y)=> x.y - y.y);
        addrs = found.map(f=>f.str);
      }
      if(!addrs.length){
        lines.forEach(l=>{ const str = matchIndirizzo(l); if(str) addrs.push(str); });
      }
      if(!da && addrs[0]) da = addrs[0];
      if(!a && addrs[1]) a = addrs[1];
    }
    out.da = (da||'').slice(0,60);
    out.a = (a||'').slice(0,60);

    return out;
  }

  // Punteggio di qualità della lettura: serve a scegliere fra i due tentativi OCR
  function ocrScore(p){
    let s = 0;
    if(p.prezzo) s += 4;
    if(p.data) s += 2;
    if(p.ora) s += 2;
    if(p.id) s += 1;
    if(p.da) s += 1;
    if(p.a) s += 1;
    if(p.metodo) s += 1;
    return s;
  }

  // In questa card i metodi possibili sono solo questi quattro.
  const SCAN_METODI = ['AppTAXI','Importo in centrale','Globix','Buoni'];
  // Solo questi 4 metodi esistono in entrambe le sezioni: sono gli unici che si collegano tra loro.
  const CORSE_TO_SCAN_METODO = { app:'AppTAXI', centrale:'Importo in centrale', globix:'Globix', buoni:'Buoni' };
  const SCAN_TO_CORSE_METODO = { 'AppTAXI':'app', 'Importo in centrale':'centrale', 'Globix':'globix', 'Buoni':'buoni' };
  function scanPrezzoNum(v){ return parseFloat(String(v).replace(',','.'))||0; }
  function mapScanMetodo(raw){
    const s = (raw||'').toLowerCase();
    if(/globix/.test(s)) return 'Globix';
    if(/central|centrale/.test(s)) return 'Importo in centrale';
    if(/buon|voucher|convenzion/.test(s)) return 'Buoni';
    if(/app\s*taxi|apptaxi|\bapp\b|in\s*app/.test(s)) return 'AppTAXI';
    // già uno dei valori validi?
    const exact = SCAN_METODI.find(m=>m.toLowerCase()===s);
    if(exact) return exact;
    return 'AppTAXI'; // default: l'utente conferma o cambia con la rotella
  }

  // ---------- Collegamento bidirezionale Oggi <-> Scansioni ----------
  // Una corsa inserita in Oggi con un metodo "scansionabile" genera in automatico una scansione
  // gemella (etichettata "inserita da Oggi"), e viceversa. Servono per chi non ha bisogno di
  // scansionare (es. un collega con un'altra radio, senza ID corsa) ma vuole comunque tutto tracciato.

  // Crea o aggiorna la scansione collegata a una voce Corse appena salvata.
  function syncCorseToScan(dayKey, corseEntry){
    const scanMetodo = CORSE_TO_SCAN_METODO[corseEntry.metodo];
    if(!scanMetodo){
      if(corseEntry.linkedScanId) unlinkCorseFromScan(corseEntry);
      return;
    }
    if(corseEntry.linkedScanId){
      const scan = (state.scansioni||[]).find(s=>s._id===corseEntry.linkedScanId);
      if(scan){
        scan.data = dayKey; scan.ora = corseEntry.time||scan.ora;
        scan.prezzo = corseEntry.importo.toFixed(2).replace('.',',');
        scan.metodo = scanMetodo;
        return;
      }
    }
    const scan = {
      _id: 'scan-'+uid(), id:'', data: dayKey, ora: corseEntry.time||'',
      da:'', a:'', prezzo: corseEntry.importo.toFixed(2).replace('.',','), metodo: scanMetodo,
      origine:'oggi', linkedEntryId: corseEntry.id, linkedDayKey: dayKey
    };
    if(!state.scansioni) state.scansioni = [];
    state.scansioni.push(scan);
    corseEntry.linkedScanId = scan._id;
  }
  // Rimuove il collegamento quando una voce Corse cambia metodo (non più scansionabile) o viene eliminata.
  // Se la scansione era solo un riflesso automatico (mai confermata da una foto) la elimino; se invece
  // è stata confermata da una scansione vera, la lascio ma la scollego.
  function unlinkCorseFromScan(corseEntry){
    const scan = (state.scansioni||[]).find(s=>s._id===corseEntry.linkedScanId);
    if(scan){
      if(scan.origine==='oggi'){ segnaScanEliminata(scan._id); state.scansioni = state.scansioni.filter(s=>s._id!==scan._id); }
      else { scan.linkedEntryId = null; scan.linkedDayKey = null; }
    }
    corseEntry.linkedScanId = null;
  }
  // Crea o aggiorna la voce Corse collegata a una scansione (vera, da foto) appena salvata.
  function syncScanToCorse(scanEntry){
    const corseMetodo = SCAN_TO_CORSE_METODO[scanEntry.metodo];
    if(!corseMetodo) return;
    const prezzoNum = scanPrezzoNum(scanEntry.prezzo);
    if(!prezzoNum || prezzoNum<=0) return;
    if(scanEntry.linkedEntryId && scanEntry.linkedDayKey){
      const day = state.days[scanEntry.linkedDayKey];
      const corseEntry = day && day.entries.find(e=>e.id===scanEntry.linkedEntryId);
      if(corseEntry){
        if(scanEntry.data && scanEntry.data!==scanEntry.linkedDayKey){
          day.entries = day.entries.filter(e=>e.id!==corseEntry.id);
          corseEntry.time = scanEntry.ora || corseEntry.time;
          corseEntry.importo = prezzoNum;
          corseEntry.metodo = corseMetodo;
          const newDay = ensureDay(scanEntry.data);
          newDay.entries.push(corseEntry);
          scanEntry.linkedDayKey = scanEntry.data;
        } else {
          corseEntry.time = scanEntry.ora || corseEntry.time;
          corseEntry.importo = prezzoNum;
          corseEntry.metodo = corseMetodo;
        }
        return;
      }
    }
    if(!scanEntry.data) return;
    const day = ensureDay(scanEntry.data);
    const corseEntry = {
      id: uid(), kind:'entrata', tipo:'radio', sottocategoria:null,
      metodo: corseMetodo, importo: prezzoNum, time: scanEntry.ora || nowTimeStr(), nota:'',
      linkedScanId: scanEntry._id
    };
    day.entries.push(corseEntry);
    scanEntry.linkedEntryId = corseEntry.id;
    scanEntry.linkedDayKey = scanEntry.data;
    // Posteggi: una corsa nuova arrivata da una scansione chiude la corsa in corso, come l'importo a mano.
    // Solo se la scansione è di oggi e non è più vecchia del momento in cui sono andato in occupato
    // (così lo scontrino di una corsa precedente non chiude quella che sto facendo adesso).
    if(pstScanChiudeCorsa(scanEntry)) chiudiCorsaPosteggio(corseEntry);
  }
  function pstScanChiudeCorsa(scanEntry){
    if(!state.settings.posteggiAttivi || scanEntry.data!==dateKey(new Date())) return false;
    const L = pstLive();
    if(L.stato!=='occupato') return false;
    // L'ora sullo scontrino/app (es. AppTaxi) è spesso quella della PRENOTAZIONE, che arriva prima che io
    // prema Occupato: per questo non la confronto più con l'ora dell'occupato. Basta che la corsa sia
    // successiva alla fine della corsa precedente (quando sono tornato libero): così lo scontrino di una
    // corsa vecchia non chiude quella in corso, ma quello della corsa che sto facendo sì.
    const inizio = L.liberoDa ? new Date(L.liberoDa) : null;
    if(!inizio || dateKey(inizio) !== dateKey(new Date())) return true;
    const oraInizio = inizio.getHours()*60 + inizio.getMinutes();
    const m = /^(\d{1,2}):(\d{2})/.exec(scanEntry.ora||'');
    const oraScan = m ? (+m[1])*60 + (+m[2]) : null;
    return oraScan===null || oraScan >= oraInizio - 8;
  }
  // Elimina la voce Corse collegata a una scansione che viene cancellata.
  function removeCorseLinkedToScan(scanEntry){
    if(!scanEntry.linkedEntryId || !scanEntry.linkedDayKey) return;
    const day = state.days[scanEntry.linkedDayKey];
    if(day){ segnaVociEliminate([scanEntry.linkedEntryId]); day.entries = day.entries.filter(e=>e.id!==scanEntry.linkedEntryId); }
  }
  // Cerca una corsa già inserita a mano da Oggi (non ancora confermata da una foto) che potrebbe
  // essere la stessa di questa nuova scansione: stesso giorno, stesso metodo, stesso importo.
  function trovaCorsaOggiCandidata(scanEntry){
    if(!scanEntry.data) return null;
    const prezzoNum = scanPrezzoNum(scanEntry.prezzo);
    return (state.scansioni||[]).find(s=>
      s.origine==='oggi' && s.linkedEntryId &&
      s.data===scanEntry.data && s.metodo===scanEntry.metodo &&
      Math.abs(scanPrezzoNum(s.prezzo) - prezzoNum) < 0.01
    ) || null;
  }

  let scanEditingId = null;
  let scanFilter = 'daArchiviare'; // 'daArchiviare' | 'pagamenti' | 'tutte'
  let scanSelected = new Set(); // _id delle corse selezionate per creare un nuovo pagamento
  let expandedPagamentoId = null;
  let pagamentoPendingIds = []; // _id in attesa di conferma nell'overlay Nuovo pagamento

  function isArchived(e){ return !!e.pagamentoId || !!e.pagato; }
  function pagamentoOf(e){ return e.pagamentoId ? (state.pagamenti||[]).find(p=>p.id===e.pagamentoId) : null; }
  function fmtDataIt(k){ if(!k) return '—'; const [y,m,d]=k.split('-'); return `${d}/${m}/${y}`; }

  function renderScanPagamentoBox(entry){
    const box = document.getElementById('scanPagamentoBox');
    if(isArchived(entry)){
      const pag = pagamentoOf(entry);
      box.innerHTML = pag
        ? `<div style="padding:12px; background:var(--surface-2); border:1px solid var(--border); border-radius:9px;">
            <div style="font-size:13.5px; color:var(--ink);">✓ Archiviata nel pagamento del <b>${fmtDataIt(pag.data)}</b>${pag.nota?` — ${escapeHtml(pag.nota)}`:''}</div>
            <button class="save-btn" id="riapriScanBtn" style="margin-top:10px; background:transparent; color:var(--ink-muted); border:1px solid var(--border);">↩️ Riapri questa corsa</button>
          </div>`
        : `<div style="padding:12px; background:var(--surface-2); border:1px solid var(--border); border-radius:9px;">
            <div style="font-size:13.5px; color:var(--ink);">✓ Segnata come pagata</div>
            <button class="save-btn" id="riapriScanBtn" style="margin-top:10px; background:transparent; color:var(--ink-muted); border:1px solid var(--border);">↩️ Riapri questa corsa</button>
          </div>`;
      const btn = document.getElementById('riapriScanBtn');
      if(btn) btn.addEventListener('click', async ()=>{
        const ok = await askConfirm('Riaprire la corsa?', 'Tornerà tra quelle da archiviare.', 'Riapri');
        if(!ok) return;
        await riapriCorsa(entry);
        renderScanPagamentoBox(entry);
        renderMain();
      });
    } else {
      // Niente tasto "Segna come pagata" qui: si toccava per sbaglio. I pagamenti si creano
      // dall'elenco delle scansioni, selezionando le corse.
      box.innerHTML = '';
    }
  }

  async function riapriCorsa(entry){
    if(entry.pagamentoId){
      const pag = (state.pagamenti||[]).find(p=>p.id===entry.pagamentoId);
      entry.pagamentoId = null;
      if(pag){
        const rimaste = (state.scansioni||[]).some(s=>s.pagamentoId===pag.id);
        if(!rimaste) state.pagamenti = state.pagamenti.filter(p=>p.id!==pag.id);
      }
    }
    entry.pagato = false;
    await saveState();
  }

  function openPagamentoCreateSheet(ids){
    pagamentoPendingIds = ids.slice();
    const entries = (state.scansioni||[]).filter(e=>pagamentoPendingIds.includes(e._id));
    const tot = entries.reduce((s,e)=> s + (parseFloat(String(e.prezzo).replace(',','.'))||0), 0);
    document.getElementById('pagamentoRiepilogo').textContent = `${entries.length} ${entries.length===1?'corsa':'corse'} · totale ${fmtMoney(tot)} €`;
    document.getElementById('pagDataInput').value = dateKey(new Date());
    document.getElementById('pagNotaInput').value = '';
    document.getElementById('overlayPagamento').classList.add('show');
  }
  document.getElementById('closeSheetPagamento').addEventListener('click', ()=> document.getElementById('overlayPagamento').classList.remove('show'));
  document.getElementById('overlayPagamento').addEventListener('click', (e)=>{ if(e.target.id==='overlayPagamento') document.getElementById('overlayPagamento').classList.remove('show'); });
  document.getElementById('savePagamentoBtn').addEventListener('click', async ()=>{
    if(pagamentoPendingIds.length===0){ showToast('Nessuna corsa selezionata'); return; }
    const pag = {
      id: 'pag-'+Date.now(),
      data: document.getElementById('pagDataInput').value || dateKey(new Date()),
      nota: document.getElementById('pagNotaInput').value.trim(),
      createdAt: Date.now(),
      confermato: false
    };
    if(!state.pagamenti) state.pagamenti = [];
    state.pagamenti.push(pag);
    (state.scansioni||[]).forEach(e=>{ if(pagamentoPendingIds.includes(e._id)){ e.pagamentoId = pag.id; e.pagato = true; } });
    await saveState();
    document.getElementById('overlayPagamento').classList.remove('show');
    scanSelected.clear();
    pagamentoPendingIds = [];
    showToast('Pagamento creato');
    renderMain();
  });

  function openScanReviewSheet(parsed, existingId){
    scanEditingId = existingId || null;
    document.getElementById('scanIdInput').value = parsed.id||'';
    document.getElementById('scanDataInput').value = parsed.data||dateKey(new Date());
    document.getElementById('scanOraInput').value = parsed.ora||'';
    document.getElementById('scanDaInput').value = parsed.da||'';
    document.getElementById('scanAInput').value = parsed.a||'';
    document.getElementById('scanPrezzoInput').value = parsed.prezzo || '';
    document.getElementById('scanMetodoInput').value = mapScanMetodo(parsed.metodo);
    document.getElementById('deleteScanBtn').style.display = existingId ? 'block' : 'none';
    renderScanPagamentoBox(parsed);
    const rawWrap = document.getElementById('scanRawWrap');
    const rawSummary = document.getElementById('scanRawSummary');
    if(!existingId && lastOcrError){
      rawSummary.textContent = '⚠️ Perché non ha letto';
      document.getElementById('scanRawText').textContent = lastOcrError;
      rawWrap.style.display = 'block';
      rawWrap.open = true;
    } else if(!existingId && lastOcrText){
      rawSummary.textContent = 'Testo letto dalla foto';
      document.getElementById('scanRawText').textContent = lastOcrText;
      rawWrap.style.display = 'block';
      rawWrap.open = false;
    } else {
      rawWrap.style.display = 'none';
    }
    document.getElementById('overlayScan').classList.add('show');
  }

  // ---- Pre-elaborazione dell'immagine: è qui che si gioca la qualità dell'OCR ----
  function loadImageFromFile(file){
    return new Promise((resolve, reject)=>{
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = ()=>{ URL.revokeObjectURL(url); resolve(img); };
      img.onerror = ()=>{
        URL.revokeObjectURL(url);
        // Alcuni formati (HEIC di iPhone, WebP su browser vecchi) non passano da <img>:
        // secondo tentativo con createImageBitmap, che usa un decodificatore diverso.
        if(typeof createImageBitmap === 'function'){
          createImageBitmap(file).then(resolve).catch(()=> reject(new Error('formato immagine non supportato dal telefono')));
        } else {
          reject(new Error('formato immagine non supportato dal telefono'));
        }
      };
      img.src = url;
    });
  }

  // Porta l'immagine a una dimensione utile: Tesseract lavora male sotto i ~1000px
  // e spreca tempo sopra i ~1900px.
  function fileToCanvas(img){
    const long = Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height);
    let scale = 1;
    if(long > 1900) scale = 1900/long;
    else if(long < 1100) scale = Math.min(2.5, 1100/long);
    const w = Math.max(1, Math.round((img.naturalWidth||img.width) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight||img.height) * scale));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#fff'; ctx.fillRect(0,0,w,h);
    ctx.drawImage(img, 0, 0, w, h);
    return c;
  }

  function cloneCanvas(src){
    const c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    c.getContext('2d').drawImage(src, 0, 0);
    return c;
  }

  // mode 'gray' = solo scala di grigi + contrasto; mode 'bw' = binarizzazione adattiva
  // (soglia locale, regge le foto con luce non uniforme o riflessi sul display).
  function ocrPreprocess(canvas, mode){
    const ctx = canvas.getContext('2d', { willReadFrequently:true });
    const w = canvas.width, h = canvas.height;
    const imgData = ctx.getImageData(0,0,w,h);
    const d = imgData.data;
    const gray = new Float32Array(w*h);
    let sum = 0;
    for(let i=0,p=0; p<w*h; i+=4, p++){
      const v = 0.299*d[i] + 0.587*d[i+1] + 0.114*d[i+2];
      gray[p] = v; sum += v;
    }
    // Display scuri con scritte chiare: invertiamo, Tesseract vuole testo nero su bianco
    const mean = sum/(w*h);
    if(mean < 110){ for(let p=0;p<w*h;p++) gray[p] = 255 - gray[p]; }

    if(mode === 'gray'){
      // stiramento del contrasto sui percentili, così i grigi slavati diventano leggibili
      const hist = new Uint32Array(256);
      for(let p=0;p<w*h;p++) hist[gray[p]|0]++;
      const total = w*h, cut = total*0.02;
      let lo = 0, hi = 255, acc = 0;
      for(let v=0; v<256; v++){ acc += hist[v]; if(acc > cut){ lo = v; break; } }
      acc = 0;
      for(let v=255; v>=0; v--){ acc += hist[v]; if(acc > cut){ hi = v; break; } }
      const range = Math.max(1, hi - lo);
      for(let i=0,p=0; p<w*h; i+=4, p++){
        let v = ((gray[p] - lo) / range) * 255;
        v = v < 0 ? 0 : (v > 255 ? 255 : v);
        d[i] = d[i+1] = d[i+2] = v; d[i+3] = 255;
      }
      ctx.putImageData(imgData, 0, 0);
      return canvas;
    }

    // Binarizzazione adattiva (Bradley) con immagine integrale
    const iw = w+1;
    const integral = new Float64Array(iw*(h+1));
    for(let y=0; y<h; y++){
      let rowSum = 0;
      for(let x=0; x<w; x++){
        rowSum += gray[y*w+x];
        integral[(y+1)*iw + (x+1)] = integral[y*iw + (x+1)] + rowSum;
      }
    }
    const rad = Math.max(8, Math.round(Math.min(w,h)/26));
    const t = 0.87;
    for(let y=0; y<h; y++){
      const y0 = Math.max(0, y-rad), y1 = Math.min(h-1, y+rad);
      for(let x=0; x<w; x++){
        const x0 = Math.max(0, x-rad), x1 = Math.min(w-1, x+rad);
        const count = (x1-x0+1)*(y1-y0+1);
        const s = integral[(y1+1)*iw + (x1+1)] - integral[y0*iw + (x1+1)] - integral[(y1+1)*iw + x0] + integral[y0*iw + x0];
        const v = gray[y*w+x] < (s/count)*t ? 0 : 255;
        const i = (y*w+x)*4;
        d[i] = d[i+1] = d[i+2] = v; d[i+3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    return canvas;
  }

  // ---- Motore OCR: caricamento con doppio CDN, timeout e diagnostica ----
  // Il vecchio messaggio "lettura non riuscita" nascondeva la causa vera: quasi sempre
  // non è la foto, è il motore che non riesce a scaricarsi (rete assente, lenta o filtrata).
  let lastOcrError = '';
  let lastOcrText = '';
  let ocrLastPct = -1;

  function withTimeout(promise, ms, label){
    let t;
    const timeout = new Promise((_, rej)=>{
      t = setTimeout(()=> rej(new Error(label + ': tempo scaduto dopo ' + Math.round(ms/1000) + 's')), ms);
    });
    return Promise.race([promise, timeout]).finally(()=> clearTimeout(t));
  }

  function loadScriptOnce(url){
    return new Promise((resolve, reject)=>{
      const s = document.createElement('script');
      s.src = url;
      s.async = true;
      s.onload = ()=> resolve();
      s.onerror = ()=> reject(new Error('script non raggiungibile: ' + url));
      document.head.appendChild(s);
    });
  }

  const TESS_SCRIPTS = [
    'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',
    'https://unpkg.com/tesseract.js@5.1.1/dist/tesseract.min.js'
  ];
  async function ensureTesseractLoaded(){
    if(typeof Tesseract !== 'undefined') return;
    let err = null;
    for(const url of TESS_SCRIPTS){
      try{
        await withTimeout(loadScriptOnce(url), 25000, 'download libreria');
        if(typeof Tesseract !== 'undefined') return;
      }catch(e){ err = e; }
    }
    throw err || new Error('libreria OCR non caricata');
  }

  // Ordine dei tentativi: prima il più leggero da scaricare.
  // I dati "fast" pesano ~1,5 MB contro i ~6,7 MB di quelli standard, e il core
  // solo-LSTM ~2,8 MB contro 3,3: su rete mobile è la differenza fra riuscire e no.
  const OCR_SETUPS = [
    {
      _nome: 'leggero (jsDelivr, dati fast)',
      corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1/tesseract-core-simd-lstm.wasm.js',
      langPath: 'https://tessdata.projectnaptha.com/4.0.0_fast'
    },
    {
      _nome: 'leggero senza SIMD (iPhone datati)',
      corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1/tesseract-core-lstm.wasm.js',
      langPath: 'https://tessdata.projectnaptha.com/4.0.0_fast'
    },
    { _nome: 'standard (impostazioni predefinite)' },
    {
      _nome: 'mirror unpkg',
      workerPath: 'https://unpkg.com/tesseract.js@5.1.1/dist/worker.min.js',
      corePath: 'https://unpkg.com/tesseract.js-core@5.1.1',
      langPath: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/ita@1.0.0'
    }
  ];
  let ocrSetupUsato = '';
  let ocrTentativi = [];

  function ocrLogger(m){
    if(!m) return;
    if(m.status === 'recognizing text' && typeof m.progress === 'number'){
      const pct = Math.round(m.progress*100);
      if(pct % 10 === 0 && pct !== ocrLastPct){ ocrLastPct = pct; showToast(`Lettura foto… ${pct}%`); }
    } else if(m.status && /downloading|loading|initializ/i.test(m.status)){
      showToast('Scarico il motore di lettura (solo la prima volta)…');
    }
  }

  let ocrWorkerPromise = null;
  async function createOcrWorker(){
    await ensureTesseractLoaded();
    ocrTentativi = [];
    let lastErr = null;
    for(const setup of OCR_SETUPS){
      const opts = Object.assign({ logger: ocrLogger }, setup);
      delete opts._nome;
      try{
        const worker = await withTimeout(
          Tesseract.createWorker('ita', 1, opts),
          180000, 'preparazione motore'
        );
        await worker.setParameters({ preserve_interword_spaces:'1', user_defined_dpi:'300' });
        ocrSetupUsato = setup._nome;
        ocrTentativi.push('✓ ' + setup._nome);
        return worker;
      }catch(e){
        lastErr = e;
        ocrTentativi.push('✗ ' + setup._nome + ' → ' + ((e && e.message) || e));
      }
    }
    const err = new Error('nessun canale disponibile — ' + ocrTentativi.join(' | '));
    err.cause = lastErr;
    throw err;
  }

  function getOcrWorker(){
    if(!ocrWorkerPromise){
      ocrWorkerPromise = createOcrWorker().catch(err=>{ ocrWorkerPromise = null; throw err; });
    }
    return ocrWorkerPromise;
  }

  // Scalda il motore appena si apre la tab: alla prima foto è già pronto
  function warmUpOcr(){ try{ getOcrWorker().catch(()=>{}); }catch(e){} }

  function ocrErrorHint(e){
    const msg = (e && (e.message || String(e))) || 'errore sconosciuto';
    if(typeof navigator !== 'undefined' && navigator.onLine === false){
      return 'Sei offline. La prima lettura ha bisogno della connessione per scaricare il motore: fallo una volta sotto Wi-Fi, poi resta salvato nel telefono.';
    }
    if(/tempo scaduto/i.test(msg)) return 'Il motore ci ha messo troppo a scaricarsi (circa 4 MB la prima volta). Riprova sotto Wi-Fi.';
    if(/script non raggiungibile|network|fetch|failed to load/i.test(msg)) return 'Non riesco a scaricare il motore di lettura: la rete che stai usando lo blocca o è assente.';
    if(/formato immagine/i.test(msg)) return 'Questa immagine non è leggibile dal browser (spesso capita con gli HEIC): prova a scattarla di nuovo, oppure aprila in Foto e salvala come JPEG.';
    if(/memor|allocat/i.test(msg)) return 'Memoria insufficiente per elaborare la foto: chiudi le altre app e riprova.';
    return msg;
  }

  // ---------- PaddleOCR (motore più accurato, caricato da CDN al bisogno) ----------
  // Se fallisce per qualunque motivo (rete, caricamento, timeout) si torna a Tesseract
  // in automatico: questo motore non deve mai peggiorare l'esperienza, solo migliorarla.
  let paddleOcrServicePromise = null;
  async function getPaddleOcrService(){
    if(!paddleOcrServicePromise){
      paddleOcrServicePromise = (async ()=>{
        const mod = await import('https://esm.sh/ppu-paddle-ocr/web');
        const service = new mod.PaddleOcrService();
        await service.initialize();
        return service;
      })().catch(e=>{ paddleOcrServicePromise = null; throw e; });
    }
    return paddleOcrServicePromise;
  }
  async function tryPaddleOcr(canvas){
    const service = await getPaddleOcrService();
    const blob = await new Promise((res,rej)=> canvas.toBlob(b=> b?res(b):rej(new Error('canvas vuoto')), 'image/png'));
    const arrayBuffer = await blob.arrayBuffer();
    const result = await service.recognize(arrayBuffer, { flatten:false });
    const lines = (result.lines||[]).map(line=>({
      text: line.map(it=>it.text).join(' '),
      bbox: { y0: line.length ? Math.min(...line.map(it=>it.box.y)) : 0 }
    }));
    return { text: result.text||'', lines };
  }

  async function runOcrOnFile(file){
    ocrLastPct = -1;
    lastOcrError = '';
    showToast('Lettura foto in corso…');

    // 1) Immagine
    let base = null;
    try{
      const img = await loadImageFromFile(file);
      base = fileToCanvas(img);
    }catch(e){
      console.error('OCR/immagine', e);
      lastOcrError = ocrErrorHint(e);
      lastOcrText = '';
      showToast('Foto non leggibile: inserisci i dati a mano');
      openScanReviewSheet({}, null);
      return;
    }

    // 2) Provo prima PaddleOCR (più accurato, richiede la rete la prima volta per scaricare
    // il modello, poi resta in cache). Se non va per qualsiasi motivo, passo a Tesseract
    // esattamente come prima, senza che l'utente debba fare nulla di diverso.
    try{
      const paddleResult = await withTimeout(tryPaddleOcr(cloneCanvas(base)), 45000, 'lettura PaddleOCR');
      const best = parseCorsaOcrText(paddleResult.text, paddleResult.lines);
      const s = ocrScore(best);
      if(s >= 6){
        lastOcrText = paddleResult.text;
        openScanReviewSheet(best, null);
        showToast('Letto con PaddleOCR ✓ · Controlla i dati prima di salvare');
        return;
      }
      console.warn('PaddleOCR: lettura troppo debole (punteggio '+s+'), provo Tesseract');
    }catch(e){
      console.warn('PaddleOCR non disponibile, uso Tesseract', e);
    }

    // 3) Motore di ripiego: Tesseract, il percorso già collaudato.
    let worker = null;
    try{
      worker = await getOcrWorker();
    }catch(e){
      console.error('OCR/motore', e);
      lastOcrError = ocrErrorHint(e) + '\n\nDettaglio tecnico: ' + ((e && e.message) || e);
      lastOcrText = '';
      showToast('Motore di lettura non disponibile: dati a mano');
      openScanReviewSheet({}, null);
      return;
    }

    // 4) Lettura: se la pre-elaborazione fallisce si usa comunque l'immagine originale
    const safePre = (mode)=>{
      try{ return ocrPreprocess(cloneCanvas(base), mode); }
      catch(err){ console.warn('pre-elaborazione saltata', err); return base; }
    };
    try{
      await worker.setParameters({ tessedit_pageseg_mode: '6' });
      let res = await withTimeout(worker.recognize(safePre('bw')), 180000, 'lettura');
      let best = parseCorsaOcrText(res.data.text || '', res.data.lines);
      let bestText = res.data.text || '';

      if(ocrScore(best) < 6){
        ocrLastPct = -1;
        await worker.setParameters({ tessedit_pageseg_mode: '11' });
        res = await withTimeout(worker.recognize(safePre('gray')), 180000, 'lettura');
        const alt = parseCorsaOcrText(res.data.text || '', res.data.lines);
        if(ocrScore(alt) > ocrScore(best)){ best = alt; bestText = res.data.text || ''; }
      }

      lastOcrText = bestText;
      openScanReviewSheet(best, null);
      const s = ocrScore(best);
      showToast(s >= 6 ? 'Letto con Tesseract · Controlla i dati prima di salvare'
              : (s > 0 ? 'Lettura parziale: completa i campi mancanti'
                       : 'Testo non riconosciuto: controlla la foto e inserisci a mano'));
    }catch(e){
      console.error('OCR/lettura', e);
      // Un worker andato in errore resta rotto: lo si butta, il prossimo tentativo lo ricrea
      try{ worker.terminate(); }catch(_){}
      ocrWorkerPromise = null;
      lastOcrError = ocrErrorHint(e) + '\n\nDettaglio tecnico: ' + ((e && e.message) || e);
      lastOcrText = '';
      showToast('Lettura non riuscita: vedi "Perché non ha letto"');
      openScanReviewSheet({}, null);
    }
  }

  // ---- Autodiagnosi: dice esattamente quale passaggio si rompe ----
  function probeFetch(url, ms){
    const t0 = Date.now();
    return withTimeout(fetch(url, { cache:'no-store' }), ms || 20000, 'download di prova')
      .then(async (res)=>{
        try{ if(res.body && res.body.cancel) await res.body.cancel(); }catch(_){}
        return { ok: res.ok, status: res.status, ms: Date.now()-t0 };
      })
      .catch((e)=> ({ ok:false, err: (e && e.message) || String(e), ms: Date.now()-t0 }));
  }

  function probeBlobWorker(){
    return new Promise((resolve)=>{
      try{
        if(typeof Worker === 'undefined'){ resolve({ ok:false, err:'Worker non supportato dal browser' }); return; }
        const url = URL.createObjectURL(new Blob(['self.onmessage=function(){self.postMessage("ok");};'], { type:'text/javascript' }));
        const w = new Worker(url);
        const timer = setTimeout(()=>{ try{ w.terminate(); }catch(_){} resolve({ ok:false, err:'nessuna risposta entro 5s' }); }, 5000);
        w.onmessage = ()=>{ clearTimeout(timer); try{ w.terminate(); URL.revokeObjectURL(url); }catch(_){} resolve({ ok:true }); };
        w.onerror = (ev)=>{ clearTimeout(timer); resolve({ ok:false, err: (ev && ev.message) || 'worker da blob bloccato (CSP?)' }); };
        w.postMessage(1);
      }catch(e){ resolve({ ok:false, err: (e && e.message) || String(e) }); }
    });
  }

  async function runOcrDiagnostica(btn, box){
    btn.disabled = true;
    const steps = [];
    const paint = ()=>{
      box.innerHTML = steps.map(s=>`<div style="margin-bottom:6px;">${s}</div>`).join('') +
        `<button id="ocrDiagCopy" class="save-btn" style="margin-top:10px; background:var(--surface-2); color:var(--ink); border:1px solid var(--border);">📋 Copia il rapporto</button>`;
      const cp = document.getElementById('ocrDiagCopy');
      if(cp) cp.addEventListener('click', ()=>{
        const txt = steps.map(s=> s.replace(/<[^>]+>/g,'')).join('\n');
        if(navigator.clipboard) navigator.clipboard.writeText(txt).then(()=> showToast('Rapporto copiato'), ()=> showToast('Copia non riuscita'));
        else showToast('Copia non supportata su questo browser');
      });
    };
    const add = (t)=>{ steps.push(t); paint(); };
    const setLast = (t)=>{ steps[steps.length-1] = t; paint(); };

    // 1) Ambiente
    const proto = location.protocol;
    const problemiAmbiente = [];
    if(proto === 'file:') problemiAmbiente.push('la pagina è aperta come file locale');
    if(typeof Worker === 'undefined') problemiAmbiente.push('Web Worker non disponibili');
    if(typeof WebAssembly === 'undefined') problemiAmbiente.push('WebAssembly non disponibile');
    add(`${problemiAmbiente.length ? '✗' : '✓'} Ambiente: ${proto}//${location.host || '(locale)'} · contesto sicuro: ${window.isSecureContext ? 'sì' : 'no'} · Worker: ${typeof Worker !== 'undefined' ? 'sì' : 'no'} · WebAssembly: ${typeof WebAssembly !== 'undefined' ? 'sì' : 'no'}`);
    if(proto === 'file:'){
      add('<b>Trovato il problema: la pagina è aperta come file locale (file://). In questa modalità il browser vieta i Web Worker e i download da altri siti, quindi l\'OCR non potrà mai partire. Serve aprire l\'app da un indirizzo https:// (un hosting qualsiasi, anche gratuito).</b>');
      btn.disabled = false; return;
    }

    // 2) Worker da blob (è così che Tesseract si avvia)
    add('… Verifico i Web Worker');
    const bw = await probeBlobWorker();
    setLast(bw.ok ? '✓ Web Worker funzionanti' : '✗ Web Worker bloccati: ' + bw.err);
    if(!bw.ok){
      add('<b>Il browser impedisce l\'avvio dei worker: di solito è una Content-Security-Policy del sito che ospita l\'app (serve worker-src blob:) o una modalità di navigazione molto restrittiva.</b>');
      btn.disabled = false; return;
    }

    // 3) Rete verso i CDN
    add('… Provo i server dei componenti');
    const probes = [
      ['libreria (jsDelivr)', 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js'],
      ['motore wasm (jsDelivr)', 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1/tesseract-core-simd-lstm.wasm.js'],
      ['lingua italiana (tessdata fast)', 'https://tessdata.projectnaptha.com/4.0.0_fast/ita.traineddata.gz'],
      ['mirror unpkg', 'https://unpkg.com/tesseract.js@5.1.1/dist/worker.min.js']
    ];
    steps.pop();
    let reteOk = 0;
    for(const [nome, url] of probes){
      const r = await probeFetch(url, 20000);
      if(r.ok) reteOk++;
      add(`${r.ok ? '✓' : '✗'} ${nome}: ${r.ok ? r.status + ' in ' + r.ms + ' ms' : (r.err || 'HTTP ' + r.status)}`);
    }
    if(reteOk === 0){
      add('<b>Nessun componente è raggiungibile: la rete che stai usando blocca questi download (capita con alcune reti aziendali, VPN, blocchi pubblicità o DNS filtrati). Prova con un\'altra connessione o disattiva il filtro.</b>');
      btn.disabled = false; return;
    }

    // 4) Avvio motore
    add('… Avvio il motore (la prima volta scarica ~4 MB)');
    let worker;
    try{
      worker = await getOcrWorker();
      setLast('✓ Motore pronto — canale: ' + (ocrSetupUsato || 'predefinito'));
      if(ocrTentativi.length > 1) add('Tentativi: ' + ocrTentativi.join(' · '));
    }catch(e){
      setLast('✗ Motore non avviato');
      (ocrTentativi.length ? ocrTentativi : ['nessun dettaglio']).forEach(t=> add('· ' + t));
      add('<b>' + ocrErrorHint(e) + '</b>');
      btn.disabled = false; return;
    }

    // 5) Lettura di prova su un testo generato dall'app
    add('… Lettura di prova');
    try{
      const c = document.createElement('canvas');
      c.width = 720; c.height = 180;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0,0,c.width,c.height);
      ctx.fillStyle = '#000'; ctx.font = 'bold 58px Helvetica, Arial, sans-serif';
      ctx.fillText('Totale 12,50 EUR', 26, 110);
      await worker.setParameters({ tessedit_pageseg_mode: '6' });
      const res = await withTimeout(worker.recognize(c), 120000, 'lettura di prova');
      const txt = (res.data.text || '').replace(/\s+/g,' ').trim();
      if(/12[.,]50/.test(txt)){
        setLast('✓ Lettura di prova riuscita: "' + txt + '"');
        add('<b>Il motore funziona. Se le tue foto non vengono lette, il problema è l\'immagine: inquadra solo il riquadro con i dati, tieni il telefono parallelo allo schermo, a fuoco, senza riflessi.</b>');
      } else {
        setLast('✗ Lettura di prova imprecisa: "' + txt + '"');
        add('<b>Il motore parte ma legge male anche un testo perfetto: probabile memoria insufficiente. Chiudi le altre app e riprova.</b>');
      }
    }catch(e){
      setLast('✗ Lettura di prova: ' + ((e && e.message) || e));
      add('<b>' + ocrErrorHint(e) + '</b>');
    }
    btn.disabled = false;
  }


  // Helvetica standard accetta solo WinAnsi: un carattere strano letto dall'OCR
  // farebbe fallire tutta la generazione del PDF, quindi ripuliamo prima.
  const WINANSI_EXTRA = new Set([0x20AC,0x201A,0x0192,0x201E,0x2026,0x2020,0x2021,0x02C6,0x2030,0x0160,0x2039,0x0152,0x017D,0x2018,0x2019,0x201C,0x201D,0x2022,0x2013,0x2014,0x02DC,0x2122,0x0161,0x203A,0x0153,0x017E,0x0178]);
  function pdfSafe(s){
    let out = '';
    for(const ch of String(s==null?'':s)){
      const c = ch.codePointAt(0);
      if(c === 10 || c === 13) { out += ' '; continue; }
      if(c >= 32 && c <= 126) out += ch;
      else if(c >= 160 && c <= 255) out += ch;
      else if(WINANSI_EXTRA.has(c)) out += ch;
      else out += ' ';
    }
    return out.replace(/\s{2,}/g,' ').trim();
  }

  // Periodo reale coperto dalle scansioni (data minima e massima). Se non passo un elenco
  // specifico, considera tutte le scansioni (comportamento del pulsante generale).
  function scanPeriodo(customList){
    const src = customList || state.scansioni || [];
    const dates = src.map(e=> e && e.data).filter(Boolean).sort();
    if(!dates.length) return null;
    return { min: dates[0], max: dates[dates.length-1] };
  }
  // Titolo usato sia nel PDF sia (in versione "sicura" per i file) come nome del file condiviso.
  function scanPdfTitolo(customList){
    const p = scanPeriodo(customList);
    if(!p) return 'Riepilogo corse';
    if(p.min === p.max) return `Riepilogo corse periodo ${fmtDataIt(p.min)}`;
    return `Riepilogo corse periodo dal ${fmtDataIt(p.min)} al ${fmtDataIt(p.max)}`;
  }
  function scanPdfFilename(customList){
    const p = scanPeriodo(customList);
    if(!p) return `Riepilogo corse.pdf`;
    if(p.min === p.max) return `Riepilogo corse periodo ${fmtDataIt(p.min).replace(/\//g,'-')}.pdf`;
    return `Riepilogo corse periodo dal ${fmtDataIt(p.min).replace(/\//g,'-')} al ${fmtDataIt(p.max).replace(/\//g,'-')}.pdf`;
  }

  async function buildScansioniPdf(customList){
    if(!window.PDFLib) await window.caricaLibrerie();
    const { PDFDocument, StandardFonts, rgb } = PDFLib;
    const pdfDoc = await PDFDocument.create();
    titoloPdf(pdfDoc, scanPdfTitolo(customList));
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const black = rgb(0,0,0);
    const grey = rgb(0.45,0.45,0.45);
    const line = rgb(0.75,0.75,0.75);
    // Orizzontale: servono sette colonne, in verticale gli indirizzi non ci starebbero
    const W = 841.89, H = 595.28, marginX = 40;
    const colX = { data: marginX, ora: marginX+56, id: marginX+94, da: marginX+168, a: marginX+372, met: marginX+576 };
    const impRight = W - marginX;

    let page, y;
    const anag = state.settings.scanAnagrafica || {};
    // Ordine per ID corsa crescente (natural sort: "2" prima di "10").
    // Le corse senza ID vengono spinte in fondo.
    const list = [...(customList || state.scansioni || [])].sort((a,b)=>{
      const ia = (a.id||'').trim(), ib = (b.id||'').trim();
      if(!ia && !ib) return 0;
      if(!ia) return 1;
      if(!ib) return -1;
      return ia.localeCompare(ib, 'it', { numeric:true, sensitivity:'base' });
    });

    // Taglia il testo alla larghezza reale della colonna, non a un numero fisso di caratteri
    function fit(text, maxW, size){
      let s = pdfSafe(text) || '—';
      if(font.widthOfTextAtSize(s, size) <= maxW) return s;
      while(s.length > 1 && font.widthOfTextAtSize(s + '…', size) > maxW) s = s.slice(0, -1);
      return s + '…';
    }
    function drawRight(text, x1, yy, size, f){
      const s = pdfSafe(text);
      const fnt = f || font;
      page.drawText(s, { x: x1 - fnt.widthOfTextAtSize(s, size), y: yy, size, font: fnt, color: black });
    }
    function drawHeaderRow(){
      page.drawText('Data', {x:colX.data, y, size:9, font:bold, color:black});
      page.drawText('Ora', {x:colX.ora, y, size:9, font:bold, color:black});
      page.drawText('ID corsa', {x:colX.id, y, size:9, font:bold, color:black});
      page.drawText('Da', {x:colX.da, y, size:9, font:bold, color:black});
      page.drawText('A', {x:colX.a, y, size:9, font:bold, color:black});
      page.drawText('Metodo', {x:colX.met, y, size:9, font:bold, color:black});
      drawRight('Importo', impRight, y, 9, bold);
      y -= 6;
      page.drawLine({ start:{x:marginX,y}, end:{x:W-marginX,y}, thickness:0.8, color:black });
      y -= 14;
    }
    function newPage(withHeader){
      page = pdfDoc.addPage([W,H]);
      y = H - 45;
      if(withHeader) drawHeaderRow();
    }

    newPage(false);

    // ---- Intestazione: tutti i dati dell'anagrafica impostati nelle impostazioni ----
    page.drawText(pdfSafe(scanPdfTitolo()), { x: marginX, y, size:18, font: bold, color: black });
    drawRight(`Generato il ${new Date().toLocaleDateString('it-IT')}`, impRight, y+2, 9, font);
    y -= 22;

    const anagRows = [
      ['Conducente', anag.nome],
      ['Sigla taxi', anag.sigla],
      ['Seriale', anag.seriale],
      ['IBAN di accredito', anag.iban]
    ];
    anagRows.forEach(([k,v])=>{
      page.drawText(pdfSafe(k)+':', { x: marginX, y, size:10, font: bold, color: grey });
      page.drawText(pdfSafe(v) || '—', { x: marginX+110, y, size:10, font, color: black });
      y -= 14;
    });

    y -= 10;
    drawHeaderRow();

    // ---- Righe: ogni campo del foglio "Controlla i dati" finisce nel PDF ----
    let totale = 0;
    const perMetodo = {};
    for(const e of list){
      const importo = parseFloat(String(e.prezzo).replace(',','.')) || 0;
      totale += importo;
      const met = pdfSafe(scanMetLbl(e.metodo, e.data)) || 'Non indicato';
      perMetodo[met] = (perMetodo[met] || 0) + importo;

      if(y < 70) newPage(true);

      const dataFmt = e.data ? `${e.data.slice(8,10)}/${e.data.slice(5,7)}/${e.data.slice(2,4)}` : '—';
      page.drawText(dataFmt, {x:colX.data, y, size:9, font, color:black});
      page.drawText(pdfSafe(e.ora) || '—', {x:colX.ora, y, size:9, font, color:black});
      page.drawText(fit(e.id, 68, 9), {x:colX.id, y, size:9, font, color:black});
      page.drawText(fit(e.da, 198, 9), {x:colX.da, y, size:9, font, color:black});
      page.drawText(fit(e.a, 198, 9), {x:colX.a, y, size:9, font, color:black});
      page.drawText(fit(scanMetLbl(e.metodo, e.data), 64, 9), {x:colX.met, y, size:9, font, color:black});
      drawRight(fmtMoney(importo)+' €', impRight, y, 9, font);
      y -= 6;
      page.drawLine({ start:{x:marginX,y}, end:{x:W-marginX,y}, thickness:0.35, color:line });
      y -= 10;
    }

    // ---- Totali ----
    if(y < 120) newPage(false);
    y -= 6;
    page.drawLine({ start:{x:marginX,y}, end:{x:W-marginX,y}, thickness:1, color:black });
    y -= 20;
    page.drawText(`Totale ${list.length} ${list.length===1?'corsa':'corse'}`, { x: marginX, y, size:12, font: bold, color: black });
    drawRight(`${fmtMoney(totale)} €`, impRight, y, 12, bold);
    y -= 24;

    const metodi = Object.keys(perMetodo).sort();
    if(metodi.length){
      page.drawText('Riepilogo per metodo di pagamento', { x: marginX, y, size:10.5, font: bold, color: black });
      y -= 15;
      metodi.forEach(k=>{
        if(y < 50) newPage(false);
        page.drawText(pdfSafe(k), { x: marginX, y, size:9.5, font, color: black });
        drawRight(`${fmtMoney(perMetodo[k])} €`, impRight, y, 9.5, font);
        y -= 13;
      });
    }

    return pdfDoc;
  }

  async function exportScansioniPdf(btn, customList){
    if(!window.PDFLib) await window.caricaLibrerie();
    if(!window.PDFLib){ showToast('Libreria PDF non caricata, controlla la connessione'); return; }
    btn.disabled = true;
    showToast('Genero il PDF…');
    const pdfDoc = await buildScansioniPdf(customList);
    const bytes = await pdfDoc.save();
    const blob = bytesToBlob(bytes);
    btn.disabled = false;
    replaceWithOpenLink(btn, blob, scanPdfFilename(customList));
  }

  // Aggancia lo swipe-per-eliminare (stesso gesto delle voci in Oggi) a un elenco di righe già
  // costruite come coppie .entry-row-content/.entry-delete-reveal dentro un contenitore comune.
  function attachSwipeToDelete(container){
    let openRowContent = null;
    function closeOpenRow(){ if(openRowContent){ openRowContent.style.transform = ''; openRowContent = null; } }
    container.querySelectorAll('.entry-row-content').forEach(rc=>{
      let startX=0, startY=0, dx=0, decided=false, horizontal=false;
      rc._suppressClick = false;
      const REVEAL = 84;
      rc.addEventListener('touchstart', (e)=>{
        if(openRowContent && openRowContent!==rc) closeOpenRow();
        startX = e.touches[0].clientX; startY = e.touches[0].clientY;
        dx = 0; decided=false; horizontal=false;
        rc.style.transition='none';
      }, {passive:true});
      rc.addEventListener('touchmove', (e)=>{
        const cx = e.touches[0].clientX - startX;
        const cy = e.touches[0].clientY - startY;
        if(!decided){ if(Math.abs(cx)>8 || Math.abs(cy)>8){ decided=true; horizontal = Math.abs(cx)>Math.abs(cy); } }
        if(!horizontal) return;
        rc.style.willChange = 'transform'; // solo mentre la riga si muove
        dx = Math.min(0, Math.max(cx, -REVEAL-16));
        rc.style.transform = `translateX(${dx}px)`;
      }, {passive:true});
      rc.addEventListener('touchend', ()=>{
        rc.style.transition='transform .18s ease';
        if(horizontal){
          rc._suppressClick = true;
          setTimeout(()=> rc._suppressClick=false, 300);
          if(dx < -REVEAL*0.5){ rc.style.transform = `translateX(-${REVEAL}px)`; openRowContent = rc; }
          else { rc.style.transform = ''; if(openRowContent===rc) openRowContent=null; }
          setTimeout(()=>{ rc.style.willChange = ''; }, 250);
        }
      });
    });
  }

  function renderScansioni(container){
    try{ if(pulisciScansioniOrfane() > 0) saveState(); }catch(_){}
    const card = document.createElement('div'); card.className='card';
    card.innerHTML = `<h2>Scansione corse</h2>
      <div class="subnote" style="margin-bottom:12px;">Scatta una foto del display oppure scegli un'immagine già salvata nel rullino: i dati letti restano sempre modificabili prima di salvare. Strumento separato dalla tab Corse.</div>
      <input type="file" id="scanCamInput" accept="image/*" capture="environment" style="display:none">
      <input type="file" id="scanFileInput" accept="image/*" style="display:none">
      <button class="save-btn" id="scanBtn">📷 Scatta e scansiona</button>
      <button class="save-btn" id="scanLibBtn" style="margin-top:8px; background:var(--surface-2); color:var(--ink); border:1px solid var(--border);">🖼️ Scegli dal rullino</button>
      <button class="save-btn" id="scanManualBtn" style="margin-top:8px; background:var(--surface-2); color:var(--ink); border:1px solid var(--border);">✍️ Inserisci a mano</button>
      <div class="subnote" style="margin-top:12px;">Per una lettura pulita: inquadra <b>solo</b> il riquadro con i dati, tieni il telefono dritto e parallelo allo schermo, a fuoco, senza riflessi né ombre.</div>
      <button class="save-btn" id="ocrDiagBtn" style="margin-top:10px; background:transparent; color:var(--ink-muted); border:1px solid var(--border);">🩺 Verifica il motore di lettura</button>
      <div id="ocrDiagBox" style="font-size:12.5px; line-height:1.5; color:var(--ink-muted); margin-top:10px;"></div>`;
    container.appendChild(card);
    if(!radioConf().scansioni){
      card.style.display='none';
      const info = document.createElement('div'); info.className='card';
      info.innerHTML = `<h2>Corse elettroniche</h2><div class="subnote">Con la radio ${radioConf().nome} le corse ${escapeHtml(radioConf().metodi.filter(m=>CORSE_TO_SCAN_METODO[m]).map(m=>METODO_LABEL[m]).join(', '))} non si scansionano: compaiono qui da sole quando le registri in Oggi.</div>`;
      container.appendChild(info);
    }

    const list = state.scansioni||[];
    const daArchiviare = list.filter(e=>!isArchived(e));
    const archiviate = list.filter(e=>isArchived(e));
    const totale = list.reduce((s,e)=> s + (parseFloat(String(e.prezzo).replace(',','.'))||0), 0);
    const totaleDaArchiviare = daArchiviare.reduce((s,e)=> s + (parseFloat(String(e.prezzo).replace(',','.'))||0), 0);
    const pagamenti = state.pagamenti||[];
    const sumCard = document.createElement('div'); sumCard.className='card';
    sumCard.innerHTML = `<div class="kv-row"><span class="k">Corse scansionate</span><span class="v">${list.length}</span></div>
      <div class="kv-row"><span class="k">Totale importi</span><span class="v">${fmtMoney(totale)} €</span></div>
      <div class="kv-row"><span class="k">Da archiviare</span><span class="v">${daArchiviare.length} · ${fmtMoney(totaleDaArchiviare)} €</span></div>
      <div class="kv-row"><span class="k">Pagamenti registrati</span><span class="v">${pagamenti.length} (${archiviate.length} corse)</span></div>
      <button class="save-btn" id="genScanPdfBtn" style="margin-top:10px; background:var(--surface-2); color:var(--ink); border:1px solid var(--border);" ${list.length===0?'disabled':''}>📄 PDF di tutte le ${list.length} corse</button>
      <div class="subnote" style="margin-top:6px;">Per il PDF da inviare a chi deve pagarti, seleziona le corse qui sotto: il pulsante del PDF compare insieme alla selezione.</div>`;
    container.appendChild(sumCard);

    // Filtro: Da archiviare (default) / Pagamenti / Tutte — tutto resta sempre richiamabile.
    const filterCard = document.createElement('div'); filterCard.className='card';
    filterCard.style.padding='10px 14px';
    const chipsWrap = document.createElement('div'); chipsWrap.style.cssText='display:flex; gap:8px; flex-wrap:wrap;';
    const filterOpts = [ ['daArchiviare','Da archiviare'], ['pagamenti','Pagamenti'], ['tutte','Tutte'] ];
    filterOpts.forEach(([val,label])=>{
      const chip = document.createElement('div'); chip.className='chip'+(scanFilter===val?' active':'');
      chip.textContent = label;
      chip.addEventListener('click', ()=>{ scanFilter = val; scanSelected.clear(); renderMain(); });
      chipsWrap.appendChild(chip);
    });
    filterCard.appendChild(chipsWrap);
    container.appendChild(filterCard);

    if(scanFilter==='daArchiviare'){
      if(daArchiviare.length===0){
        const es = document.createElement('div'); es.className='card';
        es.innerHTML = `<div class="subnote">Nessuna corsa da archiviare: sei in pari.</div>`;
        container.appendChild(es);
      } else {
        // Barra azione: appare quando c'è una selezione, per creare un pagamento-contenitore.
        if(scanSelected.size>0){
          const selEntries = daArchiviare.filter(e=>scanSelected.has(e._id));
          const selTot = selEntries.reduce((s,e)=> s + (parseFloat(String(e.prezzo).replace(',','.'))||0), 0);
          const actionCard = document.createElement('div'); actionCard.className='card';
          actionCard.style.cssText='position:sticky; top:0; z-index:5; background:var(--amber-soft, var(--surface-2));';
          actionCard.innerHTML = `<button class="save-btn" id="creaPagamentoBtn">💰 Crea pagamento (${selEntries.length} ${selEntries.length===1?'corsa':'corse'} · ${fmtMoney(selTot)} €)</button>
            <button class="save-btn" id="pdfSelezionateBtn" style="margin-top:8px; background:var(--surface-2); color:var(--ink); border:1px solid var(--border);">📄 Genera PDF delle ${selEntries.length===1?'corsa selezionata':'corse selezionate'}</button>`;
          container.appendChild(actionCard);
          actionCard.querySelector('#creaPagamentoBtn').addEventListener('click', ()=> openPagamentoCreateSheet([...scanSelected]));
          actionCard.querySelector('#pdfSelezionateBtn').addEventListener('click', (ev)=>{
            ev.stopPropagation();
            exportScansioniPdf(ev.currentTarget, selEntries);
          });
        }
        const listCard = document.createElement('div'); listCard.className='card';
        listCard.innerHTML = `<h2>Da archiviare</h2><div class="subnote" style="margin-bottom:8px;">Seleziona le corse pagate insieme (es. lo stesso bonifico) e crea un pagamento. Scorri una riga verso sinistra per eliminarla.</div>`;
        [...daArchiviare].sort((a,b)=> (b.data||'').localeCompare(a.data||'')).forEach(e=>{
          const row = document.createElement('div');
          row.style.cssText='display:flex; align-items:center; gap:10px;';
          const check = document.createElement('input');
          check.type='checkbox'; check.checked = scanSelected.has(e._id);
          check.style.cssText='width:20px; height:20px; flex:none; accent-color:var(--amber-line); cursor:pointer;';
          check.addEventListener('click', (ev)=>{
            ev.stopPropagation();
            if(check.checked) scanSelected.add(e._id); else scanSelected.delete(e._id);
            renderMain();
          });
          const swipe = document.createElement('div'); swipe.className='entry-swipe'; swipe.style.flex='1';
          const origBadge = e.origine==='oggi' ? ' <span style="color:var(--ink-faint); font-size:11px;">📝 da Oggi</span>' : '';
          swipe.innerHTML = `<div class="entry-delete-reveal" data-id="${e._id}">Elimina</div>
            <div class="entry-row-content" data-id="${e._id}" style="padding:9px 0; justify-content:space-between;">
              <span>${e.data||'—'} ${e.ora||''} · ${e.da||'?'} → ${e.a||'?'}${origBadge}</span><span style="font-weight:700;">${fmtMoney(parseFloat(String(e.prezzo).replace(',','.'))||0)} €</span>
            </div>`;
          row.appendChild(check);
          row.appendChild(swipe);
          listCard.appendChild(row);
        });
        container.appendChild(listCard);
        attachSwipeToDelete(listCard);
        listCard.querySelectorAll('.entry-row-content').forEach(rc=>{
          rc.addEventListener('click', ()=>{
            if(rc._suppressClick) return;
            const e = daArchiviare.find(x=>x._id===rc.dataset.id);
            if(e) openScanReviewSheet(e, e._id);
          });
        });
        listCard.querySelectorAll('.entry-delete-reveal').forEach(btn=>{
          btn.addEventListener('click', ()=> deleteScanById(btn.dataset.id, false));
        });
      }
    } else if(scanFilter==='pagamenti'){
      if(pagamenti.length===0){
        const es = document.createElement('div'); es.className='card';
        es.innerHTML = `<div class="subnote">Nessun pagamento creato ancora. Vai su "Da archiviare", seleziona le corse pagate insieme e crea un pagamento.</div>`;
        container.appendChild(es);
      } else {
        [...pagamenti].sort((a,b)=> (b.data||'').localeCompare(a.data||'') || (b.createdAt||0)-(a.createdAt||0)).forEach(pag=>{
          const corse = list.filter(e=>e.pagamentoId===pag.id);
          const totPag = corse.reduce((s,e)=> s + (parseFloat(String(e.prezzo).replace(',','.'))||0), 0);
          const pagCard = document.createElement('div'); pagCard.className='card';
          if(!pag.confermato) pagCard.style.borderLeft = '3px solid var(--yellow-line)';
          const head = document.createElement('div');
          head.style.cssText='display:flex; justify-content:space-between; align-items:center; cursor:pointer; gap:8px;';
          head.innerHTML = `<div><div style="font-weight:700; font-size:15px;">${fmtDataIt(pag.data)}${pag.nota?` — ${escapeHtml(pag.nota)}`:''}</div><div class="subnote" style="margin-top:2px;">${corse.length} ${corse.length===1?'corsa':'corse'} ${pag.confermato?'· <span style="color:var(--green);">✓ Pagato</span>':'· <span style="color:var(--yellow);">in attesa</span>'}</div></div><div style="font-weight:700; font-size:16px;">${fmtMoney(totPag)} €</div>`;
          pagCard.appendChild(head);
          head.addEventListener('click', ()=>{ expandedPagamentoId = (expandedPagamentoId===pag.id) ? null : pag.id; renderMain(); });

          const confRow = document.createElement('label');
          confRow.style.cssText='display:flex; align-items:center; gap:9px; margin-top:10px; padding-top:10px; border-top:1px solid var(--border); cursor:pointer;';
          confRow.innerHTML = `<input type="checkbox" ${pag.confermato?'checked':''} style="width:19px; height:19px; flex:none; accent-color:var(--green);"><span style="font-size:13.5px; color:var(--ink);">Segna come pagato (ricevuto davvero)</span>`;
          confRow.querySelector('input').addEventListener('click', async (ev)=>{
            ev.stopPropagation();
            pag.confermato = ev.target.checked;
            await saveState();
            renderMain();
          });
          pagCard.appendChild(confRow);

          if(expandedPagamentoId===pag.id){
            const body = document.createElement('div'); body.style.marginTop='12px';
            corse.sort((a,b)=> (b.data||'').localeCompare(a.data||'')).forEach(e=>{
              const row = document.createElement('div');
              row.style.cssText='display:flex; align-items:center; gap:8px; padding:7px 0; border-top:1px solid var(--border);';
              const info = document.createElement('div');
              info.style.cssText='flex:1; display:flex; justify-content:space-between; align-items:center; cursor:pointer; gap:8px; font-size:13.5px;';
              const origBadge2 = e.origine==='oggi' ? ' <span style="color:var(--ink-faint); font-size:10.5px;">📝 da Oggi</span>' : '';
              info.innerHTML = `<span>${e.data||'—'} ${e.ora||''} · ${e.da||'?'} → ${e.a||'?'}${origBadge2}</span><span style="font-weight:600;">${fmtMoney(parseFloat(String(e.prezzo).replace(',','.'))||0)} €</span>`;
              info.addEventListener('click', ()=> openScanReviewSheet(e, e._id));
              const undo = document.createElement('button');
              undo.textContent='↩️'; undo.title='Rimuovi dal pagamento';
              undo.style.cssText='background:none; border:none; font-size:15px; cursor:pointer; flex:none;';
              undo.addEventListener('click', async (ev)=>{
                ev.stopPropagation();
                const ok = await askConfirm('Rimuovere dal pagamento?', 'La corsa torna tra quelle da archiviare.', 'Rimuovi');
                if(!ok) return;
                await riapriCorsa(e);
                renderMain();
              });
              row.appendChild(info); row.appendChild(undo);
              body.appendChild(row);
            });
            const reopenAllBtn = document.createElement('button');
            reopenAllBtn.className='save-btn';
            reopenAllBtn.style.cssText='margin-top:10px; background:transparent; color:var(--ink-muted); border:1px solid var(--border);';
            reopenAllBtn.textContent='↩️ Riapri l\'intero pagamento';
            reopenAllBtn.addEventListener('click', async (ev)=>{
              ev.stopPropagation();
              const ok = await askConfirm('Riaprire il pagamento?', `Le ${corse.length} corse torneranno tra quelle da archiviare e il pagamento verrà eliminato.`, 'Riapri');
              if(!ok) return;
              corse.forEach(e=>{ e.pagamentoId=null; e.pagato=false; });
              state.pagamenti = state.pagamenti.filter(p=>p.id!==pag.id);
              await saveState();
              expandedPagamentoId = null;
              renderMain();
            });
            const pdfPagBtn = document.createElement('button');
            pdfPagBtn.className='save-btn';
            pdfPagBtn.style.cssText='margin-top:8px;';
            pdfPagBtn.textContent='📄 Genera PDF di questo pagamento';
            pdfPagBtn.addEventListener('click', (ev)=>{ ev.stopPropagation(); exportScansioniPdf(pdfPagBtn, corse); });
            body.appendChild(pdfPagBtn);
            body.appendChild(reopenAllBtn);
            pagCard.appendChild(body);
          }
          container.appendChild(pagCard);
        });
      }
    } else { // tutte
      if(list.length===0){
        const es = document.createElement('div'); es.className='card';
        es.innerHTML = `<div class="subnote">Nessuna corsa scansionata ancora.</div>`;
        container.appendChild(es);
      } else {
        const listCard = document.createElement('div'); listCard.className='card';
        listCard.innerHTML = `<h2>Corse scansionate</h2><div class="subnote" style="margin-bottom:8px;">Scorri una riga verso sinistra per eliminarla.</div>`;
        [...list].sort((a,b)=> (b.data||'').localeCompare(a.data||'')).forEach(e=>{
          const arch = isArchived(e);
          const pag = pagamentoOf(e);
          const badge = arch ? `<div style="font-size:11px; color:var(--ink-faint); margin-top:2px;">✓ ${pag?`Pagamento del ${fmtDataIt(pag.data)}`:'Pagata'}</div>` : '';
          const origBadge3 = e.origine==='oggi' ? ' <span style="color:var(--ink-faint); font-size:11px;">📝 da Oggi</span>' : '';
          const swipe = document.createElement('div'); swipe.className='entry-swipe';
          swipe.innerHTML = `<div class="entry-delete-reveal" data-id="${e._id}">Elimina</div>
            <div class="entry-row-content" data-id="${e._id}" style="justify-content:space-between;">
              <span>${e.data||'—'} ${e.ora||''} · ${e.da||'?'} → ${e.a||'?'}${origBadge3}${badge}</span>
              <span style="font-weight:600; ${arch?'color:var(--ink-faint);':''}">${fmtMoney(parseFloat(String(e.prezzo).replace(',','.'))||0)} €</span>
            </div>`;
          listCard.appendChild(swipe);
        });
        container.appendChild(listCard);
        attachSwipeToDelete(listCard);
        listCard.querySelectorAll('.entry-row-content').forEach(rc=>{
          rc.addEventListener('click', ()=>{
            if(rc._suppressClick) return;
            const e = list.find(x=>x._id===rc.dataset.id);
            if(e) openScanReviewSheet(e, e._id);
          });
        });
        listCard.querySelectorAll('.entry-delete-reveal').forEach(btn=>{
          btn.addEventListener('click', ()=> deleteScanById(btn.dataset.id, false));
        });
      }
    }

    document.getElementById('scanBtn').addEventListener('click', ()=>{
      document.getElementById('scanCamInput').click();
    });
    document.getElementById('scanLibBtn').addEventListener('click', ()=>{
      document.getElementById('scanFileInput').click();
    });
    document.getElementById('scanManualBtn').addEventListener('click', ()=>{
      lastOcrText = ''; lastOcrError = '';
      openScanReviewSheet({ data: dateKey(new Date()) }, null);
    });
    const onPicked = (e)=>{
      const file = e.target.files && e.target.files[0];
      if(file) runOcrOnFile(file);
      e.target.value = '';
    };
    document.getElementById('scanCamInput').addEventListener('change', onPicked);
    document.getElementById('scanFileInput').addEventListener('change', onPicked);
    const diagBtn = document.getElementById('ocrDiagBtn');
    diagBtn.addEventListener('click', ()=> runOcrDiagnostica(diagBtn, document.getElementById('ocrDiagBox')));
    warmUpOcr();
    const genBtn = document.getElementById('genScanPdfBtn');
    if(genBtn && !genBtn.disabled){
      genBtn.addEventListener('click', ()=> exportScansioniPdf(genBtn));
    }
  }

  document.getElementById('closeSheetScan').addEventListener('click', ()=> document.getElementById('overlayScan').classList.remove('show'));
  document.getElementById('overlayScan').addEventListener('click', (e)=>{ if(e.target.id==='overlayScan') document.getElementById('overlayScan').classList.remove('show'); });
  document.getElementById('saveScanBtn').addEventListener('click', async ()=>{
    const entry = {
      _id: scanEditingId || ('scan-'+Date.now()),
      id: document.getElementById('scanIdInput').value.trim(),
      data: document.getElementById('scanDataInput').value,
      ora: document.getElementById('scanOraInput').value,
      da: document.getElementById('scanDaInput').value.trim(),
      a: document.getElementById('scanAInput').value.trim(),
      prezzo: document.getElementById('scanPrezzoInput').value,
      metodo: document.getElementById('scanMetodoInput').value.trim()
    };
    // Preservo lo stato di archiviazione/pagamento e i collegamenti se la corsa esisteva già.
    if(scanEditingId){
      const prev = state.scansioni.find(s=>s._id===scanEditingId);
      if(prev){
        entry.pagato = prev.pagato; entry.pagamentoId = prev.pagamentoId;
        entry.origine = prev.origine; entry.linkedEntryId = prev.linkedEntryId; entry.linkedDayKey = prev.linkedDayKey;
      }
    }
    if(!entry.prezzo){ showToast('Inserisci almeno il prezzo'); return; }

    if(!scanEditingId){
      // Nuova scansione (da foto): potrebbe corrispondere a una corsa già inserita a mano in Oggi.
      const candidato = trovaCorsaOggiCandidata(entry);
      if(candidato){
        const prezzoTxt = fmtMoney(scanPrezzoNum(entry.prezzo));
        const ok = await askConfirm(
          'Corsa già inserita?',
          `Il ${fmtDataIt(entry.data)} risulta già una corsa da ${prezzoTxt} € con lo stesso metodo, inserita a mano in Oggi. Colleghiamo questa scansione a quella corsa invece di crearne una nuova?`,
          'Collega'
        );
        if(ok){
          candidato.id = entry.id; candidato.da = entry.da; candidato.a = entry.a;
          if(entry.ora) candidato.ora = entry.ora;
          candidato.origine = 'foto';
          await saveState();
          document.getElementById('overlayScan').classList.remove('show');
          showToast('Scansione collegata alla corsa già inserita');
          renderMain();
          return;
        }
      }
    }

    const idx = state.scansioni.findIndex(s=>s._id===entry._id);
    if(idx>=0) state.scansioni[idx] = entry; else { entry.origine = entry.origine || 'foto'; state.scansioni.push(entry); }
    // Collego/aggiorno la voce gemella in Oggi in base al metodo di pagamento.
    syncScanToCorse(entry);
    // Scansione nuova con un metodo che non crea la voce in Oggi: la corsa è comunque finita, torno libero.
    if(!scanEditingId && pstScanChiudeCorsa(entry)) chiudiCorsaPosteggio({});
    await saveState();
    document.getElementById('overlayScan').classList.remove('show');
    if(entry.linkedEntryId){
      const oggiKey = dateKey(new Date());
      const suGiornoDiverso = entry.linkedDayKey !== oggiKey;
      showToast(`Corsa salvata · ✓ in Oggi${suGiornoDiverso ? ` (sul ${fmtDataIt(entry.linkedDayKey)})` : ''}`);
    } else {
      showToast('Corsa salvata (metodo non collegabile a Oggi)');
    }
    renderMain();
  });
  // Cancellazione di una corsa scansionata: riusata sia dal pulsante nella scheda sia dallo swipe.
  async function deleteScanById(scanId, chiudiScheda){
    const scan = state.scansioni.find(s=>s._id===scanId);
    const descr = scan ? `la corsa da ${fmtMoney(parseFloat(String(scan.prezzo).replace(',','.'))||0)} €${scan.data?' del '+fmtDataIt(scan.data):''}` : 'questa corsa';
    const ok = await askConfirm('Eliminare la corsa?', `Stai per eliminare ${descr}. L'operazione non è reversibile.`, 'Elimina');
    if(!ok) return;
    if(scan) removeCorseLinkedToScan(scan);
    segnaScanEliminata(scanId);
    state.scansioni = state.scansioni.filter(s=>s._id!==scanId);
    await saveState();
    if(chiudiScheda) document.getElementById('overlayScan').classList.remove('show');
    showToast('Corsa eliminata');
    renderMain();
  }
  document.getElementById('deleteScanBtn').addEventListener('click', ()=> deleteScanById(scanEditingId, true));

