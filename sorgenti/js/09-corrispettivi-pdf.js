  // ---------- Corrispettivi tab ----------
  function corrispettivoSuggeritoGiorno(dayKey){
    const day = getDayReadonly(dayKey);
    const s = state.settings;
    let tot = 0;
    (day.entries||[]).forEach(e=>{
      if(e.kind==='entrata' && s.tracciato[e.metodo]) tot += e.importo;
    });
    return tot;
  }
  function corrispettivoEffettivoGiorno(dayKey){
    const day = getDayReadonly(dayKey);
    if(typeof day.corrispettivoOverride==='number') return day.corrispettivoOverride;
    return corrispettivoSuggeritoGiorno(dayKey);
  }


  // ---------- Registro corrispettivi PDF (real official template) ----------
// Fascia superiore del modulo (logo Unione Artigiani + DIVISIONE TASSISTI):
// immagine separata, sovrapposta solo se si sceglie il modulo con intestazione.
  const CORR_PAGE_W = 991.907, CORR_PAGE_H = 700.932;
  // Il nuovo modulo sorgente comprende anche il margine bianco in cima (intestazione integrale):
  // tutto il contenuto stampato risulta 22pt più in basso rispetto all'immagine usata prima.
  const CORR_Y_SHIFT = 21.96;
  // La fascia dell'intestazione occupa le righe 38-186 dell'immagine sorgente (alta 1948 px)
  const CORR_IMG_PX_H = 1948, CORR_HEADER_ROW0 = 38, CORR_HEADER_ROWS = 148;
  const CORR_ROW0_TOP = 244.7, CORR_ROW_STEP = 23.65;
  function corrRowY(i){ return CORR_PAGE_H - CORR_Y_SHIFT - (CORR_ROW0_TOP + i*CORR_ROW_STEP) - 13.0; }
  const CORR_SU = 2; // gli importi stanno a metà riga, come nei moduli compilati al computer
  const CORR_COL_X1 = [354.1, 635.5, 916.6];

  // I due modelli del registro corrispettivi sono file a parte (cartella modelli): il telefono li
  // scarica una volta e li tiene in memoria, invece di leggerli a ogni apertura dell'app.
  // Se un giorno un modello cambia, va salvato con un numero nuovo nel nome (…-2.png), così non
  // si può mai usare per sbaglio quello vecchio rimasto in memoria.
  async function caricaModello(nome){
    const r = await fetch('modelli/' + nome);
    if(!r.ok) throw new Error('Modello del registro non trovato: ' + nome);
    return new Uint8Array(await r.arrayBuffer());
  }

  // Titolo dentro il PDF: senza, i lettori mostrano "Unknown" al posto del nome.
  function titoloPdf(doc, titolo){
    try{
      doc.setTitle(titolo, { showInWindowTitleBar: true });
      doc.setCreator('Gestionale Taxi');
      doc.setProducer('Gestionale Taxi');
    }catch(e){}
  }

  // Nome di file e titolo, uguali a quelli già mandati all'Unione: "2026 LIBRO CORRISPETTIVI DICEMBRE"
  function nomeCorrispettivi(year, month){
    return `${year} LIBRO CORRISPETTIVI${month==null ? '' : ' ' + MESI_FULL[month].toUpperCase()}`;
  }

  async function fillCorrispettiviTemplate(year, month){
    if(!window.PDFLib) await window.caricaLibrerie();
    const { PDFDocument, StandardFonts, rgb } = PDFLib;
    const imgBytes = await caricaModello('corrispettivi-pagina-1.png');
    const pdfDoc = await PDFDocument.create();
    titoloPdf(pdfDoc, nomeCorrispettivi(year, month));
    const CORR_TOP_MARGIN = 0; // il margine bianco è già dentro l'immagine: la pagina resta della misura originale
    const page = pdfDoc.addPage([CORR_PAGE_W, CORR_PAGE_H + CORR_TOP_MARGIN]);
    const bgImg = await pdfDoc.embedPng(imgBytes);
    page.drawImage(bgImg, { x: 0, y: 0, width: CORR_PAGE_W, height: CORR_PAGE_H });
    if(state.settings.registro.intestazione !== false){
      const headImg = await pdfDoc.embedPng(await caricaModello('corrispettivi-intestazione-1.png'));
      const sc = CORR_PAGE_H / CORR_IMG_PX_H;
      const hH = CORR_HEADER_ROWS * sc;
      page.drawImage(headImg, { x: 0, y: CORR_PAGE_H - CORR_HEADER_ROW0*sc - hH, width: CORR_PAGE_W, height: hH });
    }
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const black = rgb(0,0,0);

    function drawLeft(text, x, y, size, f){
      if(!text) return;
      page.drawText(String(text), { x, y, size: size||10.5, font: f||bold, color: black });
    }
    function drawRight(text, x1, y, size, f){
      if(text===null || text===undefined || text==='') return;
      const s = String(text);
      const fnt = f||bold, sz = size||10.5;
      const w = [...s].reduce((tot,c)=> tot + fnt.widthOfTextAtSize(c, sz), 0); // lettera per lettera: è così che viene disegnato
      page.drawText(s, { x: x1-w, y, size: sz, font: fnt, color: black });
    }

    // Come nei moduli che Omar compilava al computer: tutto maiuscolo, grassetto, 12 punti.
    // Se una scritta è troppo lunga per il suo spazio, si rimpicciolisce.
    function drawCampo(text, x, y, maxW){
      const s = String(text||'').toUpperCase(); if(!s) return;
      const w = bold.widthOfTextAtSize(s, 12);
      drawLeft(s, x, y, w > maxW ? 12*maxW/w : 12, bold);
    }
    function drawCentro(text, xc, y){ drawLeft(text, xc - bold.widthOfTextAtSize(text, 12)/2, y, 12, bold); }

    const r = state.settings.registro;
    drawCentro(`${MESI_FULL[month].toUpperCase()}  ${year}`, 375.5, CORR_PAGE_H-CORR_Y_SHIFT-64.4);
    const mkeyF = `${year}-${pad(month+1)}`;
    const mrecF = getMonthReadonly(mkeyF);
    // Il foglio è progressivo di mese in mese, anche da un anno all'altro; senza numero di partenza vale il mese.
    const base = parseInt(r.foglioGen2026, 10);
    const foglio = base > 0 ? base + (year-2026)*12 + month : month+1;
    drawCentro(String(foglio > 0 ? foglio : month+1), 610.35, CORR_PAGE_H-CORR_Y_SHIFT-64.4);
    drawCampo(r.codUtente, 725, CORR_PAGE_H-CORR_Y_SHIFT-65.8, 190);
    drawCampo(r.conducente, 165.7, CORR_PAGE_H-CORR_Y_SHIFT-100.5, 300);
    drawCampo(r.indirizzo, 165.7, CORR_PAGE_H-CORR_Y_SHIFT-118.7, 300);
    drawCampo(r.citta, 165.7, CORR_PAGE_H-CORR_Y_SHIFT-137.4, 300);
    drawCampo(r.vettura1, 149.3, CORR_PAGE_H-CORR_Y_SHIFT-172.0, 196);
    drawCampo(r.targa1, 390.7, CORR_PAGE_H-CORR_Y_SHIFT-172.0, 150);
    drawCampo(r.civ1, 583.6, CORR_PAGE_H-CORR_Y_SHIFT-172.0, 140);
    drawCampo(r.alim1, 776.5, CORR_PAGE_H-CORR_Y_SHIFT-172.0, 138);
    drawCampo(r.vettura2, 149.3, CORR_PAGE_H-CORR_Y_SHIFT-195.1, 196);
    drawCampo(r.targa2, 390.7, CORR_PAGE_H-CORR_Y_SHIFT-195.1, 150);
    drawCampo(r.civ2, 583.6, CORR_PAGE_H-CORR_Y_SHIFT-195.1, 140);
    drawCampo(r.alim2, 776.5, CORR_PAGE_H-CORR_Y_SHIFT-195.1, 138);

    const daysInMonth = new Date(year, month+1, 0).getDate();
    const CORR_CELL_W = 230; // larghezza misurata della colonna Incasso, dai bordi reali dell'immagine
    function drawUnavailableCell(col, i){
      const x1 = CORR_COL_X1[col] + 4;
      const x0 = x1 - CORR_CELL_W;
      const yTop = CORR_PAGE_H - CORR_Y_SHIFT - (CORR_ROW0_TOP + i*CORR_ROW_STEP);
      const yBottom = CORR_PAGE_H - CORR_Y_SHIFT - (CORR_ROW0_TOP + (i+1)*CORR_ROW_STEP);
      page.drawRectangle({ x: x0, y: yBottom, width: x1-x0, height: yTop-yBottom, color: rgb(0.55,0.55,0.55), opacity: 0.5 });
    }
    for(let d=daysInMonth+1; d<=31; d++){
      let col, i;
      if(d<=10){ col=0; i=d-1; }
      else if(d<=20){ col=1; i=d-11; }
      else { col=2; i=d-21; }
      drawUnavailableCell(col, i);
    }
    let total = 0;
    for(let d=1; d<=daysInMonth; d++){
      const dk = dateKey(new Date(year, month, d));
      const eff = corrispettivoEffettivoGiorno(dk);
      let col, i;
      if(d<=10){ col=0; i=d-1; }
      else if(d<=20){ col=1; i=d-11; }
      else { col=2; i=d-21; }
      if(eff>0){
        total += eff;
        const txt = eff.toLocaleString('it-IT', { minimumFractionDigits:2, maximumFractionDigits:2 });
        drawRight(txt, CORR_COL_X1[col], corrRowY(i)+CORR_SU, 12);
      } else {
        const motivo = getDayReadonly(dk).giornoMotivo;
        if(motivo && motivo!=='riposo'){
          drawRight((MOTIVO_LABELS[motivo] || '').toUpperCase(), CORR_COL_X1[col], corrRowY(i)+CORR_SU, 12, bold);
        }
      }
    }
    drawRight(total.toLocaleString('it-IT', { minimumFractionDigits:2, maximumFractionDigits:2 }), 917.3, CORR_PAGE_H-CORR_Y_SHIFT-547.1, 12, bold);

    const presenze = (()=>{ let c=0; for(let d=1; d<=daysInMonth; d++){ if(corrispettivoEffettivoGiorno(dateKey(new Date(year,month,d)))>0) c++; } return c; })();
    const ferie = (()=>{ let c=0; for(let d=1; d<=daysInMonth; d++){ const dk = dateKey(new Date(year,month,d)); if(corrispettivoEffettivoGiorno(dk)<=0 && getDayReadonly(dk).giornoMotivo==='ferie') c++; } return c; })();
    const riposi = Math.max(0, daysInMonth - presenze - ferie);
    drawRight(String(presenze), 301.5, CORR_PAGE_H-CORR_Y_SHIFT-510.6, 11);
    drawRight(String(riposi), 301.5, CORR_PAGE_H-CORR_Y_SHIFT-533.3, 11);
    if(ferie>0) drawRight(String(ferie), 301.5, CORR_PAGE_H-CORR_Y_SHIFT-555.9, 11);

    // Annotazioni: 4 righe misurate sull'immagine del modulo, testo a capo automatico
    if(mrecF.note){
      const noteFont = bold, noteSize = 12;
      const ANNOT_X0 = 165, ANNOT_MAXW = 750;
      const ANNOT_Y = [CORR_PAGE_H-CORR_Y_SHIFT-594.36+3, CORR_PAGE_H-CORR_Y_SHIFT-614.88+3, CORR_PAGE_H-CORR_Y_SHIFT-635.76+3, CORR_PAGE_H-CORR_Y_SHIFT-656.46+3];
      const words = String(mrecF.note).toUpperCase().replace(/\r/g,'').split(/\s+/).filter(Boolean);
      const lines = [];
      let cur = '';
      for(const w of words){
        const test = cur ? cur+' '+w : w;
        if(noteFont.widthOfTextAtSize(test, noteSize) > ANNOT_MAXW && cur){
          lines.push(cur);
          cur = w;
        } else {
          cur = test;
        }
        if(lines.length>=ANNOT_Y.length) break;
      }
      if(cur && lines.length<ANNOT_Y.length) lines.push(cur);
      lines.slice(0, ANNOT_Y.length).forEach((line, idx)=>{
        page.drawText(line, { x: ANNOT_X0, y: ANNOT_Y[idx], size: noteSize, font: noteFont, color: black });
      });
    }

    return pdfDoc;
  }

  // Versione generica del pattern iOS-safe (link reale + condivisione nativa) per file non-PDF.
  let backupTempBlocks = [];
  function clearBackupTempBlocks(){ backupTempBlocks.forEach(b=>{ try{ b.remove(); }catch(e){} }); backupTempBlocks = []; }
  function offerFileDownload(afterEl, blob, filename, mime, labelOpen){
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.className = 'save-btn';
    a.style.cssText = 'display:block; text-align:center; margin-bottom:8px;';
    a.href = url; a.download = filename; a.target = '_blank'; a.rel = 'noopener';
    a.textContent = labelOpen || '⬇️ Tocca qui per scaricare il file';

    const shareBtn = document.createElement('button');
    shareBtn.className = 'save-btn';
    shareBtn.style.cssText = 'display:block; width:100%; margin-bottom:8px; background:var(--surface-2); color:var(--ink); border:1px solid var(--border);';
    shareBtn.textContent = '🔗 Salva o condividi';
    shareBtn.addEventListener('click', async ()=>{
      try{
        const file = new File([blob], filename, { type: mime });
        if(navigator.canShare && navigator.canShare({ files: [file] })){
          await navigator.share({ files: [file], title: filename.replace(/\.pdf$/i,'').replace(/-/g,' ') });
          return;
        }
        showToast('Condivisione non supportata: usa "Tocca qui per scaricare"');
      }catch(e){
        if(e && e.name === 'AbortError') return;
        showToast('Condivisione non riuscita: usa "Tocca qui per scaricare"');
      }
    });

    const wrap = document.createElement('div');
    wrap.appendChild(a);
    wrap.appendChild(shareBtn);
    afterEl.insertAdjacentElement('afterend', wrap);
    backupTempBlocks.push(wrap);
  }

  function bytesToBlob(bytes){
    return new Blob([bytes], { type: 'application/pdf' });
  }

  // Un click generato da JavaScript su un elemento creato al volo viene trattato diversamente
  // da un vero tocco dell'utente in modalità standalone (icona sulla Home): spesso non succede
  // nulla. Per questo, invece di simulare il click, si sostituisce il pulsante con un vero link
  // <a> visibile, che l'utente tocca di persona — un tocco genuino, non simulato via codice.
  function replaceWithOpenLink(btn, blob, filename){
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.className = btn.className;
    a.style.cssText = btn.style.cssText;
    a.style.display = 'block';
    a.style.textAlign = 'center';
    a.style.marginBottom = '8px';
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = '📄 Tocca qui per aprire il PDF';

    // Pulsante separato per salvare/condividere: usa il file vero tramite il foglio di
    // condivisione nativo di iOS, non un link al blob (che smette di funzionare appena
    // chiudi la pagina — è la causa del 404 quando si condivide dall'anteprima di Safari).
    const shareBtn = document.createElement('button');
    shareBtn.className = btn.className;
    shareBtn.style.cssText = btn.style.cssText;
    shareBtn.style.display = 'block';
    shareBtn.style.width = '100%';
    shareBtn.style.background = 'var(--surface-2)';
    shareBtn.style.color = 'var(--ink)';
    shareBtn.style.border = '1px solid var(--border)';
    shareBtn.textContent = '🔗 Salva o condividi il PDF';
    shareBtn.addEventListener('click', async ()=>{
      try{
        const file = new File([blob], filename, { type: 'application/pdf' });
        if(navigator.canShare && navigator.canShare({ files: [file] })){
          await navigator.share({ files: [file], title: filename.replace(/\.pdf$/i,'').replace(/-/g,' ') });
          return;
        }
        showToast('Condivisione file non supportata su questo browser: usa "Tocca qui per aprire il PDF" e poi Condividi da lì');
      }catch(e){
        if(e && e.name === 'AbortError') return;
        showToast('Condivisione non riuscita: riprova o usa "Tocca qui per aprire il PDF"');
      }
    });

    const wrap = document.createElement('div');
    wrap.appendChild(a);
    wrap.appendChild(shareBtn);
    btn.replaceWith(wrap);
  }

  // Tiene traccia di quali periodi dei corrispettivi sono già stati generati (solo metadati, niente
  // byte del PDF: si rigenera al volo quando serve per lo ZIP, per non appesantire il salvataggio).
  function trackCorrispettivoGenerato(year, month){
    if(!state.corrispettiviGenerati) state.corrispettiviGenerati = [];
    const id = month==null ? `libro-${year}` : `mese-${year}-${month}`;
    const label = month==null ? `Libro annuale ${year}` : `${MESI_FULL[month]} ${year}`;
    const existing = state.corrispettiviGenerati.find(x=>x.id===id);
    if(existing){ existing.generatedAt = Date.now(); }
    else { state.corrispettiviGenerati.push({ id, year, month, label, generatedAt: Date.now() }); }
  }

  async function exportModuloMese(year, month, btn){
    if(!window.PDFLib) await window.caricaLibrerie();
    if(!window.PDFLib){ showToast('Libreria PDF non caricata, controlla la connessione'); return; }
    if(!state.settings.registro.conducente){ showToast('Imposta prima l\'intestazione del registro'); openRegistroSheet(); return; }
    btn.disabled = true;
    showToast('Genero il PDF…');
    const pdfDoc = await fillCorrispettiviTemplate(year, month);
    const bytes = await pdfDoc.save();
    const blob = bytesToBlob(bytes);
    const filename = nomeCorrispettivi(year, month) + '.pdf';
    btn.disabled = false;
    replaceWithOpenLink(btn, blob, filename);
    trackCorrispettivoGenerato(year, month);
    await saveState();
    showToast('PDF pronto, tocca il link per aprirlo');
    contDaGestionale(year, month, blob, filename); // copia in Contabilità, tra i documenti da inviare
  }

  async function exportLibroAnnoUfficiale(year, btn){
    if(!window.PDFLib) await window.caricaLibrerie();
    if(!window.PDFLib){ showToast('Libreria PDF non caricata, controlla la connessione'); return; }
    if(!state.settings.registro.conducente){ showToast('Imposta prima l\'intestazione del registro'); openRegistroSheet(); return; }
    btn.disabled = true;
    showToast('Genero il libro annuale…');
    const { PDFDocument } = PDFLib;
    const outDoc = await PDFDocument.create();
    titoloPdf(outDoc, nomeCorrispettivi(year, null));
    for(let mo=0; mo<12; mo++){
      const filled = await fillCorrispettiviTemplate(year, mo);
      const [copiedPage] = await outDoc.copyPages(filled, [0]);
      outDoc.addPage(copiedPage);
    }
    const bytes = await outDoc.save();
    const blob = bytesToBlob(bytes);
    const filename = nomeCorrispettivi(year, null) + '.pdf';
    btn.disabled = false;
    replaceWithOpenLink(btn, blob, filename);
    trackCorrispettivoGenerato(year, null);
    await saveState();
    showToast('Libro pronto, tocca il link per aprirlo');
    contDaGestionale(year, null, blob, filename);
  }

  // Esposti per la sezione Riconciliazione (IIFE separata): rigenerazione al volo dei PDF corrispettivi
  // già prodotti, ed elenco dei periodi disponibili, senza duplicare i byte nello stato salvato.
  window.getCorrispettiviGenerati = function(){ return (state.corrispettiviGenerati||[]).slice().sort((a,b)=>b.generatedAt-a.generatedAt); };
  window.rimuoviCorrispettivoGenerato = async function(id){
    state.corrispettiviGenerati = (state.corrispettiviGenerati||[]).filter(x=>x.id!==id);
    await saveState();
  };
  window.rigeneraCorrispettivoPdf = async function(id){
    const rec = (state.corrispettiviGenerati||[]).find(x=>x.id===id);
    if(!rec) return null;
    if(!window.PDFLib) await window.caricaLibrerie();
    if(!window.PDFLib) throw new Error('Libreria PDF non caricata');
    if(rec.month==null){
      const { PDFDocument } = PDFLib;
      const outDoc = await PDFDocument.create();
      titoloPdf(outDoc, nomeCorrispettivi(rec.year, null));
      for(let mo=0; mo<12; mo++){
        const filled = await fillCorrispettiviTemplate(rec.year, mo);
        const [copiedPage] = await outDoc.copyPages(filled, [0]);
        outDoc.addPage(copiedPage);
      }
      const bytes = await outDoc.save();
      return { bytes, filename: nomeCorrispettivi(rec.year, null) + '.pdf' };
    } else {
      const pdfDoc = await fillCorrispettiviTemplate(rec.year, rec.month);
      const bytes = await pdfDoc.save();
      return { bytes, filename: nomeCorrispettivi(rec.year, rec.month) + '.pdf' };
    }
  };
  // Storico invii: un log leggero (solo riepilogo, niente allegati) di ogni invio fatto dalla sezione
  // Riconciliazione, per avere un registro di tutta la contabilità spedita nell'anno.
  window.registraInvio = async function(payload){
    if(!state.invii) state.invii = [];
    state.invii.push(Object.assign({ id: 'invio-'+Date.now(), createdAt: Date.now() }, payload));
    await saveState();
  };
  window.getInvii = function(){ return (state.invii||[]).slice().sort((a,b)=>b.createdAt-a.createdAt); };
  // Totale delle corse scansionate pagate con Buoni: deve corrispondere ai bonifici "cambio buoni corse"
  // di TaxiBlu che arrivano in banca (usato nella sezione Riconciliazione per il confronto automatico).
  window.getBuoniScansioniTotale = function(){
    let totale=0, count=0;
    (state.scansioni||[]).forEach(s=>{
      if(s.metodo==='Buoni'){ totale += parseFloat(String(s.prezzo).replace(',','.'))||0; count++; }
    });
    return { totale, count };
  };



