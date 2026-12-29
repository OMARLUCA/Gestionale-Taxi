  // ---------- Posteggi: striscia nella pagina Oggi (attivabile da Impostazioni) ----------
  // Stato in corso (sincronizzato col cloud):
  //   state.posteggioLive = { stato:'libero'|'coda'|'occupato', liberoDa, postId, nome, coda,
  //                           registratoAt, occupatoAt, inStrada, avvicinamentoMin }
  // Elenco posteggi: state.posteggi = [{ id, nome, lat, lng, raggio, createdAt }]
  // Ogni corsa salvata mentre ero "occupato" riceve entry.pst = { id, nome, coda, attesaMin,
  //   corsaMin, avvicinamentoMin, inStrada }. L'attesa conta da quando mi registro in coda,
  //   NON da quando torno libero: il tempo per arrivare al posteggio è a parte (avvicinamento).
  let pstModificaId = null;
  let pstWrap = null, pstMenuAperto = false, pstModo = 'lista', pstRaggioNuovo = 100, pstCodaBozza = 1, pstOrariAperto = false;
  let pstPos = null, pstLocalizzando = false;

  // ---------- Elenco posteggi in comune (tabella Supabase posteggi_comuni) ----------
  // Tutti leggono e aggiungono. Area, posizione ed eliminazione le cambiano solo gli amministratori
  // (tabella posteggi_admin). Il nome comune è solo quello di partenza: ognuno vede il suo
  // (state.posteggiNomi). Se la tabella non c'è o non risponde, l'app resta com'era: posteggi personali.
  // REGOLA: un posteggio locale non viene MAI tolto, salvo eliminazione esplicita di un amministratore.
  const pstComune = { attivo:false, admin:false, ultimo:0, inCorso:false };
  function pstNome(p){ return (p && state.posteggiNomi && state.posteggiNomi[p.id]) || (p && p.nome) || ''; }
  function pstPuoModificare(){ return !pstComune.attivo || pstComune.admin; }
  async function pstAggiornaComune(id, campi){
    try{
      const { data, error } = await sb.from(TAB('posteggi_comuni')).update(Object.assign({}, campi, { updated_at: new Date().toISOString() })).eq('id', id).select('id');
      if(error || !data || !data.length) throw error || new Error('nessuna riga');
      return true;
    }catch(e){ console.error('posteggi_comuni update', e); showToast('Modifica non riuscita: controlla la connessione'); return false; }
  }
  async function pstSyncComuni(forza){
    if(!state.settings.posteggiAttivi || !cloudOn() || !currentUser || pstComune.inCorso) return;
    if(!forza && Date.now() - pstComune.ultimo < 60000) return;
    pstComune.inCorso = true;
    try{
      const { data: righe, error } = await sb.from(TAB('posteggi_comuni')).select('id, nome, lat, lng, raggio, eliminato, created_at');
      if(error) throw error;
      pstComune.attivo = true;
      pstComune.ultimo = Date.now();
      try{
        const { data: adm } = await sb.from(TAB('posteggi_admin')).select('user_id').eq('user_id', currentUser.id).maybeSingle();
        pstComune.admin = !!adm;
      }catch(_){ pstComune.admin = false; }
      state.posteggi = state.posteggi || [];
      state.posteggiEliminati = state.posteggiEliminati || [];
      const locali = new Map(state.posteggi.map(p=>[p.id, p]));
      const sulServer = new Set();
      let cambiato = false;
      (righe||[]).forEach(r=>{
        sulServer.add(r.id);
        if(r.eliminato){
          // Eliminato da un amministratore: lo tolgo (le corse restano).
          if(!state.posteggiEliminati.includes(r.id)){ state.posteggiEliminati.push(r.id); cambiato = true; }
          if(locali.has(r.id)){ state.posteggi = state.posteggi.filter(p=>p.id!==r.id); cambiato = true; }
          return;
        }
        const l = locali.get(r.id);
        const nuovo = { id:r.id, nome:r.nome, lat:r.lat, lng:r.lng, raggio:r.raggio||100, createdAt: l ? l.createdAt : (Date.parse(r.created_at)||Date.now()) };
        if(!l){ state.posteggi.push(nuovo); cambiato = true; }
        else if(l.lat!==nuovo.lat || l.lng!==nuovo.lng || (l.raggio||100)!==nuovo.raggio || l.nome!==nuovo.nome){
          // Se avevo rinominato il posteggio quando era solo mio, il mio nome resta come nome personale.
          if(l.nome !== nuovo.nome && !(state.posteggiNomi||{})[l.id]){ state.posteggiNomi = state.posteggiNomi || {}; state.posteggiNomi[l.id] = l.nome; }
          Object.assign(l, nuovo); cambiato = true;
        }
      });
      // I miei posteggi che nel comune non ci sono ancora (quelli di prima, o salvati senza rete): li copio.
      // Non li tolgo mai da qui, anche se il caricamento non riesce: riproverò la volta dopo.
      const daCaricare = state.posteggi.filter(p=> !sulServer.has(p.id) && !state.posteggiEliminati.includes(p.id));
      if(daCaricare.length){
        const { error: errIns } = await sb.from(TAB('posteggi_comuni')).upsert(
          daCaricare.map(p=>({ id:p.id, nome:p.nome, lat:p.lat, lng:p.lng, raggio:p.raggio||100 })),
          { onConflict:'id', ignoreDuplicates:true });
        if(errIns) console.error('posteggi_comuni insert', errIns);
      }
      if(cambiato){ await saveState(); }
      pstDisegna();
    }catch(e){
      // Tabella assente o rete giù: resto con i posteggi personali, senza toccare niente.
      pstComune.attivo = false;
      console.warn('posteggi_comuni non disponibile', e && e.message);
    }finally{ pstComune.inCorso = false; }
  }
  // Fine turno: se sono ancora in coda o occupato chiedo se chiudere anche il posteggio;
  // se sono libero fermo il conteggio del tempo a vuoto.
  async function pstFineTurno(){
    if(!state.settings.posteggiAttivi) return;
    const L = pstLive();
    if(L.stato==='coda' || L.stato==='occupato'){
      const msg = L.stato==='coda'
        ? `Sei ancora registrato in coda a ${L.nome||'un posteggio'}. Lasci anche il posteggio?`
        : `Risulti ancora occupato${L.nome ? ' (partito da '+L.nome+')' : ''}. Chiudo la corsa in corso senza salvarla?`;
      const ok = await askConfirm('Lasci anche il posteggio?', msg + ' Se scegli Annulla resta tutto com\'è.', 'Sì, lascia');
      if(!ok) return;
    }
    state.posteggioLive = { stato:'libero', liberoDa:null };
    pstMenuAperto = false;
  }
  // Uscita dal posteggio (tasto Esci, o automatica quando mi allontano): il tempo in coda conta come
  // posteggio lasciato e il tempo a vuoto riparte dal momento in cui sono uscito.
  async function pstEsciDalPosteggio(L, quando){
    const g = pstGiro(L);
    const p = (state.posteggi||[]).find(x=>x.id===L.postId);
    const minCoda = L.registratoAt ? Math.max(0, Math.round((quando - new Date(L.registratoAt).getTime())/60000)) : 0;
    await pstSalvaLive(Object.assign(g, { stato:'libero', cambi: g.cambi+1,
      attesaPersaMin: g.attesaPersaMin + minCoda,
      spostDa: new Date(quando).toISOString(), spostPos: p ? { lat:p.lat, lng:p.lng } : g.spostPos }));
  }
  // Se sono in coda e sono fuori dall'area del posteggio di almeno 40 m (tolto l'errore del GPS)
  // per due controlli di fila ad almeno 8 secondi, esco in automatico. Controllo ogni 10 secondi,
  // su qualsiasi pagina dell'app. L'ora di uscita è quella del primo controllo in cui ero già fuori.
  let pstFuoriDa = null, pstChiedendo = false;
  async function pstControllaUscita(){
    const L = pstLive();
    if(L.stato!=='coda' || !pstPos){ pstFuoriDa = null; return; }
    const p = (state.posteggi||[]).find(x=>x.id===L.postId);
    if(!p || (pstPos.acc && pstPos.acc > 100)) return;
    const d = pstDistanza(pstPos, p);
    const errore = Math.min(pstPos.acc || 0, 50);
    if(d - errore <= (p.raggio||100) + 40){ pstFuoriDa = null; return; }
    if(!pstFuoriDa || pstFuoriDa.postId!==L.postId){ pstFuoriDa = { at: pstPos.at, postId: L.postId }; return; }
    if(pstPos.at - pstFuoriDa.at < 8000) return;
    const quando = Math.max(pstFuoriDa.at, new Date(L.registratoAt).getTime());
    pstFuoriDa = null;
    pstMenuAperto = false;
    // Esco subito dal posteggio, poi chiedo: magari ho preso la corsa e mi sono dimenticato occupato (e il tassametro).
    await pstEsciDalPosteggio(L, quando);
    if(pstChiedendo) return;
    pstChiedendo = true;
    const occupato = await askConfirm('Ti sei allontanato dal posteggio',
      `Sei uscito da ${L.nome||'posteggio'}. Hai preso una corsa? Mettiti in occupato e ricordati di accendere il tassametro.`,
      'Sono occupato', 'No, sono libero');
    pstChiedendo = false;
    if(occupato){
      // Corsa presa dal posteggio: rimetto la registrazione com'era e vado in occupato dal momento in cui sono uscito.
      const ora = pstLive();
      const g = pstGiro(L);
      if(ora.stato==='libero'){
        await pstSalvaLive(Object.assign(g, { stato:'occupato', postId:L.postId, nome:L.nome, coda:L.coda, codaIniziale:L.codaIniziale,
          registratoAt:L.registratoAt, occupatoAt:new Date(quando).toISOString(), inStrada:false,
          avvicinamentoMin:L.avvicinamentoMin, distanzaM:L.distanzaM, distTotM:L.distTotM }));
      }
      showToast('Occupato. Accendi il tassametro!');
    } else {
      showToast(`Uscito da ${L.nome||'posteggio'}`);
    }
  }
  function pstLive(){
    const L = state.posteggioLive;
    if(!L || !L.stato) return { stato:'libero', liberoDa:null };
    // Uno stato rimasto aperto da un turno vecchio (più di 8 ore) lo considero chiuso.
    const rif = L.stato==='occupato' ? L.occupatoAt : (L.stato==='coda' ? L.registratoAt : null);
    if(rif && Date.now() - new Date(rif).getTime() > 8*3600000) return { stato:'libero', liberoDa:null };
    return L;
  }
  function pstMinDa(iso){ return iso ? Math.max(0, Math.round((Date.now() - new Date(iso).getTime())/60000)) : null; }
  function pstDistanza(a, b){
    const R = 6371000, rad = x => x*Math.PI/180;
    const dLat = rad(b.lat-a.lat), dLng = rad(b.lng-a.lng);
    const h = Math.sin(dLat/2)**2 + Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLng/2)**2;
    return 2*R*Math.asin(Math.sqrt(h));
  }
  function pstFmtDist(m){ return m < 1000 ? `${Math.round(m/10)*10} m` : `${(m/1000).toLocaleString('it-IT',{maximumFractionDigits:1})} km`; }
  function pstVicino(){
    // Posteggio più vicino e se ci sono dentro (entro il suo raggio).
    if(!pstPos || !(state.posteggi||[]).length) return null;
    let best = null;
    state.posteggi.forEach(p=>{ const d = pstDistanza(pstPos, p); if(!best || d < best.d) best = { p, d }; });
    const quanti = state.posteggi.filter(p=> pstDistanza(pstPos, p) <= (p.raggio||100)).length;
    return best ? { p: best.p, d: best.d, dentro: best.d <= (best.p.raggio||100), quanti } : null;
  }
  let pstAttese = [];
  function pstLocalizza(fatto, fresco){
    if(!navigator.geolocation){ if(fatto) fatto(false); return; }
    if(fatto) pstAttese.push(fatto);
    if(pstLocalizzando) return; // una richiesta è già in corso: chi aspetta riceve lo stesso risultato
    pstLocalizzando = true;
    const fine = ok=>{ pstLocalizzando = false; const cb = pstAttese; pstAttese = []; cb.forEach(f=>{ try{ f(ok); }catch(e){ console.error(e); } }); };
    navigator.geolocation.getCurrentPosition(pos=>{
      pstPos = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy, at: Date.now() };
      fine(true);
    }, ()=> fine(false), { enableHighAccuracy:true, timeout:10000, maximumAge: fresco ? 0 : 15000 });
  }
  function pstStats(id){
    // Ultime 4 settimane. Se ci sono almeno 3 corse nella stessa fascia oraria (±2 ore da adesso), uso solo quelle.
    const limite = Date.now() - 28*86400000, oraAdesso = new Date().getHours();
    const tutte = [];
    Object.keys(state.days||{}).forEach(k=>{
      const t = new Date(k+'T00:00:00').getTime();
      if(t < limite) return;
      (state.days[k].entries||[]).forEach(e=>{
        if(e.kind==='entrata' && e.pst && e.pst.id===id && !e.pst.inStrada && e.pst.attesaMin!=null && e.pst.corsaMin!=null) tutte.push(e);
      });
    });
    if(!tutte.length) return null;
    const inFascia = tutte.filter(e=>{ const h = parseInt((e.time||'0').slice(0,2),10); const diff = Math.abs(h-oraAdesso); return Math.min(diff, 24-diff) <= 2; });
    const campione = inFascia.length >= 3 ? inFascia : tutte;
    const attesa = campione.reduce((s,e)=>s+e.pst.attesaMin,0);
    const minuti = campione.reduce((s,e)=>s+e.pst.attesaMin+e.pst.corsaMin,0);
    const incasso = campione.reduce((s,e)=>s+e.importo,0);
    return { n: campione.length, fascia: campione===inFascia, attesaMedia: Math.round(attesa/campione.length), euroOra: minuti>0 ? incasso/(minuti/60) : null };
  }
  async function pstSalvaLive(L){ state.posteggioLive = L; segnaLiveCambiato(); await saveState(); pstDisegna(); }
  // Campi del "giro a vuoto" che passano da uno stato all'altro finché non prendo una corsa.
  function pstGiro(L){
    return { liberoDa: L.liberoDa||null, liberoPos: L.liberoPos||null, spostDa: L.spostDa||L.liberoDa||null,
      spostPos: L.spostPos||L.liberoPos||null, cambi: L.cambi||0, attesaPersaMin: L.attesaPersaMin||0, distTotM: L.distTotM||0 };
  }
  function pstRegistra(p, coda){
    const L = pstLive();
    pstMenuAperto = false;
    const g = pstGiro(L);
    const tratto = g.spostPos ? Math.round(pstDistanza(g.spostPos, p)) : null;
    pstSalvaLive(Object.assign(g, { stato:'coda', postId:p.id, nome:pstNome(p), coda: Math.max(1, coda||1), codaIniziale: Math.max(1, coda||1),
      registratoAt: new Date().toISOString(), registratoTocco: new Date().toISOString(),
      avvicinamentoMin: g.spostDa ? pstMinDa(g.spostDa) : null,
      distanzaM: tratto, distTotM: g.distTotM + (tratto||0) }));
  }
  function pstOccupato(){
    const L = pstLive();
    if(L.stato==='coda'){
      pstSalvaLive(Object.assign({}, L, { stato:'occupato', occupatoAt: new Date().toISOString(), inStrada:false }));
      return;
    }
    // Corsa presa per strada (non registrato in coda): la lego al posteggio più vicino, se ce n'è uno entro 2 km.
    // La posizione si prende SEMPRE fresca in quel momento (una vecchia anche di un minuto, in movimento,
    // può essere a un chilometro di distanza). Se il GPS è impreciso (oltre 500 m) non indovino il posteggio.
    const fai = ok=>{
      const buona = ok!==false && pstPos && (Date.now()-pstPos.at) < 20000 && (pstPos.acc==null || pstPos.acc <= 500);
      const v = buona ? pstVicino() : null;
      const vicino = v && v.d <= 2000 ? v.p : null;
      const dentro = v && v.dentro;
      const g = pstGiro(L);
      const tratto = (g.spostPos && pstPos) ? Math.round(pstDistanza(g.spostPos, pstPos)) : null;
      g.distTotM += (tratto||0);
      const occAt = new Date().toISOString();
      pstSalvaLive(Object.assign(g, { stato:'occupato', occupatoAt: occAt,
        postId: vicino ? vicino.id : null, nome: vicino ? pstNome(vicino) : null, coda: null, registratoAt: null,
        inStrada: !dentro, avvicinamentoMin: g.spostDa ? pstMinDa(g.spostDa) : null,
        distanzaM: tratto, occPos: buona ? { lat: pstPos.lat, lng: pstPos.lng, acc: pstPos.acc||null } : null }));
      if(vicino) showToast(`Occupato · vicino a ${pstNome(vicino)}`);
      else if(!buona){
        showToast('Occupato · aspetto un GPS più preciso…');
        // Il GPS appena acceso spesso è impreciso: riprovo per un minuto e, appena la posizione è buona,
        // assegno il posteggio vicino alla corsa ancora in corso.
        let tentativi = 0;
        const riprova = ()=>{
          const A = pstLive();
          if(A.stato!=='occupato' || A.registratoAt || A.postId || A.occupatoAt!==occAt || ++tentativi > 6) return;
          pstLocalizza(ok2=>{
            const B = pstLive();
            if(B.stato!=='occupato' || B.postId || B.occupatoAt!==occAt) return;
            if(ok2 && pstPos && (pstPos.acc==null || pstPos.acc <= 500)){
              const w = pstVicino();
              const p2 = w && w.d <= 2000 ? w.p : null;
              pstSalvaLive(Object.assign({}, B, { postId: p2 ? p2.id : null, nome: p2 ? pstNome(p2) : null, inStrada: !(w && w.dentro),
                occPos: { lat: pstPos.lat, lng: pstPos.lng, acc: pstPos.acc||null } }));
              if(p2) showToast(`Occupato · vicino a ${pstNome(p2)}`);
            } else setTimeout(riprova, 10000);
          }, true);
        };
        setTimeout(riprova, 5000);
      }
    };
    pstLocalizza(fai, true);
  }
  function pstAnnullaOccupato(){
    const L = pstLive();
    if(L.registratoAt) pstSalvaLive(Object.assign({}, L, { stato:'coda', occupatoAt:null }));
    else pstSalvaLive(Object.assign(pstGiro(L), { stato:'libero' }));
  }
  // Chiamata quando salvo una NUOVA corsa: se ero occupato la collego al posteggio; in ogni caso torno libero.
  function chiudiCorsaPosteggio(entry){
    const L = pstLive();
    const ora = new Date().toISOString();
    if(L.stato==='occupato'){
      entry.pst = {
        id: L.postId||null, nome: L.nome||null, coda: L.codaIniziale||L.coda||null,
        attesaMin: L.registratoAt ? Math.max(0, Math.round((new Date(L.occupatoAt) - new Date(L.registratoAt))/60000)) : null,
        corsaMin: pstMinDa(L.occupatoAt),
        avvicinamentoMin: L.avvicinamentoMin!=null ? L.avvicinamentoMin : null,
        distanzaM: L.distanzaM!=null ? L.distanzaM : null,
        distTotM: L.liberoPos ? (L.distTotM||0) : null,
        vuotoMin: L.liberoDa ? Math.max(0, Math.round((new Date(L.occupatoAt) - new Date(L.liberoDa))/60000)) : null,
        cambi: L.cambi||0, attesaPersaMin: L.attesaPersaMin||0,
        inStrada: !!L.inStrada, occPos: L.occPos||null
      };
    }
    state.posteggioLive = { stato:'libero', liberoDa: ora };
    // Segno dove sono quando torno libero, per misurare poi quanto mi sposto a vuoto.
    pstLocalizza(ok=>{
      const Lx = state.posteggioLive;
      if(ok && Lx && Lx.stato==='libero' && Lx.liberoDa===ora && !Lx.liberoPos){
        Lx.liberoPos = { lat: pstPos.lat, lng: pstPos.lng };
        saveState();
      }
    }, true);
  }

  let pstGiorno = null;
  function renderPosteggiStrip(container, day){
    pstGiorno = day || null;
    pstWrap = document.createElement('div');
    container.appendChild(pstWrap);
    pstDisegna();
    const L = pstLive();
    if(L.stato!=='occupato' && (!pstPos || Date.now()-pstPos.at > 60000)) pstLocalizza(ok=>{ if(ok) pstDisegna(); });
  }
  let pstFiltro = '';
  function pstNorm(t){ return String(t||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''); }
  function pstApplicaFiltro(){
    const f = pstNorm(pstFiltro).trim();
    let visibili = 0;
    pstWrap.querySelectorAll('.pst-riga').forEach(r=>{ const ok = !f || r.dataset.cerca.includes(f); r.style.display = ok ? 'flex' : 'none'; if(ok) visibili++; });
    const n = document.getElementById('pstNessuno'); if(n) n.style.display = visibili ? 'none' : 'block';
  }
  function pstDisegna(){
    if(!pstWrap || !pstWrap.isConnected) return;
    // Mentre scrivo nella ricerca non ridisegno, se no perderei il cursore.
    if(document.activeElement && (document.activeElement.id==='pstCerca' || document.activeElement.classList.contains('pst-ora'))) return;
    const L = pstLive();
    const v = pstVicino();
    let html = '';
    if(L.stato==='occupato'){
      const titolo = L.registratoAt ? `${escapeHtml(L.nome||'')}` : (L.nome ? `Per strada <small>· zona ${escapeHtml(L.nome)}</small>` : 'Presa per strada');
      html = `<div class="pst-strip occ">
        <button class="pst-name" data-a="orari" aria-label="Correggi gli orari"><span class="pst-k" style="white-space:nowrap;">Occupato · ${pstMinDa(L.occupatoAt)} min</span><span class="pst-v">${titolo} <small>${pstOrariAperto?'▴':'▾'}</small></span></button>
        <button class="pst-btn ghost" data-a="annulla" aria-label="Annulla: occupato premuto per sbaglio">annulla</button>
        <button class="pst-btn" data-a="bidone" style="background:var(--surface); border:1px solid var(--red-line); color:var(--red);">Bidone</button>
      </div>`;
    } else if(L.stato==='coda'){
      html = `<div class="pst-strip coda">
        <button class="pst-name" data-a="menu" aria-label="Apri menu posteggi"><span class="pst-top"><span class="pst-k"><i class="pst-dot"></i>In coda · ${pstMinDa(L.registratoAt)} min</span>${L.liberoDa?`<span class="pst-vuoto">A vuoto ${pstMinDa(L.liberoDa)}′</span>`:''}</span><span class="pst-v">${escapeHtml(L.nome||'')} <small>${pstMenuAperto?'▴':'▾'}</small></span></button>
        <div class="pst-coda"><button data-a="meno" aria-label="Avanzo in coda">−</button><span>${L.coda||1}°</span><button data-a="piu" aria-label="Indietro in coda">+</button></div>
        <button class="pst-btn esci" data-a="esci" aria-label="Esco dal posteggio senza corsa">Esci</button>
        <button class="pst-btn occ" data-a="occupato">Occupato</button>
      </div>`;
    } else if(v && v.dentro){
      html = `<div class="pst-strip">
        <button class="pst-name" data-a="menu" aria-label="Apri menu posteggi"><span class="pst-k">Sei qui · libero${v.quanti>1?` · ${v.quanti} posteggi qui, tocca per scegliere`:''}</span><span class="pst-v">${escapeHtml(pstNome(v.p))} <small>${pstMenuAperto?'▴':'▾'}</small></span></button>
        <div class="pst-coda"><button data-a="bmeno" aria-label="Meno">−</button><span>${pstCodaBozza}°</span><button data-a="bpiu" aria-label="Più">+</button></div>
        <button class="pst-btn reg" data-a="registra">Registra</button>
      </div>`;
    } else {
      // Il tempo a vuoto si conta solo con il turno in corso (non in pausa, non a turno chiuso).
      const turno = pstGiorno && pstGiorno.shiftStart && !pstGiorno.shiftEnd;
      const inPausa = turno && pstGiorno.pauseStart;
      if(!turno && L.liberoDa){
        // Conteggio rimasto acceso da un turno già chiuso: lo spengo.
        state.posteggioLive = { stato:'libero', liberoDa:null };
        saveState();
      }
      const da = !turno ? ' · turno chiuso' : (inPausa ? ' · turno in pausa' : (L.liberoDa ? ` · a vuoto da ${pstMinDa(L.liberoDa)} min` : ''));
      html = `<div class="pst-strip">
        <button class="pst-name" data-a="menu" aria-label="Apri menu posteggi"><span class="pst-k">Libero${da}</span><span class="pst-v">Scegli posteggio <small>${pstMenuAperto?'▴':'▾'}</small></span></button>
        <button class="pst-btn occ" data-a="occupato">Occupato</button>
      </div>`;
    }
    if(L.stato==='occupato' && pstOrariAperto) html += `<div class="pst-menu">${pstOrariHtml(L)}</div>`;
    if(L.stato!=='occupato') pstOrariAperto = false;
    if(pstMenuAperto && L.stato!=='occupato') html += pstMenuHtml(L, v);
    pstWrap.innerHTML = html;
    pstWrap.querySelectorAll('[data-a]').forEach(b=> b.addEventListener('click', ()=> pstAzione(b.dataset.a, b)));
    const cerca = document.getElementById('pstCerca');
    if(cerca){ cerca.addEventListener('input', ()=>{ pstFiltro = cerca.value; pstApplicaFiltro(); }); pstApplicaFiltro(); }
  }
  function pstHM(iso){ const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
  // "HH:MM" -> data: oggi, o ieri se l'ora è ancora nel futuro (turno a cavallo della mezzanotte).
  function pstDaHM(hm){
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hm||'').trim()); if(!m) return null;
    const d = new Date(); d.setHours(+m[1], +m[2], 0, 0);
    if(d.getTime() > Date.now() + 60000) d.setDate(d.getDate()-1);
    return d;
  }
  function pstOrariHtml(L){
    const campo = (id, iso, etich) => `<label style="display:flex; align-items:center; justify-content:space-between; gap:10px; font-size:14px; color:var(--ink);">${etich}
      <input type="time" class="pst-ora" id="${id}" value="${pstHM(iso)}" style="width:auto; flex:0 0 auto; font-size:17px; padding:6px 10px; border-radius:10px; border:1px solid var(--border); background:var(--surface-2); color:var(--ink);"></label>`;
    return `<div class="pst-form">
      <div class="pst-mh" style="padding:0;">Ti sei registrato tardi? Correggi l'ora</div>
      ${L.registratoAt ? campo('pstOraArrivo', L.registratoAt, 'Arrivato al posteggio alle') : ''}
      ${L.stato==='occupato' ? campo('pstOraOcc', L.occupatoAt, 'Occupato dalle') : ''}
      <div class="riga"><button data-a="salvaorari" style="background:var(--blue); border:none; color:#fff;">Salva orario</button></div>
    </div>`;
  }
  async function pstSalvaOrari(){
    const L = pstLive();
    const ora = Date.now();
    const nuovo = {};
    const ia = document.getElementById('pstOraArrivo'), io = document.getElementById('pstOraOcc');
    if(ia){ const d = pstDaHM(ia.value); if(!d){ showToast('Ora di arrivo non valida'); return; } nuovo.registratoAt = d.getTime(); }
    if(io){ const d = pstDaHM(io.value); if(!d){ showToast('Ora di occupato non valida'); return; } nuovo.occupatoAt = d.getTime(); }
    const arr = nuovo.registratoAt, occ = nuovo.occupatoAt;
    if(arr!=null && ora - arr > 8*3600000){ showToast('Massimo 8 ore indietro'); return; }
    if(arr!=null && occ!=null && occ < arr){ showToast("L'occupato non può essere prima dell'arrivo"); return; }
    if(occ!=null && occ > ora){ showToast("L'ora non può essere nel futuro"); return; }
    const agg = { orarioCorretto:true };
    if(arr!=null){
      agg.registratoAt = new Date(arr).toISOString();
      // Il tragitto fino al posteggio finisce quando sono arrivato davvero.
      const parti = L.spostDa || L.liberoDa;
      if(parti) agg.avvicinamentoMin = Math.max(0, Math.round((arr - new Date(parti).getTime())/60000));
    }
    if(occ!=null) agg.occupatoAt = new Date(occ).toISOString();
    if(document.activeElement && document.activeElement.blur) document.activeElement.blur();
    pstOrariAperto = false; pstMenuAperto = false;
    await pstSalvaLive(Object.assign({}, L, agg));
    showToast('Orario corretto');
  }
  function pstMenuHtml(L, v){
    const lista = (state.posteggi||[]).map(p=>({ p, d: pstPos ? pstDistanza(pstPos, p) : null, s: pstStats(p.id) }));
    lista.sort((a,b)=> pstNome(a.p).localeCompare(pstNome(b.p), 'it', { sensitivity:'base' }));
    if(pstModo==='nuovo'){
      return `<div class="pst-menu"><div class="pst-form">
        <div class="pst-mh" style="padding:0;">Salva qui un nuovo posteggio</div>
        <input type="text" id="pstNomeNuovo" placeholder="Nome (come lo chiama la tua radio)" autocomplete="off">
        <div class="pst-raggi">Area: ${[50,100,150,200].map(r=>`<button data-a="raggio" data-r="${r}" class="${r===pstRaggioNuovo?'on':''}">${r} m</button>`).join('')}</div>
        <div class="riga"><button data-a="lista" style="background:var(--surface); border:1px solid var(--border); color:var(--ink-muted);">Annulla</button>
        <button data-a="salvanuovo" style="background:var(--blue); border:none; color:#fff;">Salva e registrati</button></div>
      </div></div>`;
    }
    if(pstModo==='gestisci'){
      const righe = lista.filter(x=>x.p.id===pstModificaId).map(x=>`<div style="display:flex; flex-direction:column; gap:6px; padding:8px; border-top:1px solid var(--surface-3);">
          <input type="text" data-pid="${x.p.id}" value="${escapeHtml(pstNome(x.p))}">
          <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
            ${pstPuoModificare() ? `<label style="font-size:13px; color:var(--ink-muted);">Area
              <select data-raggio="${x.p.id}" style="font-size:16px; padding:6px; border-radius:8px; border:1px solid var(--border); background:var(--surface-2); color:var(--ink);">
                ${[50,100,150,200,300].map(r=>`<option value="${r}"${(x.p.raggio||100)===r?' selected':''}>${r} m</option>`).join('')}
              </select></label>
            <button class="pst-act" data-a="spostaqui" data-pid="${x.p.id}" style="padding:10px 6px;">Sposta qui</button>
            <button class="pst-act" data-a="elimina" data-pid="${x.p.id}" style="color:var(--red); padding:10px 6px; margin-left:auto;">Elimina</button>` : ``}
          </div></div>`).join('');
      return `<div class="pst-menu"><div class="pst-mh">Modifica posteggio</div><div class="subnote" style="padding:0 8px 6px; margin:0;">${pstPuoModificare() ? (pstComune.attivo ? 'Area, "Sposta qui" ed Elimina valgono per tutti. Il nome vale solo per te. ' : '') + '"Sposta qui" mette il centro del posteggio dove sei adesso. Le corse già registrate restano.' : 'Il nome che scrivi vale solo per te. Area, posizione ed eliminazione le cambiano gli amministratori.'}</div>${righe || '<div class="pst-mh" style="text-transform:none;">Posteggio non trovato.</div>'}
        <div class="pst-form"><div class="riga"><button data-a="lista" style="background:var(--surface); border:1px solid var(--border); color:var(--ink-muted);">Annulla</button><button data-a="salvanomi" style="background:var(--green); border:none; color:#fff;">Salva</button></div></div></div>`;
    }
    const conEuro = lista.filter(x=>x.s && x.s.euroOra!=null);
    const migliore = conEuro.length ? conEuro.reduce((a,b)=> b.s.euroOra > a.s.euroOra ? b : a) : null;
    const righe = lista.map(x=>{
      const sel = L.stato==='coda' && L.postId===x.p.id;
      const dist = x.d!=null ? ` · ${pstFmtDist(x.d)}` : '';
      const sotto = x.s ? `attesa media ${x.s.attesaMedia} min · ${x.s.n} ${x.s.n===1?'corsa':'corse'}${x.s.fascia?' in questa fascia':''}` : 'ancora nessun dato';
      const eur = x.s && x.s.euroOra!=null ? `${Math.round(x.s.euroOra)} €/h` : '—';
      return `<div class="pst-riga" data-cerca="${escapeHtml(pstNorm(pstNome(x.p)))}" style="display:flex; align-items:center;">
        <button class="pst-row${sel?' sel':''}" data-a="scegli" data-pid="${x.p.id}" style="flex:1; min-width:0;">
          <span class="a"><b>${escapeHtml(pstNome(x.p))}</b><span>${dist}</span><br><span>${sotto}</span></span>
          <span class="r${migliore && migliore.p.id===x.p.id ? ' best':''}">${eur}</span></button>
        <button class="pst-act muted" data-a="gestisci" data-pid="${x.p.id}" aria-label="Modifica ${escapeHtml(pstNome(x.p))}" style="padding:10px 8px; flex-shrink:0;">Modifica</button></div>`;
    }).join('');
    return `<div class="pst-menu">
      ${L.stato==='coda' ? pstOrariHtml(L) + '<div class="pst-sep"></div>' : ''}
      <button class="pst-act" data-a="nuovo">+ Salva qui un nuovo posteggio</button>
      <div class="pst-sep"></div>
      <div class="pst-mh">Posteggi (A–Z)</div>
      ${righe ? `<div style="position:relative; margin:2px 8px 6px;">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" style="position:absolute; left:10px; top:50%; transform:translateY(-50%); color:var(--ink-muted);"><circle cx="11" cy="11" r="7"></circle><path d="M21 21l-4.3-4.3"></path></svg>
        <input type="search" id="pstCerca" placeholder="Cerca posteggio" autocomplete="off" aria-label="Cerca posteggio" value="${escapeHtml(pstFiltro)}" style="padding-left:34px;">
      </div><div id="pstNessuno" class="pst-mh" style="display:none; text-transform:none; font-weight:500;">Nessun posteggio con questo nome.</div>` : ''}
      ${righe || '<div class="pst-mh" style="text-transform:none; font-weight:500;">Nessun posteggio salvato. Fermati al posteggio e salvalo con il tasto qui sopra.</div>'}
    </div>`;
  }
  async function pstAzione(a, el){
    const L = pstLive();
    if(a==='menu'){ pstMenuAperto = !pstMenuAperto; pstModo = 'lista'; pstFiltro = ''; pstDisegna(); if(pstMenuAperto){ pstLocalizza(ok=>{ if(ok) pstDisegna(); }); pstSyncComuni(); } return; }
    if(a==='meno' || a==='piu'){
      // Nei primi 2 minuti è una correzione della posizione di partenza; dopo scalo solo la posizione attuale
      // (nelle statistiche resta quella in cui mi sono registrato).
      const c = Math.max(1, (L.coda||1) + (a==='piu'?1:-1));
      const correzione = (pstMinDa(L.registratoTocco||L.registratoAt)||0) < 2;
      await pstSalvaLive(Object.assign({}, L, { coda:c }, correzione ? { codaIniziale:c } : {}));
      return;
    }
    if(a==='orari'){ pstOrariAperto = !pstOrariAperto; pstDisegna(); return; }
    if(a==='salvaorari'){ await pstSalvaOrari(); return; }
    if(a==='bmeno' || a==='bpiu'){ pstCodaBozza = Math.max(1, pstCodaBozza + (a==='bpiu'?1:-1)); pstDisegna(); return; }
    if(a==='registra'){ const v = pstVicino(); if(v) pstRegistra(v.p, pstCodaBozza); pstCodaBozza = 1; return; }
    if(a==='occupato'){ pstMenuAperto = false; pstOccupato(); return; }
    if(a==='annulla'){
      const ok = await askConfirm('Annulla occupato', L.registratoAt ? `Hai premuto occupato per sbaglio? Torni in coda a ${L.nome}. Se il cliente non si è presentato usa invece "Bidone".` : 'Hai premuto occupato per sbaglio? Torni libero.', 'Sì, annulla');
      if(ok) pstAnnullaOccupato();
      return;
    }
    if(a==='bidone'){
      const ok = await askConfirm('Bidone', 'Il cliente non si è presentato? Lo segno come bidone sul posteggio (senza importo, non va tra le corse) e torni libero da dove sei.', 'Segna bidone');
      if(!ok) return;
      const rec = { id: uid(), time: nowTimeStr() };
      chiudiCorsaPosteggio(rec);
      if(rec.pst) rec.pst.bidone = true;
      const key = dateKey(new Date());
      const d = ensureDay(key);
      (d.bidoni = d.bidoni || []).push(rec);
      touchDay(d);
      await saveState();
      pstDisegna();
      showToast('Bidone registrato: sei di nuovo libero');
      return;
    }
    if(a==='scegli'){ const p = (state.posteggi||[]).find(x=>x.id===el.dataset.pid); if(p) pstRegistra(p, 1); return; }
    if(a==='esci'){
      const ok = await askConfirm('Esci dal posteggio', `Esci da ${L.nome||'questo posteggio'} senza corsa? Il tempo passato in coda conta come posteggio lasciato.`, 'Esci');
      if(!ok) return;
      a = 'lascia';
    }
    if(a==='lascia'){
      pstMenuAperto = false;
      await pstEsciDalPosteggio(L, Date.now());
      return;
    }
    if(a==='nuovo'){ pstModo = 'nuovo'; pstDisegna(); pstLocalizza(); const i = document.getElementById('pstNomeNuovo'); if(i) i.focus(); return; }
    if(a==='lista'){ pstModo = 'lista'; pstDisegna(); return; }
    if(a==='gestisci'){ pstModificaId = el.dataset.pid; pstModo = 'gestisci'; pstDisegna(); return; }
    if(a==='raggio'){
      const nome = (document.getElementById('pstNomeNuovo')||{}).value || '';
      pstRaggioNuovo = parseInt(el.dataset.r,10); pstDisegna();
      const i = document.getElementById('pstNomeNuovo'); if(i) i.value = nome;
      return;
    }
    if(a==='salvanuovo'){
      const nome = ((document.getElementById('pstNomeNuovo')||{}).value || '').trim();
      if(!nome){ showToast('Scrivi il nome del posteggio'); return; }
      showToast('Prendo la posizione…');
      pstLocalizza(ok=>{
        if(!ok){ showToast('Posizione non disponibile: controlla i permessi'); return; }
        (async ()=>{
          // Doppione: sono dentro l'area di un posteggio che c'è già?
          const gia = (state.posteggi||[]).map(q=>({ q, d: pstDistanza(pstPos, q) })).filter(x=> x.d <= (x.q.raggio||100)).sort((a,b)=>a.d-b.d)[0];
          if(gia){
            const stesso = await askConfirm('Posteggio già salvato', `Sei dentro l'area di "${pstNome(gia.q)}". Premi "Sono lì" per usare quello (con il nome che hai scritto, solo per te), oppure Annulla per salvarne uno nuovo.`, 'Sono lì');
            if(stesso){
              if(nome !== gia.q.nome){ state.posteggiNomi = state.posteggiNomi || {}; state.posteggiNomi[gia.q.id] = nome; }
              pstModo = 'lista';
              pstRegistra(gia.q, 1);
              return;
            }
          }
          const p = { id: uid(), nome, lat: pstPos.lat, lng: pstPos.lng, raggio: pstRaggioNuovo, createdAt: Date.now() };
          state.posteggi = state.posteggi || [];
          state.posteggi.push(p);
          pstModo = 'lista';
          pstRegistra(p, 1);
          showToast(`Posteggio "${nome}" salvato`);
          pstSyncComuni(true);
        })();
      }, true);
      return;
    }
    if(a==='elimina'){
      const p = (state.posteggi||[]).find(x=>x.id===el.dataset.pid);
      if(!p) return;
      if(!pstPuoModificare()) return;
      const ok = await askConfirm('Elimina posteggio', `Elimino "${pstNome(p)}"${pstComune.attivo ? ' per tutti' : ''}? Le corse già registrate restano.`, 'Elimina');
      if(!ok) return;
      if(pstComune.attivo && !(await pstAggiornaComune(p.id, { eliminato:true }))) return;
      state.posteggi = state.posteggi.filter(x=>x.id!==p.id);
      (state.posteggiEliminati = state.posteggiEliminati || []).push(p.id);
      await saveState(); pstDisegna(); return;
    }
    if(a==='spostaqui'){
      const p = (state.posteggi||[]).find(x=>x.id===el.dataset.pid);
      if(!p) return;
      if(!pstPuoModificare()) return;
      const ok = await askConfirm('Sposta posteggio', `Metto il centro di "${pstNome(p)}" dove ti trovi adesso?${pstComune.attivo ? ' Vale per tutti.' : ''}`, 'Sposta qui');
      if(!ok) return;
      showToast('Prendo la posizione…');
      pstLocalizza(async riuscito=>{
        if(!riuscito){ showToast('Posizione non disponibile: controlla i permessi'); return; }
        if(pstComune.attivo && !(await pstAggiornaComune(p.id, { lat: pstPos.lat, lng: pstPos.lng }))) return;
        p.lat = pstPos.lat; p.lng = pstPos.lng;
        await saveState(); showToast(`"${pstNome(p)}" spostato qui`);
      }, true);
      return;
    }
    if(a==='salvanomi'){
      pstWrap.querySelectorAll('input[data-pid]').forEach(i=>{
        const p = (state.posteggi||[]).find(x=>x.id===i.dataset.pid);
        const n = i.value.trim();
        if(!p || !n) return;
        state.posteggiNomi = state.posteggiNomi || {};
        if(n === p.nome) delete state.posteggiNomi[p.id]; else state.posteggiNomi[p.id] = n;
      });
      for(const sel of pstWrap.querySelectorAll('select[data-raggio]')){
        const p = (state.posteggi||[]).find(x=>x.id===sel.dataset.raggio);
        const r = parseInt(sel.value,10) || 100;
        if(!p || r === (p.raggio||100) || !pstPuoModificare()) continue;
        if(pstComune.attivo && !(await pstAggiornaComune(p.id, { raggio:r }))) continue;
        p.raggio = r;
      }
      pstModo = 'lista';
      await saveState(); pstDisegna(); return;
    }
  }
  // Aggiorna i minuti della striscia ogni 30 secondi (solo se è a schermo e non sto scrivendo nel menu).
  // Se sono libero e l'app è aperta, ricontrollo anche la posizione: entrando nell'area di un posteggio la striscia me lo propone da sola.
  setInterval(()=>{
    if(!(pstWrap && pstWrap.isConnected && document.visibilityState==='visible' && pstModo==='lista')) return;
    pstDisegna();
    const st = pstLive().stato;
    if(st==='libero' && (!pstPos || Date.now()-pstPos.at > 25000)) pstLocalizza(ok=>{ if(ok) pstDisegna(); }, true);
  }, 30000);
  // In coda: controllo la posizione ogni 10 secondi, su qualsiasi pagina, finché l'app è aperta.
  setInterval(()=>{
    if(!state.settings || !state.settings.posteggiAttivi || document.visibilityState!=='visible') return;
    const st = pstLive().stato;
    if(st==='coda') pstLocalizza(ok=>{ if(ok) pstControllaUscita(); }, true);
    // Libero con la striscia a schermo: posizione aggiornata spesso, così "Sei qui" compare appena arrivo.
    else if(st==='libero' && pstWrap && pstWrap.isConnected && pstModo==='lista') pstLocalizza(ok=>{ if(ok) pstDisegna(); }, true);
  }, 10000);
  // Quando riapro l'app (torna in primo piano) aggiorno subito la posizione.
  document.addEventListener('visibilitychange', ()=>{
    if(document.visibilityState!=='visible' || !pstWrap || !pstWrap.isConnected) return;
    const st = pstLive().stato;
    if(st==='libero') pstLocalizza(ok=>{ if(ok) pstDisegna(); }, true);
    if(st==='coda') pstLocalizza(ok=>{ if(ok) pstControllaUscita(); }, true);
  });

  // ---------- Sezione "Posteggi" (menu Altro): statistiche ----------
  let pstStatPeriodo = 28, pstStatAperto = null;
  const PST_FASCE = [ ['Notte',22,6], ['Mattina presto',6,10], ['Mattina',10,14], ['Pomeriggio',14,18], ['Sera',18,22] ];
  const PST_GIORNI = ['Dom','Lun','Mar','Mer','Gio','Ven','Sab'];
  function pstCorsePeriodo(giorni){
    const limite = giorni ? Date.now() - giorni*86400000 : 0;
    const out = [];
    Object.keys(state.days||{}).forEach(k=>{
      const dt = new Date(k+'T00:00:00');
      if(dt.getTime() < limite) return;
      (state.days[k].entries||[]).forEach(e=>{ if(e.kind==='entrata' && e.pst) out.push({ e, dow: dt.getDay(), h: parseInt((e.time||'0').slice(0,2),10)||0 }); });
      // I bidoni contano come corse a 0 €: il tempo perso pesa sul posteggio.
      (state.days[k].bidoni||[]).forEach(b=>{ if(b.pst) out.push({ e: { kind:'entrata', importo:0, time:b.time, pst:b.pst }, dow: dt.getDay(), h: parseInt((b.time||'0').slice(0,2),10)||0, bidone:true }); });
    });
    return out;
  }
  function pstAggrega(lista){
    // Solo corse prese dal posteggio (registrato in coda): attesa dalla registrazione a "occupato".
    const v = lista.filter(x=> !x.e.pst.inStrada && x.e.pst.attesaMin!=null && x.e.pst.corsaMin!=null);
    if(!v.length) return null;
    const att = v.reduce((s,x)=>s+x.e.pst.attesaMin,0);
    const cor = v.reduce((s,x)=>s+x.e.pst.corsaMin,0);
    const inc = v.reduce((s,x)=>s+x.e.importo,0);
    const nVere = v.filter(x=>!x.bidone).length;
    const conCoda = v.filter(x=>x.e.pst.coda);
    const autoDavanti = conCoda.reduce((s,x)=>s+Math.max(0,x.e.pst.coda-1),0);
    const conArr = v.filter(x=>x.e.pst.avvicinamentoMin!=null);
    const arr = conArr.reduce((s,x)=>s+x.e.pst.avvicinamentoMin,0);
    const conDist = v.filter(x=>x.e.pst.distanzaM!=null);
    // €/h "con spostamento": stesse corse, ma conto anche il tempo per arrivare al posteggio.
    const totConArr = conArr.reduce((s,x)=>s+x.e.pst.avvicinamentoMin+x.e.pst.attesaMin+x.e.pst.corsaMin,0);
    const incConArr = conArr.reduce((s,x)=>s+x.e.importo,0);
    return { n:v.length, bidoni: v.filter(x=>x.bidone).length, attesa:Math.round(att/v.length), corsa:Math.round(cor/v.length), incassoMedio: nVere ? inc/nVere : 0,
      euroOra: (att+cor)>0 ? inc/((att+cor)/60) : null,
      arrivo: conArr.length ? Math.round(arr/conArr.length) : null,
      distanza: conDist.length ? conDist.reduce((s,x)=>s+x.e.pst.distanzaM,0)/conDist.length : null,
      euroOraReale: totConArr>0 ? incConArr/(totConArr/60) : null,
      minPerAuto: autoDavanti>0 ? Math.round(conCoda.reduce((s,x)=>s+x.e.pst.attesaMin,0)/autoDavanti) : null };
  }
  function pstFasciaDi(h){ return PST_FASCE.findIndex(([,da,a])=> da<a ? (h>=da && h<a) : (h>=da || h<a)); }
  function pstEuro(n){ return n==null ? '—' : `${Math.round(n)} €/h`; }

  function renderPosteggiStats(container){
    const corse = pstCorsePeriodo(pstStatPeriodo);

    const filtri = document.createElement('div'); filtri.className='card';
    filtri.innerHTML = `<h2>Periodo</h2><div style="display:flex; gap:8px; flex-wrap:wrap;">
      ${[[28,'4 settimane'],[90,'3 mesi'],[0,'Tutto']].map(([g,l])=>`<button class="chip${pstStatPeriodo===g?' active':''}" data-g="${g}">${l}</button>`).join('')}</div>`;
    filtri.querySelectorAll('[data-g]').forEach(b=> b.addEventListener('click', ()=>{ pstStatPeriodo = parseInt(b.dataset.g,10); renderMain(); }));
    container.appendChild(filtri);

    if(!corse.length){
      const c = document.createElement('div'); c.className='card';
      c.innerHTML = `<h2>Posteggi</h2><div class="empty-state">Ancora nessuna corsa registrata dai posteggi in questo periodo. Attiva la striscia in Impostazioni → Posteggi e usala per qualche turno: qui compariranno i risultati.</div>`;
      container.appendChild(c);
      return;
    }

    // Riepilogo generale
    const tot = pstAggrega(corse);
    const strada = corse.filter(x=>x.e.pst.inStrada);
    const avv = corse.filter(x=>x.e.pst.avvicinamentoMin!=null && !x.e.pst.inStrada);
    const avvMedio = avv.length ? Math.round(avv.reduce((s,x)=>s+x.e.pst.avvicinamentoMin,0)/avv.length) : null;
    const riep = document.createElement('div'); riep.className='card';
    riep.innerHTML = `<h2>Riepilogo</h2><div class="stat-grid">
      <div class="stat-box"><div class="lbl">Corse dai posteggi</div><div class="val">${tot?tot.n-tot.bidoni:0}${tot&&tot.bidoni?` <span style="font-size:13px; color:var(--red);">+${tot.bidoni} bidoni</span>`:''}</div></div>
      <div class="stat-box"><div class="lbl">Incasso all'ora</div><div class="val green">${pstEuro(tot&&tot.euroOra)}</div></div>
      <div class="stat-box"><div class="lbl">Attesa media in coda</div><div class="val">${tot?tot.attesa+' min':'—'}</div></div>
      <div class="stat-box"><div class="lbl">Tempo per arrivare</div><div class="val">${avvMedio!=null?avvMedio+' min':'—'}</div></div>
      <div class="stat-box"><div class="lbl">Corse per strada</div><div class="val">${strada.length}</div></div>
      <div class="stat-box"><div class="lbl">Incasso medio per strada</div><div class="val gold">${strada.length?fmtMoney(strada.reduce((s,x)=>s+x.e.importo,0)/strada.length)+' €':'—'}</div></div>
    </div><div class="subnote">Incasso all'ora = importo diviso (attesa in coda + durata della corsa). I bidoni contano come corse a 0 €, così il tempo perso pesa sul posteggio. Il tempo per arrivare al posteggio è contato a parte e non pesa sul posteggio.</div>`;
    container.appendChild(riep);

    // Tempo a vuoto: da quando torno libero a quando vado in occupato
    const cv = corse.filter(x=>x.e.pst.vuotoMin!=null);
    if(cv.length){
      const media = f => Math.round(cv.reduce((s,x)=>s+f(x),0)/cv.length);
      const vuoto = media(x=>x.e.pst.vuotoMin);
      const inCoda = media(x=>x.e.pst.inStrada ? 0 : (x.e.pst.attesaMin||0));
      const perse = media(x=>x.e.pst.attesaPersaMin||0);
      const spost = Math.max(0, vuoto - inCoda - perse);
      const conCambi = cv.filter(x=>(x.e.pst.cambi||0)>0).length;
      const dist = cv.filter(x=>x.e.pst.distTotM!=null);
      const distMedia = dist.length ? dist.reduce((s,x)=>s+x.e.pst.distTotM,0)/dist.length : null;
      const lontane = dist.filter(x=>x.e.pst.distTotM>3000).length;
      const pct = (a,b)=> b ? Math.round(a*100/b) : 0;
      const barra = (lbl, min, col)=> `<div style="display:flex; align-items:center; gap:8px; margin-top:6px; font-size:13px;">
          <span style="width:120px; flex-shrink:0;">${lbl}</span>
          <span style="flex:1; height:10px; background:var(--surface-3); border-radius:6px; overflow:hidden;"><span style="display:block; height:100%; width:${pct(min,vuoto)}%; background:${col};"></span></span>
          <span style="font-family:'JetBrains Mono',monospace; font-size:12.5px; width:52px; text-align:right;">${min} min</span></div>`;
      const vu = document.createElement('div'); vu.className='card';
      vu.innerHTML = `<h2>Tempo a vuoto</h2>
        <div class="stat-grid">
          <div class="stat-box"><div class="lbl">A vuoto per corsa</div><div class="val">${vuoto} min</div></div>
          <div class="stat-box"><div class="lbl">Di cui spostamenti</div><div class="val ${spost>inCoda?'red':'gold'}">${spost} min</div></div>
          <div class="stat-box"><div class="lbl">Strada a vuoto</div><div class="val">${distMedia!=null?pstFmtDist(distMedia):'—'}</div></div>
          <div class="stat-box"><div class="lbl">Cambi posteggio</div><div class="val">${pct(conCambi,cv.length)}%</div></div>
        </div>
        ${barra('Spostamenti', spost, 'var(--red)')}
        ${barra('In coda', inCoda, 'var(--green)')}
        ${barra('Posteggi lasciati', perse, 'var(--amber)')}
        <div class="subnote">Dal momento in cui torni libero a quando vai in occupato (media su ${cv.length} corse). Strada a vuoto = somma dei tratti in linea d'aria, da dove ti sei liberato ai posteggi in cui ti sei registrato.${lontane?` ${lontane} ${lontane===1?'volta':'volte'} sei andato a più di 3 km.`:''}${spost>inCoda?' Passi più tempo a spostarti che in coda: valuta posteggi più vicini.':''}</div>`;
      container.appendChild(vu);
    }

    // Classifica
    const perPost = {};
    corse.forEach(x=>{ const id = x.e.pst.id || ('nome:'+(x.e.pst.nome||'?')); (perPost[id] = perPost[id] || { nome: x.e.pst.nome || 'Senza nome', lista: [] }).lista.push(x); });
    Object.keys(perPost).forEach(id=>{ const p = (state.posteggi||[]).find(q=>q.id===id); if(p) perPost[id].nome = pstNome(p); perPost[id].agg = pstAggrega(perPost[id].lista); });
    const ordinati = Object.keys(perPost).filter(id=>perPost[id].agg).sort((a,b)=> (perPost[b].agg.euroOra||0) - (perPost[a].agg.euroOra||0));

    const cl = document.createElement('div'); cl.className='card';
    cl.innerHTML = `<h2>Classifica posteggi</h2><div class="subnote" style="margin:-6px 0 8px;">Tocca un posteggio per vedere fasce orarie e giorni.</div>`;
    if(!ordinati.length){ cl.innerHTML += `<div class="empty-state">Nessuna corsa presa da un posteggio in questo periodo (solo per strada).</div>`; }
    ordinati.forEach((id, i)=>{
      const P = perPost[id], A = P.agg, aperto = pstStatAperto===id;
      const row = document.createElement('div');
      row.style.cssText = 'border-top:1px solid var(--surface-3); padding:10px 0;';
      row.innerHTML = `<button data-id="${escapeHtml(id)}" style="display:flex; align-items:center; gap:10px; width:100%; border:none; background:none; padding:0; text-align:left; color:var(--ink); cursor:pointer; font-family:'Inter',sans-serif;">
          <span style="width:26px; height:26px; border-radius:50%; background:${i===0?'var(--green-soft)':'var(--surface-2)'}; color:${i===0?'var(--green)':'var(--ink-muted)'}; font-weight:700; font-size:13px; display:flex; align-items:center; justify-content:center; flex-shrink:0;">${i+1}</span>
          <span style="flex:1; min-width:0;"><b style="font-size:15px;">${escapeHtml(P.nome)}</b><br>
            <span style="font-size:12px; color:var(--ink-muted);">${A.n-A.bidoni} ${A.n-A.bidoni===1?'corsa':'corse'}${A.bidoni?` · <span style="color:var(--red);">${A.bidoni} ${A.bidoni===1?'bidone':'bidoni'}</span>`:''} · attesa ${A.attesa} min · corsa ${A.corsa} min${A.minPerAuto!=null?` · ~${A.minPerAuto} min per auto davanti`:''}</span>${A.arrivo!=null?`<br><span style="font-size:12px; color:${A.arrivo>A.attesa?'var(--red)':'var(--ink-muted)'};">per arrivarci ${A.arrivo} min${A.distanza!=null?` · ${pstFmtDist(A.distanza)}`:''}${A.euroOraReale!=null?` · con spostamento ${pstEuro(A.euroOraReale)}`:''}</span>`:''}</span>
          <span style="text-align:right; flex-shrink:0;"><span style="font-family:'JetBrains Mono',monospace; font-weight:700; font-size:15px; color:${i===0?'var(--green)':'var(--ink)'};">${pstEuro(A.euroOra)}</span><br>
            <span style="font-size:11.5px; color:var(--ink-muted);">media ${fmtMoney(A.incassoMedio)} €</span></span>
        </button>`;
      if(aperto){
        const det = document.createElement('div'); det.style.cssText='margin-top:10px; display:flex; flex-direction:column; gap:12px;';
        const tabella = (titolo, gruppi)=> `<div><div style="font-size:11px; font-weight:700; color:var(--ink-faint); text-transform:uppercase; letter-spacing:0.05em; margin-bottom:4px;">${titolo}</div>
          ${gruppi.map(([nome, l])=>{ const g = pstAggrega(l); return `<div class="kv-row"><span>${nome}</span><span style="font-family:'JetBrains Mono',monospace; font-size:12.5px; color:${g?'var(--ink)':'var(--ink-faint)'};">${g?`${g.n} · ${g.attesa}′ · ${pstEuro(g.euroOra)}`:'—'}</span></div>`; }).join('')}</div>`;
        const fasce = PST_FASCE.map(([nome,da,a],fi)=>[`${nome} <span style="color:var(--ink-faint)">${pad(da)}–${pad(a)}</span>`, P.lista.filter(x=>pstFasciaDi(x.h)===fi)]);
        const giorni = [1,2,3,4,5,6,0].map(d=>[PST_GIORNI[d], P.lista.filter(x=>x.dow===d)]);
        det.innerHTML = tabella('Fasce orarie (corse · attesa · €/h)', fasce) + tabella('Giorni (corse · attesa · €/h)', giorni);
        row.appendChild(det);
      }
      row.querySelector('button').addEventListener('click', ()=>{ pstStatAperto = aperto ? null : id; renderMain(); });
      cl.appendChild(row);
    });
    container.appendChild(cl);

    // Fasce orarie, tutti i posteggi insieme
    const fx = document.createElement('div'); fx.className='card';
    fx.innerHTML = `<h2>Quando conviene il posteggio</h2>` + PST_FASCE.map(([nome,da,a],fi)=>{
      const g = pstAggrega(corse.filter(x=>pstFasciaDi(x.h)===fi));
      return `<div class="kv-row"><span>${nome} <span style="color:var(--ink-faint)">${pad(da)}–${pad(a)}</span></span><span style="font-family:'JetBrains Mono',monospace; font-size:12.5px; color:${g?'var(--ink)':'var(--ink-faint)'};">${g?`${g.n} · attesa ${g.attesa}′ · ${pstEuro(g.euroOra)}`:'—'}</span></div>`;
    }).join('') + `<div class="subnote">Per ogni fascia: numero di corse · attesa media in coda · incasso all'ora.</div>`;
    container.appendChild(fx);
  }

  let eventiCardAperta = null; // giorno con la tendina eventi aperta (chiusa di default)
