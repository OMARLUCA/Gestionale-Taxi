  // ---------- Report personalizzati ----------
  const TIPOLOGIA_FULL = { radio:'Radio', posteggio:'Posteggio', prenotazione:'Prenotazione' };
  const CATEGORIA_FULL = Object.assign({}, CATEGORIA_LABEL);
  const CATEGORIE_KEYS = Object.keys(CATEGORIA_LABEL);
  const GROUP_LABEL = { nessuno:'Totale periodo', giorno:'Giorno', settimana:'Settimana', mese:'Mese', anno:'Anno', metodo:'Metodo pagamento', tipologia:'Tipologia corsa', categoria:'Categoria spesa' };
  const TIME_GROUPS = ['giorno','settimana','mese','anno'];
  const DIM_GROUPS = ['metodo','tipologia','categoria'];

  function buildMultiChipRow(containerId, entries, dataAttr, defaultOn){
    const wrap = document.getElementById(containerId);
    wrap.innerHTML='';
    entries.forEach(([key,label])=>{
      const chip = document.createElement('div');
      chip.className = 'chip chip-sm' + (defaultOn ? ' active' : '');
      chip.dataset[dataAttr] = key;
      chip.textContent = label;
      chip.addEventListener('click', ()=> chip.classList.toggle('active'));
      wrap.appendChild(chip);
    });
  }

  function weekStartKey(dstr){
    const d = new Date(dstr+'T00:00:00');
    const day = d.getDay(); // 0 sun .. 6 sat
    const diff = (day===0 ? -6 : 1-day); // move to Monday
    d.setDate(d.getDate()+diff);
    return dateKey(d);
  }

  // Collects individual entries (movements) across the range that pass the filter
  function collectMovements(fromKey, toKey, filter){
    const out = [];
    for(const [key, day] of Object.entries(state.days)){
      if(key<fromKey || key>toKey) continue;
      for(const e of (day.entries||[])){
        if(e.kind==='entrata' && filter.tipoMovimento==='spese') continue;
        if(e.kind==='spesa' && filter.tipoMovimento==='entrate') continue;
        if(filter.metodi.length && !filter.metodi.includes(e.metodo)) continue;
        if(e.kind==='entrata'){
          if(filter.tipologia.length && !filter.tipologia.includes(e.tipo)) continue;
        } else {
          const cat = spesaCategoria(e);
          if(filter.categorie.length && !filter.categorie.includes(cat)) continue;
        }
        out.push({ dateKey:key, kind:e.kind, tipo:e.tipo, sottocategoria:e.sottocategoria, metodo:e.metodo, importo:e.importo });
      }
    }
    return out;
  }

  function bucketMovements(movements, groupBy){
    const map = new Map();
    function add(key, label, sortKey, mv){
      if(!map.has(key)) map.set(key, { key, label, sortKey, entrate:0, spese:0, count:0 });
      const g = map.get(key);
      if(mv.kind==='entrata') g.entrate += mv.importo; else g.spese += mv.importo;
      g.count++;
    }
    movements.forEach(mv=>{
      if(groupBy==='nessuno'){ add('tot','Totale periodo','tot', mv); }
      else if(groupBy==='giorno'){
        const d = new Date(mv.dateKey+'T00:00:00');
        add(mv.dateKey, `${d.getDate()} ${MESI[d.getMonth()]} ${d.getFullYear()} (${GIORNI[d.getDay()]})`, mv.dateKey, mv);
      } else if(groupBy==='settimana'){
        const ws = weekStartKey(mv.dateKey);
        const d = new Date(ws+'T00:00:00');
        add(ws, `Settimana dal ${d.getDate()} ${MESI[d.getMonth()]} ${d.getFullYear()}`, ws, mv);
      } else if(groupBy==='mese'){
        const mkey = mv.dateKey.slice(0,7);
        const [y,m] = mkey.split('-').map(Number);
        add(mkey, `${MESI_FULL[m-1].charAt(0).toUpperCase()+MESI_FULL[m-1].slice(1)} ${y}`, mkey, mv);
      } else if(groupBy==='anno'){
        const y = mv.dateKey.slice(0,4);
        add(y, y, y, mv);
      } else if(groupBy==='metodo'){
        const lm = lblMetodo(mv.metodo, mv.dateKey);
        add(mv.metodo==='app' ? 'app@'+radioIn(mv.dateKey) : mv.metodo, lm, lm, mv);
      } else if(groupBy==='tipologia'){
        if(mv.kind!=='entrata') return;
        add(mv.tipo, TIPOLOGIA_FULL[mv.tipo]||mv.tipo, TIPOLOGIA_FULL[mv.tipo]||mv.tipo, mv);
      } else if(groupBy==='categoria'){
        if(mv.kind!=='spesa') return;
        const cat = spesaCategoria(mv);
        add(cat, CATEGORIA_FULL[cat]||cat, CATEGORIA_FULL[cat]||cat, mv);
      }
    });
    return [...map.values()].map(g=> Object.assign(g, { netto: g.entrate-g.spese }));
  }

  function sortGroups(groups, orderBy){
    const arr = [...groups];
    arr.sort((a,b)=>{
      if(orderBy==='chiave_asc') return String(a.sortKey).localeCompare(String(b.sortKey));
      if(orderBy==='chiave_desc') return String(b.sortKey).localeCompare(String(a.sortKey));
      if(orderBy==='importo_asc') return a.netto-b.netto;
      if(orderBy==='importo_desc') return b.netto-a.netto;
      return 0;
    });
    return arr;
  }

  function computeReportData(fromKey, toKey, filter, groupBy, orderBy, include){
    const movements = collectMovements(fromKey, toKey, filter);
    let groups = bucketMovements(movements, groupBy);
    groups = sortGroups(groups, orderBy);
    const totals = movements.reduce((acc,mv)=>{
      if(mv.kind==='entrata') acc.entrate+=mv.importo; else acc.spese+=mv.importo;
      acc.count++; return acc;
    }, { entrate:0, spese:0, count:0 });
    totals.netto = totals.entrate - totals.spese;

    const data = { fromKey, toKey, filter, groupBy, orderBy, include, totals, groups };
    if(include.km || include.ore){
      const agg = aggregateRange(fromKey, toKey);
      if(include.km) data.km = agg.km;
      if(include.ore) data.ore = { mins: agg.mins, giorni: agg.giorniConTurno };
    }
    if(include.tasse){
      if(fromKey.slice(5)==='01-01' && toKey.slice(5)==='12-31' && fromKey.slice(0,4)===toKey.slice(0,4)){
        const year = fromKey.slice(0,4);
        data.tasse = { tipo:'anno', year, summary: yearTaxSummary(year) };
      } else if(fromKey.slice(0,7)===toKey.slice(0,7)){
        const mkey = fromKey.slice(0,7);
        data.tasse = { tipo:'mese', mkey, dich: monthDeclaration(mkey) };
      }
    }
    if(include.scadenze){
      data.scadenze = [...state.deadlines]
        .map(d=>({ titolo:d.titolo, categoria:d.categoria, scadenza:d.scadenza, giorni: daysUntil(d.scadenza) }))
        .filter(d=>d.giorni <= 45)
        .sort((a,b)=>a.giorni-b.giorni);
    }
    return data;
  }

  // Visualizzazione pulita: un numero solo per riga, raggruppato come richiesto, niente di più.
  function renderReportVisual(data){
    const wrap = document.createElement('div');
    const showE = data.filter.tipoMovimento !== 'spese';
    const showS = data.filter.tipoMovimento !== 'entrate';
    if(data.groups.length===0){
      const es = document.createElement('div'); es.className='subnote'; es.textContent = 'Nessun movimento nel periodo con questi filtri.';
      wrap.appendChild(es);
      return wrap;
    }
    data.groups.forEach(g=>{
      const row = document.createElement('div'); row.className='kv-row';
      let valTxt;
      if(showE && showS) valTxt = `+${fmtMoney(g.entrate)} / −${fmtMoney(g.spese)} €`;
      else if(showE) valTxt = `${fmtMoney(g.entrate)} €`;
      else valTxt = `${fmtMoney(g.spese)} €`;
      row.innerHTML = `<span class="k">${escapeHtml(g.label)}</span><span class="v">${valTxt}</span>`;
      wrap.appendChild(row);
    });
    if(data.groups.length>1 || data.groupBy==='nessuno'){
      const totRow = document.createElement('div'); totRow.className='kv-row total';
      let totLabel, totVal;
      if(showE && showS){ totLabel='TOTALE (entrate − spese)'; totVal=data.totals.netto; }
      else if(showE){ totLabel='TOTALE ENTRATE'; totVal=data.totals.entrate; }
      else { totLabel='TOTALE SPESE'; totVal=data.totals.spese; }
      totRow.innerHTML = `<span class="k">${totLabel}</span><span class="v">${fmtMoney(totVal)} €</span>`;
      wrap.appendChild(totRow);
    }
    return wrap;
  }

  function formatReportText(report){
    const lines = [];
    lines.push(report.nome);
    lines.push(report.periodoLabel);
    lines.push('—'.repeat(28));
    const d = report.data;
    const showE = d.filter.tipoMovimento !== 'spese';
    const showS = d.filter.tipoMovimento !== 'entrate';
    d.groups.forEach(g=>{
      let valTxt;
      if(showE && showS) valTxt = `+${fmtMoney(g.entrate)} / −${fmtMoney(g.spese)} €`;
      else if(showE) valTxt = `${fmtMoney(g.entrate)} €`;
      else valTxt = `${fmtMoney(g.spese)} €`;
      lines.push(`${g.label}: ${valTxt}`);
    });
    if(d.groups.length>1 || d.groupBy==='nessuno'){
      lines.push('—'.repeat(28));
      let totLabel, totVal;
      if(showE && showS){ totLabel='TOTALE (entrate − spese)'; totVal=d.totals.netto; }
      else if(showE){ totLabel='TOTALE ENTRATE'; totVal=d.totals.entrate; }
      else { totLabel='TOTALE SPESE'; totVal=d.totals.spese; }
      lines.push(`${totLabel}: ${fmtMoney(totVal)} €`);
    }
    return lines.join('\n');
  }

  let expandedReportId = null;
  let confirmDelReportId = null;
  let renamingReportId = null;

  function renderReportTab(container){
    const intro = document.createElement('div'); intro.className='disclaimer';
    intro.textContent = 'Scegli intervallo, filtri e raggruppamento, dai un nome e salva: resta qui pronto da rileggere, rinominare o copiare (es. per il commercialista).';
    container.appendChild(intro);

    const card = document.createElement('div'); card.className='card';
    card.innerHTML = `<h2>Riepiloghi salvati</h2>`;
    const sorted = [...state.reports].sort((a,b)=> b.generatedAt.localeCompare(a.generatedAt));
    if(sorted.length===0){
      const es = document.createElement('div'); es.className='empty-state'; es.textContent='Nessun riepilogo creato. Usa + per generarne uno.';
      card.appendChild(es);
    } else {
      sorted.forEach(rep=>{
        const row = document.createElement('div'); row.style.borderBottom='1px solid var(--border)'; row.style.padding='12px 0';
        const isRenaming = renamingReportId===rep.id;
        const head = document.createElement('div'); head.className='report-head';
        head.innerHTML = `<div class="titles">
            <div class="name">${isRenaming ? `<input type="text" id="renameInput" value="${escapeHtml(rep.nome)}">` : escapeHtml(rep.nome)}</div>
            <div class="meta">${rep.periodoLabel} · creato ${new Date(rep.generatedAt).toLocaleDateString('it-IT')}</div>
          </div>
          <div class="report-actions">
            <button data-act="rename" data-id="${rep.id}">${isRenaming?'✓':'✎'}</button>
            <button data-act="copy" data-id="${rep.id}">⧉</button>
            <button class="danger" data-act="del" data-id="${rep.id}">✕</button>
          </div>`;
        row.appendChild(head);
        const toggle = document.createElement('div'); toggle.className='report-toggle';
        toggle.textContent = expandedReportId===rep.id ? 'Nascondi dettagli ▲' : 'Mostra dettagli ▼';
        toggle.addEventListener('click', ()=>{ expandedReportId = expandedReportId===rep.id ? null : rep.id; renderMain(); });
        row.appendChild(toggle);
        if(expandedReportId===rep.id){
          const body = document.createElement('div'); body.className='report-body';
          body.appendChild(renderReportVisual(rep.data));
          row.appendChild(body);
        }
        card.appendChild(row);
      });
    }
    container.appendChild(card);

    card.querySelectorAll('[data-act="rename"]').forEach(btn=>{
      btn.addEventListener('click', async ()=>{
        const id = btn.dataset.id;
        if(renamingReportId===id){
          const input = document.getElementById('renameInput');
          const val = input ? input.value.trim() : '';
          if(val){ const rep = state.reports.find(r=>r.id===id); if(rep) rep.nome = val; await saveState(); }
          renamingReportId = null;
        } else { renamingReportId = id; }
        renderMain();
      });
    });
    card.querySelectorAll('[data-act="copy"]').forEach(btn=>{
      btn.addEventListener('click', async ()=>{
        const rep = state.reports.find(r=>r.id===btn.dataset.id);
        if(!rep) return;
        const text = formatReportText(rep);
        try{
          await navigator.clipboard.writeText(text);
          showToast('Copiato negli appunti');
        }catch(e){
          expandedReportId = rep.id;
          renderMain();
          showToast('Copia manuale: testo mostrato sotto');
        }
      });
    });
    card.querySelectorAll('[data-act="del"]').forEach(btn=>{
      btn.addEventListener('click', async ()=>{
        const id = btn.dataset.id;
        const rep = state.reports.find(r=>r.id===id);
        const nome = rep ? rep.nome : 'questo riepilogo';
        const ok = await askConfirm('Eliminare il riepilogo?', `Stai per eliminare "${nome}". L\'operazione non è reversibile.`, 'Elimina');
        if(!ok) return;
        state.reports = state.reports.filter(r=>r.id!==id);
        await saveState();
        renderMain();
      });
    });
  }

