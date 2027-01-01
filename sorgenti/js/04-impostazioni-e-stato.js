  // ---------- Default settings ----------
  const DEFAULT_SETTINGS = {
    tracciato: { contanti:false, aggeggio:false, carta:true, centrale:true, buoni:true, globix:true, satispay:true, app:true, bonifico:true, stp:true, partner:true, uber:true, bolt:true, freenow:true },
    radio: '4040',
    appEsterne: { uber:false, bolt:false, freenow:false },
    percentuali: { partner: [{ da:'2000-01-01', pct:7 }] },
    coeffRedditivita: 67,
    aliquotaSostitutiva: 15,
    regimeVantaggio5: false,
    inpsGestione: 'commercianti',
    inpsFisso: 4611.64,
    inpsMinimale: 18808,
    inpsAliquotaEcc: 24.48,
    inpsRiduzione35: false,
    franchigiaMediche: 129.11,
    detrMedichePerc: 19,
    dirittoCamerale: 53,
    addRegionaleAttiva: false,
    addRegionalePerc: 1.73,
    turnoNotturnoManuale: false,
    posteggiAttivi: false,
    zoomAbilitato: false,
    scanAnagrafica: { nome:'', sigla:'', seriale:'', iban:'' },
    registro: { conducente:'', indirizzo:'', citta:'', vettura1:'', targa1:'', civ1:'', alim1:'', vettura2:'', targa2:'', civ2:'', alim2:'', codUtente:'', foglioGen2026:'', firma:'', intestazione:true }
  };
  const GESTIONE_DEFAULTS = {
    commercianti: { fisso: 4611.64, aliquotaEcc: 24.48 },
    artigiani: { fisso: 4521.36, aliquotaEcc: 24.00 }
  };

  // ---------- State ----------
  let state = { days: {}, months: {}, years: {}, deadlines: [], reports: [], scansioni: [], eventi: {}, pagamenti: [], speseRicorrenti: [], corrispettiviGenerati: [], invii: [], posteggi: [], posteggioLive: null, vociEliminate: [], giorniEliminati: [], scansioniEliminate: [], settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) };
  let viewDate = new Date(); viewDate.setHours(0,0,0,0);
  let activeTab = 'oggi';
  let riepilogoMonth = new Date(); riepilogoMonth.setDate(1);
  let annoSelezionato = new Date().getFullYear();
  let tasseMonth = new Date(); tasseMonth.setDate(1);
  let corrispettiviMonth = new Date(); corrispettiviMonth.setDate(1);
  let tasseRegime = 'confronto';
  let liveTimer = null;

  function getDayReadonly(key){ return state.days[key] || { shiftStart:null, shiftEnd:null, pauseStart:null, pausedMinutes:0, kmStart:null, kmEnd:null, entries:[], corrispettivoOverride:null, giornoMotivo:null }; }
  function ensureDay(key){
    if(!state.days[key]) state.days[key] = { shiftStart:null, shiftEnd:null, pauseStart:null, pausedMinutes:0, kmStart:null, kmEnd:null, entries:[], corrispettivoOverride:null, giornoMotivo:null };
    if(typeof state.days[key].giornoMotivo==='undefined') state.days[key].giornoMotivo = null;
    return state.days[key];
  }
  // Segna il giorno come modificato adesso. Serve alla sincronizzazione per capire, quando la
  // stessa giornata esiste sia in locale sia nel cloud con valori diversi, quale versione è la
  // più recente: senza questo timbro vincerebbe sempre il cloud, cancellando le correzioni fatte
  // a mano su orari e chilometri.
  function touchDay(keyOrDay){
    const d = (typeof keyOrDay === 'string') ? ensureDay(keyOrDay) : keyOrDay;
    if(d) d.updatedAt = new Date().toISOString();
    return d;
  }
  // Zoom con due dita: di default l'app resta bloccata a dimensione fissa (maximum-scale=1).
  // Attivando l'impostazione si alza il limite e si consente il pizzico su tutte le schermate.
  // Le liste che usano lo scorrimento laterale per cancellare dichiarano touch-action:pan-y, che
  // impedirebbe il pizzico proprio lì: con lo zoom attivo aggiungo pinch-zoom per non lasciare
  // zone della schermata non ingrandibili.
  function applicaZoom(){
    const attivo = !!(state.settings && state.settings.zoomAbilitato);
    const meta = document.querySelector('meta[name="viewport"]');
    if(meta){
      meta.setAttribute('content', window.contenutoViewport(attivo));
    }
    document.body.classList.toggle('zoom-on', attivo);
  }

  function getMonthReadonly(key){ return state.months[key] || { dichiarazioneOverride:null, speseMediche:0, ferieGiorni:0, foglioN:null, note:'' }; }
  function ensureMonth(key){
    if(!state.months[key]) state.months[key] = { dichiarazioneOverride:null, speseMediche:0, ferieGiorni:0, foglioN:null, note:'' };
    if(typeof state.months[key].note!=='string') state.months[key].note = '';
    return state.months[key];
  }
  function getYearReadonly(key){
    const defaults = { creditoAnnoPrecedente:0, kmIniziale:null, kmFinale:null, speseMediche:0, ammortamentoAutoveicolo:0, accontiVersati:0 };
    return state.years[key] ? Object.assign({}, defaults, state.years[key]) : defaults;
  }
  function ensureYear(key){
    if(!state.years[key]) state.years[key] = { creditoAnnoPrecedente:0, kmIniziale:null, kmFinale:null, speseMediche:0, ammortamentoAutoveicolo:0, accontiVersati:0 };
    if(typeof state.years[key].speseMediche!=='number') state.years[key].speseMediche = 0;
    if(typeof state.years[key].ammortamentoAutoveicolo!=='number') state.years[key].ammortamentoAutoveicolo = 0;
    if(typeof state.years[key].accontiVersati!=='number') state.years[key].accontiVersati = 0;
    return state.years[key];
  }
  // Km di fine anno presi in automatico: i km di fine turno dell'ultimo giorno lavorato di quell'anno.
  // Per l'anno in corso sono i km "attuali" (ultimo turno chiuso).
  function kmFineAuto(year){
    const keys = Object.keys(state.days||{}).filter(k=> k.startsWith(`${year}-`)).sort();
    for(let i = keys.length-1; i >= 0; i--){
      const ke = state.days[keys[i]] && state.days[keys[i]].kmEnd;
      if(typeof ke === 'number' && ke > 0) return ke;
    }
    return null;
  }
  // Vale il numero scritto a mano solo se è stato corretto a mano (kmFinaleAMano); altrimenti l'automatico.
  // I valori scritti prima di questa versione erano stime: se c'è un dato automatico, vince quello.
  function kmFineEffettivo(year){
    const y = getYearReadonly(`${year}`);
    if(y.kmFinaleAMano && typeof y.kmFinale==='number') return y.kmFinale;
    const auto = kmFineAuto(year);
    if(auto !== null) return auto;
    return typeof y.kmFinale==='number' ? y.kmFinale : null;
  }
  // Km di inizio anno: quello scritto a mano se c'è, altrimenti i km di fine dell'anno prima.
  function kmInizioEffettivo(year){
    const y = getYearReadonly(`${year}`);
    if(typeof y.kmIniziale==='number') return y.kmIniziale;
    return kmFineEffettivo(year-1);
  }

  function applyLoadedState(parsed){
    state.days = parsed.days || {};
    state.months = parsed.months || {};
    state.years = parsed.years || {};
    state.deadlines = parsed.deadlines || [];
    state.reports = parsed.reports || [];
    state.scansioni = parsed.scansioni || [];
    state.eventi = parsed.eventi || {};
    state.pagamenti = parsed.pagamenti || [];
    state.speseRicorrenti = parsed.speseRicorrenti || [];
    state.corrispettiviGenerati = parsed.corrispettiviGenerati || [];
    state.invii = parsed.invii || [];
    state.posteggi = parsed.posteggi || [];
    state.posteggioLive = parsed.posteggioLive || null;
    state.posteggioLiveAgg = parsed.posteggioLiveAgg || null;
    pstLiveFirma = JSON.stringify(state.posteggioLive || null);
    state.posteggiEliminati = parsed.posteggiEliminati || [];
    state.posteggiNomi = parsed.posteggiNomi || {};
    state.vociEliminate = parsed.vociEliminate || [];
    state.scansioniEliminate = parsed.scansioniEliminate || [];
    state.giorniEliminati = parsed.giorniEliminati || [];
    state.updatedAt = parsed.updatedAt || null;
    state.settings = Object.assign(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), parsed.settings || {});
    state.settings.tracciato = Object.assign({}, DEFAULT_SETTINGS.tracciato, (parsed.settings && parsed.settings.tracciato) || {});
    state.settings.registro = Object.assign({}, DEFAULT_SETTINGS.registro, (parsed.settings && parsed.settings.registro) || {});
    state.settings.scanAnagrafica = Object.assign({}, DEFAULT_SETTINGS.scanAnagrafica, (parsed.settings && parsed.settings.scanAnagrafica) || {});
    state.settings.appEsterne = Object.assign({}, DEFAULT_SETTINGS.appEsterne, (parsed.settings && parsed.settings.appEsterne) || {});
    state.settings.percentuali = Object.assign(JSON.parse(JSON.stringify(DEFAULT_SETTINGS.percentuali)), (parsed.settings && parsed.settings.percentuali) || {});
    // Migrazione: Aggeggio ora è come i contanti (non tracciato). Applicata una sola volta.
    if(!parsed.migratedAggeggio){
      state.settings.tracciato.aggeggio = false;
      state.migratedAggeggio = true;
    } else {
      state.migratedAggeggio = true;
    }
    // Migrazione: le spese mediche erano mensili, ora sono un unico importo annuale.
    // Sommo una sola volta quanto già inserito mese per mese nell'anno corrispondente, senza cancellare nulla.
    if(!parsed.migratedSpeseMedicheAnnuali){
      const perAnno = {};
      Object.keys(state.months||{}).forEach(mkey=>{
        const sm = state.months[mkey].speseMediche || 0;
        if(sm>0){ const yr = mkey.slice(0,4); perAnno[yr] = (perAnno[yr]||0) + sm; }
      });
      Object.keys(perAnno).forEach(yr=>{
        const yrec = ensureYear(yr);
        yrec.speseMediche = (yrec.speseMediche||0) + perAnno[yr];
      });
      state.migratedSpeseMedicheAnnuali = true;
    } else {
      state.migratedSpeseMedicheAnnuali = true;
    }
    // Migrazione: contributo fisso INPS aggiornato ai valori 2026 (circolare INPS n.14/2026).
    // Aggiorno solo se il valore salvato è ancora quello vecchio (cioè non è mai stato personalizzato a mano).
    if(!parsed.migratedInpsFisso2026){
      const vecchi = { commercianti:4549.70, artigiani:4460.64 };
      const gestioneAttuale = state.settings.inpsGestione;
      if(vecchi[gestioneAttuale] && Math.abs(state.settings.inpsFisso - vecchi[gestioneAttuale]) < 0.01){
        state.settings.inpsFisso = GESTIONE_DEFAULTS[gestioneAttuale].fisso;
      }
      state.migratedInpsFisso2026 = true;
    } else {
      state.migratedInpsFisso2026 = true;
    }
    // Pulizia: giorni con il turno già chiuso ma una pausa rimasta "aperta". È il residuo di un
    // vecchio difetto: quella pausa aperta troncava silenziosamente le ore lavorate al momento
    // della pausa, pur mostrando 0 minuti nel campo. I minuti di pausa già registrati restano
    // intatti, si elimina solo la pausa pendente che non ha più senso su un turno concluso.
    if(!parsed.migratedPauseOrfane){
      let sistemati = 0;
      Object.keys(state.days||{}).forEach(k=>{
        const d = state.days[k];
        if(d && d.shiftEnd && d.pauseStart){ d.pauseStart = null; sistemati++; }
      });
      state.migratedPauseOrfane = true;
      if(sistemati > 0) console.log(`Pulite ${sistemati} pause rimaste aperte su turni già chiusi`);
    } else {
      state.migratedPauseOrfane = true;
    }
    // (Nessuna riparazione dei km: resta solo l'etichetta "già fatta", così i dati salvati restano identici a prima.)
    state.migratedKmIncoerenti = true;
    pulisciGiorniSenzaTurno();
  }
  // Pulizia che si ripete a ogni apertura (non costa nulla e si rifà da sola se una copia vecchia
  // dell'app rimette i dati com'erano):
  //  - giorni passati SENZA turno e SENZA km finali, con solo un km iniziale: è un km "proposto" dall'app
  //    e rimasto salvato (es. il 208.041 del 25-26/12). Non serve a niente e confondeva le proposte.
  //    Corse e spese di quel giorno non si toccano.
  //  - giorni con un anno impossibile (prima del 2000 o oltre l'anno prossimo) e senza nessuna voce,
  //    e giorni del tutto vuoti (niente voci, turno o km) di prima dell'anno scorso.
  // Ogni giorno sistemato riceve il timbro, così il cloud e gli altri telefoni prendono la correzione.
  function pulisciGiorniSenzaTurno(){
    const oggi = dateKey(new Date());
    const annoMax = new Date().getFullYear() + 1;
    let km = 0, date = 0;
    Object.keys(state.days||{}).forEach(k=>{
      const d = state.days[k]; if(!d) return;
      const anno = parseInt(k.slice(0,4), 10);
      const vuoto = !(d.entries && d.entries.length) && !d.shiftStart;
      const deltuttoVuoto = vuoto && d.kmStart == null && d.kmEnd == null;
      // anno impossibile, oppure giorno del tutto vuoto di più di un anno fa (es. 20/10/2020 scritto per sbaglio)
      if(((!(anno >= 2000) || anno > annoMax) && vuoto) || (deltuttoVuoto && anno < annoMax - 2)){
        delete state.days[k];
        const set = new Set(state.giorniEliminati||[]); set.add(k); state.giorniEliminati = Array.from(set);
        date++; return;
      }
      if(k < oggi && !d.shiftStart && d.kmEnd == null && d.kmStart != null){
        d.kmStart = null; touchDay(d); km++;
      }
    });
    if(km || date){
      state.updatedAt = new Date().toISOString();
      console.log(`Pulizia: tolti ${km} km iniziali da giorni senza turno, ${date} giorni con data impossibile`);
    }
    if(km || date) pulizieDaSalvare = true;
    return km + date;
  }
  let pulizieDaSalvare = false;
  // Turno a cavallo della mezzanotte con l'impostazione "tieni tutto sul giorno di inizio turno":
  // se ieri c'è un turno iniziato e non ancora chiuso, all'apertura (e quando si torna nell'app)
  // mostro ieri invece di oggi, così non serve tornare indietro a mano per segnare le corse.
  // Solo se sto guardando oggi: se ho scelto io un altro giorno, non lo cambio.
  function apriSulGiornoDelTurno(){
    try{
      if(!state.settings || !state.settings.turnoNotturnoManuale) return false;
      const oggi = new Date(); oggi.setHours(0,0,0,0);
      if(dateKey(viewDate) !== dateKey(oggi)) return false;
      const ieri = new Date(oggi); ieri.setDate(ieri.getDate()-1);
      const g = state.days[dateKey(ieri)];
      if(!g || !g.shiftStart || g.shiftEnd) return false;
      // turno davvero recente (iniziato meno di 20 ore fa), non uno dimenticato aperto
      if(Date.now() - new Date(g.shiftStart).getTime() > 20*3600*1000) return false;
      viewDate = ieri;
      return true;
    }catch(_){ return false; }
  }
  document.addEventListener('visibilitychange', ()=>{
    if(document.visibilityState === 'visible' && apriSulGiornoDelTurno() && typeof renderMain === 'function') renderMain();
  });
  async function loadState(){
    try{
      const res = await window.storage.get(storageKey(), false);
      if(res && res.value){
        applyLoadedState(JSON.parse(res.value));
      }
    }catch(e){ /* no data yet */ }
    await pstRecuperaRiserva();
    apriSulGiornoDelTurno();
    const ricorrenze = generaSpeseRicorrenti();
    if(ricorrenze || pulizieDaSalvare){ pulizieDaSalvare = false; await saveState(); }
  }
  // Stato del posteggio (libero/coda/occupato): può cambiarlo anche il bot Telegram. Il timbro dice
  // quale versione è la più recente quando app e bot l'hanno cambiato in momenti diversi.
  var pstLiveFirma = null;
  function segnaLiveCambiato(){
    const f = JSON.stringify(state.posteggioLive || null);
    if(f !== pstLiveFirma){ state.posteggioLiveAgg = new Date().toISOString(); pstLiveFirma = f; }
  }
  function prendiLiveDalCloud(remote){
    if(!remote || !remote.posteggioLiveAgg) return false;
    if(remote.posteggioLiveAgg <= (state.posteggioLiveAgg || '')) return false;
    state.posteggioLive = remote.posteggioLive || null;
    state.posteggioLiveAgg = remote.posteggioLiveAgg;
    pstLiveFirma = JSON.stringify(state.posteggioLive || null);
    return true;
  }
  async function saveState(){
    segnaLiveCambiato();
    state.updatedAt = new Date().toISOString();
    try{ await window.storage.set(storageKey(), JSON.stringify(state), false); }
    catch(e){ showToast('Errore di salvataggio'); console.error(e); }
    pstSalvaRiserva();
    scheduleCloudPush();
  }
  // Copia di riserva dei posteggi in una chiave a parte. Una versione vecchia dell'app (rimasta nella
  // cache del telefono) non conosce i posteggi e, salvando, li toglierebbe sia qui sia dal cloud:
  // questa copia non la tocca, e all'avvio li rimetto a posto.
  async function pstSalvaRiserva(){
    if(!(state.posteggi||[]).length && !(state.posteggiEliminati||[]).length) return;
    try{ await window.storage.set(storageKey()+'_posteggi', JSON.stringify({ posteggi: state.posteggi||[], eliminati: state.posteggiEliminati||[] }), false); }catch(_){}
  }
  async function pstRecuperaRiserva(){
    let r = null;
    try{ const res = await window.storage.get(storageKey()+'_posteggi', false); if(res && res.value) r = JSON.parse(res.value); }catch(_){}
    if(!r) return;
    state.posteggi = state.posteggi || [];
    state.posteggiEliminati = Array.from(new Set([...(state.posteggiEliminati||[]), ...(r.eliminati||[])]));
    const ids = new Set(state.posteggi.map(p=>p.id));
    let recuperati = 0;
    (r.posteggi||[]).forEach(p=>{ if(p && !ids.has(p.id)){ state.posteggi.push(p); ids.add(p.id); recuperati++; } });
    pstTogliEliminati();
    if(recuperati){
      state.updatedAt = new Date().toISOString();
      try{ await window.storage.set(storageKey(), JSON.stringify(state), false); }catch(_){}
      scheduleCloudPush();
    }
  }
  function pstTogliEliminati(){
    const via = new Set(state.posteggiEliminati||[]);
    if(via.size) state.posteggi = (state.posteggi||[]).filter(p=>!via.has(p.id));
  }
  function showToast(msg){
    const t = document.getElementById('toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(showToast._h);
    showToast._h = setTimeout(()=> t.classList.remove('show'), 1900);
  }

  let confirmResolve = null;
  function askConfirm(title, message, okLabel, cancelLabel){
    return new Promise((resolve)=>{
      confirmResolve = resolve;
      document.getElementById('confirmCancel').textContent = cancelLabel || 'Annulla';
      document.getElementById('confirmTitle').textContent = title || 'Conferma eliminazione';
      document.getElementById('confirmMsg').textContent = message || 'Sei sicuro? L\'operazione non è reversibile.';
      document.getElementById('confirmOk').textContent = okLabel || 'Elimina';
      document.getElementById('overlayConfirm').classList.add('show');
    });
  }
  function closeConfirm(result){
    document.getElementById('overlayConfirm').classList.remove('show');
    if(confirmResolve){ const r = confirmResolve; confirmResolve = null; r(result); }
  }
  document.getElementById('confirmOk').addEventListener('click', ()=> closeConfirm(true));
  document.getElementById('confirmCancel').addEventListener('click', ()=> closeConfirm(false));
  document.getElementById('confirmClose').addEventListener('click', ()=> closeConfirm(false));
  document.getElementById('overlayConfirm').addEventListener('click', (e)=>{ if(e.target.id==='overlayConfirm') closeConfirm(false); });

