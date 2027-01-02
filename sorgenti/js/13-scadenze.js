  // ---------- Scadenze tab ----------
  function daysUntil(dateStr){
    const target = new Date(dateStr+'T00:00:00');
    const today = new Date(); today.setHours(0,0,0,0);
    return Math.round((target-today)/86400000);
  }
  function deadlineStatus(days){
    if(days<0) return 'scaduta';
    if(days<=7) return 'urgente';
    if(days<=30) return 'vicina';
    return 'lontana';
  }
  const STATUS_LABEL = { scaduta:'Scaduta', urgente:'Urgente', vicina:'In arrivo', lontana:'Programmata' };
  const CAT_LABEL = { patente:'Patente', assicurazione:'Assicurazione', revisione:'Revisione', ztl:'ZTL', inps:'INPS', tasse:'Tasse', altro:'Altro' };

  // ---------- Avvisi in Oggi: una striscia sottile, si apre toccandola ----------
  // Raccoglie le scadenze vicine e i documenti di Contabilità non ancora inviati.
  let alertDismissedIds = [], avvisiAperti = false;
  function renderAvvisi(container){
    const posto = document.createElement('div');
    container.appendChild(posto);
    const disegna = ()=>{
      const scadenze = state.deadlines
        .map(d=> Object.assign({}, d, { giorni: daysUntil(d.scadenza) }))
        .filter(d=> d.giorni<=30 && !alertDismissedIds.includes(d.id))
        .sort((a,b)=>a.giorni-b.giorni);
      const abb = abbonamentoAvviso();
      const voci = scadenze.map(d=>({ testo:d.titolo, rossa:d.giorni<0, vai:()=> goToTab('scadenze'),
        quando: d.giorni<0 ? `scaduta da ${Math.abs(d.giorni)} gg` : (d.giorni===0 ? 'scade oggi' : `tra ${d.giorni} gg`) }))
        .concat(contDaSollecitare().map(d=>({ testo:d.titolo, quando:'da inviare', vai:()=>{ contVista='da_inviare'; contCartella=null; goToTab('contabilita'); } }))).concat(abb);
      if(!voci.length){ posto.innerHTML = ''; return; }
      const nDoc = voci.length - scadenze.length - abb.length, nVia = scadenze.filter(d=>d.giorni<0).length, nIn = scadenze.length - nVia;
      const titolo = [nVia && (nVia===1 ? '1 scaduta' : nVia + ' scadute'), nIn && nIn + ' in scadenza',
        nDoc && (nDoc===1 ? '1 documento non inviato' : nDoc + ' documenti non inviati'), abb.length && 'Abbonamento ' + abb[0].quando].filter(Boolean).join(' · ');
      posto.innerHTML = `<div class="avvisi ${voci.some(v=>v.rossa) ? 'scaduta' : ''} ${avvisiAperti ? 'aperti' : ''}">
        <button type="button" class="avvisi-testa" aria-expanded="${avvisiAperti}"><span class="avvisi-icona">⚠</span>
          <span class="avvisi-titolo"><b>${escapeHtml(titolo)}</b></span><span class="avvisi-freccia">›</span></button>
        <div class="avvisi-corpo"><div>${voci.map((v,i)=>`<button type="button" class="avvisi-riga" data-i="${i}"><span>${escapeHtml(v.testo)}</span><em class="${v.rossa ? 'rossa' : ''}">${v.quando}</em></button>`).join('')}
          ${scadenze.length ? '<button type="button" class="avvisi-nascondi">Nascondi le scadenze per ora</button>' : ''}</div></div></div>`;
      const box = posto.firstElementChild, testa = box.querySelector('.avvisi-testa');
      testa.addEventListener('click', ()=>{
        avvisiAperti = !avvisiAperti;
        box.classList.toggle('aperti', avvisiAperti); testa.setAttribute('aria-expanded', avvisiAperti);
      });
      box.querySelectorAll('.avvisi-riga').forEach(r=> r.addEventListener('click', ()=> voci[+r.dataset.i].vai()));
      const nascondi = box.querySelector('.avvisi-nascondi');
      if(nascondi) nascondi.addEventListener('click', ()=>{ scadenze.forEach(d=> alertDismissedIds.push(d.id)); disegna(); });
    };
    disegna();
    contPrimaLettura().then(ok=>{ if(ok && posto.isConnected) disegna(); });
  }

  function renderScadenze(container){
    const seedBtn = document.createElement('button');
    seedBtn.className = 'seed-btn';
    seedBtn.textContent = `+ Aggiungi scadenze fiscali standard ${new Date().getFullYear()}`;
    seedBtn.addEventListener('click', async ()=>{
      const y = new Date().getFullYear();
      const standard = [
        { titolo:'INPS rata fissa (gen-mar)', categoria:'inps', scadenza:`${y}-05-16` },
        { titolo:'INPS rata fissa (apr-giu)', categoria:'inps', scadenza:`${y}-08-20` },
        { titolo:'INPS rata fissa (lug-set)', categoria:'inps', scadenza:`${y}-11-16` },
        { titolo:'INPS rata fissa (ott-dic)', categoria:'inps', scadenza:`${y+1}-02-16` },
        { titolo:'Saldo + 1° acconto imposte', categoria:'tasse', scadenza:`${y}-06-30` },
        { titolo:'2° acconto imposte', categoria:'tasse', scadenza:`${y}-11-30` }
      ];
      let added=0;
      standard.forEach(s=>{
        // Una scadenza già rinnovata (data spostata in avanti) conta come presente: non la ricreo.
        const exists = state.deadlines.some(d=>d.titolo===s.titolo && (d.scadenza===s.scadenza || (d.rinnovi && d.rinnovi.some(r=>r.scadenzaPrec===s.scadenza))));
        if(!exists){ state.deadlines.push(Object.assign({id:uid(), nota:''}, s)); added++; }
      });
      await saveState();
      showToast(added>0 ? `Aggiunte ${added} scadenze` : 'Già presenti');
      renderMain();
    });
    container.appendChild(seedBtn);

    const ztlBtn = document.createElement('button');
    ztlBtn.className = 'seed-btn';
    ztlBtn.textContent = '+ Aggiungi ZTL (nome paese e scadenza)';
    ztlBtn.addEventListener('click', ()=> openDeadlineSheet('ztl'));
    container.appendChild(ztlBtn);

    const card = document.createElement('div'); card.className='card';
    card.innerHTML = `<h2>Prossime scadenze</h2>`;
    const sorted = [...state.deadlines].sort((a,b)=> a.scadenza.localeCompare(b.scadenza));
    if(sorted.length===0){
      const es = document.createElement('div'); es.className='empty-state'; es.textContent='Nessuna scadenza registrata. Usa + per aggiungerne una.';
      card.appendChild(es);
    } else {
      sorted.forEach(dl=>{
        const days = daysUntil(dl.scadenza);
        const status = deadlineStatus(days);
        const row = document.createElement('div'); row.className='deadline-row';
        const dateFmt = new Date(dl.scadenza+'T00:00:00');
        const dstr = `${dateFmt.getDate()} ${MESI[dateFmt.getMonth()]} ${dateFmt.getFullYear()}`;
        let daysTxt = days<0 ? `${Math.abs(days)}gg fa` : (days===0 ? 'oggi' : `tra ${days}gg`);
        const ultimoRin = (dl.rinnovi && dl.rinnovi.length) ? dl.rinnovi[dl.rinnovi.length-1] : null;
        let ultimoRinTxt = '';
        if(ultimoRin && ultimoRin.data){
          const rd = new Date(ultimoRin.data+'T00:00:00');
          ultimoRinTxt = `<div class="deadline-last">↻ Ultimo rinnovo: ${rd.getDate()} ${MESI[rd.getMonth()]} ${rd.getFullYear()}</div>`;
        }
        row.innerHTML = `<div class="deadline-badge ${status}"></div>
          <div class="deadline-mid"><div class="t1">${escapeHtml(dl.titolo)}</div><div class="t2">${CAT_LABEL[dl.categoria]||'Altro'} · ${dstr} · ${daysTxt}${dl.nota?' · '+escapeHtml(dl.nota):''}</div>${ultimoRinTxt}<div class="deadline-actions"><button class="deadline-renew" data-id="${dl.id}">↻ Rinnova</button></div></div>
          <div class="deadline-status ${status}">${STATUS_LABEL[status]}</div>
          <button class="deadline-del" data-id="${dl.id}">✕</button>`;
        card.appendChild(row);
      });
    }
    container.appendChild(card);
    card.querySelectorAll('.deadline-renew').forEach(btn=>{
      btn.addEventListener('click', ()=> openRinnovoSheet(btn.dataset.id));
    });
    card.querySelectorAll('.deadline-del').forEach(btn=>{
      btn.addEventListener('click', async ()=>{
        const dl = state.deadlines.find(d=>d.id===btn.dataset.id);
        const nome = dl ? dl.titolo : 'questa scadenza';
        const ok = await askConfirm('Eliminare la scadenza?', `Stai per eliminare "${nome}". L\'operazione non è reversibile.`, 'Elimina');
        if(!ok) return;
        state.deadlines = state.deadlines.filter(d=>d.id!==btn.dataset.id);
        await saveState(); renderMain();
      });
    });
  }

