  // ===================== SUPABASE: backup, sync e login =====================
  // ⬇️ INCOLLA QUI I DUE VALORI DEL TUO PROGETTO SUPABASE.
  //    Li trovi in: Supabase → Project Settings → API.
  //    Finché restano vuoti, l'app funziona come prima (solo locale, senza login).
  const SUPABASE_URL      = 'https://euvyjrfwojckgqtvjcda.supabase.co';   // già inserito
  const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImV1dnlqcmZ3b2pja2dxdHZqY2RhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODUwNjkwMDgsImV4cCI6MjEwMDY0NTAwOH0.aRcPqN0vcMr82X2gaGFOYLHJaImoH9LY3ErxDOJU-8o';

  const sb = (SUPABASE_URL && SUPABASE_ANON_KEY && window.supabase)
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY,
        AMBIENTE.chiaveAccesso ? { auth: { storageKey: AMBIENTE.chiaveAccesso } } : undefined)
    : null;
  // Nome vero della tabella: nella versione di prova le tabelle hanno un nome diverso (es. prova_registro),
  // così non c'è nessun modo di leggere o scrivere i dati veri.
  function TAB(nome){ return (AMBIENTE.tabelle && AMBIENTE.tabelle[nome]) || nome; }
  function cloudOn(){ return !!sb; }

  // Registro degli errori: ognuno scrive e legge solo i propri.
  // Annota cosa non è andato (dove, messaggio, telefono) così si vede se un salvataggio fallisce di nascosto.
  const ERRORI_ATTIVI = true; // tabella 'errori' (nella prova: prova_errori)
  let erroriInviati = 0; const erroriVisti = new Set();
  function segnalaErrore(dove, e){
    try{
      if(!ERRORI_ATTIVI || !sb || !currentUser || erroriInviati >= 20) return;
      const messaggio = String((e && (e.message || e.reason && e.reason.message)) || e || '').slice(0, 500);
      const firma = dove + '|' + messaggio;
      if(erroriVisti.has(firma)) return;
      erroriVisti.add(firma); erroriInviati++;
      const dettagli = String((e && (e.stack || (e.reason && e.reason.stack) || e.details || e.hint)) || '').slice(0, 2000);
      sb.from(TAB('errori')).insert({ dove: String(dove).slice(0, 100), messaggio, dettagli,
        versione: AMBIENTE.versione || '', dispositivo: (navigator.userAgent || '').slice(0, 300) })
        .then(()=>{}, ()=>{});
    }catch(_){}
  }
  if(ERRORI_ATTIVI){
    window.addEventListener('error', ev=> segnalaErrore('pagina', ev.error || ev.message));
    window.addEventListener('unhandledrejection', ev=> segnalaErrore('promessa', ev.reason));
  }

  let currentUser = null;
  // Chiave di salvataggio locale: se sei loggato, è specifica per il tuo account (per id utente),
  // così due persone che usano lo stesso telefono/browser non si ritrovano mai i dati mescolati.
  // Senza login (modalità solo locale, se Supabase non è configurato) resta quella storica.
  function storageKey(){
    return currentUser && currentUser.id ? `taxi31-log-${currentUser.id}` : 'taxi31-log';
  }
  let cloudTimer  = null;
  let cloudBusy   = false;

  // Nuvoletta in alto: dice sempre se i dati sono al sicuro nel cloud.
  // ok = salvato, attesa = c'è una modifica non ancora salvata, offline = niente rete, errore = salvataggio non riuscito.
  let statoCloudOra = 'ok', ultimoSalvataggioOk = null, cloudRiprova = null;
  function statoCloud(stato){
    const b = document.getElementById('cloudStato');
    if(!b) return;
    if(!cloudOn() || !currentUser){ b.hidden = true; return; }
    if(stato === 'ok') ultimoSalvataggioOk = new Date();
    if(stato !== 'ok' && !navigator.onLine) stato = 'offline';
    statoCloudOra = stato;
    b.hidden = false;
    b.dataset.stato = stato;
    const testi = { ok:'Tutto salvato nel cloud', attesa:'Modifiche in salvataggio', offline:'Senza rete: salvo appena torna', errore:'Salvataggio non riuscito' };
    b.setAttribute('aria-label', testi[stato] || testi.ok);
  }
  document.addEventListener('click', ev=>{
    if(!ev.target.closest || !ev.target.closest('#cloudStato')) return;
    const ora = ultimoSalvataggioOk ? ultimoSalvataggioOk.toLocaleTimeString('it-IT', { hour:'2-digit', minute:'2-digit' }) : '';
    const msg = {
      ok: ora ? `Tutto salvato nel cloud (ultimo salvataggio alle ${ora})` : 'Tutto salvato nel cloud',
      attesa: 'Sto salvando le ultime modifiche…',
      offline: 'Sei senza rete: i dati sono sul telefono e li salvo nel cloud appena torna la rete',
      errore: 'Ultimo salvataggio non riuscito: riprovo da solo. I dati restano sul telefono.'
    }[statoCloudOra];
    if(typeof showToast === 'function') showToast(msg);
    if(statoCloudOra === 'errore' || statoCloudOra === 'offline') scheduleCloudPush();
  });
  window.addEventListener('online', ()=>{ if(statoCloudOra !== 'ok') scheduleCloudPush(); });
  window.addEventListener('offline', ()=>{ if(statoCloudOra !== 'ok') statoCloud('offline'); });

  function setPill(text, ok){
    const p = document.getElementById('syncPill');
    if(!p) return;
    if(!text){ p.style.display='none'; return; }
    p.textContent = text;
    p.style.color = ok===false ? 'var(--red)' : 'var(--ink-muted)';
    p.style.display = 'block';
    if(ok){ clearTimeout(p._t); p._t = setTimeout(()=>{ p.style.display='none'; }, 2200); }
  }

  // Scarica la riga remota e la adotta SOLO se è più recente di quella locale.
  function hasData(s){ return !!(s && s.days && Object.keys(s.days).length > 0); }
  // Unisce (senza mai perdere nulla) le collezioni che crescono nel tempo: se il cloud "vince" per data
  // ma è in realtà una copia più vecchia/incompleta (es. da un altro accesso), questo evita che eventi,
  // pagamenti, corse scansionate, ricorrenze, corrispettivi generati o invii spariscano silenziosamente.
  function mergeCollezioniAdditive(localSnapshot, target){
    // Eventi: oggetto {data: [eventi]}, dedup per nome dentro ogni giorno.
    const localEventi = localSnapshot.eventi || {};
    if(!target.eventi) target.eventi = {};
    Object.keys(localEventi).forEach(k=>{
      if(!target.eventi[k]) target.eventi[k] = [];
      const nomi = new Set(target.eventi[k].map(e=>(e.nome||'').toLowerCase()));
      (localEventi[k]||[]).forEach(ev=>{ if(ev && !nomi.has((ev.nome||'').toLowerCase())){ target.eventi[k].push(ev); nomi.add((ev.nome||'').toLowerCase()); } });
    });
    // Scansioni eliminate apposta: non devono tornare dall'altra copia (telefono o cloud).
    const _scanX = new Set([...(target.scansioniEliminate||[]), ...(localSnapshot.scansioniEliminate||[])]);
    target.scansioniEliminate = Array.from(_scanX);
    if(target.scansioni) target.scansioni = target.scansioni.filter(x=> !(x && _scanX.has(x._id)));
    if(localSnapshot.scansioni) localSnapshot.scansioni = localSnapshot.scansioni.filter(x=> !(x && _scanX.has(x._id)));
    // Collezioni ad array con id: unisco per id, senza duplicare.
    [
      ['pagamenti','id'], ['scansioni','_id'], ['deadlines','id'],
      ['reports','id'], ['speseRicorrenti','id'], ['corrispettiviGenerati','id'], ['invii','id'], ['posteggi','id']
    ].forEach(([key, idField])=>{
      const localArr = localSnapshot[key] || [];
      if(!target[key]) target[key] = [];
      const ids = new Set(target[key].map(x=>x && x[idField]));
      localArr.forEach(x=>{ if(x && !ids.has(x[idField])){ target[key].push(x); ids.add(x[idField]); } });
    });
    // Scadenze rinnovate: stessa scadenza (stesso id) in locale e nel cloud → tengo la versione più recente,
    // così un rinnovo appena fatto non torna alla data vecchia alla prima sincronizzazione.
    (localSnapshot.deadlines || []).forEach(ld=>{
      if(!ld || !ld.updatedAt) return;
      const i = target.deadlines.findIndex(x=>x && x.id===ld.id);
      if(i>=0 && (!target.deadlines[i].updatedAt || ld.updatedAt > target.deadlines[i].updatedAt)) target.deadlines[i] = ld;
    });
    // Giorni (corse e spese): se il cloud "vince" ma era in realtà una copia meno aggiornata, le voci
    // registrate solo in locale (es. una corsa appena scansionata) non devono sparire. Unisco le
    // "entries" di ogni giorno per id, e recupero i campi turno/km solo se nel giorno vincente mancano.
    const localDays = localSnapshot.days || {};
    if(!target.days) target.days = {};
    const _vociX = new Set([...(target.vociEliminate||[]), ...(localSnapshot.vociEliminate||[])]);
    const _giorniX = new Set([...(target.giorniEliminati||[]), ...(localSnapshot.giorniEliminati||[])]);
    target.vociEliminate = Array.from(_vociX); target.giorniEliminati = Array.from(_giorniX);
    Object.keys(target.days).forEach(k=>{ const d = target.days[k]; if(d && d.entries) d.entries = d.entries.filter(e=> !(e && _vociX.has(e.id))); });
    Object.keys(localDays).forEach(k=>{
      const localDay = localDays[k];
      if(!target.days[k]){ if(!_giorniX.has(k) || (localDay.entries||[]).length){ localDay.entries = (localDay.entries||[]).filter(e=> e && !_vociX.has(e.id)); target.days[k] = localDay; } return; }
      const t = target.days[k];
      if(!t.entries) t.entries = [];
      const ids = new Set(t.entries.map(e=>e && e.id));
      (localDay.entries||[]).forEach(e=>{ if(e && !ids.has(e.id) && !_vociX.has(e.id)){ t.entries.push(e); ids.add(e.id); } });
      // Campi singoli (orari, pause, km): non esiste un modo di "unirli", uno dei due deve vincere.
      // Vince quello modificato più di recente, in base al timbro del giorno. Senza questo confronto
      // vinceva sempre il cloud, e una correzione appena fatta a mano (tipico caso dei km) veniva
      // silenziosamente riportata al valore vecchio alla prima sincronizzazione.
      const campi = ['shiftStart','shiftEnd','pauseStart','pausedMinutes','kmStart','kmEnd'];
      const localeTs = localDay.updatedAt || '';
      const cloudTs  = t.updatedAt || '';
      if(localeTs && localeTs > cloudTs){
        campi.forEach(campo=>{ if(localDay[campo]!==undefined) t[campo] = localDay[campo]; });
        t.updatedAt = localeTs;
      } else if(!cloudTs){
        // Nessuno dei due ha il timbro (dati vecchi): tengo il cloud e recupero
        // solo i campi che lì mancano del tutto, come prima.
        // Se invece il cloud ha il timbro, vince il cloud anche sui campi vuoti: un km tolto apposta
        // (es. una pulizia) non deve tornare da una copia vecchia del telefono.
        campi.forEach(campo=>{
          if((t[campo]===null || t[campo]===undefined) && localDay[campo]!=null) t[campo] = localDay[campo];
        });
      }
    });
  }
  // ---- PROTEZIONE DATI ----
  // Ogni corsa/spesa o giorno eliminato APPOSTA finisce in un elenco. Così, quando unisco la copia del
  // telefono con quella del cloud, quello che manca da una parte e non è in elenco viene recuperato,
  // invece di sparire. Una copia incompleta (telefono reinstallato, versione vecchia) non può più
  // cancellare dati dal cloud.
  function segnaScanEliminata(id){
    if(!id) return;
    const set = new Set(state.scansioniEliminate||[]); set.add(id); state.scansioniEliminate = Array.from(set);
  }
  function segnaVociEliminate(ids){
    const set = new Set(state.vociEliminate||[]);
    ids.forEach(id=>{ if(id) set.add(id); });
    state.vociEliminate = Array.from(set);
  }
  function segnaGiornoEliminato(k){
    const d = state.days[k];
    if(d && d.entries) segnaVociEliminate(d.entries.map(e=>e && e.id));
    const set = new Set(state.giorniEliminati||[]); set.add(k); state.giorniEliminati = Array.from(set);
  }
  // Recupera nel mio stato i giorni e le voci che sono nel cloud ma non qui (e non eliminati apposta).
  // Toglie anche qui ciò che è stato eliminato apposta da un altro dispositivo. Ritorna quante cose ha recuperato.
  // Una scansione "da Oggi" è solo il riflesso di una corsa registrata in Oggi: se quella corsa non esiste
  // più, la scansione è un resto e la tolgo. Ritorna quante ne ha tolte.
  function pulisciScansioniOrfane(){
    const ids = new Set();
    Object.values(state.days||{}).forEach(d=> (d && d.entries || []).forEach(e=>{ if(e && e.id) ids.add(e.id); }));
    const prima = (state.scansioni||[]).length;
    state.scansioni = (state.scansioni||[]).filter(sc=>{
      if(sc && sc.origine==='oggi' && sc.linkedEntryId && !ids.has(sc.linkedEntryId)){ segnaScanEliminata(sc._id); return false; }
      return true;
    });
    return prima - state.scansioni.length;
  }
  function recuperaDaCloud(remote){
    if(!remote || !remote.days) return 0;
    const vociX = new Set([...(state.vociEliminate||[]), ...(remote.vociEliminate||[])]);
    const giorniX = new Set([...(state.giorniEliminati||[]), ...(remote.giorniEliminati||[])]);
    state.vociEliminate = Array.from(vociX);
    state.giorniEliminati = Array.from(giorniX);
    if(!state.days) state.days = {};
    // Eliminazioni fatte da un altro dispositivo
    Object.keys(state.days).forEach(k=>{
      const d = state.days[k];
      if(d && d.entries) d.entries = d.entries.filter(e=> !(e && vociX.has(e.id)));
    });
    // Tutte le voci che ho già, in qualunque giorno (una corsa spostata di giorno non va duplicata)
    const ho = new Set();
    Object.values(state.days).forEach(d=> (d && d.entries || []).forEach(e=>{ if(e) ho.add(e.id); }));
    let recuperate = 0;
    Object.keys(remote.days).forEach(k=>{
      const rd = remote.days[k]; if(!rd) return;
      if(!state.days[k]){
        if(giorniX.has(k)) return;
        const copia = JSON.parse(JSON.stringify(rd));
        copia.entries = (copia.entries||[]).filter(e=> e && !vociX.has(e.id) && !ho.has(e.id));
        copia.entries.forEach(e=> ho.add(e.id));
        state.days[k] = copia;
        recuperate += 1 + copia.entries.length;
        return;
      }
      const ld = state.days[k];
      if(!ld.entries) ld.entries = [];
      (rd.entries||[]).forEach(e=>{
        if(e && !vociX.has(e.id) && !ho.has(e.id)){ ld.entries.push(JSON.parse(JSON.stringify(e))); ho.add(e.id); recuperate++; }
      });
    });
    return recuperate;
  }
  // ---- CONTROLLO CLOUD ----
  // Scarica la copia salvata su Supabase e la confronta con quella del telefono, voce per voce.
  function contaRegistro(d){
    const ids = new Set(); let giorni = 0;
    Object.values((d && d.days) || {}).forEach(g=>{ giorni++; (g && g.entries || []).forEach(e=>{ if(e && e.id) ids.add(e.id); }); });
    return { giorni, ids };
  }
  function fmtQuando(iso){
    if(!iso) return '—';
    const d = new Date(iso), oggi = new Date();
    const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    if(d.toDateString() === oggi.toDateString()) return `oggi alle ${hm}`;
    return `${pad(d.getDate())}/${pad(d.getMonth()+1)}/${d.getFullYear()} alle ${hm}`;
  }
  async function controlloCloud(azione){
    const box = document.getElementById('cloudCheckBox'); if(!box) return;
    const colore = (bg, line)=>{ box.style.background = bg; box.style.borderColor = line; };
    colore('var(--surface-2)', 'var(--border)');
    box.innerHTML = 'Controllo il cloud…';
    if(!cloudOn() || !currentUser){ box.textContent = 'Non sei collegato al cloud.'; return; }
    if(!navigator.onLine){ box.textContent = 'Sei offline: il controllo si può fare solo con internet.'; return; }
    try{
      if(azione === 'salva'){ clearTimeout(cloudTimer); for(let i=0; i<20 && cloudBusy; i++) await new Promise(r=>setTimeout(r,250)); await cloudPush(false); }
      const { data: riga, error } = await sb.from(TAB('registro')).select('data, updated_at').eq('user_id', currentUser.id).maybeSingle();
      if(error) throw error;
      if(azione === 'recupera' && riga && riga.data){
        const n = recuperaDaCloud(riga.data);
        try{ await window.storage.set(storageKey(), JSON.stringify(state), false); }catch(_){}
        try{ renderMain(); }catch(_){}
        showToast(n ? `Recuperati ${n} dati dal cloud` : 'Niente da recuperare');
        return controlloCloud();
      }
      const cl = contaRegistro(riga && riga.data);
      const lo = contaRegistro(state);
      const elim = new Set([...(state.vociEliminate||[]), ...((riga && riga.data && riga.data.vociEliminate)||[])]);
      const soloQui = [...lo.ids].filter(id=> !cl.ids.has(id)).length;
      const soloCloud = [...cl.ids].filter(id=> !lo.ids.has(id) && !elim.has(id)).length;
      const quando = fmtQuando(riga && riga.updated_at);
      const riepilogo = `Nel cloud: <b>${cl.giorni}</b> giorni, <b>${cl.ids.size}</b> corse e spese.<br>Su questo telefono: <b>${lo.giorni}</b> giorni, <b>${lo.ids.size}</b> corse e spese.<br>Ultimo salvataggio: <b>${quando}</b>.`;
      if(!riga){
        colore('var(--red-soft)', 'var(--red-line)');
        box.innerHTML = `<b style="color:var(--red);">⚠ Nel cloud non c'è ancora niente di tuo.</b><br>${riepilogo}<br><button class="save-btn" data-cc="salva" style="margin-top:10px;">Salva ora nel cloud</button>`;
      } else if(soloQui === 0 && soloCloud === 0){
        colore('var(--green-soft, #E3F1E6)', 'var(--green-line, #9CCBA6)');
        box.innerHTML = `<b style="color:var(--green, #1E7B3A);">✓ Tutto salvato nel cloud.</b><br>${riepilogo}`;
      } else {
        colore('var(--red-soft)', 'var(--red-line)');
        let msg = `<b style="color:var(--red);">⚠ Il telefono e il cloud non coincidono.</b><br>${riepilogo}`;
        if(soloQui) msg += `<br><br><b>${soloQui}</b> voci sono solo su questo telefono, non ancora nel cloud.<button class="save-btn" data-cc="salva" style="margin-top:8px;">Salva ora nel cloud</button>`;
        if(soloCloud) msg += `<br><br><b>${soloCloud}</b> voci sono nel cloud ma mancano su questo telefono.<button class="save-btn" data-cc="recupera" style="margin-top:8px;">Recupera dal cloud</button>`;
        box.innerHTML = msg;
      }
    }catch(e){
      colore('var(--red-soft)', 'var(--red-line)');
      box.innerHTML = `<b style="color:var(--red);">⚠ Non riesco a leggere il cloud.</b><br>${String((e && e.message) || e)}`;
    }
  }
  document.addEventListener('click', e=>{
    const b = e.target.closest && e.target.closest('[data-cc]');
    if(b){ e.preventDefault(); b.disabled = true; b.textContent = 'Attendi…'; controlloCloud(b.dataset.cc); }
    if(e.target && e.target.id === 'cloudCheckBtn'){ e.preventDefault(); controlloCloud(); }
  });
  // Diventa vero dopo il primo tentativo di allineamento col cloud (riuscito o no).
  let primaSyncFatta = false;
  function segnaPrimaSync(){
    if(primaSyncFatta) return;
    primaSyncFatta = true;
    const scrivendo = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
    if(!scrivendo && typeof renderMain==='function') renderMain();
  }
  async function cloudPull(){
    if(!cloudOn() || !currentUser) return;
    try{
      setPill('Sincronizzo…');
      const { data, error } = await sb
        .from(TAB('registro')).select('data, updated_at')
        .eq('user_id', currentUser.id).maybeSingle();
      if(error) throw error;
      const remote    = (data && data.data) ? data.data : null;
      const remoteHas = hasData(remote);
      const localHas  = hasData(state);
      const remoteAt  = remote ? (remote.updatedAt || data.updated_at || '') : '';
      const localAt   = state.updatedAt || '';

      // REGOLA DI SICUREZZA: non sovrascrivere MAI dati locali con un cloud vuoto.
      // Adotto il cloud solo se ha dati veri E (il locale è vuoto OPPURE il cloud è più recente).
      if(remoteHas && (!localHas || remoteAt > localAt)){
        const localSnapshot = JSON.parse(JSON.stringify(state));
        applyLoadedState(remote);
        mergeCollezioniAdditive(localSnapshot, state);
        if((localSnapshot.posteggioLiveAgg||'') > (state.posteggioLiveAgg||'')){
          state.posteggioLive = localSnapshot.posteggioLive || null; state.posteggioLiveAgg = localSnapshot.posteggioLiveAgg;
          pstLiveFirma = JSON.stringify(state.posteggioLive || null);
        }
        ultimoCloudAt = (data && data.updated_at) || ultimoCloudAt;
        state.posteggiEliminati = Array.from(new Set([...(state.posteggiEliminati||[]), ...(localSnapshot.posteggiEliminati||[])]));
        await pstRecuperaRiserva();
        pstTogliEliminati();
        if(generaSpeseRicorrenti()) state.updatedAt = new Date().toISOString();
        await window.storage.set(storageKey(), JSON.stringify(state), false);
        if(typeof renderMain==='function') renderMain();
        setPill('Dati aggiornati dal cloud', true);
        scheduleCloudPush();
        pstSyncComuni();
        return;
      }
      // Altrimenti vince il locale (o sono entrambi vuoti): salvo il locale nel cloud.
      await cloudPush(true);
      pstSyncComuni();
    }catch(e){ console.error('cloudPull', e); segnalaErrore('lettura cloud', e); setPill('Cloud non raggiungibile', false); }
    finally{ segnaPrimaSync(); }
  }

  function scheduleCloudPush(){
    if(!cloudOn() || !currentUser) return;
    clearTimeout(cloudTimer);
    statoCloud('attesa');
    cloudTimer = setTimeout(()=>{ cloudPush(); }, 1500);
  }

  // Campi di un giorno che si correggono a mano.
  const CAMPI_GIORNO_A_MANO = ['shiftStart','shiftEnd','pauseStart','pausedMinutes','kmStart','kmEnd'];
  // Se nel cloud un giorno ha orari/pause/km modificati PIÙ DI RECENTE della mia copia, tengo quelli.
  // Serve quando la stessa app è aperta in due posti: la copia rimasta indietro non deve cancellare
  // una correzione fatta nell'altra. Tocco solo i giorni presenti da entrambe le parti e solo questi
  // campi: le corse e i giorni cancellati non vengono mai fatti ricomparire. Ritorna quanti giorni ha corretto.
  function unisciCampiGiorniDaCloud(remote){
    const rd = (remote && remote.days) || {};
    let cambiati = 0;
    Object.keys(rd).forEach(k=>{
      const r = rd[k], l = state.days && state.days[k];
      if(!r || !l) return;
      const rt = r.updatedAt || '', lt = l.updatedAt || '';
      if(rt && rt > lt){
        CAMPI_GIORNO_A_MANO.forEach(c=>{ if(r[c] !== undefined) l[c] = r[c]; });
        l.updatedAt = rt;
        cambiati++;
      }
    });
    return cambiati;
  }

  // ---- Salvataggio di soli pezzi cambiati ----
  // Il telefono ricorda com'era il cloud dopo l'ultimo salvataggio fatto da lui (una "fotografia" per giorno
  // e per voce). Se nessun altro ha scritto nel frattempo, manda solo i giorni e le voci cambiate.
  // In ogni altro caso (primo avvio, un altro telefono o il bot hanno scritto, errore) fa il salvataggio
  // completo di sempre, che rilegge e unisce: quindi nel dubbio si torna sempre alla strada sicura.
  const PARZIALE = AMBIENTE.salvataggioParziale || 'registro_salva_parziale';
  let fotoCloud = null, fotoCloudAt = null;
  function fotografa(s){
    const g = {}, a = {}, days = (s && s.days) || {};
    Object.keys(days).forEach(k=>{ g[k] = JSON.stringify(days[k]); });
    Object.keys(s || {}).forEach(k=>{ if(k !== 'days') a[k] = JSON.stringify(s[k]); });
    return { g, a };
  }
  function differenze(prima, dopo){
    const giorni = {}, togliGiorni = [], altro = {}, togliAltro = [];
    Object.keys(dopo.g).forEach(k=>{ if(prima.g[k] !== dopo.g[k]) giorni[k] = JSON.parse(dopo.g[k]); });
    Object.keys(prima.g).forEach(k=>{ if(!(k in dopo.g)) togliGiorni.push(k); });
    Object.keys(dopo.a).forEach(k=>{ if(dopo.a[k] !== undefined && prima.a[k] !== dopo.a[k]) altro[k] = JSON.parse(dopo.a[k]); });
    Object.keys(prima.a).forEach(k=>{ if(!(k in dopo.a) || dopo.a[k] === undefined) togliAltro.push(k); });
    const quanti = Object.keys(giorni).length + togliGiorni.length + Object.keys(altro).length + togliAltro.length;
    return { giorni, togliGiorni, altro, togliAltro, quanti };
  }
  async function salvaSoloCambiati(){
    // true = salvato (o niente da salvare); false = serve il salvataggio completo
    if(!PARZIALE || !fotoCloud || !fotoCloudAt) return false;
    try{
      const { data: riga, error } = await sb.from(TAB('registro')).select('updated_at').eq('user_id', currentUser.id).maybeSingle();
      if(error || !riga || !riga.updated_at) return false;
      if(new Date(riga.updated_at).getTime() !== new Date(fotoCloudAt).getTime()) return false;
      const foto = fotografa(state);
      const diff = differenze(fotoCloud, foto);
      if(!diff.quanti) return true;
      const adesso = new Date().toISOString();
      const { data: nuovo, error: e2 } = await sb.rpc(PARZIALE, {
        p_prima: riga.updated_at, p_adesso: adesso,
        p_giorni: diff.giorni, p_togli_giorni: diff.togliGiorni,
        p_altro: diff.altro, p_togli_altro: diff.togliAltro });
      if(e2){ segnalaErrore('salvataggio parziale', e2); return false; }
      if(!nuovo) return false;
      fotoCloud = foto; fotoCloudAt = adesso; ultimoCloudAt = adesso;
      return true;
    }catch(e){ segnalaErrore('salvataggio parziale', e); return false; }
  }

  async function cloudPush(silent){
    if(!cloudOn() || !currentUser) return;
    if(cloudBusy){ scheduleCloudPush(); return; }
    cloudBusy = true;
    try{
      if(!silent) setPill('Salvo nel cloud…');
      if(await salvaSoloCambiati()){ statoCloud('ok'); if(!silent) setPill('Salvato', true); return; }
      // Guardo cosa c'è nel cloud, unisco, e scrivo SOLO se nel frattempo nessuno (un altro telefono o il
      // bot Telegram) l'ha cambiato. Se è cambiato rileggo e riunisco: così non si perde niente.
      let scritto = false;
      for(let tentativo=0; tentativo<4 && !scritto; tentativo++){
        let letto = null, lettoOk = false;
        try{
          const { data: riga, error: errLettura } = await sb.from(TAB('registro')).select('data, updated_at')
            .eq('user_id', currentUser.id).maybeSingle();
          if(!errLettura){ lettoOk = true; letto = riga; }
          const recuperate = (lettoOk && riga && riga.data) ? recuperaDaCloud(riga.data) : 0;
          if(recuperate > 0) showToast(`Recuperati dal cloud ${recuperate} dati che mancavano su questo telefono`);
          const live = (lettoOk && riga && riga.data) ? prendiLiveDalCloud(riga.data) : false;
          if(lettoOk && riga && riga.data && (unisciCampiGiorniDaCloud(riga.data) > 0 || recuperate > 0 || live)){
            try{ await window.storage.set(storageKey(), JSON.stringify(state), false); }catch(_){}
            const scrivendo = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
            if(!scrivendo && typeof renderMain==='function') renderMain();
          }
        }catch(_){ /* lettura non riuscita: nessuna unione */ }
        const adesso = new Date().toISOString();
        const fotoInvio = PARZIALE ? fotografa(JSON.parse(JSON.stringify(state))) : null;
        if(lettoOk && letto && letto.updated_at){
          const { data: ok, error } = await sb.from(TAB('registro')).update({ data: state, updated_at: adesso })
            .eq('user_id', currentUser.id).eq('updated_at', letto.updated_at).select('user_id');
          if(error) throw error;
          if(ok && ok.length){ scritto = true; ultimoCloudAt = adesso; fotoCloud = fotoInvio; fotoCloudAt = adesso; }
          else await new Promise(r=> setTimeout(r, 250 + Math.random()*400));
        } else {
          const { error } = await sb.from(TAB('registro')).upsert({ user_id: currentUser.id, data: state, updated_at: adesso }, { onConflict:'user_id' });
          if(error) throw error;
          scritto = true; ultimoCloudAt = adesso; fotoCloud = fotoInvio; fotoCloudAt = adesso;
        }
      }
      if(!scritto) throw new Error('Il cloud cambia di continuo: riprovo più tardi');
      statoCloud('ok');
      if(!silent) setPill('Salvato', true);
    }catch(e){ console.error('cloudPush', e); segnalaErrore('salvataggio cloud', e); statoCloud('errore'); clearTimeout(cloudRiprova); cloudRiprova = setTimeout(()=>{ if(statoCloudOra === 'errore' || statoCloudOra === 'offline') scheduleCloudPush(); }, 20000); setPill('Backup non riuscito', false); }
    finally{ cloudBusy = false; }
  }

  // Con l'app aperta guardo ogni 30 secondi se il cloud è cambiato (es. una corsa dettata al bot
  // Telegram) e, se sì, aggiorno. È una lettura piccolissima: solo l'ora dell'ultimo salvataggio.
  let ultimoCloudAt = null, controlloCloudInCorso = false;
  async function cloudCambiato(){
    if(!cloudOn() || !currentUser || cloudBusy || controlloCloudInCorso || document.visibilityState!=='visible') return;
    controlloCloudInCorso = true;
    try{
      const { data, error } = await sb.from(TAB('registro')).select('updated_at').eq('user_id', currentUser.id).maybeSingle();
      if(!error && data && data.updated_at && ultimoCloudAt && new Date(data.updated_at).getTime() > new Date(ultimoCloudAt).getTime()){
        const scrivendo = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
        if(!scrivendo && !document.querySelector('.overlay.show')) await cloudPull();
      } else if(!error && data && data.updated_at && !ultimoCloudAt) ultimoCloudAt = data.updated_at;
    }catch(_){}
    finally{ controlloCloudInCorso = false; }
  }
  setInterval(cloudCambiato, 30000);
  document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState==='visible') setTimeout(cloudCambiato, 800); });

  // ---- Assistente vocale: collegamento del proprio Telegram al proprio account ----
  // L'app crea un codice usa-e-getta (vale 15 minuti) legato all'account con cui sei entrato.
  // Il link "Apri Telegram" lo passa al bot da solo; in alternativa si scrivono le 6 cifre al bot.
  // La password non passa mai da Telegram.
  const BOT_URL = SUPABASE_URL + '/functions/v1/taxi-bot';
  async function vocaleNomeBot(){
    try{ const c = localStorage.getItem('taxiBotNome'); if(c) return c; }catch(_){}
    try{
      const r = await fetch(BOT_URL + '?info=1'); const j = await r.json();
      if(j && j.username){ try{ localStorage.setItem('taxiBotNome', j.username); }catch(_){} return j.username; }
    }catch(_){}
    return null;
  }
  // Comando "Taxi" dell'app Comandi di iPhone: un indirizzo personale con una chiave lunga.
  // Siri detta la frase, il comando la manda a questo indirizzo e legge ad alta voce la risposta.
  async function siriStato(){
    const box = document.getElementById('siriBox'); if(!box) return;
    box.textContent = 'Controllo…';
    try{
      const { data, error } = await sb.from(TAB('voce_chiavi')).select('chiave').eq('user_id', currentUser.id);
      if(error) throw error;
      if(data && data.length){
        const ind = BOT_URL + '?voce=' + data[0].chiave;
        box.innerHTML = `<b style="color:var(--green);">✓ Indirizzo pronto</b><br>Copialo e incollalo nel comando «Taxi» dell'app Comandi (azione «Ottieni contenuto dell'URL»).
          <div style="font-size:11px; word-break:break-all; color:var(--ink-faint); margin:8px 0; user-select:all;">${escapeHtml(ind)}</div>
          <button class="save-btn" data-siri="copia" data-ind="${escapeHtml(ind)}">Copia indirizzo</button>
          <button class="save-btn" data-siri="nuovo" style="margin-top:8px; background:var(--surface); color:var(--ink); border:1px solid var(--border);">Cambia indirizzo</button>
          <span class="subnote" style="display:block; margin-top:6px;">Non darlo a nessuno: chi lo ha può salvare corse nei tuoi dati. Se lo hai dato per sbaglio, tocca «Cambia indirizzo».</span>`;
      } else {
        box.innerHTML = `Ti serve un indirizzo personale da mettere nel comando «Taxi».<button class="save-btn" data-siri="nuovo" style="margin-top:10px;">Crea il mio indirizzo</button>`;
      }
    }catch(e){
      box.innerHTML = `<span style="color:var(--red);">Non riesco a controllare. Controlla la connessione e riapri le impostazioni.</span>`;
    }
  }
  async function siriNuovo(){
    try{
      await sb.from(TAB('voce_chiavi')).delete().eq('user_id', currentUser.id);
      const rnd = new Uint8Array(24); crypto.getRandomValues(rnd);
      const chiave = Array.from(rnd).map(b=>b.toString(16).padStart(2,'0')).join('');
      const n = new Uint32Array(1); crypto.getRandomValues(n);
      const { error } = await sb.from(TAB('voce_chiavi')).insert({ chiave, user_id: currentUser.id, chat_id: -(1 + (n[0] % 2000000000)) });
      if(error) throw error;
    }catch(e){ console.error(e); showToast('Non riuscito, riprova'); }
    siriStato();
  }
  document.addEventListener('click', async e=>{
    const b = e.target && e.target.closest && e.target.closest('[data-siri]'); if(!b) return;
    e.preventDefault();
    if(b.dataset.siri==='nuovo') siriNuovo();
    if(b.dataset.siri==='copia'){
      try{ await navigator.clipboard.writeText(b.dataset.ind); showToast('Indirizzo copiato'); }
      catch(_){ showToast('Tieni premuto l\'indirizzo per copiarlo'); }
    }
  });
  async function vocaleStato(){
    siriStato();
    const box = document.getElementById('vocaleBox'); if(!box) return;
    box.textContent = 'Controllo…';
    try{
      const { data, error } = await sb.from(TAB('telegram_collegamenti')).select('chat_id, nome, collegato_il').eq('user_id', currentUser.id);
      if(error) throw error;
      if(data && data.length){
        const c = data[0];
        box.innerHTML = `<b style="color:var(--green);">✓ Telegram collegato</b>${c.nome ? ' ('+escapeHtml(c.nome)+')' : ''}<br>Dal ${fmtDataIt(String(c.collegato_il).slice(0,10))}. I messaggi da quel Telegram finiscono solo nei tuoi dati.
          <button class="save-btn" data-voc="collega" style="margin-top:10px; background:var(--surface); color:var(--ink); border:1px solid var(--border);">Collega un altro Telegram</button>
          <button class="save-btn" data-voc="scollega" style="margin-top:8px; background:var(--surface); color:var(--red); border:1px solid var(--red-line);">Scollega</button>`;
      } else {
        box.innerHTML = `Non ancora collegato.<button class="save-btn" data-voc="collega" style="margin-top:10px;">Collega Telegram</button>`;
      }
    }catch(e){
      box.innerHTML = `<span style="color:var(--red);">Non riesco a controllare il collegamento. Controlla la connessione e riapri le impostazioni.</span>`;
    }
  }
  async function vocaleCollega(){
    const box = document.getElementById('vocaleBox');
    box.textContent = 'Preparo il codice…';
    try{
      const rnd = new Uint8Array(24); crypto.getRandomValues(rnd);
      const token = Array.from(rnd).map(b=>b.toString(16).padStart(2,'0')).join('');
      const n = new Uint32Array(1); crypto.getRandomValues(n);
      const codice = String(100000 + (n[0] % 900000));
      const { error } = await sb.from(TAB('telegram_codici')).insert({ token, codice, user_id: currentUser.id });
      if(error) throw error;
      const nome = await vocaleNomeBot();
      const link = nome ? `https://t.me/${nome}?start=${token}` : null;
      box.innerHTML = (link ? `<b>1.</b> Tocca il tasto qui sotto: si apre Telegram sul bot.<br><b>2.</b> Tocca <b>Avvia</b> (o Start): il bot risponde «Collegato».
          <a class="save-btn" href="${link}" target="_blank" rel="noopener" style="display:block; text-align:center; margin:10px 0 12px; text-decoration:none;">Apri Telegram e collega</a>` : '')
        + `${link ? 'Oppure scrivi' : 'Scrivi'} al bot${nome ? ' <b>@'+escapeHtml(nome)+'</b>' : ''} questo codice:<div style="font-size:30px; font-weight:800; letter-spacing:0.12em; text-align:center; margin:8px 0;">${codice.slice(0,3)} ${codice.slice(3)}</div>
          <span class="subnote">Vale 15 minuti e una sola volta. Non scrivere mai la password nella chat.</span>
          <button class="save-btn" data-voc="stato" style="margin-top:10px; background:var(--surface); color:var(--ink); border:1px solid var(--border);">Fatto, controlla</button>`;
    }catch(e){
      console.error(e);
      box.innerHTML = `<span style="color:var(--red);">Non sono riuscito a creare il codice. Controlla la connessione e riprova.</span><button class="save-btn" data-voc="collega" style="margin-top:10px;">Riprova</button>`;
    }
  }
  async function vocaleScollega(){
    const ok = await askConfirm('Scollegare Telegram?', 'Il bot non potrà più salvare niente nel tuo account finché non lo ricolleghi.', 'Scollega');
    if(!ok) return;
    const { error } = await sb.from(TAB('telegram_collegamenti')).delete().eq('user_id', currentUser.id);
    showToast(error ? 'Non riuscito, riprova' : 'Telegram scollegato');
    vocaleStato();
  }
  document.addEventListener('click', e=>{
    const b = e.target && e.target.closest && e.target.closest('[data-voc]'); if(!b) return;
    e.preventDefault();
    if(b.dataset.voc==='collega') vocaleCollega();
    if(b.dataset.voc==='scollega') vocaleScollega();
    if(b.dataset.voc==='stato') vocaleStato();
  });

  // ---- UI login ----
  let authMode = 'login';  // 'login' | 'signup' | 'reset'
  const _bootUrlAuth = (window.location.hash || '') + '|' + (window.location.search || '');
  function loginNote(msg){
    const el = document.getElementById('loginNote');
    if(!el) return;
    if(!msg){ el.style.display='none'; return; }
    el.textContent = msg; el.style.display='block';
  }
  function applyAuthMode(){
    const titles = { login:'Accedi', signup:'Crea account', reset:'Recupera password' };
    document.getElementById('loginTitle').textContent = titles[authMode];
    document.getElementById('loginBtn').textContent =
      authMode==='signup' ? 'Registrati' : (authMode==='reset' ? 'Invia link di recupero' : 'Accedi');
    document.getElementById('loginPwRow').style.display      = authMode==='reset' ? 'none' : '';
    document.getElementById('loginForgotWrap').style.display = authMode==='login' ? 'block' : 'none';
    document.getElementById('loginToggleWrap').style.display = authMode==='reset' ? 'none' : 'block';
    document.getElementById('loginBackWrap').style.display   = authMode==='reset' ? 'block' : 'none';
    document.getElementById('loginToggleText').textContent   = authMode==='signup' ? 'Hai già un account?' : 'Prima volta?';
    document.getElementById('loginToggle').textContent       = authMode==='signup' ? 'Accedi' : 'Registrati';
    document.getElementById('loginIntro').textContent = authMode==='reset'
      ? 'Inserisci la tua email: ti mandiamo un link per reimpostare la password. Aprilo da questo telefono.'
      : 'Inserisci le tue credenziali per aprire il tuo registro. I dati restano separati per ogni account.';
    loginError(''); loginNote('');
  }
  // I campi email/password restano disattivati finché la schermata di accesso non è visibile:
  // altrimenti l'iPhone li vede nella pagina e propone "Accedi con la password salvata" a ogni apertura.
  // Da nascosti diventano semplici campi di testo senza indicazioni per le password; tornano email/password solo quando servono.
  function campiAccesso(ids, attivi){
    ids.forEach(id=>{
      const el = document.getElementById(id); if(!el) return;
      el.disabled = !attivi;
      el.type = attivi ? el.dataset.tipo : 'text';
      el.setAttribute('autocomplete', attivi ? el.dataset.ac : 'off');
    });
    if(attivi){ ['loginPwShow','npPwShow'].forEach(id=>{ const c = document.getElementById(id); if(c) c.checked = false; }); }
  }
  function showLogin(){
    const ov = document.getElementById('overlayLogin');
    campiAccesso(['loginEmail','loginPassword'], true);
    if(ov) ov.classList.add('show');
  }
  function hideLogin(){
    const ov = document.getElementById('overlayLogin');
    if(ov) ov.classList.remove('show');
    campiAccesso(['loginEmail','loginPassword'], false);
  }
  function loginError(msg){
    const el = document.getElementById('loginError');
    if(!el) return;
    if(!msg){ el.style.display='none'; return; }
    el.textContent = msg; el.style.display='block';
  }
  function wireLoginUI(){
    const btn = document.getElementById('loginBtn');
    const tog = document.getElementById('loginToggle');
    if(tog) tog.addEventListener('click', (e)=>{
      e.preventDefault();
      authMode = (authMode==='signup') ? 'login' : 'signup';
      applyAuthMode();
    });
    const forgot = document.getElementById('loginForgot');
    if(forgot) forgot.addEventListener('click', (e)=>{ e.preventDefault(); authMode='reset'; applyAuthMode(); });
    const back = document.getElementById('loginBack');
    if(back) back.addEventListener('click', (e)=>{ e.preventDefault(); authMode='login'; applyAuthMode(); });
    const frm = document.getElementById('loginForm');
    if(frm) frm.addEventListener('submit', (e)=>{ e.preventDefault(); doAuth(); });
    else if(btn) btn.addEventListener('click', doAuth);
    const pwShow = document.getElementById('loginPwShow');
    const pwInput = document.getElementById('loginPassword');
    if(pwShow && pwInput) pwShow.addEventListener('change', ()=>{
      pwInput.type = pwShow.checked ? 'text' : 'password';
    });
    const em = document.getElementById('loginEmail');
    const pw = document.getElementById('loginPassword');
    if(pw) pw.addEventListener('keydown', (e)=>{ if(e.key==='Enter') doAuth(); });
    if(em) em.addEventListener('keydown', (e)=>{ if(e.key==='Enter' && authMode==='reset') doAuth(); });
    wireNewPassUI();
    applyAuthMode();
  }
  function wireNewPassUI(){
    const b = document.getElementById('npBtn');
    if(b && !b._wired){ b._wired = true; b.addEventListener('click', doSetNewPassword); }
    const show = document.getElementById('npPwShow');
    if(show && !show._wired){
      show._wired = true;
      show.addEventListener('change', ()=>{
        const t = show.checked ? 'text' : 'password';
        const a = document.getElementById('npPassword');
        const c = document.getElementById('npPassword2');
        if(a) a.type = t;
        if(c) c.type = t;
      });
    }
  }
  // Account creato su invito: al primo ingresso la password provvisoria va cambiata con una propria.
  const passwordProvvisoria = u => !!(u && u.user_metadata && u.user_metadata.cambia_password === true);
  function showNewPass(primoAccesso){
    hideLogin();
    if(primoAccesso === true){
      const t = document.querySelector('#overlayNewPass h3, #overlayNewPass h2'), p = document.getElementById('npIntro');
      if(t) t.textContent = 'Scegli la tua password';
      if(p) p.textContent = 'Quella che hai ricevuto era provvisoria. Scegline una tua: la conosci solo tu.';
    }
    const ov = document.getElementById('overlayNewPass');
    campiAccesso(['npPassword','npPassword2'], true);
    if(ov) ov.classList.add('show');
  }
  async function doSetNewPassword(){
    const e1 = document.getElementById('npError'); const n1 = document.getElementById('npNote');
    e1.style.display='none'; n1.style.display='none';
    const p1 = document.getElementById('npPassword').value||'';
    const p2 = document.getElementById('npPassword2').value||'';
    if(p1.length < 6){ e1.textContent='La password deve avere almeno 6 caratteri.'; e1.style.display='block'; return; }
    if(p1 !== p2){ e1.textContent='Le due password non coincidono.'; e1.style.display='block'; return; }
    const b = document.getElementById('npBtn'); const o = b.textContent; b.disabled=true; b.textContent='…';
    try{
      const { error } = await sb.auth.updateUser({ password: p1, data: { cambia_password: false } });
      if(error) throw error;
      n1.textContent = 'Password aggiornata. Riapro l\'app…'; n1.style.display='block';
      setTimeout(()=>{ location.href = window.location.origin + window.location.pathname; }, 1200);
    }catch(err){
      e1.textContent = /different from the old/i.test((err && err.message) || '') ? 'Scegli una password diversa da quella che hai ricevuto.' : (err && err.message) ? err.message : 'Aggiornamento non riuscito. Il link potrebbe essere scaduto: richiedine uno nuovo.';
      e1.style.display='block';
      b.disabled=false; b.textContent=o;
    }
  }
  async function doAuth(){
    loginError(''); loginNote('');
    const email = (document.getElementById('loginEmail').value||'').trim();
    const pw    = document.getElementById('loginPassword').value||'';
    if(!email){ loginError('Inserisci la email.'); return; }
    if(authMode!=='reset' && !pw){ loginError('Inserisci la password.'); return; }
    const btn = document.getElementById('loginBtn'); btn.disabled = true; btn.textContent = '…';
    try{
      if(authMode==='reset'){
        const redirectTo = window.location.origin + window.location.pathname;
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo });
        if(error) throw error;
        loginNote('Ti abbiamo inviato una email con il link per reimpostare la password. Aprila da questo telefono.');
        return;
      }
      let res;
      if(authMode==='signup'){
        res = await sb.auth.signUp({ email, password: pw });
        if(res.error) throw res.error;
        if(!res.data.session){ authMode='login'; applyAuthMode(); loginNote('Account creato. Se richiesto, conferma dalla mail, poi accedi.'); return; }
      } else {
        res = await sb.auth.signInWithPassword({ email, password: pw });
        if(res.error) throw res.error;
      }
      currentUser = res.data.user || (res.data.session && res.data.session.user);
      // Chrome/Samsung su Android: chiedo di salvare le credenziali per compilarle la volta dopo.
      try{ if(window.PasswordCredential && authMode!=='reset') await navigator.credentials.store(new PasswordCredential({ id: email, password: pw, name: email })); }catch(_){}
      if(passwordProvvisoria(currentUser)){ showNewPass(true); return; }
      hideLogin();
      await onAuthenticated();
    }catch(e){
      const m = (e && e.message) || '';
      loginError(/banned/i.test(m) ? 'Il tuo accesso è sospeso. Contatta chi ti ha dato l\'app.' : /invalid login credentials/i.test(m) ? 'Email o password non corrette.' : m || 'Operazione non riuscita.');
    }finally{
      btn.disabled = false;
      btn.textContent = authMode==='signup' ? 'Registrati' : (authMode==='reset' ? 'Invia link di recupero' : 'Accedi');
    }
  }
  async function doLogout(){
    try{ await sb.auth.signOut(); }catch(e){}
    currentUser = null; statoCloud();
    location.reload();
  }
  // Esposta per collegarla a un pulsante nelle Impostazioni, se vuoi.
  window.taxiLogout = function(){ if(cloudOn()) doLogout(); };

  // Voce in più nel menu Altro: il tasto viene creato solo se il server ha segnato l'account (app_metadata, che
  // dall'app non si può cambiare). Per tutti gli altri nella pagina non c'è niente, neanche nascosto.
  function voceRiservata(u){
    const c = u && u.app_metadata && u.app_metadata.area, m = document.getElementById('altroPopover');
    let b = document.getElementById('voceArea');
    if(!c || !m){ if(b) b.remove(); return; }
    if(b) return;
    b = document.createElement('button'); b.id = 'voceArea';
    b.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.8 3.2-5.5 6.500-5.500s5.900 1.700 6.500 5.500M16 5a3.300 3.300 0 0 1 0 6.400M18 15c2 .7 3.200 2.300 3.500 5"/></svg> ' + escapeHtml(String(u.app_metadata.area_nome || 'Area'));
    b.addEventListener('click', ()=>{ location.href = './area/#' + encodeURIComponent(c); });
    m.appendChild(b);
  }

  async function onAuthenticated(){
    voceRiservata(currentUser);
    await loadState();          // locale (istantaneo, funziona offline)
    try{ if(pulisciScansioniOrfane() > 0) await saveState(); }catch(_){}
    if(typeof renderMain==='function') renderMain();
    abbonamentoLeggi();         // in background: solo per chi deve pagare
    cloudPull();                // in background: allinea col cloud
  }

  // Cancello di sicurezza + boot con Supabase. Ritorna true se ha gestito il boot.
  async function authGate(){
    // Il servizio di accesso è configurato ma la libreria non si è caricata (rete assente o bloccata, blocca-annunci):
    // NON apro l'app "solo locale", perché i dati non andrebbero nel cloud e sarebbero quelli di nessun account.
    if(!cloudOn() && SUPABASE_URL && SUPABASE_ANON_KEY){
      const bx = document.createElement('div');
      bx.style.cssText = 'position:fixed; inset:0; z-index:9999; background:#FDF7E9; display:flex; align-items:center; justify-content:center; padding:24px; text-align:center; font-family:Inter,system-ui,sans-serif; color:#2B2519;';
      bx.innerHTML = '<div style="max-width:340px"><div style="font-size:20px; font-weight:800; margin-bottom:10px;">Accesso non disponibile</div><div style="font-size:15px; line-height:1.5; color:#5C5546; margin-bottom:18px;">Non riesco a collegarmi al servizio di accesso. Controlla internet e, se usi Samsung Internet, disattiva i "Blocchi per annunci" per questo sito.</div><button id="riprovaAccesso" style="font-size:16px; font-weight:700; padding:12px 26px; border:none; border-radius:14px; background:#E0A526; color:#2B2519;">Riprova</button></div>';
      document.body.appendChild(bx);
      document.getElementById('riprovaAccesso').addEventListener('click', ()=> location.reload());
      return true;
    }
    if(!cloudOn()) return false;   // non configurato → boot normale
    wireLoginUI();

    // Eventi di autenticazione (incluso il recupero password)
    sb.auth.onAuthStateChange((evt, session)=>{
      if(evt === 'PASSWORD_RECOVERY'){ showNewPass(); return; }
      currentUser = session ? session.user : null;
      voceRiservata(currentUser);
    });

    // Link di recupero aperto dalla mail: mostra "nuova password", non entrare nell'app
    if(/type=recovery/.test(_bootUrlAuth)){
      showNewPass();
      return true;
    }
    if(/error=/.test(_bootUrlAuth)){
      showLogin();
      loginError('Link non valido o scaduto. Richiedi un nuovo link di recupero.');
      return true;
    }

    try{
      const { data } = await sb.auth.getSession(); // in cache: funziona anche offline
      if(data && data.session){
        currentUser = data.session.user;
        if(passwordProvvisoria(currentUser)){
          // Chiedo conferma al server: se l'ha già cambiata da un altro telefono, o se manca la rete, entra normalmente.
          const v = await sb.auth.getUser().catch(()=> null);
          if(v && v.data && passwordProvvisoria(v.data.user)){ showNewPass(true); return true; }
        }
        await onAuthenticated();
      } else {
        showLogin();
      }
    }catch(e){
      // se qualcosa va storto con l'auth, meglio chiedere il login che aprire tutto
      showLogin();
    }
    return true;
  }
  // ===================== fine blocco Supabase =====================
