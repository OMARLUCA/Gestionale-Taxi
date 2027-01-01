  // ===================== Backup dati: export / import JSON e CSV =====================
  const TIPO_EXPORT = { radio:'Radio', posteggio:'Posteggio', prenotazione:'Prenotazione', spesa:'Spesa' };
  function csvEscape(v){
    const s = (v==null?'':String(v));
    return (s.includes(';')||s.includes('"')||s.includes('\n')) ? '"'+s.replace(/"/g,'""')+'"' : s;
  }
  // Raccoglie tutti i movimenti (entrate+spese) come righe piatte, filtrando per scopo.
  function collectMovementsForCsv(scope){
    const rows = [];
    const yearSel = String(annoSelezionato);
    const mesePrefix = monthKey(viewDate); // YYYY-MM
    Object.keys(state.days).sort().forEach(dayKey=>{
      if(scope==='anno' && dayKey.slice(0,4)!==yearSel) return;
      if(scope==='mese' && dayKey.slice(0,7)!==mesePrefix) return;
      const d = state.days[dayKey];
      (d.entries||[]).forEach(e=>{
        rows.push({
          data: dayKey,
          ora: e.time||'',
          tipo: e.kind==='spesa' ? 'spesa' : (e.tipo||'radio'),
          categoria: e.kind==='spesa' ? (e.sottocategoria||'') : '',
          metodo: e.metodo||'',
          importo: (typeof e.importo==='number'?e.importo:0),
          nota: e.nota||''
        });
      });
    });
    return rows;
  }
  function buildCsv(scope){
    const rows = collectMovementsForCsv(scope);
    const head = ['Data','Ora','Tipo','Categoria','Metodo','Importo','Nota'];
    const lines = [head.join(';')];
    rows.forEach(r=>{
      lines.push([
        r.data, r.ora,
        TIPO_EXPORT[r.tipo]||r.tipo,
        r.categoria,
        lblMetodo(r.metodo, r.data),
        r.importo.toFixed(2).replace('.',','),
        r.nota
      ].map(csvEscape).join(';'));
    });
    return '\uFEFF' + lines.join('\r\n');
  }

  document.getElementById('exportJsonBtn').addEventListener('click', ()=>{
    try{
      const data = JSON.stringify(state, null, 2);
      const blob = new Blob([data], { type:'application/json' });
      const stamp = new Date().toISOString().slice(0,10);
      offerFileDownload(document.getElementById('backupBtns'), blob, `taxi-backup-${stamp}.json`, 'application/json', '⬇️ Tocca qui per scaricare il JSON');
      showToast('Backup JSON pronto, tocca il link');
    }catch(e){ showToast('Errore durante l\'esportazione'); console.error(e); }
  });

  document.getElementById('exportCsvBtn').addEventListener('click', ()=>{
    try{
      const scope = document.getElementById('csvScopeSelect').value;
      const csv = buildCsv(scope);
      const blob = new Blob([csv], { type:'text/csv;charset=utf-8' });
      const suffix = scope==='anno' ? String(annoSelezionato) : (scope==='mese' ? monthKey(viewDate) : 'completo');
      offerFileDownload(document.getElementById('backupBtns'), blob, `taxi-movimenti-${suffix}.csv`, 'text/csv', '⬇️ Tocca qui per scaricare il CSV');
      showToast('CSV pronto, tocca il link');
    }catch(e){ showToast('Errore durante l\'esportazione'); console.error(e); }
  });

  // ---- Import JSON: unione non distruttiva ----
  document.getElementById('importJsonBtn').addEventListener('click', ()=> document.getElementById('importJsonInput').click());
  document.getElementById('importJsonInput').addEventListener('change', async (ev)=>{
    const file = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if(!file) return;
    let parsed;
    try{ parsed = JSON.parse(await file.text()); }
    catch(e){ showToast('File JSON non valido'); return; }
    if(!parsed || typeof parsed!=='object' || (!parsed.days && !parsed.deadlines)){ showToast('Questo non sembra un backup del gestionale'); return; }
    const ok = await askConfirm('Importare i dati?', 'Vengono aggiunti solo i dati che mancano: niente viene cancellato o raddoppiato. Le tue impostazioni non vengono modificate.', 'Importa');
    if(!ok) return;
    let addDays=0, addDl=0, addRep=0, addScan=0, addMonths=0, addYears=0, addVoci=0;
    // Giorni: quelli che mancano li aggiungo interi; in quelli già presenti aggiungo le corse/spese
    // che mancano (stesso codice = stessa voce, quindi niente doppioni). Le voci eliminate apposta restano eliminate.
    const vociVia = new Set(state.vociEliminate||[]);
    Object.keys(parsed.days||{}).forEach(k=>{
      const pd = parsed.days[k]; if(!pd) return;
      if(!state.days[k]){
        const copia = Object.assign({}, pd, { entries: (pd.entries||[]).filter(e=> e && !vociVia.has(e.id)) });
        state.days[k] = copia; addDays++; addVoci += copia.entries.length; return;
      }
      const d = state.days[k]; if(!d.entries) d.entries = [];
      const ids = new Set(d.entries.map(e=>e.id));
      (pd.entries||[]).forEach(e=>{ if(e && e.id && !ids.has(e.id) && !vociVia.has(e.id)){ d.entries.push(e); ids.add(e.id); addVoci++; } });
      ['shiftStart','shiftEnd','kmStart','kmEnd'].forEach(c=>{ if(d[c]==null && pd[c]!=null) d[c] = pd[c]; });
    });
    // Mesi/anni: solo se non esistono.
    Object.keys(parsed.months||{}).forEach(k=>{ if(!state.months[k]){ state.months[k] = parsed.months[k]; addMonths++; } });
    Object.keys(parsed.years||{}).forEach(k=>{ if(!state.years[k]){ state.years[k] = parsed.years[k]; addYears++; } });
    // Liste con id: dedup per id.
    const dlIds = new Set((state.deadlines||[]).map(x=>x.id));
    (parsed.deadlines||[]).forEach(x=>{ if(x && !dlIds.has(x.id)){ state.deadlines.push(x); dlIds.add(x.id); addDl++; } });
    const repIds = new Set((state.reports||[]).map(x=>x.id));
    (parsed.reports||[]).forEach(x=>{ if(x && !repIds.has(x.id)){ state.reports.push(x); repIds.add(x.id); addRep++; } });
    const scanIds = new Set((state.scansioni||[]).map(x=>x.id));
    (parsed.scansioni||[]).forEach(x=>{ if(x && !scanIds.has(x.id)){ state.scansioni.push(x); scanIds.add(x.id); addScan++; } });
    // Pagamenti (contenitori di corse archiviate insieme): dedup per id.
    let addPag=0;
    if(!state.pagamenti) state.pagamenti = [];
    const pagIds = new Set(state.pagamenti.map(x=>x.id));
    (parsed.pagamenti||[]).forEach(x=>{ if(x && !pagIds.has(x.id)){ state.pagamenti.push(x); pagIds.add(x.id); addPag++; } });
    // Spese ricorrenti: dedup per id.
    let addRic=0;
    if(!state.speseRicorrenti) state.speseRicorrenti = [];
    const ricIds = new Set(state.speseRicorrenti.map(x=>x.id));
    (parsed.speseRicorrenti||[]).forEach(x=>{ if(x && !ricIds.has(x.id)){ state.speseRicorrenti.push(x); ricIds.add(x.id); addRic++; } });
    // Eventi: unisco per data, senza duplicare (dedup per nome).
    let addEv=0;
    if(parsed.eventi && typeof parsed.eventi==='object'){
      if(!state.eventi) state.eventi = {};
      Object.keys(parsed.eventi).forEach(dk=>{
        const arr = parsed.eventi[dk]; if(!Array.isArray(arr)) return;
        if(!state.eventi[dk]) state.eventi[dk] = [];
        const names = new Set(state.eventi[dk].map(e=>(e.nome||'').toLowerCase()));
        arr.forEach(e=>{ if(e && !names.has((e.nome||'').toLowerCase())){ state.eventi[dk].push(e); names.add((e.nome||'').toLowerCase()); addEv++; } });
      });
    }
    await saveState();
    renderMain();
    showToast(addDays||addVoci||addScan ? `Recuperati: ${addDays} giorni nuovi, ${addVoci} corse e spese, ${addScan} scansioni` : 'Nessun dato mancante: era già tutto presente');
  });

  // ---- Import CSV: aggiunge solo i movimenti nuovi (dedup) ----
  document.getElementById('importCsvBtn').addEventListener('click', ()=> document.getElementById('importCsvInput').click());
  function parseCsvLine(line){
    const out=[]; let cur=''; let q=false;
    for(let i=0;i<line.length;i++){
      const c=line[i];
      if(q){ if(c==='"'){ if(line[i+1]==='"'){ cur+='"'; i++; } else q=false; } else cur+=c; }
      else { if(c==='"') q=true; else if(c===';') { out.push(cur); cur=''; } else cur+=c; }
    }
    out.push(cur); return out;
  }
  function metodoFromLabel(lbl){
    const t=(lbl||'').trim().toLowerCase();
    for(const k of METODI){ if((METODO_LABEL[k]||'').toLowerCase()===t) return k; }
    if(METODI.includes(t)) return t;
    // Nomi dell'app di qualsiasi radio (anche di file esportati con un'altra radio scelta)
    if(['app','apptaxi','intaxi','ittaxi'].includes(t)) return 'app';
    if(t==='buoni cartacei') return 'buoni';
    return 'contanti';
  }
  document.getElementById('importCsvInput').addEventListener('change', async (ev)=>{
    const file = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if(!file) return;
    let text = await file.text();
    text = text.replace(/^\uFEFF/,'');
    const lines = text.split(/\r?\n/).filter(l=>l.trim()!=='');
    if(lines.length<2){ showToast('CSV vuoto o senza righe'); return; }
    const ok = await askConfirm('Importare i movimenti?', 'Verranno aggiunte solo le corse/spese non già presenti. I duplicati vengono saltati.', 'Importa');
    if(!ok) return;
    // Indice dei movimenti già presenti per dedup (data|ora|tipo|metodo|importo).
    const seen = new Set();
    Object.keys(state.days).forEach(dk=>{
      (state.days[dk].entries||[]).forEach(e=>{
        const imp=(typeof e.importo==='number'?e.importo:0).toFixed(2);
        const t = e.kind==='spesa'?'spesa':(e.tipo||'radio');
        seen.add(`${dk}|${e.time||''}|${t}|${e.metodo||''}|${imp}`);
      });
    });
    let added=0, skipped=0, bad=0;
    for(let i=1;i<lines.length;i++){
      const c = parseCsvLine(lines[i]);
      if(c.length<6){ bad++; continue; }
      const data=(c[0]||'').trim();
      if(!/^\d{4}-\d{2}-\d{2}$/.test(data)){ bad++; continue; }
      const ora=(c[1]||'').trim();
      const tipoLbl=(c[2]||'').trim().toLowerCase();
      const categoria=(c[3]||'').trim();
      const metodo=metodoFromLabel(c[4]);
      const importo=parseFloat((c[5]||'').replace(/\./g,'').replace(',','.'));
      const nota=(c[6]||'').trim();
      if(isNaN(importo)||importo<=0){ bad++; continue; }
      const isSpesa = tipoLbl==='spesa';
      const tipo = isSpesa ? 'spesa' : (['radio','posteggio','prenotazione'].includes(tipoLbl)?tipoLbl:'radio');
      const key = `${data}|${ora}|${tipo}|${metodo}|${importo.toFixed(2)}`;
      if(seen.has(key)){ skipped++; continue; }
      const d = ensureDay(data);
      d.entries.push({
        id: uid(),
        kind: isSpesa?'spesa':'entrata',
        tipo: isSpesa?'spesa':tipo,
        sottocategoria: isSpesa?(categoria||'altro'):null,
        metodo, importo,
        time: ora,
        nota
      });
      seen.add(key); added++;
    }
    await saveState();
    renderMain();
    showToast(`CSV importato: ${added} aggiunti, ${skipped} già presenti${bad?`, ${bad} scartati`:''}`);
  });
  // ===================== fine Backup dati =====================

  document.getElementById('gearBtn').addEventListener('click', openSettingsSheet);
  document.getElementById('closeSheetSet').addEventListener('click', ()=>{ overlaySet.classList.remove('show'); clearBackupTempBlocks(); });
  overlaySet.addEventListener('click', (e)=>{ if(e.target===overlaySet){ overlaySet.classList.remove('show'); clearBackupTempBlocks(); } });
  document.getElementById('setGestione').addEventListener('change', (e)=>{
    const g = GESTIONE_DEFAULTS[e.target.value];
    if(g){ document.getElementById('setFisso').value = g.fisso; document.getElementById('setAliquotaEcc').value = g.aliquotaEcc; }
  });
  document.getElementById('saveSettings').addEventListener('click', async ()=>{
    {
      const f = radioFormLetta();
      const prima = state.settings.radio || '4040';
      if(f.radio !== prima){
        const quando = document.getElementById('setRadioDa').value;
        let st = (state.settings.radioStorico||[]).slice();
        if(quando==='sempre') st = [{ da:'2000-01-01', radio:f.radio }];
        else {
          const dal = quando==='data' ? (document.getElementById('setRadioDaData').value || dateKey(new Date())) : dateKey(new Date());
          if(!st.length) st = [{ da:'2000-01-01', radio:prima }];
          st = st.filter(x=> x.da < dal);
          if(!st.length) st = [{ da:'2000-01-01', radio:prima }];
          st.push({ da:dal, radio:f.radio });
        }
        state.settings.radioStorico = st;
      }
      state.settings.radio = f.radio;
      state.settings.appEsterne = f.app;
      const oggi = dateKey(new Date());
      if(!state.settings.percentuali) state.settings.percentuali = {};
      document.querySelectorAll('#pctList input[data-pct]').forEach(inp=>{
        const m = inp.dataset.pct;
        const v = Math.max(0, Math.min(100, parseFloat(String(inp.value).replace(',','.')) || 0));
        if(Math.abs(v - pctPer(m, oggi)) < 0.0001) return;
        const st = (state.settings.percentuali[m] || []).filter(x=> x.da !== oggi);
        st.push({ da: oggi, pct: v });
        state.settings.percentuali[m] = st;
      });
    }
    document.querySelectorAll('#methodToggles input[type=checkbox]').forEach(cb=>{
      state.settings.tracciato[cb.dataset.m] = cb.checked;
    });
    state.settings.coeffRedditivita = parseFloat(document.getElementById('setCoeff').value) || 0;
    state.settings.aliquotaSostitutiva = parseFloat(document.getElementById('setSostitutiva').value) || 0;
    state.settings.regimeVantaggio5 = document.getElementById('setVantaggio5').checked;
    state.settings.inpsGestione = document.getElementById('setGestione').value;
    state.settings.inpsFisso = parseFloat(document.getElementById('setFisso').value) || 0;
    state.settings.inpsMinimale = parseFloat(document.getElementById('setMinimale').value) || 0;
    state.settings.inpsAliquotaEcc = parseFloat(document.getElementById('setAliquotaEcc').value) || 0;
    state.settings.inpsRiduzione35 = document.getElementById('setRiduzione').checked;
    state.settings.franchigiaMediche = parseFloat(document.getElementById('setFranchigia').value) || 0;
    state.settings.detrMedichePerc = parseFloat(document.getElementById('setDetrMed').value) || 0;
    state.settings.addRegionaleAttiva = document.getElementById('setAddRegAttiva').checked;
    salvaFormaImpostazioni();
    state.settings.addRegionalePerc = parseFloat(document.getElementById('setAddRegPerc').value) || 0;
    state.settings.dirittoCamerale = parseFloat(document.getElementById('setCamerale').value) || 0;
    state.settings.turnoNotturnoManuale = document.getElementById('setTurnoNotturno').checked;
    state.settings.posteggiAttivi = document.getElementById('setPosteggiAttivi').checked;
    state.settings.zoomAbilitato = document.getElementById('setZoomAbilitato').checked;
    state.settings.scanAnagrafica = {
      nome: document.getElementById('setScanNome').value.trim(),
      sigla: document.getElementById('setScanSigla').value.trim(),
      seriale: document.getElementById('setScanSeriale').value.trim(),
      iban: document.getElementById('setScanIban').value.trim()
    };
    await saveState();
    applicaZoom();
    overlaySet.classList.remove('show');
    showToast('Impostazioni salvate');
    renderMain();
  });

