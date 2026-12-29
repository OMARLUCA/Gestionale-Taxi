  // ---------- Shift capsule ----------
  let shiftDetailsExpanded = false;
  // Timer di sicurezza per il salvataggio di orari/pausa turno: DEVONO restare qui, fuori dalle
  // funzioni di render, altrimenti un ridisegno della schermata (che capita spesso, anche per motivi
  // non collegati) ne perde il riferimento e un timer "orfano" può scattare più tardi con un valore
  // ormai superato, sovrascrivendo una correzione fatta nel frattempo.
  let shiftStartTO=null, shiftEndTO=null, pauseMinsTO=null, kmSaveTO=null, kmAnnoTO=null;
  let kmCardTO=null, noteMeseTO=null, medTO=null, ammTO=null, credTO=null, accVersTO=null;
  const kmAutoRiempiti = new Set();   // giorni il cui km inizio è già stato proposto in questa sessione
  // Km di partenza da riportare su un nuovo giorno. Il contachilometri può solo salire, quindi
  // prendo la lettura PIÙ ALTA registrata nei giorni precedenti, considerando sia i km fine sia
  // i km inizio. Prendere solo "l'ultimo giorno con un km fine" faceva tornare indietro il
  // contatore ogni volta che un giorno intermedio restava senza km fine, gonfiando di centinaia
  // di km il totale del giorno dopo.
  function kmFineGiornoPrecedente(dayKey){
    // Parto dal giorno PIÙ RECENTE che ha almeno una lettura di km e prendo la più alta di quel
    // giorno (così un giorno senza km fine non fa tornare indietro il contatore). Non guardo
    // tutta la storia: un solo numero sbagliato molto alto, scritto mesi prima, non deve
    // inquinare tutti i giorni successivi.
    const giorni = Object.keys(state.days).filter(k=> k < dayKey).sort().reverse();
    for(const k of giorni){
      const g = state.days[k];
      if(!g) continue;
      // Un giorno senza turno e senza km di fine ha solo un km inizio proposto (magari sbagliato):
      // non lo uso come riferimento, se no un numero vecchio si ricopia di giorno in giorno.
      if(!g.shiftStart && typeof g.kmEnd !== 'number') continue;
      const letture = [g.kmEnd, g.kmStart].filter(v=> typeof v === 'number' && v > 0);
      if(letture.length) return Math.max(...letture);
    }
    return null;
  }
  function renderShiftCapsule(container, dayKey, day, isToday){
    // Km inizio di default = km fine del giorno precedente, se non ancora impostato per oggi.
    // Solo per il giorno di OGGI: navigare indietro per controllare un giorno vecchio non deve
    // scrivere né salvare nulla su quel giorno.
    // Nota: uno zero va trattato come "mancante", altrimenti il riporto non scatta mai e il
    // conteggio dei km percorsi diventa assurdo (km fine meno zero).
    // Riporto solo DOPO il primo allineamento col cloud (prima il telefono può avere dati vecchi), e senza
    // salvare: aprire l'app non deve far sembrare questa copia più recente di quella nel cloud.
    // Un valore proposto dall'app (kmStartAuto) si aggiorna se poi chiudi il turno precedente;
    // un valore scritto da te non viene mai toccato.
    const vuoto = day.kmStart==null || day.kmStart===0;
    // Anche i km messi da versioni vecchie dell'app senza segno (giorno mai toccato a mano: niente updatedAt)
    // contano come proposti: così un numero vecchio di settimane arrivato da un altro dispositivo si corregge.
    const vecchioSenzaSegno = !vuoto && !day.updatedAt && day.kmEnd==null && !day.shiftStart;
    const proposto = !vuoto && day.kmEnd==null && (day.kmStartAuto===day.kmStart || vecchioSenzaSegno);
    if(isToday && primaSyncFatta && (vuoto || proposto) && !kmAutoRiempiti.has(dayKey)){
      const prevEnd = kmFineGiornoPrecedente(dayKey);
      if(prevEnd!=null && prevEnd!==day.kmStart){
        const dReal = ensureDay(dayKey);
        dReal.kmStart = prevEnd;
        dReal.kmStartAuto = prevEnd;
        day = dReal;
      }
    }
    const wrap = document.createElement('div'); wrap.className = 'shift-wrap';
    const cap = document.createElement('div');
    const isPaused = !!(day.shiftStart && !day.shiftEnd && day.pauseStart);
    const isRunning = !!(day.shiftStart && !day.shiftEnd && !day.pauseStart);
    cap.className = 'shift-capsule ' + (isPaused ? 'paused' : (isRunning ? 'on' : 'off')) + (shiftDetailsExpanded ? ' expanded' : '');
    const lamp = document.createElement('div'); lamp.className = 'lamp'; lamp.innerHTML = '<div class="dot"></div>';
    const info = document.createElement('div'); info.className = 'info';

    const kmBit = (typeof day.kmStart==='number' && typeof day.kmEnd==='number' && day.kmEnd>=day.kmStart) ? ` · ${(day.kmEnd-day.kmStart).toLocaleString('it-IT')} km` : '';

    if(!isToday){
      if(day.shiftStart && day.shiftEnd){
        const mins = workedMinutes(day);
        info.innerHTML = `<div class="status">Turno registrato</div><div class="timer">${fmtDuration(mins)}</div><div class="hint">${day.pausedMinutes?'pausa totale '+fmtDuration(day.pausedMinutes):'ore lavorate'}${kmBit}</div>`;
      } else {
        info.innerHTML = `<div class="status">Nessun turno</div><div class="hint">Tocca la freccia per impostare orari e km a mano</div>`;
      }
      cap.style.cursor = 'default';
    } else if(!day.shiftStart){
      info.innerHTML = `<div class="status">Turno non iniziato</div><div class="hint">Tocca per iniziare</div>`;
    } else if(isPaused){
      info.innerHTML = `<div class="status">In pausa</div><div class="timer" id="pauseTimer">00:00:00</div><div class="hint">Tocca per riprendere${kmBit}</div>`;
    } else if(isRunning){
      info.innerHTML = `<div class="status">In servizio</div><div class="timer" id="liveTimer">00:00:00</div><div class="hint">Tocca per mettere in pausa${kmBit}</div>`;
    } else {
      const mins = workedMinutes(day);
      info.innerHTML = `<div class="status">Turno terminato</div><div class="timer">${fmtDuration(mins)}</div><div class="hint">Tocca per un nuovo turno · orari correggibili qui sotto${day.pausedMinutes?' · pausa totale '+fmtDuration(day.pausedMinutes):''}${kmBit}</div>`;
    }
    cap.appendChild(lamp); cap.appendChild(info);
    if(isToday){
      if(!day.shiftStart){
        cap.addEventListener('click', ()=> openKmTurnoSheet('start', dayKey));
      } else if(isRunning){
        cap.addEventListener('click', ()=>{ pauseShift(dayKey); });
      } else if(isPaused){
        cap.addEventListener('click', ()=>{ showToast('▶︎ Riprendo…'); resumeShift(dayKey); });
      } else {
        // Turno già chiuso: si può iniziarne uno nuovo, ma serve conferma esplicita, così un tocco
        // accidentale non azzera gli orari già registrati (che restano comunque correggibili a mano).
        cap.addEventListener('click', async ()=>{
          const ok = await askConfirm('Iniziare un nuovo turno?', 'Il turno di oggi risulta già terminato: proseguendo, orari e pausa registrati verranno azzerati e sostituiti da quelli del nuovo turno.', 'Inizia');
          if(!ok) return;
          openKmTurnoSheet('start', dayKey);
        });
      }
    } else {
      // Diagnostico: se il giorno mostrato non risulta "oggi" per l'app, il tocco non farebbe nulla
      // in silenzio. Meglio dirlo chiaramente, così capiamo se è questo il problema.
      cap.addEventListener('click', ()=> showToast('Questo non è il giorno di oggi per l\'app: vai su "Oggi" per gestire il turno.'));
    }
    const chev = document.createElement('button'); chev.className='chev'+(shiftDetailsExpanded?' open':''); chev.textContent='⌄'; chev.setAttribute('aria-label','Orari e km');
    chev.addEventListener('click', (e)=>{ e.stopPropagation(); shiftDetailsExpanded = !shiftDetailsExpanded; renderMain(); });
    cap.appendChild(chev);
    wrap.appendChild(cap);

    if(!shiftDetailsExpanded){
      container.appendChild(wrap);
      if(isToday && isRunning) startLiveTimer(day.shiftStart);
      else if(isToday && isPaused) startPauseTimer(day.pauseStart);
      else stopLiveTimer();
      return;
    }

    const panel = document.createElement('div'); panel.className='shift-panel';

    const tf = document.createElement('div'); tf.className='km-grid';
    const inizioVal = day.shiftStart ? new Date(day.shiftStart).toTimeString().slice(0,5) : '';
    const fineVal = day.shiftEnd ? new Date(day.shiftEnd).toTimeString().slice(0,5) : '';
    tf.innerHTML = `<div class="field"><label>Inizio turno</label><input type="time" id="shiftStartInput" value="${inizioVal}"></div>
      <div class="field"><label>Fine turno</label><input type="time" id="shiftEndInput" value="${fineVal}"></div>`;
    const startEl = tf.querySelector('#shiftStartInput');
    const endEl = tf.querySelector('#shiftEndInput');
    // Il salvataggio (che ricostruisce la card) avviene quando lasci davvero il campo (blur),
    // così non interrompe la rotella nativa mentre la stai ancora usando. Il timer resta solo
    // come rete di sicurezza, molto lungo, per il caso in cui il blur non scattasse.
    startEl.addEventListener('input', (e)=>{
      const val = e.target.value;
      clearTimeout(shiftStartTO);
      shiftStartTO = setTimeout(()=> setShiftStartManual(dayKey, val), 4000);
    });
    startEl.addEventListener('blur', (e)=>{
      clearTimeout(shiftStartTO);
      setShiftStartManual(dayKey, e.target.value);
    });
    endEl.addEventListener('input', (e)=>{
      const val = e.target.value;
      clearTimeout(shiftEndTO);
      shiftEndTO = setTimeout(()=> setShiftEndManual(dayKey, val), 4000);
    });
    endEl.addEventListener('blur', (e)=>{
      clearTimeout(shiftEndTO);
      setShiftEndManual(dayKey, e.target.value);
    });
    panel.appendChild(tf);
    const tfNote = document.createElement('div'); tfNote.className='subnote';
    tfNote.textContent = 'Se ti dimentichi di avviare o fermare il contatore, imposta qui l\'orario a mano.';
    panel.appendChild(tfNote);
    if(isPaused){
      const pf = document.createElement('div'); pf.className='pause-note'; pf.style.color='var(--yellow)';
      pf.textContent = `In pausa dalle ${new Date(day.pauseStart).toTimeString().slice(0,5)}`;
      panel.appendChild(pf);
    }

    if(day.shiftStart){
      const pauseRow = document.createElement('div'); pauseRow.className='field'; pauseRow.style.marginTop='12px';
      pauseRow.innerHTML = `<label>Minuti di pausa nel turno</label><input type="number" inputmode="numeric" id="pauseMinsInput" value="${day.pausedMinutes||0}">`;
      panel.appendChild(pauseRow);
      const pauseInputEl = pauseRow.querySelector('#pauseMinsInput');
      // Stesso doppio salvataggio già usato per gli orari di inizio/fine turno: l'evento "change"
      // da solo non è sempre affidabile su mobile se si tocca subito un altro pulsante dopo aver
      // scritto, quindi salvo anche su "input" (con un margine) oltre che su "blur".
      pauseInputEl.addEventListener('input', (e)=>{
        const val = e.target.value;
        clearTimeout(pauseMinsTO);
        pauseMinsTO = setTimeout(()=> setPauseMinutesManual(dayKey, val), 4000);
      });
      pauseInputEl.addEventListener('blur', (e)=>{
        clearTimeout(pauseMinsTO);
        setPauseMinutesManual(dayKey, e.target.value);
      });
      const pauseNote = document.createElement('div'); pauseNote.className='subnote';
      pauseNote.textContent = 'Correggi qui i minuti di pausa se hai dimenticato di riprendere il turno.';
      panel.appendChild(pauseNote);

      // Avviso quando la pausa registrata è sproporzionata: succede se si mette in pausa e non si
      // riprende più, perché alla chiusura del turno tutto quel tempo viene conteggiato come pausa.
      if(day.shiftStart && day.shiftEnd && (day.pausedMinutes||0) > 0){
        const lordo = Math.max(0, Math.round((new Date(day.shiftEnd).getTime() - new Date(day.shiftStart).getTime())/60000));
        if(lordo > 0 && (day.pausedMinutes/lordo) > 0.5){
          const warn = document.createElement('div'); warn.className='subnote';
          warn.style.cssText = 'color:var(--red, #c4453b); margin-top:6px; font-weight:600;';
          warn.textContent = `Attenzione: la pausa registrata (${fmtDuration(day.pausedMinutes)}) copre più di metà del turno (${fmtDuration(lordo)}). Probabilmente il turno è stato messo in pausa e mai ripreso: correggi il valore qui sopra.`;
          panel.appendChild(warn);
        }
      }
    }

    const kmh = document.createElement('h4'); kmh.className='panel-subhead'; kmh.textContent='Chilometri'; panel.appendChild(kmh);
    const kg = document.createElement('div'); kg.className='km-grid';
    kg.innerHTML = `<div class="field"><label>Km inizio</label><input type="number" inputmode="numeric" id="kmStart" value="${day.kmStart ?? ''}"></div>
      <div class="field"><label>Km fine</label><input type="number" inputmode="numeric" id="kmFine" value="${day.kmEnd ?? ''}"></div>`;
    panel.appendChild(kg);
    const delta = document.createElement('div'); delta.className='km-delta';
    function renderDelta(){
      const s = parseFloat(kg.querySelector('#kmStart').value);
      const e = parseFloat(kg.querySelector('#kmFine').value);
      if(!isNaN(s) && !isNaN(e) && e>=s) delta.innerHTML = `<div class="num">${(e-s).toLocaleString('it-IT')} km</div><div class="lbl">percorsi in giornata</div>`;
      else delta.innerHTML = `<div class="num" style="color:var(--ink-faint)">—</div><div class="lbl">inserisci km inizio e fine</div>`;
    }
    panel.appendChild(delta); renderDelta();
    function scheduleKmSave(){
      clearTimeout(kmSaveTO);
      kmSaveTO = setTimeout(async ()=>{
        const s = kg.querySelector('#kmStart').value, e = kg.querySelector('#kmFine').value;
        const d = ensureDay(dayKey);
        d.kmStart = s===''?null:parseFloat(s); d.kmEnd = e===''?null:parseFloat(e);
        touchDay(d);
        await saveState();
      }, 500);
    }
    function salvaKmSubito(){
      clearTimeout(kmSaveTO);
      const s = kg.querySelector('#kmStart').value, e = kg.querySelector('#kmFine').value;
      const d = ensureDay(dayKey);
      d.kmStart = s===''?null:parseFloat(s); d.kmEnd = e===''?null:parseFloat(e);
      touchDay(d);
      saveState();
    }
    kg.querySelector('#kmStart').addEventListener('input', ()=>{ kmAutoRiempiti.add(dayKey); renderDelta(); scheduleKmSave(); });
    kg.querySelector('#kmFine').addEventListener('input', ()=>{ renderDelta(); scheduleKmSave(); });
    kg.querySelector('#kmStart').addEventListener('blur', salvaKmSubito);
    kg.querySelector('#kmFine').addEventListener('blur', salvaKmSubito);

    // Se il km inizio manca (o è zero) su un giorno che NON è oggi, il riporto automatico non
    // scatta di proposito, per non scrivere nulla a sorpresa sullo storico. Offro però il valore
    // come suggerimento, da applicare con un tocco.
    if(!isToday && (day.kmStart==null || day.kmStart===0)){
      const prevEnd = kmFineGiornoPrecedente(dayKey);
      if(prevEnd!=null){
        const sugg = document.createElement('button');
        sugg.className = 'save-btn';
        sugg.style.cssText = 'margin-top:8px; background:transparent; color:var(--ink-muted); border:1px solid var(--border); font-size:13px;';
        sugg.textContent = `↩︎ Usa ${prevEnd.toLocaleString('it-IT')} km come km inizio (ultimo giorno lavorato)`;
        sugg.addEventListener('click', async ()=>{
          const d = ensureDay(dayKey);
          d.kmStart = prevEnd;
          touchDay(d);
          await saveState();
          renderMain();
        });
        panel.appendChild(sugg);
      }
    }

    if(isToday && (isRunning || isPaused)){
      const actions = document.createElement('div'); actions.className='shift-actions';
      if(isRunning){
        const b1 = document.createElement('button'); b1.className='btn-pause'; b1.textContent='Pausa';
        b1.addEventListener('click', ()=> pauseShift(dayKey));
        actions.appendChild(b1);
      } else {
        const b1 = document.createElement('button'); b1.className='btn-resume'; b1.textContent='Riprendi';
        b1.addEventListener('click', ()=> resumeShift(dayKey));
        actions.appendChild(b1);
      }
      const b2 = document.createElement('button'); b2.className='btn-end'; b2.textContent='Termina turno';
      b2.addEventListener('click', ()=> openKmTurnoSheet('end', dayKey));
      actions.appendChild(b2);
      panel.appendChild(actions);
    }

    let mins = workedMinutes(day);
    if(mins>0 || (isToday && day.shiftStart)){
      const blocks = Math.max(1, Math.round(mins/30));
      const strip = document.createElement('div'); strip.className='halfhour-strip';
      for(let i=0;i<Math.min(blocks,32);i++){ const b=document.createElement('div'); b.className='blk filled'; strip.appendChild(b); }
      panel.appendChild(strip);
      const sl = document.createElement('div'); sl.className='strip-label';
      sl.innerHTML = `<span class="k">Ore lavorate (blocchi da 30 min)</span><span class="v">${fmtDuration(mins)}</span>`;
      panel.appendChild(sl);
    }
    if((day.pausedMinutes||0) > 0 && !isPaused){
      const pn = document.createElement('div'); pn.className='pause-note';
      pn.textContent = `Pausa totale in questo turno: ${fmtDuration(day.pausedMinutes)}`;
      panel.appendChild(pn);
    }
    wrap.appendChild(panel);
    container.appendChild(wrap);
    if(isToday && isRunning) startLiveTimer(day.shiftStart);
    else if(isToday && isPaused) startPauseTimer(day.pauseStart);
    else stopLiveTimer();
  }
  function startLiveTimer(startISO){
    stopLiveTimer();
    function tick(){
      const e = document.getElementById('liveTimer');
      if(!e){ stopLiveTimer(); return; }
      e.textContent = fmtHMS(Date.now() - new Date(startISO).getTime());
    }
    tick(); liveTimer = setInterval(tick, 1000);
  }
  function startPauseTimer(pauseStartISO){
    stopLiveTimer();
    function tick(){
      const e = document.getElementById('pauseTimer');
      if(!e){ stopLiveTimer(); return; }
      e.textContent = fmtHMS(Date.now() - new Date(pauseStartISO).getTime());
    }
    tick(); liveTimer = setInterval(tick, 1000);
  }
  function stopLiveTimer(){ if(liveTimer){ clearInterval(liveTimer); liveTimer=null; } }

  let corseLiveTimer = null;
  function stopCorseLiveTimer(){ if(corseLiveTimer){ clearInterval(corseLiveTimer); corseLiveTimer=null; } }
  function renderCorseStats(container, day, entrateTot){
    if(!day.shiftStart) return;
    const wrap = document.createElement('div'); wrap.className='corse-stats';
    const hasKm = typeof day.kmStart==='number' && typeof day.kmEnd==='number' && day.kmEnd>day.kmStart;
    const km = hasKm ? (day.kmEnd-day.kmStart) : 0;
    const resa = hasKm ? (entrateTot/km) : null;
    wrap.innerHTML = `<div class="stat"><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span class="k">Ore lavorate${day.pauseStart?' (in pausa)':''}</span><span class="v" id="corseOreVal" style="${day.pauseStart?'color:var(--yellow)':''}">—</span></div>
      <div class="stat"><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M5 20v-6M12 20V6M19 20v-9"/></svg><span class="k">Media oraria</span><span class="v" id="corseAvgVal">—</span></div>
      <div class="stat"><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 17h14l-1.5-6.5A2 2 0 0 0 15.6 9H8.4a2 2 0 0 0-1.9 1.5z"/><circle cx="8" cy="17.5" r="1.6"/><circle cx="16" cy="17.5" r="1.6"/></svg><span class="k">Resa km</span><span class="v">${resa!==null ? fmtMoney(resa)+' €/km' : '—'}</span></div>`;
    const oreEl = wrap.querySelector('#corseOreVal');
    const avgEl = wrap.querySelector('#corseAvgVal');
    container.appendChild(wrap);
    function update(){
      if(!oreEl || !avgEl) return;
      const mins = workedMinutes(day);
      oreEl.textContent = fmtDuration(mins);
      const hours = mins/60;
      avgEl.textContent = hours>0 ? `${fmtMoney(entrateTot/hours)} €/h` : '—';
    }
    update();
    stopCorseLiveTimer();
    if(day.shiftStart && !day.shiftEnd && !day.pauseStart){
      corseLiveTimer = setInterval(()=>{
        if(!document.body.contains(wrap)){ stopCorseLiveTimer(); return; }
        update();
      }, 1000);
    }
  }

  async function startShift(dayKey){
    const day = ensureDay(dayKey);
    const nowISO = new Date().toISOString();
    day.shiftStart = nowISO; day.shiftEnd = null; day.pauseStart = null; day.pausedMinutes = 0;
    // Posteggi: il tempo a vuoto parte da adesso, non dalla fine del turno precedente.
    if(state.settings.posteggiAttivi && pstLive().stato==='libero') state.posteggioLive = { stato:'libero', liberoDa: nowISO };
    showToast('Turno iniziato');
    await saveState(); renderMain();
  }
  async function pauseShift(dayKey){
    const day = ensureDay(dayKey);
    if(!day.shiftStart || day.shiftEnd || day.pauseStart) return;
    const ok = await askConfirm(
      'Mettere il turno in pausa?',
      'Il tempo in pausa non verrà conteggiato tra le ore lavorate. Ricordati di riprendere il turno quando torni operativo.',
      'Metti in pausa'
    );
    if(!ok) return;
    day.pauseStart = new Date().toISOString();
    touchDay(day);
    showToast('Turno in pausa');
    await saveState(); renderMain();
  }
  async function resumeShift(dayKey){
    const day = ensureDay(dayKey);
    if(!day.pauseStart) return;
    const elapsed = Math.max(0, Math.round((Date.now() - new Date(day.pauseStart).getTime())/60000));
    day.pausedMinutes = (day.pausedMinutes||0) + elapsed;
    day.pauseStart = null;
    touchDay(day);
    // Posteggi: dopo la pausa il tempo a vuoto riparte da adesso.
    if(state.settings.posteggiAttivi && pstLive().stato==='libero') state.posteggioLive = { stato:'libero', liberoDa: new Date().toISOString() };
    showToast('Turno ripreso');
    await saveState(); renderMain();
  }
  async function endShift(dayKey){
    const day = ensureDay(dayKey);
    if(!day.shiftStart || day.shiftEnd) return;
    if(day.pauseStart){
      const elapsed = Math.max(0, Math.round((Date.now() - new Date(day.pauseStart).getTime())/60000));
      const lordo = Math.max(0, Math.round((Date.now() - new Date(day.shiftStart).getTime())/60000));
      // Se la pausa non è mai stata ripresa, "elapsed" può valere ore intere e divorare il turno.
      // In quel caso non la conteggio in automatico: meglio lasciare la pausa a quanto già
      // registrato e far correggere il valore a mano, che falsare le ore lavorate in silenzio.
      if(lordo > 0 && elapsed > lordo * 0.5){
        showToast('Turno terminato · pausa non ripresa: controlla i minuti di pausa');
      } else {
        day.pausedMinutes = (day.pausedMinutes||0) + elapsed;
      }
      day.pauseStart = null;
    }
    day.shiftEnd = new Date().toISOString();
    touchDay(day);
    if(!day.pauseStart) showToast('Turno terminato');
    await pstFineTurno();
    await saveState(); renderMain();
  }

  // ---------- Popup km all'inizio e alla fine del turno ----------
  // Aiuta a non dimenticarsi di inserire i km: appena tocchi "inizia" o "termina turno",
  // un piccolo foglio chiede di confermare (o correggere) il chilometraggio, invece di
  // lasciarlo silenziosamente vuoto finché non te ne accorgi dopo.
  let kmTurnoContext = null; // { mode:'start'|'end', dayKey }
  function openKmTurnoSheet(mode, dayKey){
    kmTurnoContext = { mode, dayKey };
    const title = document.getElementById('kmTurnoTitle');
    const note = document.getElementById('kmTurnoNote');
    const label = document.getElementById('kmTurnoLabel');
    const input = document.getElementById('kmTurnoInput');
    if(mode==='start'){
      const suggerito = kmFineGiornoPrecedente(dayKey);
      title.textContent = 'Confermi i km di inizio turno?';
      label.textContent = 'Km inizio';
      input.value = suggerito!=null ? suggerito : '';
      note.textContent = suggerito!=null
        ? 'Proposto in automatico dal km fine dell\'ultimo giorno lavorato. Puoi modificarlo se serve.'
        : 'Nessun dato dei giorni precedenti trovato: inseriscilo tu.';
    } else {
      const day = getDayReadonly(dayKey);
      title.textContent = 'Km di fine turno';
      label.textContent = 'Km fine';
      input.value = typeof day.kmEnd==='number' ? day.kmEnd : '';
      note.textContent = 'Inserisci il chilometraggio a fine turno.';
    }
    document.getElementById('overlayKmTurno').classList.add('show');
    setTimeout(()=>{ input.focus(); input.select(); }, 250);
  }
  document.getElementById('closeSheetKmTurno').addEventListener('click', ()=> document.getElementById('overlayKmTurno').classList.remove('show'));
  document.getElementById('overlayKmTurno').addEventListener('click', (e)=>{ if(e.target.id==='overlayKmTurno') document.getElementById('overlayKmTurno').classList.remove('show'); });
  document.getElementById('kmTurnoSaltaBtn').addEventListener('click', async ()=>{
    const ctx = kmTurnoContext;
    document.getElementById('overlayKmTurno').classList.remove('show');
    if(!ctx) return;
    if(ctx.mode==='start') await startShift(ctx.dayKey);
    else await endShift(ctx.dayKey);
  });
  document.getElementById('kmTurnoConfermaBtn').addEventListener('click', async ()=>{
    const ctx = kmTurnoContext;
    const val = parseFloat(document.getElementById('kmTurnoInput').value);
    document.getElementById('overlayKmTurno').classList.remove('show');
    if(!ctx) return;
    const d = ensureDay(ctx.dayKey);
    if(ctx.mode==='start'){
      if(!isNaN(val)) d.kmStart = val;
      await startShift(ctx.dayKey);
    } else {
      if(!isNaN(val)) d.kmEnd = val;
      await endShift(ctx.dayKey);
    }
  });

  async function setShiftStartManual(dayKey, val){
    if(!val) return;
    const day = ensureDay(dayKey);
    const dt = new Date(`${dayKey}T${val}:00`);
    if(day.shiftEnd && dt.getTime() > new Date(day.shiftEnd).getTime()){
      showToast("L'inizio deve essere prima della fine");
      renderMain();
      return;
    }
    day.shiftStart = dt.toISOString();
    touchDay(day);
    showToast('Orario di inizio aggiornato');
    await saveState(); renderMain();
  }
  async function setShiftEndManual(dayKey, val){
    const day = ensureDay(dayKey);
    if(!val){
      day.shiftEnd = null;
      await saveState(); renderMain();
      return;
    }
    if(!day.shiftStart){
      showToast("Imposta prima l'ora di inizio");
      renderMain();
      return;
    }
    let dt = new Date(`${dayKey}T${val}:00`);
    if(dt.getTime() < new Date(day.shiftStart).getTime()){
      // L'orario scritto, sullo stesso giorno dell'inizio, cade prima dell'inizio: quasi certamente
      // il turno ha scavallato la mezzanotte (es. inizio 20:00, fine 06:00). Riprovo sul giorno dopo.
      const dGiornoDopo = new Date(dayKey+'T00:00:00'); dGiornoDopo.setDate(dGiornoDopo.getDate()+1);
      const dtGiornoDopo = new Date(`${dateKey(dGiornoDopo)}T${val}:00`);
      if(dtGiornoDopo.getTime() > new Date(day.shiftStart).getTime()){
        dt = dtGiornoDopo;
      } else {
        showToast("La fine deve essere dopo l'inizio");
        renderMain();
        return;
      }
    }
    if(day.pauseStart){
      if(day.shiftEnd){
        // Il turno era GIÀ chiuso: una pausa ancora aperta è un residuo di dati vecchi, non una
        // pausa reale in corso. Sommarla qui gonfierebbe la pausa di ore intere a ogni ritocco
        // dell'orario. La elimino e basta, lasciando i minuti di pausa come sono.
        day.pauseStart = null;
      } else {
        const elapsed = Math.max(0, Math.round((dt.getTime() - new Date(day.pauseStart).getTime())/60000));
        const lordo = Math.max(0, Math.round((dt.getTime() - new Date(day.shiftStart).getTime())/60000));
        // Stessa cautela della chiusura turno: una pausa mai ripresa può divorare la giornata.
        if(lordo > 0 && elapsed > lordo * 0.5){
          showToast('Pausa non ripresa: controlla i minuti di pausa');
        } else {
          day.pausedMinutes = (day.pausedMinutes||0) + elapsed;
        }
        day.pauseStart = null;
      }
    }
    day.shiftEnd = dt.toISOString();
    touchDay(day);
    showToast('Orario di fine aggiornato');
    await saveState(); renderMain();
  }
  async function setPauseMinutesManual(dayKey, val){
    const day = ensureDay(dayKey);
    let mins = parseInt(val, 10);
    if(isNaN(mins) || mins < 0) mins = 0;
    // Se c'è una pausa ancora "aperta" (messa in pausa e mai ripresa), la chiudo qui: altrimenti
    // il valore scritto a mano verrebbe ricalcolato e sovrascritto alla chiusura del turno,
    // vanificando silenziosamente la correzione.
    if(day.pauseStart) day.pauseStart = null;
    // La pausa non può superare la durata lorda del turno
    if(day.shiftStart){
      const endPoint = day.shiftEnd ? new Date(day.shiftEnd).getTime() : Date.now();
      const rawMin = Math.max(0, Math.round((endPoint - new Date(day.shiftStart).getTime())/60000));
      if(mins > rawMin){
        mins = rawMin;
        showToast('Pausa limitata alla durata del turno');
      }
    }
    day.pausedMinutes = mins;
    touchDay(day);
    await saveState(); renderMain();
  }

  // ---------- KM card ----------
  function renderKmCard(container, dayKey, day){
    const card = document.createElement('div'); card.className='card'; card.innerHTML = `<h2>Chilometri</h2>`;
    const grid = document.createElement('div'); grid.className='km-grid';
    grid.innerHTML = `<div class="field"><label>Km inizio</label><input type="number" inputmode="numeric" id="kmStart" value="${day.kmStart ?? ''}"></div>
      <div class="field"><label>Km fine</label><input type="number" inputmode="numeric" id="kmFine" value="${day.kmEnd ?? ''}"></div>`;
    card.appendChild(grid);
    const delta = document.createElement('div'); delta.className='km-delta';
    function renderDelta(){
      const s = parseFloat(document.getElementById('kmStart').value);
      const e = parseFloat(document.getElementById('kmFine').value);
      if(!isNaN(s) && !isNaN(e) && e>=s) delta.innerHTML = `<div class="num">${(e-s).toLocaleString('it-IT')} km</div><div class="lbl">percorsi in giornata</div>`;
      else delta.innerHTML = `<div class="num" style="color:var(--ink-faint)">—</div><div class="lbl">inserisci km inizio e fine</div>`;
    }
    card.appendChild(delta); container.appendChild(card); renderDelta();
    function scheduleSave(){
      clearTimeout(kmCardTO);
      kmCardTO = setTimeout(async ()=>{
        const s = document.getElementById('kmStart').value, e = document.getElementById('kmFine').value;
        const d = ensureDay(dayKey);
        d.kmStart = s===''?null:parseFloat(s); d.kmEnd = e===''?null:parseFloat(e);
        touchDay(d);
        await saveState();
      }, 500);
    }
    function salvaSubito(){
      clearTimeout(kmCardTO);
      const s = document.getElementById('kmStart').value, e = document.getElementById('kmFine').value;
      const d = ensureDay(dayKey);
      d.kmStart = s===''?null:parseFloat(s); d.kmEnd = e===''?null:parseFloat(e);
      touchDay(d);
      saveState();
    }
    document.getElementById('kmStart').addEventListener('input', ()=>{ kmAutoRiempiti.add(dayKey); renderDelta(); scheduleSave(); });
    document.getElementById('kmFine').addEventListener('input', ()=>{ renderDelta(); scheduleSave(); });
    document.getElementById('kmStart').addEventListener('blur', salvaSubito);
    document.getElementById('kmFine').addEventListener('blur', salvaSubito);
  }

  function renderDeleteDayCard(container, dayKey){
    const hasData = !!state.days[dayKey];
    const card = document.createElement('div'); card.className='card';
    card.innerHTML = `<h2>Zona pericolosa</h2>`;
    const btn = document.createElement('button');
    btn.className = 'save-btn';
    btn.style.cssText = 'background:var(--red-soft); color:var(--red); border:1px solid var(--red-line);';
    btn.textContent = '🗑 Cancella tutti i dati di questo giorno';
    if(!hasData){ btn.disabled = true; btn.style.opacity = '0.45'; }
    card.appendChild(btn);
    const note = document.createElement('div'); note.className='subnote'; note.style.marginTop='8px';
    note.textContent = 'Cancella corse, spese, orari turno e km di questo giorno. Dopo la cancellazione il giorno non verrà più conteggiato come lavorato in nessuna statistica, presenza o grafico. Non è annullabile.';
    card.appendChild(note);
    container.appendChild(card);
    if(!hasData) return;
    btn.addEventListener('click', async ()=>{
      const label = `${viewDate.getDate()} ${MESI_FULL[viewDate.getMonth()]} ${viewDate.getFullYear()}`;
      const ok = await askConfirm('Cancella giorno', `Vuoi cancellare definitivamente tutti i dati del ${label}? Corse, spese, orari e km andranno persi e il giorno non risulterà più lavorato da nessuna parte. Non si può annullare.`, 'Cancella');
      if(!ok) return;
      segnaGiornoEliminato(dayKey);
      delete state.days[dayKey];
      await saveState();
      showToast('Giorno cancellato');
      renderMain();
    });
  }

