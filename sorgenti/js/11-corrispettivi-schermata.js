  function renderCorrispettivi(container){
    const disc = document.createElement('div'); disc.className='disclaimer';
    disc.textContent = 'Registro dei corrispettivi reali: per ogni giorno mostra la somma di ciò che hai davvero registrato in Corse (metodi tracciati). L\'importo è modificabile a mano solo per correggere un errore di inserimento, non per aggiungere cifre non corrispondenti a incassi reali.';
    container.appendChild(disc);

    const nav = document.createElement('div'); nav.className='month-nav';
    nav.innerHTML = `<button id="cPrev">‹</button><div class="lbl">${MESI_FULL[corrispettiviMonth.getMonth()]} ${corrispettiviMonth.getFullYear()}</div><button id="cNext">›</button>`;
    container.appendChild(nav);
    nav.querySelector('#cPrev').addEventListener('click', ()=>{ corrispettiviMonth.setMonth(corrispettiviMonth.getMonth()-1); renderMain(); });
    nav.querySelector('#cNext').addEventListener('click', ()=>{ corrispettiviMonth.setMonth(corrispettiviMonth.getMonth()+1); renderMain(); });

    const y = corrispettiviMonth.getFullYear(), m = corrispettiviMonth.getMonth();
    const daysInMonth = new Date(y, m+1, 0).getDate();
    const mkeyC = `${y}-${pad(m+1)}`;

    let totSuggerito = 0, totEffettivo = 0, giorniModificati = 0;
    const rows = [];
    for(let d=1; d<=daysInMonth; d++){
      const date = new Date(y, m, d);
      const dk = dateKey(date);
      const sugg = corrispettivoSuggeritoGiorno(dk);
      const eff = corrispettivoEffettivoGiorno(dk);
      const isOverride = typeof getDayReadonly(dk).corrispettivoOverride==='number';
      if(isOverride) giorniModificati++;
      totSuggerito += sugg; totEffettivo += eff;
      rows.push({ dk, date, sugg, eff, isOverride });
    }

    const incassoRealeMese = aggregateEntries(mkeyC).entrate;
    const contatoreCashMese = incassoRealeMese - totEffettivo;
    const totCard = document.createElement('div'); totCard.className='card';
    totCard.innerHTML = `<h2>Totale ${MESI_FULL[m]}</h2>
      <div class="kv-row"><span class="k">Incasso reale (tutti i metodi)</span><span class="v">${fmtMoney(incassoRealeMese)} €</span></div>
      <div class="kv-row"><span class="k">Somma suggerita (da Corse tracciate)</span><span class="v">${fmtMoney(totSuggerito)} €</span></div>
      <div class="kv-row total"><span class="k">Totale corrispettivi effettivo</span><span class="v">${fmtMoney(totEffettivo)} €</span></div>
      <div class="kv-row"><span class="k">Contatore contante a parte</span><span class="v">${fmtMoney(contatoreCashMese)} €</span></div>
      ${giorniModificati>0 ? `<div class="subnote">${giorniModificati} giorno/i corretti manualmente.</div>` : ''}
      <div class="subnote">Il "Totale corrispettivi effettivo" è ciò che risulta dichiarato per questo mese nella sezione Tasse: correggendo un giorno qui, si aggiorna anche lì.</div>`;
    container.appendChild(totCard);

    const dCarb = monthDeclaration(mkeyC);
    const carbCard = document.createElement('div'); carbCard.className='card';
    carbCard.innerHTML = `<h2>Carburante</h2>
      <div class="kv-row"><span class="k">Carburante reale (totale, usato nel calcolo)</span><span class="v">${fmtMoney(dCarb.carburanteReale)} €</span></div>
      <div class="kv-row"><span class="k">− di cui pagato con carta (va in Tasse)</span><span class="v">${fmtMoney(dCarb.carburanteCartaReale)} €</span></div>
      <div class="kv-row"><span class="k">Coefficiente incasso/carburante</span><span class="v">${dCarb.coefficiente ? dCarb.coefficiente.toFixed(2) : '—'}</span></div>
      <div class="kv-row"><span class="k">Indicazione: carburante da pagare con carta</span><span class="v">${fmtMoney(dCarb.carburanteDichiarato)} €</span></div>
      <div class="subnote">Coefficiente = incasso reale ÷ carburante totale (tutti i metodi). L'indicazione è il totale corrispettivi effettivo diviso per quel coefficiente: è quanto carburante conviene pagare con la carta. In Tasse si deduce il carburante pagato davvero con la carta.</div>`;
    container.appendChild(carbCard);

    const mrecC = ensureMonth(mkeyC);
    const presenzeCalc = rows.filter(r=>r.eff>0).length;
    const ferieVal = rows.filter(r=> r.eff<=0 && getDayReadonly(r.dk).giornoMotivo==='ferie').length;
    const riposiCalc = Math.max(0, daysInMonth - presenzeCalc - ferieVal);

    const regCard = document.createElement('div'); regCard.className='card';
    regCard.innerHTML = `<button class="save-btn" id="editRegistroBtn" style="background:var(--surface-2); color:var(--ink); border:1px solid var(--border); margin-bottom:14px;">Intestazione registro (conducente, veicolo…)</button>
      <div class="kv-row"><span class="k">Foglio N. (= numero del mese)</span><span class="v">${m+1}</span></div>
      <div class="kv-row"><span class="k">Ferie nel mese <span style="font-size:10px; color:var(--amber-ink); background:var(--amber-soft); padding:2px 6px; border-radius:100px; font-weight:700;">AUTO</span></span><span class="v">${ferieVal}</span></div>
      <div class="kv-row"><span class="k">Presenze (giorni con incasso)</span><span class="v">${presenzeCalc}</span></div>
      <div class="kv-row"><span class="k">Riposi (per differenza)</span><span class="v">${riposiCalc}</span></div>
      <div class="form-row" style="margin-top:12px;"><label>Note (vanno nelle Annotazioni del PDF)</label><textarea id="noteInput" rows="3" style="width:100%; box-sizing:border-box; background:var(--surface-2); border:1px solid var(--border); color:var(--ink); font-family:'Inter', sans-serif; font-size:14px; padding:10px; border-radius:9px; resize:vertical;">${escapeHtml(mrecC.note||'')}</textarea></div>`;
    container.appendChild(regCard);

    regCard.querySelector('#noteInput').addEventListener('input', (e)=>{
      const val = e.target.value;
      clearTimeout(noteMeseTO);
      noteMeseTO = setTimeout(async ()=>{ const mr = ensureMonth(mkeyC); mr.note = val; await saveState(); }, 500);
    });
    regCard.querySelector('#noteInput').addEventListener('blur', (e)=>{
      clearTimeout(noteMeseTO);
      const mr = ensureMonth(mkeyC); mr.note = e.target.value; saveState();
    });
    regCard.querySelector('#editRegistroBtn').addEventListener('click', openRegistroSheet);

    const listCard = document.createElement('div'); listCard.className='card';
    listCard.innerHTML = `<h2>Giorno per giorno</h2><div class="subnote" style="margin-bottom:12px;">Tocca il menu solo sui giorni che NON sono un riposo normale.</div>`;
    rows.forEach(r=>{
      const row = document.createElement('div'); row.className='corr-day-row';
      const isZero = r.eff<=0;
      const motivo = getDayReadonly(r.dk).giornoMotivo || 'riposo';
      const dayLabel = document.createElement('div'); dayLabel.className='corr-day-label';
      dayLabel.innerHTML = `<div class="d">${r.date.getDate()} ${MESI[m]}</div><div class="wd">${GIORNI[r.date.getDay()]}</div>`;
      row.appendChild(dayLabel);
      const amt = document.createElement('input'); amt.type='number'; amt.step='0.01'; amt.dataset.dk=r.dk; amt.value=r.eff.toFixed(2);
      amt.className = 'corr-day-amt' + (r.eff>0 ? ' has-value' : '');
      row.appendChild(amt);
      if(isZero){
        const sel = document.createElement('select'); sel.className = `motivo-select motivo-${motivo}`; sel.dataset.dk = r.dk;
        sel.innerHTML = Object.entries(MOTIVO_LABELS).map(([k,label])=> `<option value="${k}" ${motivo===k?'selected':''}>${label}</option>`).join('');
        row.appendChild(sel);
      } else {
        const status = document.createElement('div'); status.className='corr-day-status';
        status.textContent = r.isOverride ? 'corretto a mano' : 'presenza, automatico';
        row.appendChild(status);
      }
      listCard.appendChild(row);
    });
    const legend = document.createElement('div'); legend.className='corr-legend';
    legend.innerHTML = `<span><i style="background:var(--green);"></i>presenza (incasso &gt; 0)</span>
      <span><i style="background:var(--ink-faint);"></i>riposo (default)</span>
      <span><i style="background:var(--amber);"></i>ferie</span>
      <span><i style="background:var(--red);"></i>malattia</span>
      <span><i style="background:var(--blue);"></i>guasto tecnico</span>`;
    listCard.appendChild(legend);
    container.appendChild(listCard);

    const exportCard = document.createElement('div'); exportCard.className='card';
    exportCard.innerHTML = `<h2>Esporta PDF</h2>
      <button class="save-btn" id="exportModuloMese">Compila modulo di ${MESI_FULL[m]} (PDF)</button>
      <button class="save-btn" id="exportLibroAnno" style="margin-top:10px;">Esporta libro ${y} completo (PDF)</button>`;
    container.appendChild(exportCard);
    exportCard.querySelector('#exportModuloMese').addEventListener('click', function(){
      exportModuloMese(y, m, this);
    });
    exportCard.querySelector('#exportLibroAnno').addEventListener('click', function(){
      exportLibroAnnoUfficiale(y, this);
    });

    listCard.querySelectorAll('input.corr-day-amt').forEach(inp=>{
      inp.addEventListener('focus', (e)=>{ setTimeout(()=>{ try{ e.target.select(); }catch(_){} }, 0); });
      inp.addEventListener('keydown', (e)=>{ if(e.key==='Enter'){ e.preventDefault(); e.target.blur(); } });
      inp.addEventListener('change', async (e)=>{
        const dk = e.target.dataset.dk;
        const val = parseFloat((e.target.value||'').toString().replace(',','.'));
        const day = ensureDay(dk);
        const sugg = corrispettivoSuggeritoGiorno(dk);
        if(isNaN(val) || Math.abs(val-sugg) < 0.005) day.corrispettivoOverride = null;
        else day.corrispettivoOverride = val;
        await saveState();
        renderMain();
      });
    });
    listCard.querySelectorAll('select.motivo-select').forEach(sel=>{
      sel.addEventListener('change', async (e)=>{
        const dk = e.target.dataset.dk;
        const day = ensureDay(dk);
        day.giornoMotivo = e.target.value;
        await saveState();
        renderMain();
      });
    });
  }

