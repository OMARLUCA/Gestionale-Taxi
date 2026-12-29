  // ---------- Main render ----------
  // ===================== Bacheca eventi (import PDF calendario) =====================
  const MESI_IT = { 'gennaio':1,'febbraio':2,'marzo':3,'aprile':4,'maggio':5,'giugno':6,'luglio':7,'agosto':8,'settembre':9,'ottobre':10,'novembre':11,'dicembre':12 };
  let _pdfjsPromise = null;
  function loadPdfJs(){
    if(window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if(_pdfjsPromise) return _pdfjsPromise;
    _pdfjsPromise = new Promise((resolve,reject)=>{
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
      s.onload = ()=>{
        try{ window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'; }catch(e){}
        resolve(window.pdfjsLib);
      };
      s.onload2 = s.onload;
      s.onerror = ()=>reject(new Error('pdfjs load failed'));
      document.head.appendChild(s);
    });
    return _pdfjsPromise;
  }

  // Espande una stringa data (colonna sinistra) in una lista di chiavi YYYY-MM-DD.
  // Gestisce: "5 - 7 maggio", "11 giugno", "29 - 30 - 31 agosto", "29 maggio - 2 giugno".
  function parseDataRange(str, annoDefault){
    str = (str||'').replace(/\s+/g,' ').trim().toLowerCase();
    // Fiera Milano non usa sempre lo stesso trattino tra due numeri (es. "7 – 9 luglio" con un trattino
    // lungo invece di quello normale): li normalizzo tutti allo stesso carattere prima di continuare.
    str = str.replace(/[\u2010-\u2015\u2212]/g, '-');
    // trova tutti i mesi citati con la loro posizione
    const mesiTrovati = [];
    Object.keys(MESI_IT).forEach(m=>{ let i=str.indexOf(m); while(i>=0){ mesiTrovati.push({mese:MESI_IT[m], pos:i}); i=str.indexOf(m,i+1); } });
    if(mesiTrovati.length===0) return [];
    mesiTrovati.sort((a,b)=>a.pos-b.pos);
    const anno = annoDefault;
    // Caso semplice: un solo mese. Prendo tutti i numeri e li associo a quel mese.
    if(mesiTrovati.length===1){
      const mese = mesiTrovati[0].mese;
      const nums = (str.match(/\d+/g)||[]).map(Number).filter(n=>n>=1&&n<=31);
      if(nums.length===0) return [];
      // range con trattino tra due numeri: es "5 - 7"
      if(/\d+\s*-\s*\d+/.test(str) && nums.length===2){
        const out=[]; for(let d=nums[0]; d<=nums[1]; d++) out.push(mkKey(anno,mese,d)); return out;
      }
      // elenco di giorni: "29 - 30 - 31" o "1 - 2"
      return nums.map(d=>mkKey(anno,mese,d));
    }
    // Due mesi (attraversa il confine): "29 maggio - 2 giugno".
    // Segmento prima del primo mese -> primo mese; dopo -> secondo mese.
    const m1 = mesiTrovati[0], m2 = mesiTrovati[1];
    const parte1 = str.slice(0, m1.pos);
    const parte2 = str.slice(m1.pos, m2.pos);
    const g1 = (parte1.match(/\d+/g)||[]).map(Number).filter(n=>n>=1&&n<=31);
    const g2 = (parte2.match(/\d+/g)||[]).map(Number).filter(n=>n>=1&&n<=31);
    const startDay = g1.length? g1[g1.length-1] : 1;
    const endDay = g2.length? g2[0] : 1;
    // costruisco range che attraversa i due mesi
    const out=[];
    let mm = m1.mese, aa = anno;
    let d = startDay;
    let guard = 0;
    while(guard++ < 70){
      out.push(mkKey(aa,mm,d));
      if(mm===m2.mese && d===endDay) break;
      const dim = new Date(aa, mm, 0).getDate();
      d++;
      if(d>dim){ d=1; mm++; if(mm>12){ mm=1; aa++; } }
      if(mm>m2.mese && aa>=anno) break;
    }
    return out;
  }
  function mkKey(y,m,d){ return `${y}-${pad(m)}-${pad(d)}`; }

  // Riga di dettaglio (NON è un titolo evento) se inizia con queste parole chiave.
  const RE_DETTAGLIO = /^(sede|ingress|ingresso|pad\b|padiglione|via |viale|porta |gate|allianz|level|orario|operatori|punto|largo|inizio|evento fier|manifestazione|fiera intern|bold ideas|the industrial|the art|european|international|turbomachinery|exposition|delle materie|agro|preregistr|\(prereg|dalle |in corsivo|organizzati|rev\b|\d+°|\d+\s*(?:gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre))/i;
  function isDettaglio(t){ return RE_DETTAGLIO.test((t||'').trim()); }
  // un titolo evento "vero" contiene almeno una lettera (non solo numeri/simboli)
  function isTitoloValido(t){ return /[a-zA-Zàèéìòù]{3,}/.test(t||''); }

  async function parseEventiPdf(arrayBuffer, annoDefault){
    const pdfjs = await loadPdfJs();
    const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;
    const dates = [];   // {gy, str}
    const titlesRaw = [];  // {gy, str}
    const details = []; // {gy, str}  (colonna centrale, righe di dettaglio)
    const rights = [];  // {gy, str}  (colonna destra: orari)
    let yoff = 0;
    for(let pi=1; pi<=pdf.numPages; pi++){
      const page = await pdf.getPage(pi);
      const tc = await page.getTextContent();
      const rowsMap = {};
      tc.items.forEach(it=>{
        const x = it.transform[4], y = Math.round(it.transform[5]);
        const t = (it.str||'').trim(); if(!t) return;
        (rowsMap[y] = rowsMap[y]||[]).push({x, t});
      });
      // In PDF y cresce verso l'alto: uso -y come coordinata "dall'alto in basso".
      Object.keys(rowsMap).map(Number).forEach(y=>{
        const gy = (-y) + yoff;
        const items = rowsMap[y].sort((a,b)=>a.x-b.x);
        const left = items.filter(i=>i.x<140).map(i=>i.t).join(' ').trim();
        const mid  = items.filter(i=>i.x>=140 && i.x<393).map(i=>i.t).join(' ').trim();
        const right= items.filter(i=>i.x>=393).map(i=>i.t).join(' ').trim();
        if(left && /\d/.test(left) && Object.keys(MESI_IT).some(m=>left.toLowerCase().includes(m))){
          dates.push({gy, str:left});
        }
        if(mid){
          if(isDettaglio(mid)) details.push({gy, str:mid});
          else titlesRaw.push({gy, str:mid});
        }
        if(right && !/^orario/i.test(right)) rights.push({gy, str:right});
      });
      yoff += 100000;
    }
    // Unisco righe di titolo consecutive (continuazione dello stesso titolo su più righe) in blocchi.
    titlesRaw.sort((a,b)=>a.gy-b.gy);
    const titleBlocks = []; // {gyStart, gyEnd, str}
    titlesRaw.forEach(t=>{
      if(!isTitoloValido(t.str)) return;
      const last = titleBlocks[titleBlocks.length-1];
      if(last && (t.gy-last.gyEnd)<=16){ last.gyEnd = t.gy; last.str += ' ' + t.str; }
      else titleBlocks.push({gyStart:t.gy, gyEnd:t.gy, str:t.str});
    });
    // Accoppio ogni data col blocco titolo più vicino (distanza dal bordo più vicino del blocco).
    const map = {};
    dates.forEach(d=>{
      let best=null, bestDist=1e12;
      titleBlocks.forEach(b=>{
        const dist = (d.gy>=b.gyStart-5 && d.gy<=b.gyEnd+5) ? 0 : Math.min(Math.abs(d.gy-b.gyStart), Math.abs(d.gy-b.gyEnd));
        if(dist<bestDist){ bestDist=dist; best=b; }
      });
      if(!best || bestDist>70) return; // troppo lontano: nessun titolo associabile
      const keys = parseDataRange(d.str, annoDefault);
      if(keys.length===0) return;
      const nearDetails = details.filter(x=>x.gy>=d.gy-20 && x.gy<=d.gy+90).map(x=>x.str);
      const nearRights  = rights.filter(x=>x.gy>=d.gy-20 && x.gy<=d.gy+90).map(x=>x.str);
      const sedeRaw = nearDetails.find(s=>/^sede/i.test(s)) || '';
      const sede = sedeRaw.replace(/^sede:?\s*/i,'').trim();
      const orario = nearRights.join(' · ').trim();
      keys.forEach(k=>{
        (map[k] = map[k]||[]).push({
          nome: best.str.trim().replace(/\s+/g,' '),
          sede: sede || null,
          orario: orario || null,
          periodo: d.str.trim()
        });
      });
    });
    // dedup per (giorno+nome)
    Object.keys(map).forEach(k=>{
      const seen=new Set(); map[k]=map[k].filter(e=>{ const key=e.nome.toLowerCase(); if(seen.has(key)) return false; seen.add(key); return true; });
    });
    return map;
  }

  // Deduce l'anno di riferimento dal nome file (es. "...AGOSTO_2026.pdf") o usa l'anno visualizzato.
  function annoDaNomeFile(name){
    const m = (name||'').match(/(20\d{2})/);
    return m ? parseInt(m[1],10) : annoSelezionato;
  }

  // Secondo formato riconosciuto: determinazioni comunali che autorizzano un "turno libero" temporaneo
  // (deroghe ai turni per grandi eventi). Struttura completamente diversa da quella di Fiera Milano:
  // qui è testo in prosa, non una tabella, quindi si cercano frasi chiave invece delle colonne.
  async function parseTurnoLiberoPdf(arrayBuffer, annoDefault){
    const pdfjs = await loadPdfJs();
    const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;
    const lines = [];
    for(let pi=1; pi<=pdf.numPages; pi++){
      const page = await pdf.getPage(pi);
      const tc = await page.getTextContent();
      const rowsMap = {};
      tc.items.forEach(it=>{
        const x = it.transform[4], y = Math.round(it.transform[5]);
        const t = (it.str||'').trim(); if(!t) return;
        (rowsMap[y] = rowsMap[y]||[]).push({x, t});
      });
      Object.keys(rowsMap).map(Number).sort((a,b)=>b-a).forEach(y=>{
        const testo = rowsMap[y].sort((a,b)=>a.x-b.x).map(i=>i.t).join(' ').trim();
        if(testo) lines.push(testo);
      });
    }
    const testoCompleto = lines.join('\n');
    if(!/turno\s+libero/i.test(testoCompleto)) return {}; // non è questo tipo di documento

    // Titolo evento: dalla sezione "OGGETTO", tolto il preambolo burocratico generico.
    let titolo = '';
    const idxOggetto = lines.findIndex(l=>/^oggetto\s*:?\s*$/i.test(l.trim()) || /^oggetto\s*:/i.test(l.trim()));
    if(idxOggetto>=0){
      const parts = [];
      const stessaRiga = lines[idxOggetto].replace(/^oggetto\s*:?\s*/i,'').trim();
      if(stessaRiga) parts.push(stessaRiga);
      for(let i=idxOggetto+1; i<lines.length && parts.length<8; i++){
        const l = lines[i].trim();
        if(!l) break;
        if(/^(responsabile|il direttore|premesse|dato atto)/i.test(l)) break;
        parts.push(l);
      }
      titolo = parts.join(' ').replace(/\s+/g,' ').trim();
    }
    titolo = titolo.replace(/^modifica\s+(temporanea|provvisoria)?\s*(dei|del)\s+turni?\s+di\s+servizio\s*(taxi)?\s*(in\s+occasione\s+dell[a'’])?\s*/i, '').trim();
    titolo = titolo.replace(/^["“]+|["”]+$/g, '').trim();
    if(!titolo) titolo = 'Turno libero taxi';

    // Le date valide sono quelle vicine alla sezione "DETERMINA" (la parte finale e autoritativa
    // dell'atto), non quelle citate nelle premesse che possono riportare il periodo dell'evento
    // per intero anche se il turno libero riguarda solo alcuni giorni di quel periodo.
    const idxDetermina = lines.findIndex(l=>/^determina\s*$/i.test(l.trim()));
    const testoRicerca = idxDetermina>=0 ? lines.slice(idxDetermina).join('\n') : testoCompleto;

    const meseRe = Object.keys(MESI_IT).join('|');
    const reRange1 = new RegExp(`dal\\s+(\\d{1,2})\\s+al\\s+(\\d{1,2})\\s+(${meseRe})\\s+(\\d{4})`, 'gi');
    const reRange2 = new RegExp(`(\\d{1,2})\\s+e\\s+(\\d{1,2})\\s+(${meseRe})\\s+(\\d{4})`, 'gi');
    function trovaRangePiuVicino(testo, re){
      const idxTL = testo.toLowerCase().indexOf('turno libero');
      let migliore=null, migliorDist=Infinity, m;
      re.lastIndex = 0;
      while((m = re.exec(testo))){
        const dist = idxTL>=0 ? Math.abs(m.index-idxTL) : 0;
        if(dist<migliorDist){ migliorDist=dist; migliore=m; }
      }
      return migliore;
    }
    let m = trovaRangePiuVicino(testoRicerca, reRange1) || trovaRangePiuVicino(testoRicerca, reRange2)
         || trovaRangePiuVicino(testoCompleto, reRange1) || trovaRangePiuVicino(testoCompleto, reRange2);
    if(!m) return {};

    const g1 = parseInt(m[1],10), g2 = parseInt(m[2],10);
    const mese = MESI_IT[m[3].toLowerCase()];
    const anno = parseInt(m[4],10) || annoDefault;
    const giorni = [];
    for(let d=Math.min(g1,g2); d<=Math.max(g1,g2); d++) giorni.push(mkKey(anno, mese, d));

    let sede = null;
    const mComune = testoCompleto.match(/territorio\s+comunale\s+di\s+([A-ZÀ-Ù][a-zà-ù']+)/i);
    if(mComune) sede = mComune[1];

    const map = {};
    giorni.forEach(k=>{
      (map[k] = map[k]||[]).push({
        tipo: 'turno_libero',
        nome: titolo,
        sede: sede,
        orario: 'Turno libero, senza limiti di orario',
        periodo: m[0].trim().replace(/\s+/g,' ')
      });
    });
    return map;
  }

  async function importEventiFromFile(file){
    const anno = annoDaNomeFile(file.name);
    // Provo prima il lettore "turno libero": internamente si esclude da solo (nessuna corrispondenza)
    // se il documento non contiene quella frase, quindi non tocca i normali calendari Fiera Milano.
    // Va provato per primo perché il lettore a tabella, su un testo in prosa come questo, può
    // produrre corrispondenze false invece di restituire semplicemente "nessun risultato".
    let map = await parseTurnoLiberoPdf(await file.arrayBuffer(), anno);
    if(Object.keys(map).length===0){
      map = await parseEventiPdf(await file.arrayBuffer(), anno);
    }
    const giorni = Object.keys(map);
    if(giorni.length===0){ showToast('Nessun evento riconosciuto nel PDF'); return; }
    if(!state.eventi) state.eventi = {};
    let nuovi=0;
    giorni.forEach(k=>{
      if(!state.eventi[k]) state.eventi[k] = [];
      const names = new Set(state.eventi[k].map(e=>(e.nome||'').toLowerCase()));
      map[k].forEach(ev=>{ if(!names.has(ev.nome.toLowerCase())){ state.eventi[k].push(ev); names.add(ev.nome.toLowerCase()); nuovi++; } });
    });
    await saveState();
    renderMain();
    showToast(`Importati ${nuovi} eventi su ${giorni.length} giorni`);
  }

  // Riquadro eventi del giorno nella tab Oggi.
