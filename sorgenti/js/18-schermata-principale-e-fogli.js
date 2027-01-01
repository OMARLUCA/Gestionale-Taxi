  function renderMain(){
    applicaRadio();
    renderHeader();
    const main = document.getElementById('mainArea');
    main.innerHTML = '';
    const dayKey = dateKey(viewDate);
    const day = getDayReadonly(dayKey);
    const isToday = isSameDay(viewDate, new Date());

    document.getElementById('fabAdd').style.display = (activeTab==='tasse'||activeTab==='riepilogo'||activeTab==='corrispettivi'||activeTab==='scansioni'||activeTab==='oggi'||activeTab==='riconciliazione'||activeTab==='posteggi'||activeTab==='contabilita'||activeTab==='documenti') ? 'none' : 'flex';
    document.getElementById('altroPosteggiBtn').style.display = state.settings.posteggiAttivi ? '' : 'none';

    if(activeTab==='oggi'){
      renderAvvisi(main);
      renderShiftCapsule(main, dayKey, day, isToday);
      if(state.settings.posteggiAttivi && isToday) renderPosteggiStrip(main, day);
      renderEventiCard(main, dayKey);
      renderQuickAddRow(main, dayKey);
      renderEntriesCard(main, dayKey, day, false);
      renderHourlyProductivityCard(main);
      renderDeleteDayCard(main, dayKey);
    }
    else if(activeTab==='tasse'){ renderTasse(main); }
    else if(activeTab==='scadenze'){ renderScadenze(main); }
    else if(activeTab==='contabilita'){ renderContabilita(main); }
    else if(activeTab==='documenti'){ renderDocumentiAzienda(main); }
    else if(activeTab==='riepilogo'){ renderRiepilogo(main); }
    else if(activeTab==='report'){ renderReportTab(main); }
    else if(activeTab==='corrispettivi'){ renderCorrispettivi(main); }
    else if(activeTab==='scansioni'){ renderScansioni(main); }
    else if(activeTab==='posteggi'){ if(state.settings.posteggiAttivi) renderPosteggiStats(main); else { activeTab='oggi'; setActiveTabUI('oggi'); renderMain(); return; } }
    else if(activeTab==='riconciliazione'){ if(typeof window.renderRiconciliazione==='function') window.renderRiconciliazione(main); }
  }

  // ---------- Entry sheet ----------
  const overlay = document.getElementById('overlay');
  let formKind='entrata', formTipo='radio', formMetodo='carta', formAltroCat='carburante';
  let editingEntryId = null;
  let formLinkedRicorrenzaId = null;

  function updateEntryDateHighlight(){
    const inp = document.getElementById('entryDateInput');
    const todayKey = dateKey(new Date());
    inp.classList.toggle('not-today', inp.value !== todayKey);
  }
  document.getElementById('entryDateInput').addEventListener('input', updateEntryDateHighlight);

  // Data/ora di default per una NUOVA voce, tenendo conto di un turno che ha scavallato la
  // mezzanotte. Se sto guardando un giorno con un turno ancora aperto (es. ieri sera) mentre
  // in realtà è già un altro giorno adesso, la corsa che aggiungo ORA è successa davvero oggi
  // — a meno che l'impostazione "tieni tutto sul giorno di inizio turno" non sia attiva.
  function calcolaDataOraDefaultVoce(){
    const dayKeyVista = dateKey(viewDate);
    const oraReale = nowTimeStr();
    const oggiReale = dateKey(new Date());
    // Turno ancora aperto sul giorno che sto guardando, mentre in realtà è già un altro giorno:
    // sto aggiungendo qualcosa che succede ORA, durante un turno a cavallo della mezzanotte.
    const giorno = state.days[dayKeyVista];
    const turnoNotturnoInCorso = dayKeyVista !== oggiReale && giorno && giorno.shiftStart && !giorno.shiftEnd;
    if(turnoNotturnoInCorso){
      if(!state.settings.turnoNotturnoManuale){
        return { data: oggiReale, ora: oraReale }; // flag spento: la voce va sul giorno vero
      }
      return { data: dayKeyVista, ora: oraReale }; // flag acceso: resta su ieri, ma l'ora è comunque quella reale
    }
    return { data: dayKeyVista, ora: isSameDay(viewDate,new Date()) ? oraReale : '' };
  }

  // "Ho la fattura" serve solo alle spese; al carburante no, perché si scarica solo se pagato con carta.
  function aggiornaRigaFattura(){
    document.getElementById('fatturaRow').style.display = formKind==='spesa' && formAltroCat!=='carburante' ? 'block' : 'none';
  }
  function openEntrySheet(existingEntry, defaultKind){
    editingEntryId = existingEntry ? existingEntry.id : null;
    document.querySelector('#overlay .sheet-head h3').textContent = editingEntryId ? 'Modifica voce' : 'Aggiungi voce';
    document.getElementById('saveEntry').textContent = editingEntryId ? 'Salva modifiche' : 'Salva';

    if(existingEntry){
      formKind = existingEntry.kind;
      if(formKind==='entrata'){ formTipo = existingEntry.tipo || 'radio'; formAltroCat='carburante'; }
      else { formTipo='radio'; formAltroCat = existingEntry.sottocategoria || existingEntry.tipo || 'carburante'; }
      formMetodo = existingEntry.metodo || 'contanti';
      document.getElementById('amtInput').value = existingEntry.importo.toFixed(2).replace('.', ',');
      document.getElementById('noteInput').value = existingEntry.nota || '';
      document.getElementById('timeInput').value = existingEntry.time || nowTimeStr();
      document.getElementById('entryDateInput').value = dateKey(viewDate);
    } else {
      formKind = defaultKind || 'entrata'; formTipo = 'radio'; formMetodo = formKind==='spesa' ? 'contanti' : 'carta'; formAltroCat = 'carburante';
      document.getElementById('amtInput').value='';
      document.getElementById('noteInput').value='';
      const dft = calcolaDataOraDefaultVoce();
      document.getElementById('timeInput').value = dft.ora;
      document.getElementById('entryDateInput').value = dft.data;
    }
    updateEntryDateHighlight();
    document.getElementById('altroCatSelect').value = formAltroCat;
    document.querySelectorAll('#kindChips .chip').forEach(c=>c.classList.toggle('active', c.dataset.kind===formKind));
    document.querySelectorAll('#tipoChips .chip').forEach(c=>c.classList.toggle('active', c.dataset.tipo===formTipo));
    applicaRadio();
    document.querySelectorAll('#metodoChips .chip').forEach(c=>c.classList.toggle('active', c.dataset.metodo===formMetodo));
    document.getElementById('tipoChips').style.display = formKind==='entrata' ? 'flex' : 'none';
    document.getElementById('altroCatRow').style.display = formKind==='spesa' ? 'block' : 'none';

    document.getElementById('fatturaCheck').checked = !!(existingEntry && existingEntry.fattura);
    aggiornaRigaFattura();
    // Riquadro spesa ricorrente: solo per le spese.
    document.getElementById('ricorrenteRow').style.display = formKind==='spesa' ? 'block' : 'none';
    formLinkedRicorrenzaId = (existingEntry && existingEntry.ricorrenzaId) ? existingEntry.ricorrenzaId : null;
    const checkRow = document.getElementById('ricorrenteCheckRow');
    const infoBox = document.getElementById('ricorrenteInfoBox');
    document.getElementById('ricorrenteCheck').checked = false;
    if(formLinkedRicorrenzaId){
      const r = (state.speseRicorrenti||[]).find(x=>x.id===formLinkedRicorrenzaId);
      checkRow.style.display = 'none';
      infoBox.style.display = 'block';
      if(r){
        infoBox.innerHTML = `<div style="padding:10px 12px; background:var(--surface-2); border:1px solid var(--border); border-radius:9px; font-size:13px; color:var(--ink);">
          🔁 Fa parte di una spesa ricorrente${r.attiva?'':' <b>(disattivata)</b>'}, dal ${meseLabel(r.meseInizio)}.
          ${r.attiva?'<button id="disattivaRicorrenzaBtn" style="margin-top:8px; display:block; background:none; border:1px solid var(--border); border-radius:7px; padding:6px 10px; color:var(--ink-muted); cursor:pointer; font-size:12.5px;">Disattiva ricorrenza</button>':''}
        </div>`;
        const btn = document.getElementById('disattivaRicorrenzaBtn');
        if(btn) btn.addEventListener('click', async (ev)=>{
          ev.preventDefault();
          const ok = await askConfirm('Disattivare la ricorrenza?', 'I mesi già generati restano invariati. Da qui in avanti non verrà più creata automaticamente.', 'Disattiva');
          if(!ok) return;
          r.attiva = false;
          await saveState();
          openEntrySheet(existingEntry, defaultKind); // ridisegna il box con lo stato aggiornato
          showToast('Ricorrenza disattivata');
        });
      } else {
        infoBox.innerHTML = '';
      }
    } else {
      checkRow.style.display = 'flex';
      infoBox.style.display = 'none';
      infoBox.innerHTML = '';
    }

    pstCompilaBoxModifica(existingEntry);
    overlay.classList.add('show');
    autoGrow(document.getElementById('noteInput'));
    if(!existingEntry) setTimeout(()=>document.getElementById('amtInput').focus(), 250);
  }
  // Correzione dei dati del posteggio di una corsa già salvata (solo con la striscia posteggi attiva).
  function pstCompilaBoxModifica(entry){
    const box = document.getElementById('pstEditBox');
    if(!state.settings.posteggiAttivi || !entry || entry.kind!=='entrata'){ box.style.display='none'; box.innerHTML=''; box.dataset.on=''; return; }
    const ps = entry.pst || null;
    const sel = !ps ? '' : (ps.inStrada || !ps.id ? '__volo' : ps.id);
    const lista = (state.posteggi||[]).slice().sort((a,b)=>pstNome(a).localeCompare(pstNome(b)));
    // Se il posteggio della corsa non è più in elenco, lo tengo comunque tra le scelte.
    const extra = ps && ps.id && !ps.inStrada && !lista.some(p=>p.id===ps.id) ? `<option value="${escapeHtml(ps.id)}">${escapeHtml(ps.nome||'Posteggio eliminato')}</option>` : '';
    const v = x => x==null ? '' : String(x);
    box.dataset.on = '1';
    box.style.display = 'block';
    box.innerHTML = `<div style="border:1px solid var(--border); border-radius:10px; padding:12px; background:var(--surface-2); display:flex; flex-direction:column; gap:8px; margin-top:4px;">
      <div style="font-size:12px; font-weight:700; color:var(--ink-muted); text-transform:uppercase; letter-spacing:0.05em;">Posteggio della corsa</div>
      <select id="pstEditSel" style="width:100%; font-size:16px; padding:10px; border-radius:9px; border:1px solid var(--border); background:var(--surface); color:var(--ink);">
        <option value="">Nessun posteggio (non conta nelle statistiche)</option>
        <option value="__volo">Presa al volo / per strada</option>
        ${lista.map(p=>`<option value="${escapeHtml(p.id)}">${escapeHtml(pstNome(p))}</option>`).join('')}${extra}
      </select>
      <div id="pstEditNumeri" style="display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:8px;">
        <label style="font-size:12px; color:var(--ink-muted);">Posizione in coda<input type="text" inputmode="numeric" id="pstEditCoda" value="${v(ps&&ps.coda)}" style="width:100%; min-width:0; box-sizing:border-box; font-size:16px; padding:9px; border-radius:8px; border:1px solid var(--border); background:var(--surface); color:var(--ink);"></label>
        <label style="font-size:12px; color:var(--ink-muted);">Attesa in coda (min)<input type="text" inputmode="numeric" id="pstEditAttesa" value="${v(ps&&ps.attesaMin)}" style="width:100%; min-width:0; box-sizing:border-box; font-size:16px; padding:9px; border-radius:8px; border:1px solid var(--border); background:var(--surface); color:var(--ink);"></label>
        <label style="font-size:12px; color:var(--ink-muted);">Durata corsa (min)<input type="text" inputmode="numeric" id="pstEditCorsa" value="${v(ps&&ps.corsaMin)}" style="width:100%; min-width:0; box-sizing:border-box; font-size:16px; padding:9px; border-radius:8px; border:1px solid var(--border); background:var(--surface); color:var(--ink);"></label>
      </div>
      <div class="subnote" style="margin:0;">Una corsa presa al volo non pesa sulle statistiche dei posteggi. Se lasci vuota l'attesa, la corsa non entra nel calcolo dell'incasso orario.</div>
    </div>`;
    const s = document.getElementById('pstEditSel');
    s.value = sel;
    const aggiorna = ()=>{ document.getElementById('pstEditNumeri').style.display = (s.value && s.value!=='__volo') ? 'grid' : 'none'; };
    s.addEventListener('change', aggiorna); aggiorna();
  }
  function pstLeggiBoxModifica(prev){
    const box = document.getElementById('pstEditBox');
    if(!box || box.dataset.on!=='1') return prev || null;
    const val = document.getElementById('pstEditSel').value;
    if(!val) return null;
    const num = id=>{ const t = (document.getElementById(id).value||'').trim(); if(t==='') return null; const n = parseInt(t,10); return isNaN(n)||n<0 ? null : n; };
    const base = Object.assign({}, prev||{}, { corretto:true });
    if(val==='__volo') return Object.assign(base, { inStrada:true, coda:null, attesaMin:null });
    const p = (state.posteggi||[]).find(x=>x.id===val);
    return Object.assign(base, { id: val, nome: p ? pstNome(p) : (base.nome||null), inStrada:false,
      coda: num('pstEditCoda'), attesaMin: num('pstEditAttesa'), corsaMin: num('pstEditCorsa') });
  }
  function closeEntrySheet(){ overlay.classList.remove('show'); editingEntryId = null; }
  document.getElementById('closeSheet').addEventListener('click', closeEntrySheet);

  // Swipe verso il basso per chiudere: trascinando dalla maniglia o dall'intestazione
  // (non dal corpo del pannello, per non interferire con lo scroll/i campi del form).
  (function(){
    const sheet = document.getElementById('entrySheet');
    const dragZones = [document.getElementById('entrySheetHandle'), sheet.querySelector('.sheet-head')];
    let startY=0, dy=0, dragging=false;
    function onStart(e){
      startY = e.touches[0].clientY; dy=0; dragging=true;
      sheet.style.transition='none';
    }
    function onMove(e){
      if(!dragging) return;
      dy = Math.max(0, e.touches[0].clientY - startY);
      sheet.style.transform = `translateY(${dy}px)`;
    }
    function onEnd(){
      if(!dragging) return;
      dragging=false;
      sheet.style.transition='transform .25s ease';
      if(dy > 110){
        closeEntrySheet();
        setTimeout(()=>{ sheet.style.transform=''; }, 260);
      } else {
        sheet.style.transform='translateY(0)';
        setTimeout(()=>{ sheet.style.transform=''; }, 260);
      }
    }
    dragZones.forEach(z=>{
      if(!z) return;
      z.addEventListener('touchstart', onStart, {passive:true});
      z.addEventListener('touchmove', onMove, {passive:true});
      z.addEventListener('touchend', onEnd);
      z.addEventListener('touchcancel', onEnd);
    });
  })();

  document.getElementById('amtInput').addEventListener('input', (e)=>{
    const digits = e.target.value.replace(/\D/g,'');
    const cents = digits==='' ? 0 : parseInt(digits,10);
    e.target.value = cents===0 ? '' : (cents/100).toFixed(2).replace('.', ',');
    e.target.setSelectionRange(e.target.value.length, e.target.value.length);
  });
  overlay.addEventListener('click', (e)=>{ if(e.target===overlay) closeEntrySheet(); });

  document.querySelectorAll('#kindChips .chip').forEach(chip=>{
    chip.addEventListener('click', ()=>{
      formKind = chip.dataset.kind;
      document.querySelectorAll('#kindChips .chip').forEach(c=>c.classList.toggle('active', c===chip));
      document.getElementById('tipoChips').style.display = formKind==='entrata' ? 'flex' : 'none';
      document.getElementById('altroCatRow').style.display = formKind==='spesa' ? 'block' : 'none';
      document.getElementById('ricorrenteRow').style.display = formKind==='spesa' ? 'block' : 'none';
      aggiornaRigaFattura();
    });
  });
  document.querySelectorAll('#tipoChips .chip').forEach(chip=>{
    chip.addEventListener('click', ()=>{ formTipo = chip.dataset.tipo; document.querySelectorAll('#tipoChips .chip').forEach(c=>c.classList.toggle('active', c===chip)); });
  });
  document.getElementById('altroCatSelect').addEventListener('change', (e)=>{ formAltroCat = e.target.value; aggiornaRigaFattura(); });
  document.querySelectorAll('#metodoChips .chip').forEach(chip=>{
    chip.addEventListener('click', ()=>{ formMetodo = chip.dataset.metodo; document.querySelectorAll('#metodoChips .chip').forEach(c=>c.classList.toggle('active', c===chip)); });
  });

  document.getElementById('saveEntry').addEventListener('click', async ()=>{
    const amtRaw = document.getElementById('amtInput').value;
    const amt = parseFloat((amtRaw||'').toString().replace(',','.'));
    if(isNaN(amt) || amt<=0){ showToast('Inserisci un importo valido'); return; }
    const targetDateStr = document.getElementById('entryDateInput').value || dateKey(viewDate);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(targetDateStr)){ showToast('Data non valida'); return; }
    const targetDate = new Date(targetDateStr+'T00:00:00');
    const d = ensureDay(targetDateStr);

    // Solo per voci nuove (non in modifica): avviso se esiste già una voce identica lo stesso giorno,
    // per non ritrovarsi doppioni senza accorgersene (es. corsa già arrivata da una scansione).
    if(!editingEntryId){
      const possibileDoppione = d.entries.find(e=>
        e.kind===formKind && e.metodo===formMetodo && Math.abs(e.importo-amt)<0.01
      );
      if(possibileDoppione){
        const ok = await askConfirm(
          'Possibile doppione',
          `Il ${fmtDataIt(targetDateStr)} risulta già una voce da ${fmtMoney(amt)} € con lo stesso metodo. Vuoi salvarla comunque?`,
          'Salva comunque'
        );
        if(!ok) return;
      }
    }

    // Se il turno di quel giorno è ancora in pausa, è quasi certo che ci si sia dimenticati di
    // riprenderlo: lo segnalo e offro di riprenderlo subito. La voce viene salvata in ogni caso.
    if(!editingEntryId && formKind==='entrata' && d.shiftStart && !d.shiftEnd && d.pauseStart){
      const inPausaDa = Math.max(0, Math.round((Date.now() - new Date(d.pauseStart).getTime())/60000));
      const riprendi = await askConfirm(
        'Il turno è in pausa',
        `Risulta in pausa da ${fmtDuration(inPausaDa)}: finché resta così, quel tempo non viene conteggiato tra le ore lavorate. La corsa verrà salvata in ogni caso.`,
        'Riprendi turno'
      );
      if(riprendi) await resumeShift(targetDateStr);
    }

    const payload = {
      kind: formKind,
      tipo: formKind==='entrata' ? formTipo : 'spesa',
      sottocategoria: formKind==='spesa' ? formAltroCat : null,
      metodo: formMetodo, importo: amt,
      time: document.getElementById('timeInput').value || nowTimeStr(),
      nota: document.getElementById('noteInput').value.trim()
    };
    if(formKind==='spesa'){
      if(formAltroCat!=='carburante' && document.getElementById('fatturaCheck').checked) payload.fattura = true;
      if(formLinkedRicorrenzaId){
        payload.ricorrenzaId = formLinkedRicorrenzaId;
      } else if(document.getElementById('ricorrenteCheck').checked){
        const rid = 'ric-'+Date.now();
        const meseInizio = monthKey(targetDate);
        const giorno = targetDate.getDate();
        if(!state.speseRicorrenti) state.speseRicorrenti = [];
        state.speseRicorrenti.push({
          id: rid, sottocategoria: formAltroCat, metodo: formMetodo, importo: amt,
          giorno, attiva: true, fattura: !!payload.fattura, meseInizio, meseUltimaGenerazione: meseInizio, createdAt: Date.now()
        });
        payload.ricorrenzaId = rid;
      }
    }
    const oldDayKey = dateKey(viewDate);
    const dateChanged = !!editingEntryId && oldDayKey !== targetDateStr;
    let prevLinkedScanId = null;
    let savedEntryRef = null;
    if(editingEntryId){
      const sourceDay = dateChanged ? ensureDay(oldDayKey) : d;
      const prevEntry = sourceDay.entries.find(e=>e.id===editingEntryId);
      if(prevEntry) prevLinkedScanId = prevEntry.linkedScanId || null;
      { const nuovoPst = pstLeggiBoxModifica(prevEntry && prevEntry.pst); if(nuovoPst) payload.pst = nuovoPst; }
      if(!dateChanged){
        const idx = d.entries.findIndex(e=>e.id===editingEntryId);
        if(idx>=0){
          d.entries[idx] = Object.assign({id: editingEntryId, linkedScanId: prevLinkedScanId}, payload);
          savedEntryRef = d.entries[idx];
        }
      } else {
        const oldDay = ensureDay(oldDayKey);
        const idx = oldDay.entries.findIndex(e=>e.id===editingEntryId);
        if(idx>=0) oldDay.entries.splice(idx,1);
        d.entries.push(Object.assign({id: editingEntryId, linkedScanId: prevLinkedScanId}, payload));
        savedEntryRef = d.entries[d.entries.length-1];
      }
    } else {
      d.entries.push(Object.assign({id: uid()}, payload));
      savedEntryRef = d.entries[d.entries.length-1];
      // Posteggi: se ero "occupato", questa corsa chiude la corsa in corso e torno libero da solo.
      if(formKind==='entrata' && state.settings.posteggiAttivi) chiudiCorsaPosteggio(savedEntryRef);
    }
    // Collego/aggiorno/scollego la scansione gemella in base al metodo di pagamento.
    if(savedEntryRef) syncCorseToScan(targetDateStr, savedEntryRef);
    // Se ho appena creato una ricorrenza che parte da un mese passato, recupero subito
    // i mesi già trascorsi fino ad oggi, senza aspettare il prossimo avvio dell'app.
    generaSpeseRicorrenti();
    const wasEditing = !!editingEntryId;
    const nuovaRicorrenza = !formLinkedRicorrenzaId && !!payload.ricorrenzaId;
    await saveState(); closeEntrySheet();
    if(dateChanged) viewDate = targetDate; // mi sposto sul giorno di destinazione per vedere subito la voce spostata
    if(speseMeseAperto){ renderMain(); renderSpeseMese(); }
    else if(activeTab!=='oggi') document.querySelector('.tabs button[data-tab="oggi"]').click(); else renderMain();
    showToast(nuovaRicorrenza ? 'Voce salvata: ripetuta ogni mese da ora in poi' : (dateChanged ? `Voce spostata al ${fmtDateLabel(targetDate)}` : (wasEditing ? 'Voce aggiornata' : 'Voce salvata')));
  });

  // ---------- Spese del mese (dal Riepilogo) ----------
  // Toccando "Spese" nel Riepilogo si apre l'elenco di tutte le spese del mese, con data e voce.
  // Da qui si aggiunge una spesa: dopo il salvataggio si torna su questo elenco, già aggiornato.
  let speseMeseAperto = null; // 'AAAA-MM' quando il riquadro è aperto
  const overlaySpese = document.getElementById('overlaySpeseMese');
  function renderSpeseMese(){
    const pref = speseMeseAperto; if(!pref) return;
    const [yy, mm] = pref.split('-').map(Number);
    document.getElementById('speseMeseTitolo').textContent = `Spese · ${MESI_FULL[mm-1]} ${yy}`;
    const righe = [];
    Object.entries(state.days).forEach(([k, d])=>{
      if(!k.startsWith(pref)) return;
      (d.entries||[]).forEach(e=>{ if(e && e.kind !== 'entrata') righe.push({ k, e }); });
    });
    righe.sort((a,b)=> a.k===b.k ? String(b.e.time||'').localeCompare(String(a.e.time||'')) : b.k.localeCompare(a.k));
    const tot = righe.reduce((s,r)=> s + (Number(r.e.importo)||0), 0);
    document.getElementById('speseMeseTot').innerHTML =
      `<span>${righe.length} ${righe.length===1?'spesa':'spese'}</span><b>${fmtMoney(tot)} €</b>`;
    const lista = document.getElementById('speseMeseLista');
    if(!righe.length){ lista.innerHTML = '<div class="spese-mese-vuoto">Nessuna spesa in questo mese.</div>'; return; }
    lista.innerHTML = righe.map(({k, e})=>{
      const [y,m,g] = k.split('-');
      const gs = GIORNI[new Date(k+'T00:00:00').getDay()];
      const voce = CATEGORIA_LABEL[spesaCategoria(e)] || 'Spesa';
      const det = [METODO_LABEL[e.metodo] || '', e.nota ? escapeHtml(e.nota) : ''].filter(Boolean).join(' · ');
      return `<div class="spesa-riga"><div class="spesa-data"><b>${g}/${m}</b><span>${gs}</span></div>
        <div class="spesa-voce"><b>${escapeHtml(voce)}</b>${det ? `<span>${det}</span>` : ''}</div>
        <div class="spesa-importo">${fmtMoney(Number(e.importo)||0)} €</div></div>`;
    }).join('');
  }
  function apriSpeseMese(pref){
    speseMeseAperto = pref;
    renderSpeseMese();
    document.getElementById('speseMeseSheet').scrollTop = 0;
    overlaySpese.classList.add('show');
  }
  function chiudiSpeseMese(){ overlaySpese.classList.remove('show'); speseMeseAperto = null; }
  document.addEventListener('click', ev=>{
    const b = ev.target.closest && ev.target.closest('[data-spese-mese]');
    if(b) apriSpeseMese(b.dataset.speseMese);
  });
  document.getElementById('closeSpeseMese').addEventListener('click', chiudiSpeseMese);
  overlaySpese.addEventListener('click', e=>{ if(e.target === overlaySpese) chiudiSpeseMese(); });
  document.getElementById('speseMeseAggiungi').addEventListener('click', ()=>{
    const pref = speseMeseAperto; if(!pref) return;
    openEntrySheet(null, 'spesa');
    const oggi = dateKey(new Date());
    const inp = document.getElementById('entryDateInput');
    if(!oggi.startsWith(pref)){ inp.value = pref + '-01'; document.getElementById('timeInput').value = ''; }
    else { inp.value = oggi; document.getElementById('timeInput').value = nowTimeStr(); }
    updateEntryDateHighlight();
  });
  // Swipe verso il basso dalla maniglia o dall'intestazione per chiudere
  (function(){
    const sheet = document.getElementById('speseMeseSheet');
    const zone = [document.getElementById('speseMeseHandle'), sheet.querySelector('.sheet-head')];
    let y0=0, dy=0, su=false;
    zone.forEach(z=>{
      z.addEventListener('touchstart', e=>{ y0=e.touches[0].clientY; dy=0; su=true; sheet.style.transition='none'; }, {passive:true});
      z.addEventListener('touchmove', e=>{ if(!su) return; dy=Math.max(0, e.touches[0].clientY-y0); sheet.style.transform=`translateY(${dy}px)`; }, {passive:true});
      z.addEventListener('touchend', ()=>{ if(!su) return; su=false; sheet.style.transition=''; sheet.style.transform='';
        if(dy > 90) chiudiSpeseMese(); });
    });
  })();

  // ---------- Deadline sheet ----------
  const overlayDl = document.getElementById('overlayDeadline');
  let dlCat = 'patente';
  function openDeadlineSheet(presetCat){
    dlCat = presetCat || 'patente';
    document.getElementById('dlTitolo').value='';
    document.getElementById('dlNota').value='';
    document.getElementById('dlData').value='';
    document.querySelectorAll('#dlCatChips .chip').forEach(c=>c.classList.toggle('active', c.dataset.cat===dlCat));
    overlayDl.classList.add('show');
    autoGrow(document.getElementById('dlNota'));
  }
  document.getElementById('closeSheetDl').addEventListener('click', ()=>overlayDl.classList.remove('show'));
  overlayDl.addEventListener('click', (e)=>{ if(e.target===overlayDl) overlayDl.classList.remove('show'); });
  document.querySelectorAll('#dlCatChips .chip').forEach(chip=>{
    chip.addEventListener('click', ()=>{ dlCat = chip.dataset.cat; document.querySelectorAll('#dlCatChips .chip').forEach(c=>c.classList.toggle('active', c===chip)); });
  });
  document.getElementById('saveDeadline').addEventListener('click', async ()=>{
    const titolo = document.getElementById('dlTitolo').value.trim();
    const scadenza = document.getElementById('dlData').value;
    if(!titolo || !scadenza){ showToast('Titolo e data sono obbligatori'); return; }
    state.deadlines.push({ id:uid(), titolo, categoria:dlCat, scadenza, nota: document.getElementById('dlNota').value.trim() });
    await saveState();
    overlayDl.classList.remove('show');
    showToast('Scadenza salvata');
    renderMain();
  });

  // ---------- Rinnovo scadenze ----------
  // "Rinnova" vale per ogni tipo di scadenza (revisione, assicurazione, ZTL, patente, ...).
  // Data dell'operazione: di default oggi, modificabile. Nuova scadenza: proposta in base al periodo
  // (si parte dalla scadenza attuale, o dalla data dell'operazione se si rinnova in ritardo), sempre modificabile.
  const PERIODO_DEFAULT_MESI = { patente:60, assicurazione:12, revisione:12, ztl:12, inps:3, tasse:12, altro:12 };
  const overlayRin = document.getElementById('overlayRinnovo');
  let rinId = null, rinNuovaManuale = false;
  function addMesiISO(iso, n){
    const p = iso.split('-').map(Number);
    const tot = (p[1]-1) + n;
    const ny = p[0] + Math.floor(tot/12);
    const nm = ((tot%12)+12)%12;
    const ultimo = new Date(ny, nm+1, 0).getDate();
    return `${ny}-${pad(nm+1)}-${pad(Math.min(p[2], ultimo))}`;
  }
  function fmtDataLunga(iso){
    const d = new Date(iso+'T00:00:00');
    return `${d.getDate()} ${MESI[d.getMonth()]} ${d.getFullYear()}`;
  }
  function rinCalcolaProposta(){
    const dl = state.deadlines.find(x=>x.id===rinId);
    if(!dl) return;
    const periodo = parseInt(document.getElementById('rinPeriodo').value, 10) || 0;
    const op = document.getElementById('rinData').value;
    if(!periodo || !op) return;
    const base = dl.scadenza > op ? dl.scadenza : op;
    document.getElementById('rinNuova').value = addMesiISO(base, periodo);
  }
  function openRinnovoSheet(id){
    const dl = state.deadlines.find(x=>x.id===id);
    if(!dl) return;
    rinId = id; rinNuovaManuale = false;
    document.getElementById('rinTitolo').textContent = dl.titolo;
    document.getElementById('rinSub').textContent = `${CAT_LABEL[dl.categoria]||'Altro'} · scadenza attuale: ${fmtDataLunga(dl.scadenza)}`;
    document.getElementById('rinData').value = dateKey(new Date());
    document.getElementById('rinPeriodo').value = String(dl.periodoMesi || PERIODO_DEFAULT_MESI[dl.categoria] || 12);
    rinCalcolaProposta();
    document.getElementById('annullaRinnovo').style.display = (dl.rinnovi && dl.rinnovi.length) ? 'block' : 'none';
    overlayRin.classList.add('show');
  }
  document.getElementById('closeSheetRin').addEventListener('click', ()=>overlayRin.classList.remove('show'));
  overlayRin.addEventListener('click', (e)=>{ if(e.target===overlayRin) overlayRin.classList.remove('show'); });
  document.getElementById('rinData').addEventListener('change', ()=>{ if(!rinNuovaManuale) rinCalcolaProposta(); });
  document.getElementById('rinPeriodo').addEventListener('change', ()=>{ rinNuovaManuale = false; rinCalcolaProposta(); });
  document.getElementById('rinNuova').addEventListener('input', ()=>{ rinNuovaManuale = true; });
  document.getElementById('saveRinnovo').addEventListener('click', async ()=>{
    const dl = state.deadlines.find(x=>x.id===rinId);
    if(!dl) return;
    const op = document.getElementById('rinData').value;
    const nuova = document.getElementById('rinNuova').value;
    if(!op || !nuova){ showToast('Servono la data dell\'operazione e la nuova scadenza'); return; }
    if(nuova <= op){ showToast('La nuova scadenza deve essere dopo la data dell\'operazione'); return; }
    const periodo = parseInt(document.getElementById('rinPeriodo').value, 10) || 0;
    if(!Array.isArray(dl.rinnovi)) dl.rinnovi = [];
    dl.rinnovi.push({ data: op, scadenzaPrec: dl.scadenza, scadenzaNuova: nuova });
    dl.scadenza = nuova;
    if(periodo) dl.periodoMesi = periodo;
    dl.updatedAt = new Date().toISOString();
    await saveState();
    overlayRin.classList.remove('show');
    showToast('Scadenza rinnovata');
    renderMain();
  });
  document.getElementById('annullaRinnovo').addEventListener('click', async ()=>{
    const dl = state.deadlines.find(x=>x.id===rinId);
    if(!dl || !dl.rinnovi || !dl.rinnovi.length) return;
    overlayRin.classList.remove('show');
    const ultimo = dl.rinnovi[dl.rinnovi.length-1];
    const ok = await askConfirm('Annullare l\'ultimo rinnovo?', `"${dl.titolo}" tornerà alla scadenza del ${fmtDataLunga(ultimo.scadenzaPrec)}.`, 'Annulla rinnovo');
    if(!ok) return;
    dl.rinnovi.pop();
    dl.scadenza = ultimo.scadenzaPrec;
    dl.updatedAt = new Date().toISOString();
    await saveState();
    showToast('Rinnovo annullato');
    renderMain();
  });

  // ---------- Report sheet wiring ----------
  const overlayRep = document.getElementById('overlayReport');
  let repTipoMovimento = 'entrambi';
  let repGroupBy = 'nessuno';
  let repOrderBy = 'chiave_asc';

  function updateOrderChipsLabels(){
    const wrap = document.getElementById('repOrderChips');
    const isDim = DIM_GROUPS.includes(repGroupBy);
    wrap.children[0].textContent = isDim ? 'Nome A→Z' : 'Data crescente';
    wrap.children[1].textContent = isDim ? 'Nome Z→A' : 'Data decrescente';
    document.getElementById('repOrderWrap').style.display = repGroupBy==='nessuno' ? 'none' : 'block';
  }

  function updateFilterVisibility(){
    const showTipologia = repTipoMovimento!=='spese';
    document.getElementById('repTipologiaLabel').style.display = showTipologia ? 'block' : 'none';
    document.getElementById('repTipologiaChips').style.display = showTipologia ? 'flex' : 'none';
    const showCategoria = repTipoMovimento!=='entrate';
    document.getElementById('repCategorieLabel').style.display = showCategoria ? 'block' : 'none';
    document.getElementById('repCategorieChips').style.display = showCategoria ? 'flex' : 'none';
  }


  function openReportSheet(){
    repTipoMovimento = 'entrambi';
    repGroupBy = 'nessuno';
    repOrderBy = 'chiave_asc';
    const now = new Date();
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    const last = new Date(now.getFullYear(), now.getMonth()+1, 0);
    document.getElementById('repNome').value = `Riepilogo ${MESI_FULL[now.getMonth()]} ${now.getFullYear()}`;
    document.getElementById('repFrom').value = dateKey(first);
    document.getElementById('repTo').value = dateKey(last);
    document.querySelectorAll('#repTipoChips .chip').forEach(c=>c.classList.toggle('active', c.dataset.tipo===repTipoMovimento));
    document.querySelectorAll('#repGroupChips .chip').forEach(c=>c.classList.toggle('active', c.dataset.grp===repGroupBy));
    buildMultiChipRow('repMetodiChips', METODI.filter(metodoAttivo).map(m=>[m, METODO_LABEL[m]]), 'metodo', true);
    buildMultiChipRow('repTipologiaChips', Object.entries(TIPOLOGIA_FULL), 'tipologia', true);
    buildMultiChipRow('repCategorieChips', CATEGORIE_KEYS.map(k=>[k, CATEGORIA_FULL[k]]), 'categoria', true);
    document.querySelectorAll('#repOrderChips .chip').forEach((c,i)=>c.classList.toggle('active', i===0));
    updateFilterVisibility();
    updateOrderChipsLabels();
    document.getElementById('repPreviewBox').style.display = 'none';
    document.getElementById('repPreviewBox').textContent = '';
    overlayRep.classList.add('show');
  }
  document.getElementById('closeSheetRep').addEventListener('click', ()=>overlayRep.classList.remove('show'));
  overlayRep.addEventListener('click', (e)=>{ if(e.target===overlayRep) overlayRep.classList.remove('show'); });

  document.querySelectorAll('#repTipoChips .chip').forEach(chip=>{
    chip.addEventListener('click', ()=>{
      repTipoMovimento = chip.dataset.tipo;
      document.querySelectorAll('#repTipoChips .chip').forEach(c=>c.classList.toggle('active', c===chip));
      updateFilterVisibility();
    });
  });
  document.querySelectorAll('#repGroupChips .chip').forEach(chip=>{
    chip.addEventListener('click', ()=>{
      repGroupBy = chip.dataset.grp;
      document.querySelectorAll('#repGroupChips .chip').forEach(c=>c.classList.toggle('active', c===chip));
      repOrderBy = 'chiave_asc';
      document.querySelectorAll('#repOrderChips .chip').forEach((c,i)=>c.classList.toggle('active', i===0));
      updateOrderChipsLabels();
    });
  });
  document.querySelectorAll('#repOrderChips .chip').forEach(chip=>{
    chip.addEventListener('click', ()=>{
      repOrderBy = chip.dataset.ord;
      document.querySelectorAll('#repOrderChips .chip').forEach(c=>c.classList.toggle('active', c===chip));
    });
  });

  function gatherReportOpts(){
    const fromKey = document.getElementById('repFrom').value;
    const toKey = document.getElementById('repTo').value;
    if(!fromKey || !toKey){ showToast('Imposta data inizio e fine'); return null; }
    if(fromKey>toKey){ showToast('La data di inizio è dopo quella di fine'); return null; }
    const filter = {
      tipoMovimento: repTipoMovimento,
      metodi: [...document.querySelectorAll('#repMetodiChips .chip.active')].map(c=>c.dataset.metodo),
      tipologia: [...document.querySelectorAll('#repTipologiaChips .chip.active')].map(c=>c.dataset.tipologia),
      categorie: [...document.querySelectorAll('#repCategorieChips .chip.active')].map(c=>c.dataset.categoria)
    };
    return { fromKey, toKey, filter, include:{} };
  }

  document.getElementById('repPreviewBtn').addEventListener('click', ()=>{
    const g = gatherReportOpts();
    if(!g) return;
    const data = computeReportData(g.fromKey, g.toKey, g.filter, repGroupBy, repOrderBy, g.include);
    const box = document.getElementById('repPreviewBox');
    box.innerHTML = '';
    box.appendChild(renderReportVisual(data));
    box.style.display = 'block';
    box.scrollIntoView({ behavior:'smooth', block:'nearest' });
  });

  document.getElementById('genReport').addEventListener('click', async ()=>{
    const nome = document.getElementById('repNome').value.trim();
    if(!nome){ showToast('Dai un nome al riepilogo'); return; }
    const g = gatherReportOpts();
    if(!g) return;
    const data = computeReportData(g.fromKey, g.toKey, g.filter, repGroupBy, repOrderBy, g.include);
    const periodoLabel = `Dal ${g.fromKey.split('-').reverse().join('/')} al ${g.toKey.split('-').reverse().join('/')} · ${GROUP_LABEL[repGroupBy]}`;
    state.reports.push({ id: uid(), nome, periodoLabel, generatedAt: new Date().toISOString(), data });
    await saveState();
    overlayRep.classList.remove('show');
    expandedReportId = state.reports[state.reports.length-1].id;
    if(activeTab!=='report') document.querySelector('.tabs button[data-tab="report"]').click(); else renderMain();
    showToast('Riepilogo salvato');
  });

  // ---------- FAB routing ----------
  document.getElementById('fabAdd').addEventListener('click', ()=>{
    if(activeTab==='scadenze') openDeadlineSheet();
    else if(activeTab==='report') openReportSheet();
    else openEntrySheet();
  });

