  // ---------- Entries list ----------
  const TIPO_LABEL = { posteggio:'PST', radio:'RDO', prenotazione:'PRN', carburante:'CAR', altro:'ALT' };
  const CATEGORIA_LABEL = {
    assicurazione:'Assicurazione', attrezzatura:'Attrezzatura da lavoro', bollo:'Bollo auto', cancelleria:'Cancelleria', canone_radio:'Canone Radio',
    canone_tassametro:'Canone Tassametro', carburante:'Carburante', commissioni_carte:'Commissioni carte di credito', contabilita:'Contabilità',
    firma_digitale:'Firma digitale', gomme:'Gomme', interessi_finanziamento:'Interessi finanziamento auto', interessi_mutuo:'Interessi mutuo',
    lavaggi:'Lavaggi', manutenzioni:'Manutenzioni', pec:'PEC', pedaggi:'Pedaggi autostradali', rata_autoveicolo:'Rata Autoveicolo',
    ristorazione:'Ristorazione', servizi_vari:'Servizi vari', spid:'SPID aziendale', telefono:'Telefono'
  };
  // Categoria di una spesa, compatibile col vecchio formato (tipo==='carburante' o sottocategoria)
  function spesaCategoria(e){
    if(e.kind!=='spesa') return null;
    if(e.sottocategoria) return e.sottocategoria;
    if(e.tipo==='carburante') return 'carburante';
    return 'servizi_vari';
  }

  // ---------- Spese ricorrenti ----------
  function nextMonthKey(mkey){
    const [y,m] = mkey.split('-').map(Number);
    const nm = m===12 ? 1 : m+1, ny = m===12 ? y+1 : y;
    return `${ny}-${pad(nm)}`;
  }
  function meseLabel(mkey){
    const [y,m] = mkey.split('-').map(Number);
    return `${MESI_FULL[m-1]} ${y}`;
  }
  function creaSpesaRicorrenteEntry(r, mkey){
    const [y,m] = mkey.split('-').map(Number);
    const ultimoGiorno = new Date(y, m, 0).getDate();
    const giorno = Math.min(r.giorno||1, ultimoGiorno);
    const dayKey = `${mkey}-${pad(giorno)}`;
    const d = ensureDay(dayKey);
    d.entries.push({
      ...(r.fattura ? { fattura:true } : {}),
      id: uid(), kind:'spesa', tipo:'spesa',
      sottocategoria: r.sottocategoria, metodo: r.metodo, importo: r.importo,
      time: '12:00', nota: 'Spesa ricorrente',
      ricorrenzaId: r.id
    });
  }
  // Genera le occorrenze mancanti fino al mese reale corrente (mai oltre): così nei resoconti
  // la spesa ricorrente compare progressivamente col passare dei mesi, non tutta insieme in anticipo.
  function generaSpeseRicorrenti(){
    if(!state.speseRicorrenti || state.speseRicorrenti.length===0) return false;
    const meseCorrente = monthKey(new Date());
    let changed = false;
    state.speseRicorrenti.forEach(r=>{
      if(!r.attiva) return;
      let cursor = r.meseUltimaGenerazione ? nextMonthKey(r.meseUltimaGenerazione) : r.meseInizio;
      let guard = 0;
      while(cursor<=meseCorrente && guard++<600){
        creaSpesaRicorrenteEntry(r, cursor);
        r.meseUltimaGenerazione = cursor;
        changed = true;
        cursor = nextMonthKey(cursor);
      }
    });
    return changed;
  }

  // ---------- Grafico ore più produttive ----------
  const HOURLY_CHART_MIN_DATE = '2026-07-11';
  function computeHourlyProductivity(){
    const hourly = new Array(24).fill(0);
    const workingDays = new Set();
    for(const [key, day] of Object.entries(state.days)){
      if(key <= HOURLY_CHART_MIN_DATE) continue;
      let hasEntrata = false;
      for(const e of (day.entries||[])){
        if(e.kind==='entrata' && e.time){
          const h = parseInt(e.time.split(':')[0], 10);
          if(!isNaN(h) && h>=0 && h<24){ hourly[h] += e.importo; hasEntrata = true; }
        }
      }
      if(hasEntrata) workingDays.add(key);
    }
    const n = workingDays.size || 1;
    return { avg: hourly.map(v=> v/n), days: workingDays.size };
  }

  function smoothWavePath(points){
    if(points.length<2) return '';
    let d = `M ${points[0].x},${points[0].y}`;
    for(let i=0;i<points.length-1;i++){
      const p0 = points[i], p1 = points[i+1];
      const midX = (p0.x+p1.x)/2;
      d += ` C ${midX},${p0.y} ${midX},${p1.y} ${p1.x},${p1.y}`;
    }
    return d;
  }

  function renderHourlyProductivityCard(container){
    const { avg, days } = computeHourlyProductivity();
    const card = document.createElement('div'); card.className='card';
    card.innerHTML = `<h2 style="margin:0 0 4px;">Ore più produttive</h2>`;
    if(days < 3){
      const es = document.createElement('div'); es.className='subnote';
      es.textContent = 'Servono almeno un paio di giorni di corse registrate per calcolare questo grafico.';
      card.appendChild(es);
      container.appendChild(card);
      return;
    }
    function niceStep(maxV, targetTicks){
      const raw = maxV / targetTicks;
      const mag = Math.pow(10, Math.floor(Math.log10(raw||1)));
      const norm = raw / mag;
      let step;
      if(norm < 1.5) step = 1;
      else if(norm < 3) step = 2;
      else if(norm < 7) step = 5;
      else step = 10;
      return step * mag;
    }
    const rawMax = Math.max(...avg, 1);
    const gridStep = niceStep(rawMax, 5);
    const gridMax = Math.ceil(rawMax/gridStep) * gridStep;
    const maxVal = gridMax;
    const W=720, H=150, padTop=14, padBottom=26, padLeft=30, padRight=6;
    const plotW = W-padLeft-padRight;
    const points = avg.map((v,i)=>({
      x: padLeft + (i/23)*plotW,
      y: padTop + (H-padTop-padBottom) * (1 - v/maxVal)
    }));
    const linePath = smoothWavePath(points);
    const baseY = H-padBottom;
    const areaPath = `${linePath} L ${points[points.length-1].x},${baseY} L ${points[0].x},${baseY} Z`;
    const peakHour = avg.indexOf(Math.max(...avg));
    const ticks = Array.from({length:24}, (_,h)=>h);
    const tickLabels = ticks.map(h=>{
      const x = padLeft + (h/23)*plotW;
      return `<text x="${x}" y="${H-6}" font-size="12" font-weight="700" fill="var(--ink-muted)" text-anchor="middle">${h}</text>`;
    }).join('');
    const gridLines = [];
    for(let v=0; v<=gridMax+0.0001; v+=gridStep){
      const gy = padTop + (H-padTop-padBottom) * (1 - v/maxVal);
      gridLines.push(`<line x1="${padLeft}" y1="${gy}" x2="${W-padRight}" y2="${gy}" stroke="var(--border)" stroke-width="1"/>`);
      gridLines.push(`<text x="${padLeft-6}" y="${gy+3}" font-size="9.5" font-weight="600" fill="var(--ink-faint)" text-anchor="end">${Math.round(v)}</text>`);
    }
    const svg = `<svg viewBox="0 0 ${W} ${H}" style="width:100%; height:150px; display:block;">
      <defs><linearGradient id="waveFill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="var(--amber)" stop-opacity="0.35"/>
        <stop offset="100%" stop-color="var(--amber)" stop-opacity="0.02"/>
      </linearGradient></defs>
      ${gridLines.join('')}
      <path d="${areaPath}" fill="url(#waveFill)" stroke="none"/>
      <path d="${linePath}" fill="none" stroke="var(--amber)" stroke-width="2.5" stroke-linecap="round"/>
      <circle cx="${points[peakHour].x}" cy="${points[peakHour].y}" r="4.5" fill="var(--amber)"/>
      ${tickLabels}
    </svg>`;
    const wrap = document.createElement('div');
    wrap.innerHTML = svg;
    card.appendChild(wrap);
    const note = document.createElement('div'); note.className='subnote'; note.style.marginTop='4px';
    note.textContent = `Fascia più redditizia: intorno alle ${pad(peakHour)}:00, in media ${fmtMoney(avg[peakHour])} € (su ${days} giorni con corse registrate).`;
    card.appendChild(note);
    container.appendChild(card);
  }

  function renderQuickAddRow(container, dayKey){
    const row = document.createElement('div'); row.className='quick-add-row';
    row.innerHTML = `<button class="save-btn" id="quickAddCorsa">＋ Aggiungi corsa</button>
      <button class="save-btn secondary" id="quickAddSpesa">＋ Spesa</button>`;
    container.appendChild(row);
    row.querySelector('#quickAddCorsa').addEventListener('click', ()=> openEntrySheet(null, 'entrata'));
    row.querySelector('#quickAddSpesa').addEventListener('click', ()=> openEntrySheet(null, 'spesa'));
  }

  function renderEntriesCard(container, dayKey, day, compact){
    const card = document.createElement('div'); card.className='card';
    const entries = [...day.entries].sort((a,b)=>(a.time||'').localeCompare(b.time||''));
    const entrate = entries.filter(e=>e.kind==='entrata').reduce((s,e)=>s+e.importo,0);
    const spese = entries.filter(e=>e.kind==='spesa').reduce((s,e)=>s+e.importo,0);
    const dt = document.createElement('div'); dt.className='day-total';
    dt.innerHTML = `<h2 style="margin:0;">${compact?'Corse di oggi':'Movimenti'}</h2><span class="num pos">${fmtMoney(entrate)} €</span>`;
    card.appendChild(dt);
    renderCorseStats(card, day, entrate);
    if(entries.length===0){
      const es = document.createElement('div'); es.className='empty-state'; es.textContent='Nessuna voce registrata per questo giorno.'; card.appendChild(es);
    } else {
      const hint = document.createElement('div'); hint.className='subnote'; hint.style.marginBottom='6px';
      hint.textContent = 'Tocca una voce per modificarla, scorri verso sinistra per eliminarla.';
      card.appendChild(hint);
      entries.forEach(en=>{
        const swipe = document.createElement('div'); swipe.className='entry-swipe';
        const spCat = en.kind==='spesa' ? spesaCategoria(en) : null;
        const iconCls = en.kind==='spesa' ? (spCat==='carburante'?'carburante':'altro') : (en.tipo||'posteggio');
        const iconTxt = en.kind==='spesa' ? (spCat==='carburante'?'CAR':'SPS') : (TIPO_LABEL[en.tipo]||'—');
        const label = en.kind==='spesa' ? (CATEGORIA_LABEL[spCat]||'Spesa') : (en.tipo||'corsa');
        swipe.innerHTML = `<div class="entry-delete-reveal" data-id="${en.id}">Elimina</div>
          <div class="entry-row-content" data-id="${en.id}">
            <div class="entry-icon ${iconCls}">${iconTxt}</div>
            <div class="entry-mid"><div class="t1">${label}</div><div class="t2">${en.time||''} · <b>${en.metodo ? lblMetodo(en.metodo, dayKey) : 'Contanti'}</b>${en.pst&&en.pst.nome?' · da '+escapeHtml(en.pst.nome)+(en.pst.inStrada?' (per strada)':''):''}${en.nota?' · '+escapeHtml(en.nota):''}</div></div>
            <div class="entry-amt ${en.kind==='spesa'?'neg':'pos'}">${en.kind==='spesa'?'-':''}${fmtMoney(en.importo)} €</div>
          </div>`;
        card.appendChild(swipe);
      });
    }
    container.appendChild(card);

    const dayAgg = aggregateDayEntries(entries, dayKey);

    const corseEntries = entries.filter(e=>e.kind==='entrata');
    const tracc = state.settings.tracciato || {};
    const elettroniciEntries = corseEntries.filter(e=>tracc[e.metodo]===true);
    const contantiEntries = corseEntries.filter(e=>tracc[e.metodo]!==true);
    const elettroniciTot = elettroniciEntries.reduce((s,e)=>s+e.importo,0);
    const contantiTot = contantiEntries.reduce((s,e)=>s+e.importo,0);
    const sumCard = document.createElement('div'); sumCard.className='card'; sumCard.innerHTML = `<h2>Riepilogo giornata</h2>`;
    const rec1 = document.createElement('div'); rec1.className='corse-stats'; rec1.style.marginTop='4px';
    rec1.innerHTML = `<div class="stat"><span class="k">Totale spese</span><span class="v">${fmtMoney(spese)} €</span></div>
      <div class="stat"><span class="k">Corse totali</span><span class="v">${corseEntries.length}</span></div>`;
    sumCard.appendChild(rec1);
    const rec2 = document.createElement('div'); rec2.className='corse-stats';
    rec2.innerHTML = `<div class="stat"><span class="k">Pag. elettronici (${elettroniciEntries.length})</span><span class="v">${fmtMoney(elettroniciTot)} €</span></div>
      <div class="stat"><span class="k">Pag. contanti (${contantiEntries.length})</span><span class="v">${fmtMoney(contantiTot)} €</span></div>`;
    sumCard.appendChild(rec2);
    const note = document.createElement('div'); note.className='subnote'; note.style.marginTop='8px';
    const traccLabels = METODI.filter(m=>metodoAttivo(m) && tracc[m]===true).map(m=>METODO_LABEL[m]||m);
    const contLabels = METODI.filter(m=>metodoAttivo(m) && tracc[m]!==true).map(m=>METODO_LABEL[m]||m);
    note.textContent = `Elettronici = ${traccLabels.join(', ')||'nessuno'}. Contanti = ${contLabels.join(', ')||'nessuno'}. Modificabile in Impostazioni.`;
    sumCard.appendChild(note);
    container.appendChild(sumCard);
    renderTipologiaMetodoBreakdown(container, dayAgg, 'oggi');

    let openRowContent = null;
    function closeOpenRow(){
      if(openRowContent){ openRowContent.style.transform = ''; openRowContent = null; }
    }
    card.querySelectorAll('.entry-row-content').forEach(rc=>{
      let startX=0, startY=0, dx=0, decided=false, horizontal=false, suppressClick=false;
      const REVEAL = 84;
      rc.addEventListener('touchstart', (e)=>{
        if(openRowContent && openRowContent!==rc) closeOpenRow();
        startX = e.touches[0].clientX; startY = e.touches[0].clientY;
        dx = 0; decided=false; horizontal=false;
        rc.style.transition='none';
      }, {passive:true});
      rc.addEventListener('touchmove', (e)=>{
        const cx = e.touches[0].clientX - startX;
        const cy = e.touches[0].clientY - startY;
        if(!decided){
          if(Math.abs(cx)>8 || Math.abs(cy)>8){ decided=true; horizontal = Math.abs(cx)>Math.abs(cy); }
        }
        if(!horizontal) return;
        rc.style.willChange = 'transform'; // solo mentre la riga si muove
        dx = Math.min(0, Math.max(cx, -REVEAL-16));
        rc.style.transform = `translateX(${dx}px)`;
      }, {passive:true});
      rc.addEventListener('touchend', ()=>{
        rc.style.transition='transform .18s ease';
        if(horizontal){
          suppressClick = true;
          setTimeout(()=> suppressClick=false, 300);
          if(dx < -REVEAL*0.5){ rc.style.transform = `translateX(-${REVEAL}px)`; openRowContent = rc; }
          else { rc.style.transform = ''; if(openRowContent===rc) openRowContent=null; }
          setTimeout(()=>{ rc.style.willChange = ''; }, 250);
        }
      });
      rc.addEventListener('click', ()=>{
        if(suppressClick) return;
        if(openRowContent===rc){ closeOpenRow(); return; }
        const en = day.entries.find(e=>e.id===rc.dataset.id);
        if(en) openEntrySheet(en);
      });
    });
    card.querySelectorAll('.entry-delete-reveal').forEach(btn=>{
      btn.addEventListener('click', async ()=>{
        const id = btn.dataset.id;
        const d = ensureDay(dayKey);
        const en = d.entries.find(e=>e.id===id);
        const descr = en ? `${en.kind==='spesa'?'spesa':'voce'} di ${fmtMoney(en.importo)} €${en.time?' delle '+en.time:''}` : 'questa voce';
        const ok = await askConfirm('Eliminare la voce?', `Stai per eliminare ${descr}. L\'operazione non è reversibile.`, 'Elimina');
        if(!ok) return;
        if(en && en.linkedScanId) unlinkCorseFromScan(en);
        segnaVociEliminate([id]);
        d.entries = d.entries.filter(e=>e.id!==id);
        await saveState(); renderMain();
      });
    });
  }

