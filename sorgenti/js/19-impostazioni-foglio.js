  // ---------- Settings sheet ----------
  // ---------- Registro corrispettivi header sheet ----------
  const overlayReg = document.getElementById('overlayRegistro');
  let regIntestazione = true;
  function syncRegIntestChips(){
    document.querySelectorAll('#regIntestChips .chip').forEach(c=>c.classList.toggle('active', (c.dataset.intest==='si')===regIntestazione));
  }
  document.querySelectorAll('#regIntestChips .chip').forEach(chip=>{
    chip.addEventListener('click', ()=>{ regIntestazione = chip.dataset.intest==='si'; syncRegIntestChips(); });
  });
  function openRegistroSheet(){
    const r = state.settings.registro;
    document.getElementById('regConducente').value = r.conducente;
    document.getElementById('regIndirizzo').value = r.indirizzo;
    document.getElementById('regCitta').value = r.citta;
    document.getElementById('regCodUtente').value = r.codUtente;
    document.getElementById('regFirma').value = r.firma || '';
    document.getElementById('regFoglio').value = r.foglioGen2026 || '';
    document.getElementById('regVettura1').value = r.vettura1;
    document.getElementById('regTarga1').value = r.targa1;
    document.getElementById('regCiv1').value = r.civ1;
    document.getElementById('regAlim1').value = r.alim1;
    document.getElementById('regVettura2').value = r.vettura2;
    document.getElementById('regTarga2').value = r.targa2;
    document.getElementById('regCiv2').value = r.civ2;
    document.getElementById('regAlim2').value = r.alim2;
    regIntestazione = r.intestazione !== false;
    syncRegIntestChips();
    overlayReg.classList.add('show');
  }
  document.getElementById('closeSheetReg').addEventListener('click', ()=>overlayReg.classList.remove('show'));
  overlayReg.addEventListener('click', (e)=>{ if(e.target===overlayReg) overlayReg.classList.remove('show'); });
  document.getElementById('saveRegistro').addEventListener('click', async ()=>{
    state.settings.registro = {
      conducente: document.getElementById('regConducente').value.trim(),
      indirizzo: document.getElementById('regIndirizzo').value.trim(),
      citta: document.getElementById('regCitta').value.trim(),
      codUtente: document.getElementById('regCodUtente').value.trim(),
      firma: document.getElementById('regFirma').value.trim(),
      foglioGen2026: document.getElementById('regFoglio').value.replace(/\D/g, ''),
      vettura1: document.getElementById('regVettura1').value.trim(),
      targa1: document.getElementById('regTarga1').value.trim(),
      civ1: document.getElementById('regCiv1').value.trim(),
      alim1: document.getElementById('regAlim1').value.trim(),
      vettura2: document.getElementById('regVettura2').value.trim(),
      targa2: document.getElementById('regTarga2').value.trim(),
      civ2: document.getElementById('regCiv2').value.trim(),
      alim2: document.getElementById('regAlim2').value.trim(),
      intestazione: regIntestazione
    };
    await saveState();
    overlayReg.classList.remove('show');
    showToast('Intestazione salvata');
  });

  const overlaySet = document.getElementById('overlaySettings');
  function buildMethodToggles(){
    const wrap = document.getElementById('methodToggles');
    wrap.innerHTML='';
    METODI.filter(metodoAttivo).forEach(m=>{
      const row = document.createElement('div'); row.className='method-toggle-row';
      row.innerHTML = `<span class="name">${METODO_LABEL[m]}</span>
        <label class="switch"><input type="checkbox" data-m="${m}" ${state.settings.tracciato[m]?'checked':''}><span class="track"></span><span class="thumb"></span></label>`;
      wrap.appendChild(row);
    });
  }
  // Trova i giorni con la firma esatta della contaminazione del vecchio bug: "km inizio" presente,
  // "km fine" assente, e NESSUN'ALTRA attività reale (niente turno, niente corse, niente spese).
  // Esclude sempre oggi, per non toccare mai un turno eventualmente in corso.
  // Giorni in cui si è lavorato davvero (turno e/o corse registrate) ma manca il km finale:
  // il chilometraggio di quella giornata non viene conteggiato da nessuna parte e il totale
  // annuale risulta più basso del reale, senza che nulla lo segnali.
  function trovaKmFineMancante(){
    const todayKey = dateKey(new Date());
    const incompleti = [];
    Object.keys(state.days).forEach(k=>{
      if(k===todayKey) return;
      const d = state.days[k];
      // Conta solo i giorni in cui il km iniziale c'è ma manca quello finale: sono quelli che restano
      // davvero fuori dai totali. Non contano i giorni con sole spese, né i giorni in cui i km non
      // erano proprio segnati (nessun km iniziale: es. i primi mesi, prima di usare il contachilometri).
      const corse = (d.entries||[]).some(e=> e && e.kind === 'entrata');
      const haLavorato = !!d.shiftStart || !!d.shiftEnd || corse;
      if(haLavorato && typeof d.kmStart==='number' && typeof d.kmEnd!=='number'){
        incompleti.push(k);
      }
    });
    return incompleti.sort();
  }
  function renderKmFineMancanteStatus(){
    const box = document.getElementById('kmFineMancanteStatus');
    if(!box) return;
    const list = trovaKmFineMancante();
    if(list.length===0){
      box.textContent = 'Nessun giorno lavorato risulta senza km finale.';
      box.style.color = '';
    } else {
      const annoOra = String(new Date().getFullYear());
      const date = list.map(k=>{ const [a,m,g] = k.split('-'); return a===annoOra ? `${g}/${m}` : `${g}/${m}/${a}`; }).join(', ');
      box.textContent = `${list.length} giorni lavorati senza km finale: ${date}. I chilometri di queste giornate non entrano nei totali — aprili e completa il km fine.`;
      box.style.color = 'var(--red, #c4453b)';
    }
  }
  function trovaKmOrfani(){
    const todayKey = dateKey(new Date());
    const orfani = [];
    Object.keys(state.days).forEach(k=>{
      if(k===todayKey) return;
      const d = state.days[k];
      if(typeof d.kmStart==='number' && typeof d.kmEnd!=='number' &&
         !d.shiftStart && !d.shiftEnd && (!d.entries || d.entries.length===0)){
        orfani.push(k);
      }
    });
    return orfani.sort();
  }
  function renderKmOrfaniStatus(){
    const box = document.getElementById('kmOrfaniStatus');
    const btn = document.getElementById('pulisciKmOrfaniBtn');
    const orfani = trovaKmOrfani();
    if(orfani.length===0){
      box.textContent = 'Tutto pulito: non ci sono km senza turno. È già salvato, non serve premere altro.';
      btn.disabled = true; btn.style.opacity = '0.6'; btn.textContent = '✓ Già pulito';
    } else {
      box.textContent = `${orfani.length} giorni con km inizio ma nessuna attività reale (dal ${orfani[0].split('-').reverse().join('/')} al ${orfani[orfani.length-1].split('-').reverse().join('/')}).`;
      btn.disabled = false; btn.style.opacity = '1'; btn.textContent = '🧹 Ripulisci km senza turno';
    }
  }
  document.getElementById('pulisciKmOrfaniBtn').addEventListener('click', async ()=>{
    const orfani = trovaKmOrfani();
    if(orfani.length===0) return;
    const ok = await askConfirm(
      'Ripulire i km orfani?',
      `Verrà svuotato solo il campo "km inizio" su ${orfani.length} giorni senza turno, corse o spese registrate. Non tocca nessun altro dato.`,
      'Ripulisci'
    );
    if(!ok) return;
    // Col timbro "modificato adesso": se no un altro telefono con la copia vecchia rimanda su i km appena tolti.
    orfani.forEach(k=>{ state.days[k].kmStart = null; delete state.days[k].kmStartAuto; touchDay(state.days[k]); });
    await saveState();
    renderKmOrfaniStatus();
    renderKmFineMancanteStatus();
    showToast(`Ripuliti ${orfani.length} giorni e salvati: non serve premere altro`);
  });

  // Trova voci (corse/spese) identiche nello stesso giorno: stesso tipo/categoria, metodo, importo
  // e orario. Non elimina nulla in automatico: mostra i gruppi e lascia scegliere quali copie togliere.
  function trovaDoppioni(){
    const gruppi = [];
    Object.keys(state.days).forEach(dayKey=>{
      const day = state.days[dayKey];
      if(!day.entries || day.entries.length<2) return;
      const bySig = {};
      day.entries.forEach(e=>{
        const cat = e.kind==='spesa' ? (e.sottocategoria||e.tipo||'') : (e.tipo||'');
        const sig = [e.kind, cat, e.metodo, e.importo, e.time||''].join('|');
        (bySig[sig] = bySig[sig]||[]).push(e);
      });
      Object.values(bySig).forEach(list=>{ if(list.length>1) gruppi.push({ dayKey, entries:list }); });
    });
    return gruppi;
  }
  let doppioniSelezionati = new Set();
  function renderDoppioniLista(){
    const box = document.getElementById('doppioniLista');
    const status = document.getElementById('doppioniStatus');
    const gruppi = trovaDoppioni();
    box.innerHTML = '';
    doppioniSelezionati.clear();
    if(gruppi.length===0){
      status.textContent = 'Nessun doppione trovato.';
      return;
    }
    const totaleVoci = gruppi.reduce((s,g)=>s+g.entries.length,0);
    status.textContent = `${gruppi.length} gruppi di doppioni trovati (${totaleVoci} voci in totale). Sotto ogni gruppo scegli quali copie eliminare: di default tengo la prima e spunto le altre.`;
    gruppi.forEach(g=>{
      const wrap = document.createElement('div');
      wrap.style.cssText = 'border:1px solid var(--border); border-radius:9px; padding:10px; margin-bottom:10px; background:var(--surface-2);';
      const first = g.entries[0];
      const cat = first.kind==='spesa' ? (CATEGORIA_LABEL[first.sottocategoria||first.tipo]||first.sottocategoria||first.tipo||'') : (TIPOLOGIA_FULL[first.tipo]||first.tipo||'');
      const label = `${fmtDataIt(g.dayKey)} · ${first.time||'—'} · ${first.kind==='spesa'?'Spesa':'Entrata'} ${cat} · ${lblMetodo(first.metodo, g.dayKey)} · ${fmtMoney(first.importo)} €`;
      wrap.innerHTML = `<div style="font-weight:600; font-size:13.5px; margin-bottom:8px;">${escapeHtml(label)} <span style="color:var(--ink-faint); font-weight:400;">(${g.entries.length} copie)</span></div>`;
      g.entries.forEach((e, idx)=>{
        const row = document.createElement('label');
        row.style.cssText = 'display:flex; align-items:center; gap:8px; padding:4px 0; cursor:pointer; font-size:12.5px;';
        const daEliminare = idx>0;
        if(daEliminare) doppioniSelezionati.add(e.id);
        row.innerHTML = `<input type="checkbox" ${daEliminare?'checked':''} style="width:18px; height:18px; flex:none; accent-color:var(--red);"><span>Copia ${idx+1}${idx===0?' — verrà mantenuta di default' : ' — verrà eliminata'} <span style="color:var(--ink-faint);">(id ${escapeHtml(String(e.id).slice(0,8))}…)</span></span>`;
        row.querySelector('input').addEventListener('change', (ev)=>{
          if(ev.target.checked) doppioniSelezionati.add(e.id); else doppioniSelezionati.delete(e.id);
        });
        wrap.appendChild(row);
      });
      box.appendChild(wrap);
    });
    const confermaBtn = document.createElement('button');
    confermaBtn.className = 'save-btn';
    confermaBtn.style.cssText = 'background:var(--red-soft); color:var(--red); border:1px solid var(--red-line); margin-top:6px;';
    confermaBtn.textContent = '🗑 Elimina le copie selezionate';
    confermaBtn.addEventListener('click', async ()=>{
      if(doppioniSelezionati.size===0){ showToast('Nessuna copia selezionata'); return; }
      const ok = await askConfirm(
        'Eliminare i doppioni selezionati?',
        `Verranno eliminate ${doppioniSelezionati.size} voci duplicate. L'operazione non è reversibile.`,
        'Elimina'
      );
      if(!ok) return;
      let rimosse = 0;
      Object.keys(state.days).forEach(dayKey=>{
        const day = state.days[dayKey];
        if(!day.entries) return;
        const prima = day.entries.length;
        segnaVociEliminate(day.entries.filter(e=>doppioniSelezionati.has(e.id)).map(e=>e.id));
        day.entries = day.entries.filter(e=>!doppioniSelezionati.has(e.id));
        rimosse += prima - day.entries.length;
      });
      await saveState();
      showToast(`Eliminate ${rimosse} voci duplicate`);
      renderDoppioniLista();
    });
    box.appendChild(confermaBtn);
  }
  document.getElementById('trovaDoppioniBtn').addEventListener('click', renderDoppioniLista);

  // Elenco delle percentuali, ricostruito dal vivo mentre si cambia radio o app (prima di salvare).
  function radioFormLetta(){
    const radio = document.getElementById('setRadio').value;
    const app = {}; document.querySelectorAll('#radioSection input[data-app]').forEach(cb=> app[cb.dataset.app]=cb.checked);
    return { radio, app };
  }
  function renderPctList(){
    const f = radioFormLetta();
    const conf = RADIO_CONF[f.radio] || RADIO_CONF['4040'];
    const nomi = Object.assign({}, METODO_LABEL, { app: conf.app, buoni: conf.buoni });
    const metodi = METODI.filter(m=> !METODI_BASE.includes(m) && (APP_ESTERNE.includes(m) ? f.app[m] : conf.metodi.includes(m)));
    const oggi = dateKey(new Date());
    const box = document.getElementById('pctList');
    const vecchi = {}; box.querySelectorAll('input[data-pct]').forEach(i=> vecchi[i.dataset.pct]=i.value);
    box.innerHTML = metodi.map(m=>{
      const v = vecchi[m]!=null ? vecchi[m] : String(pctPer(m, oggi)).replace('.',',');
      const dal = pctDal(m, oggi);
      const dalTxt = dal && dal>'2000-01-01' ? `<br><span class="subnote" style="font-size:11.5px;">in vigore dal ${fmtDataIt(dal)}</span>` : '';
      return `<div class="method-toggle-row"><span class="name">${escapeHtml(nomi[m]||m)}${dalTxt}</span>
        <span style="display:flex; align-items:center; gap:6px;"><input type="text" inputmode="decimal" data-pct="${m}" value="${escapeHtml(v)}" style="width:70px; text-align:right; padding:8px 10px; border-radius:10px; border:1px solid var(--border); background:var(--surface-2); color:var(--ink); font-size:15px;"><span>%</span></span></div>`;
    }).join('') || '<div class="subnote">Nessun metodo con percentuale.</div>';
  }
  function aggiornaRadioDa(){
    const cambia = document.getElementById('setRadio').value !== (state.settings.radio||'4040');
    document.getElementById('radioDaBox').style.display = cambia ? '' : 'none';
    const q = document.getElementById('setRadioDa').value;
    document.getElementById('setRadioDaData').style.display = q==='data' ? '' : 'none';
    document.getElementById('radioDaSpiega').textContent = q==='sempre'
      ? 'Tutte le corse, anche quelle passate, prendono il nome della nuova radio. Da usare la prima volta, se sei sempre stato in questa radio.'
      : 'Le corse fino al giorno prima restano col nome della radio di prima; da quel giorno in poi prendono il nome della nuova.';
  }
  function radioStoricoTesto(){
    const st = (state.settings.radioStorico||[]).slice().sort((a,b)=> a.da.localeCompare(b.da));
    if(st.length<2) return '';
    return 'Finora: ' + st.map(x=> (x.da<='2000-01-01' ? 'all\'inizio ' : 'dal '+fmtDataIt(x.da)+' ') + x.radio).join(', ') + '.';
  }
  document.getElementById('setRadio').addEventListener('change', ()=>{ renderPctList(); aggiornaRadioDa(); });
  document.getElementById('setRadioDa').addEventListener('change', aggiornaRadioDa);
  document.getElementById('setRadioDaData').addEventListener('change', ()=>{});
  document.querySelectorAll('#radioSection input[data-app]').forEach(cb=> cb.addEventListener('change', renderPctList));

  // Come lavori: singolo, con collaboratore o impresa familiare. Si salva con "Salva impostazioni".
  let formaScelta = 'singolo';
  const formaAttuale = ()=> formaAttivita(new Date().getFullYear()).tipo;
  function mostraForma(){
    document.querySelectorAll('#setForma button').forEach(b=> b.classList.toggle('active', b.dataset.f===formaScelta));
    document.getElementById('setFormaSpiega').textContent = {
      singolo: 'In Tasse vedi solo i tuoi conti.',
      collaboratore: 'In Tasse vedi i tuoi conti, con in più l\'INPS del collaboratore.',
      familiare: 'In Tasse vedi la divisione tra te e il familiare, e quanto paga ognuno.'
    }[formaScelta];
    const cambia = formaScelta !== formaAttuale();
    document.getElementById('setFormaDaBox').style.display = cambia && formaAnni().length > 1 ? '' : 'none';
    const da = parseInt(document.getElementById('setFormaDa').value, 10);
    document.getElementById('setFormaDaNota').textContent = `Vale dal ${da} in poi, finché non la cambi tu.` + (da > Math.min(...formaAnni()) ? ' Gli anni prima restano com\'erano.' : '');
  }
  function apriForma(){
    formaScelta = formaAttuale();
    const anni = formaAnni();
    const sel = document.getElementById('setFormaDa');
    sel.innerHTML = anni.map(a=> `<option value="${a}">Dal ${a}</option>`).join('');
    // La prima volta vale da sempre; poi, di norma, dall'anno in corso.
    sel.value = String(formaMaiScelta() ? anni[anni.length-1] : anni[0]);
    mostraForma();
  }
  function salvaFormaImpostazioni(){
    if(formaScelta !== formaAttuale()) impostaForma(formaScelta, parseInt(document.getElementById('setFormaDa').value, 10));
  }
  document.querySelectorAll('#setForma button').forEach(b=> b.addEventListener('click', ()=>{ formaScelta = b.dataset.f; mostraForma(); }));
  document.getElementById('setFormaDa').addEventListener('change', mostraForma);

  function openSettingsSheet(){
    buildMethodToggles();
    apriForma();
    document.getElementById('setRadio').value = state.settings.radio || '4040';
    document.getElementById('setRadioDa').value = 'oggi';
    document.getElementById('setRadioDaData').value = dateKey(new Date());
    document.getElementById('radioStoricoTxt').textContent = radioStoricoTesto();
    aggiornaRadioDa();
    document.querySelectorAll('#radioSection input[data-app]').forEach(cb=> cb.checked = !!(state.settings.appEsterne||{})[cb.dataset.app]);
    document.getElementById('pctList').innerHTML = '';
    renderPctList();
    renderKmOrfaniStatus();
    renderKmFineMancanteStatus();
    document.getElementById('setCoeff').value = state.settings.coeffRedditivita;
    document.getElementById('setSostitutiva').value = state.settings.aliquotaSostitutiva;
    document.getElementById('setVantaggio5').checked = state.settings.regimeVantaggio5;
    document.getElementById('setGestione').value = state.settings.inpsGestione;
    document.getElementById('setFisso').value = state.settings.inpsFisso;
    document.getElementById('setMinimale').value = state.settings.inpsMinimale;
    document.getElementById('setAliquotaEcc').value = state.settings.inpsAliquotaEcc;
    document.getElementById('setRiduzione').checked = state.settings.inpsRiduzione35;
    document.getElementById('setFranchigia').value = state.settings.franchigiaMediche;
    document.getElementById('setDetrMed').value = state.settings.detrMedichePerc;
    document.getElementById('setAddRegAttiva').checked = state.settings.addRegionaleAttiva;
    document.getElementById('setAddRegPerc').value = state.settings.addRegionalePerc;
    document.getElementById('setCamerale').value = state.settings.dirittoCamerale;
    document.getElementById('setTurnoNotturno').checked = state.settings.turnoNotturnoManuale;
    document.getElementById('setPosteggiAttivi').checked = !!state.settings.posteggiAttivi;
    document.getElementById('setZoomAbilitato').checked = !!state.settings.zoomAbilitato;
    document.getElementById('setScanNome').value = state.settings.scanAnagrafica.nome;
    document.getElementById('setScanSigla').value = state.settings.scanAnagrafica.sigla;
    document.getElementById('setScanSeriale').value = state.settings.scanAnagrafica.seriale;
    document.getElementById('setScanIban').value = state.settings.scanAnagrafica.iban;
    const accSec = document.getElementById('accountSection');
    if(cloudOn() && currentUser){
      document.getElementById('accountEmail').textContent = 'Accesso come ' + (currentUser.email || '—');
      accSec.style.display = '';
      controlloCloud();
      document.getElementById('vocaleSection').style.display = '';
      vocaleStato();
    } else {
      accSec.style.display = 'none';
      document.getElementById('vocaleSection').style.display = 'none';
    }
    renderRicorrentiList();
    overlaySet.classList.add('show');
  }
  function renderRicorrentiList(){
    const box = document.getElementById('ricorrentiListBox');
    const list = state.speseRicorrenti||[];
    if(list.length===0){
      box.innerHTML = `<div class="subnote">Nessuna spesa ricorrente ancora. Puoi crearne una spuntando "Spesa ricorrente" quando aggiungi una spesa.</div>`;
      return;
    }
    box.innerHTML = '';
    [...list].sort((a,b)=> b.createdAt-a.createdAt).forEach(r=>{
      const row = document.createElement('div');
      row.style.cssText = 'display:flex; justify-content:space-between; align-items:center; gap:10px; padding:10px 0; border-bottom:1px solid var(--border);';
      const label = CATEGORIA_LABEL[r.sottocategoria] || r.sottocategoria || 'Spesa';
      const metodoLbl = METODO_LABEL[r.metodo] || r.metodo;
      const info = document.createElement('div');
      info.innerHTML = `<div style="font-weight:600; font-size:14px; color:var(--ink);">${escapeHtml(label)} · ${fmtMoney(r.importo)} €/mese</div>
        <div class="subnote" style="margin-top:2px;">${metodoLbl} · giorno ${r.giorno} · dal ${meseLabel(r.meseInizio)}${!r.attiva?' · <b>disattivata</b>':''}</div>`;
      const toggle = document.createElement('input');
      toggle.type='checkbox'; toggle.checked = !!r.attiva;
      toggle.style.cssText = 'width:22px; height:22px; flex:none; accent-color:var(--amber-line); cursor:pointer;';
      toggle.addEventListener('click', async (ev)=>{
        ev.stopPropagation();
        if(r.attiva){
          const ok = await askConfirm('Disattivare la ricorrenza?', 'I mesi già generati restano invariati. Da qui in avanti non verrà più creata automaticamente.', 'Disattiva');
          if(!ok){ toggle.checked = true; return; }
          r.attiva = false;
        } else {
          r.attiva = true;
          // riprende a generare dal mese successivo all'ultima generazione, senza saltare mesi non ancora arrivati
        }
        await saveState();
        if(generaSpeseRicorrenti()) await saveState();
        renderRicorrentiList();
        renderMain();
      });
      row.appendChild(info);
      row.appendChild(toggle);
      const delBtn = document.createElement('button');
      delBtn.textContent = '🗑'; delBtn.title = 'Elimina definizione';
      delBtn.style.cssText = 'background:none; border:none; font-size:17px; cursor:pointer; flex:none; padding:2px 4px;';
      delBtn.addEventListener('click', async (ev)=>{
        ev.stopPropagation();
        const ok = await askConfirm(
          'Eliminare questa spesa ricorrente?',
          'Smetterà di generare nuove spese ogni mese. Le spese già create nei mesi passati NON vengono toccate: restano tra le tue spese normali, da eliminare a mano una per una se non le vuoi più.',
          'Elimina'
        );
        if(!ok) return;
        state.speseRicorrenti = state.speseRicorrenti.filter(x=>x.id!==r.id);
        await saveState();
        renderRicorrentiList();
        renderMain();
      });
      row.appendChild(delBtn);
      box.appendChild(row);
    });
  }
  const _logoutBtn = document.getElementById('logoutBtn');
  if(_logoutBtn) _logoutBtn.addEventListener('click', ()=>{ if(window.taxiLogout) window.taxiLogout(); });

