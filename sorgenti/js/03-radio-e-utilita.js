
  const MESI = ['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'];
  const MESI_FULL = ['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'];
  const GIORNI = ['dom','lun','mar','mer','gio','ven','sab'];
  const METODI = ['carta','contanti','app','globix','centrale','aggeggio','buoni','satispay','bonifico','stp','partner','uber','bolt','freenow'];
  // Radio: decide come si chiama l'app della radio e quali metodi della radio compaiono.
  // Il metodo interno resta sempre 'app': cambia solo il nome mostrato, i dati non si toccano.
  const RADIO_CONF = {
    '4040': { nome:'4040', app:'AppTAXI', buoni:'Buoni', metodi:['app','globix','centrale','buoni'], scansioni:true },
    '8585': { nome:'8585', app:'INTAXI',  buoni:'Buoni', metodi:['app','globix','buoni'], scansioni:false },
    '6969': { nome:'6969', app:'ITTAXI',  buoni:'Buoni cartacei', metodi:['app','stp','buoni','partner'], scansioni:false }
  };
  const METODI_BASE = ['carta','contanti','aggeggio','satispay','bonifico'];
  const APP_ESTERNE = ['uber','bolt','freenow'];
  function radioConf(){ return RADIO_CONF[(state.settings && state.settings.radio) || '4040'] || RADIO_CONF['4040']; }
  function metodoAttivo(m){
    if(METODI_BASE.includes(m)) return true;
    if(APP_ESTERNE.includes(m)) return !!(state.settings.appEsterne && state.settings.appEsterne[m]);
    return radioConf().metodi.includes(m);
  }
  // Metodi che possono avere una percentuale da corrispondere: quelli della radio + le app esterne attive.
  function metodiConPercentuale(){ return METODI.filter(m=> !METODI_BASE.includes(m) && metodoAttivo(m)); }
  // Percentuale valida in un certo giorno: lo storico tiene la data da cui vale ogni valore.
  function pctPer(m, dayKey){
    const st = (state.settings.percentuali||{})[m];
    if(!st || !st.length) return 0;
    let v = 0;
    st.slice().sort((a,b)=> a.da.localeCompare(b.da)).forEach(x=>{ if(x.da <= dayKey) v = x.pct; });
    return v;
  }
  function pctDal(m, dayKey){
    const st = ((state.settings.percentuali||{})[m]||[]).filter(x=>x.da<=dayKey).sort((a,b)=> a.da.localeCompare(b.da));
    return st.length ? st[st.length-1].da : null;
  }
  function applicaRadio(){
    const c = radioConf();
    METODO_LABEL.app = c.app; METODO_LABEL.buoni = c.buoni;
    document.querySelectorAll('#metodoChips .chip').forEach(ch=>{
      const m = ch.dataset.metodo;
      if(m==='app') ch.textContent = c.app;
      if(m==='buoni') ch.textContent = c.buoni;
      let corrente = false; try{ corrente = formMetodo===m; }catch(_){}
      ch.style.display = (metodoAttivo(m) || corrente) ? '' : 'none';
    });
  }
  // Radio in vigore in un certo giorno: lo storico tiene la data da cui vale ogni radio,
  // così cambiando radio le corse passate mantengono il nome dell'app di allora.
  function radioIn(dayKey){
    const st = (state.settings.radioStorico||[]).slice().sort((a,b)=> a.da.localeCompare(b.da));
    let r = null;
    st.forEach(x=>{ if(!dayKey || x.da <= dayKey) r = x.radio; });
    return r || (st.length ? st[0].radio : (state.settings.radio||'4040'));
  }
  function radioConfIn(dayKey){ return RADIO_CONF[radioIn(dayKey)] || RADIO_CONF['4040']; }
  function lblMetodo(m, dayKey){
    if(m==='app') return radioConfIn(dayKey).app;
    if(m==='buoni') return radioConfIn(dayKey).buoni;
    return METODO_LABEL[m] || m;
  }
  // Nome da mostrare per il metodo di una scansione (le scansioni salvano 'AppTAXI').
  function scanMetLbl(m, dayKey){ return m==='AppTAXI' ? radioConfIn(dayKey).app : (m==='Buoni' ? radioConfIn(dayKey).buoni : (m||'')); }
  const METODI_ELETTRONICI = ['carta','globix','centrale','buoni','app'];
  const MOTIVO_LABELS = { riposo:'Riposo', ferie:'Ferie', guasto_tecnico:'Guasto tecnico', malattia:'Malattia' };

  function aggregateDayEntries(entries, dayKey){
    const byTipo = { posteggio:0, radio:0, prenotazione:0 };
    const byTipoCount = { posteggio:0, radio:0, prenotazione:0 };
    const byMetodoEntrata = {}; METODI.forEach(m=>byMetodoEntrata[m]=0);
    const byMetodoEntrataCount = {}; METODI.forEach(m=>byMetodoEntrataCount[m]=0);
    const appPerRadio = {};
    for(const e of entries){
      if(e.kind!=='entrata') continue;
      if(byTipo.hasOwnProperty(e.tipo)){ byTipo[e.tipo]+=e.importo; byTipoCount[e.tipo]++; }
      if(byMetodoEntrata.hasOwnProperty(e.metodo)){ byMetodoEntrata[e.metodo]+=e.importo; byMetodoEntrataCount[e.metodo]++; }
      if(e.metodo==='app'){ const r = radioIn(dayKey); const x = appPerRadio[r] || (appPerRadio[r]={sum:0,n:0}); x.sum+=e.importo; x.n++; }
    }
    return { byTipo, byTipoCount, byMetodoEntrata, byMetodoEntrataCount, appPerRadio };
  }

  // Card riutilizzabile "Corse per tipologia" + "Per metodo di pagamento", usata sia nel
  // Riepilogo mensile sia nel riepilogo giornaliero della tab Corse.
  function renderTipologiaMetodoBreakdown(container, agg, periodLabel){
    const card2 = document.createElement('div'); card2.className='card'; card2.innerHTML = `<h2>Corse per tipologia · ${periodLabel}</h2>`;
    const totT = agg.byTipoCount.radio + agg.byTipoCount.posteggio + agg.byTipoCount.prenotazione;
    [['radio','Radio'],['posteggio','Posteggio'],['prenotazione','Prenotazione']].forEach(([k,label])=>{
      const row = document.createElement('div'); row.className='breakdown-row';
      const pct = totT>0 ? Math.round((agg.byTipoCount[k]/totT)*100) : 0;
      row.innerHTML = `<div class="bd-head"><div class="lbl">${label} <span style="color:var(--ink-faint); font-weight:400; font-size:0.75em;">(${agg.byTipoCount[k]})</span></div><div class="val"><span class="pct">${pct}%</span> · ${fmtMoney(agg.byTipo[k])} €</div></div><div class="bar-track"><div class="bar-fill ${k}" style="width:${pct}%"></div></div>`;
      card2.appendChild(row);
    });
    container.appendChild(card2);

    const card3 = document.createElement('div'); card3.className='card'; card3.innerHTML = `<h2>Per metodo di pagamento · ${periodLabel}</h2>`;
    const totM = METODI.reduce((s,mm)=> s + agg.byMetodoEntrataCount[mm], 0);
    const righe = [];
    METODI.filter(mm=> metodoAttivo(mm) || agg.byMetodoEntrataCount[mm]>0).forEach(mm=>{
      const perR = agg.appPerRadio || {};
      if(mm==='app' && Object.keys(perR).length){
        // Le corse app divise per radio: ognuna col nome dell'app di quel periodo.
        Object.keys(perR).forEach(r=> righe.push([mm, (RADIO_CONF[r]||RADIO_CONF['4040']).app, perR[r].n, perR[r].sum]));
      } else righe.push([mm, METODO_LABEL[mm], agg.byMetodoEntrataCount[mm], agg.byMetodoEntrata[mm]]);
    });
    righe.forEach(([mm, nome, n, sum])=>{
      const row = document.createElement('div'); row.className='breakdown-row';
      const pct = totM>0 ? Math.round((n/totM)*100) : 0;
      const cls = mm==='carta'?'radio':(mm==='contanti'?'prenotazione':'posteggio');
      row.innerHTML = `<div class="bd-head"><div class="lbl">${escapeHtml(nome)} <span style="color:var(--ink-faint); font-weight:400; font-size:0.75em;">(${n})</span></div><div class="val"><span class="pct">${pct}%</span> · ${fmtMoney(sum)} €</div></div><div class="bar-track"><div class="bar-fill ${cls}" style="width:${pct}%"></div></div>`;
      card3.appendChild(row);
    });
    container.appendChild(card3);
  }
  const METODO_LABEL = { carta:'Carta', contanti:'Contanti', app:'App', globix:'Globix', centrale:'Importo centrale', aggeggio:'MyPos', buoni:'Buoni', satispay:'Satispay', bonifico:'Bonifico', stp:'STP', partner:'Corse partner', uber:'Uber', bolt:'Bolt', freenow:'FreeNow' };

  function pad(n){ return String(n).padStart(2,'0'); }
  function dateKey(d){ return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; }
  function monthKey(d){ return `${d.getFullYear()}-${pad(d.getMonth()+1)}`; }
  function isSameDay(a,b){ return dateKey(a)===dateKey(b); }
  function fmtMoney(n){ return (n||0).toLocaleString('it-IT', {minimumFractionDigits:2, maximumFractionDigits:2}); }
  function fmtDateLabel(d){ return `${d.getDate()} ${MESI[d.getMonth()]} ${d.getFullYear()}`; }
  function fmtDaySub(d){ return `(${GIORNI[d.getDay()]})`; }
  function durationMinutes(startISO, endISO){
    if(!startISO) return 0;
    const start = new Date(startISO).getTime();
    const end = endISO ? new Date(endISO).getTime() : Date.now();
    return Math.max(0, Math.round((end-start)/60000));
  }
  function fmtDuration(mins){ return `${Math.floor(mins/60)}h ${pad(mins%60)}m`; }
  function workedMinutes(day){
    if(!day || !day.shiftStart) return 0;
    // Regola: una pausa "aperta" congela il conteggio solo finché il turno è IN CORSO.
    // Se il turno ha già una fine, quella comanda: altrimenti una pausa rimasta aperta per errore
    // troncherebbe il turno al momento della pausa, mostrando poche ore senza alcun segnale
    // (il campo "minuti di pausa" resterebbe a 0 e il calo sarebbe inspiegabile).
    const endPoint = day.shiftEnd ? new Date(day.shiftEnd).getTime()
                   : (day.pauseStart ? new Date(day.pauseStart).getTime() : Date.now());
    const raw = Math.max(0, Math.round((endPoint - new Date(day.shiftStart).getTime())/60000));
    return Math.max(0, raw - (day.pausedMinutes||0));
  }
  function currentPauseMinutes(day){
    if(!day || !day.pauseStart) return 0;
    return Math.max(0, Math.round((Date.now() - new Date(day.pauseStart).getTime())/60000));
  }
  function fmtHMS(ms){
    const t = Math.floor(ms/1000);
    return `${pad(Math.floor(t/3600))}:${pad(Math.floor((t%3600)/60))}:${pad(t%60)}`;
  }
  function nowTimeStr(){ const d = new Date(); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
  function uid(){ return Date.now().toString(36) + Math.random().toString(36).slice(2,7); }
  function escapeHtml(s){ const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }
  function autoGrow(el){ if(!el) return; el.style.height='auto'; el.style.height=(el.scrollHeight)+'px'; if(!el._autoGrowBound){ el.addEventListener('input', ()=>{ el.style.height='auto'; el.style.height=(el.scrollHeight)+'px'; }); el._autoGrowBound=true; } }

