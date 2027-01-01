  // ---------- Aggregation ----------
  function aggregateEntries(prefix){
    // returns totals over all days whose key starts with prefix (YYYY-MM or YYYY)
    let km=0, mins=0;
    const byTipo = { posteggio:0, radio:0, prenotazione:0 };
    const byTipoCount = { posteggio:0, radio:0, prenotazione:0 };
    const byMetodoEntrata = {}; METODI.forEach(m=>byMetodoEntrata[m]=0);
    const byMetodoEntrataCount = {}; METODI.forEach(m=>byMetodoEntrataCount[m]=0);
    const byCategoria = {};
    const byCategoriaCount = {};
    let carburanteReale=0, carburanteCartaReale=0, altreSpese=0, altreNonTracciate=0, entrate=0, speseTot=0;
    const appPerRadio = {};
    for(const [key, day] of Object.entries(state.days)){
      if(!key.startsWith(prefix)) continue;
      if(typeof day.kmStart==='number' && typeof day.kmEnd==='number' && day.kmEnd>=day.kmStart) km += (day.kmEnd-day.kmStart);
      if(day.shiftStart && day.shiftEnd) mins += workedMinutes(day);
      for(const e of (day.entries||[])){
        if(e.kind==='entrata'){
          entrate += e.importo;
          if(byTipo.hasOwnProperty(e.tipo)){ byTipo[e.tipo]+=e.importo; byTipoCount[e.tipo]++; }
          if(byMetodoEntrata.hasOwnProperty(e.metodo)){ byMetodoEntrata[e.metodo]+=e.importo; byMetodoEntrataCount[e.metodo]++; }
          if(e.metodo==='app'){ const r = radioIn(key); const x = appPerRadio[r] || (appPerRadio[r]={sum:0,n:0}); x.sum+=e.importo; x.n++; }
        } else {
          speseTot += e.importo;
          const cat = spesaCategoria(e);
          byCategoria[cat] = (byCategoria[cat]||0) + e.importo;
          byCategoriaCount[cat] = (byCategoriaCount[cat]||0) + 1;
          if(cat==='carburante'){ carburanteReale += e.importo; if(e.metodo==='carta') carburanteCartaReale += e.importo; }
          else { altreSpese += e.importo; if(!e.fattura && e.metodo && state.settings.tracciato[e.metodo]===false) altreNonTracciate += e.importo; }
        }
      }
    }
    return { km, mins, byTipo, byTipoCount, byMetodoEntrata, byMetodoEntrataCount, byCategoria, byCategoriaCount, carburanteReale, carburanteCartaReale, altreSpese, altreNonTracciate, entrate, speseTot, appPerRadio };
  }

  function aggregateRange(fromKey, toKey){
    let km=0, mins=0;
    const byTipo = { posteggio:0, radio:0, prenotazione:0 };
    const byMetodoEntrata = {}; METODI.forEach(m=>byMetodoEntrata[m]=0);
    const byCategoria = {};
    let carburanteReale=0, altreSpese=0, entrate=0, speseTot=0, giorniConTurno=0;
    for(const [key, day] of Object.entries(state.days)){
      if(key<fromKey || key>toKey) continue;
      if(typeof day.kmStart==='number' && typeof day.kmEnd==='number' && day.kmEnd>=day.kmStart) km += (day.kmEnd-day.kmStart);
      if(day.shiftStart && day.shiftEnd){ mins += workedMinutes(day); giorniConTurno++; }
      for(const e of (day.entries||[])){
        if(e.kind==='entrata'){
          entrate += e.importo;
          if(byTipo.hasOwnProperty(e.tipo)) byTipo[e.tipo]+=e.importo;
          if(byMetodoEntrata.hasOwnProperty(e.metodo)) byMetodoEntrata[e.metodo]+=e.importo;
        } else {
          speseTot += e.importo;
          const cat = spesaCategoria(e);
          byCategoria[cat] = (byCategoria[cat]||0) + e.importo;
          if(cat==='carburante') carburanteReale += e.importo;
          else altreSpese += e.importo;
        }
      }
    }
    return { km, mins, byTipo, byMetodoEntrata, byCategoria, carburanteReale, altreSpese, entrate, speseTot, giorniConTurno };
  }

  // ---------- Riepilogo ----------
  // Quanto si deve dare a radio e app: per ogni corsa vale la percentuale in vigore quel giorno.
  function calcolaDaCorrispondere(prefix){
    const per = {};
    Object.keys(state.days||{}).forEach(k=>{
      if(!k.startsWith(prefix)) return;
      ((state.days[k]||{}).entries||[]).forEach(e=>{
        if(!e || e.kind!=='entrata') return;
        const pct = pctPer(e.metodo, k);
        if(!(pct>0)) return;
        const r = per[e.metodo] || (per[e.metodo] = { n:0, incasso:0, dovuto:0, pcts:new Set() });
        r.n++; r.incasso += e.importo||0; r.dovuto += (e.importo||0)*pct/100; r.pcts.add(pct);
      });
    });
    return per;
  }
  function renderDaCorrispondere(container, monthPrefix, yearPrefix){
    const blocco = (titolo, per)=>{
      const righe = METODI.filter(mm=> per[mm]);
      if(!righe.length) return `<div class="subnote" style="margin:4px 0 10px;">${titolo}: niente da corrispondere.</div>`;
      const tot = righe.reduce((s,mm)=> s+per[mm].dovuto, 0);
      return `<div style="font-size:11px; font-weight:700; color:var(--ink-faint); text-transform:uppercase; letter-spacing:0.05em; margin:6px 0 2px;">${titolo}</div>` +
        righe.map(mm=>{ const r = per[mm]; const p = [...r.pcts].map(x=>String(x).replace('.',',')+'%').join(' / ');
          return `<div class="kv-row"><span class="k">${escapeHtml(mm==='app' ? radioConf().app : (METODO_LABEL[mm]||mm))} <span style="color:var(--ink-faint); font-weight:400; font-size:0.8em;">(${r.n} · ${fmtMoney(r.incasso)} € · ${p})</span></span><span class="v">${fmtMoney(r.dovuto)} €</span></div>`; }).join('') +
        `<div class="kv-row" style="font-weight:700;"><span class="k">Totale da dare</span><span class="v">${fmtMoney(tot)} €</span></div>`;
    };
    const mese = calcolaDaCorrispondere(monthPrefix), anno = calcolaDaCorrispondere(yearPrefix);
    if(!Object.keys(anno).length && !metodiConPercentuale().some(mm=> pctPer(mm, dateKey(new Date()))>0)) return;
    const card = document.createElement('div'); card.className='card';
    card.innerHTML = `<h2>Da corrispondere</h2>` + blocco(MESI_FULL[riepilogoMonth.getMonth()]+' '+riepilogoMonth.getFullYear(), mese) + blocco('Anno '+yearPrefix, anno) +
      `<div class="subnote" style="margin-top:6px;">Calcolato sulle corse con una percentuale impostata in Impostazioni → Radio e app. Solo promemoria: non entra nelle spese.</div>`;
    container.appendChild(card);
  }

  function renderRiepilogo(container){
    const monthPrefix = monthKey(riepilogoMonth);
    const yearPrefix = `${riepilogoMonth.getFullYear()}`;
    const m = aggregateEntries(monthPrefix);
    const y = aggregateEntries(yearPrefix);

    const nav = document.createElement('div'); nav.className='month-nav';
    nav.innerHTML = `<button id="rPrev">‹</button><div class="lbl">${MESI_FULL[riepilogoMonth.getMonth()]} ${riepilogoMonth.getFullYear()}</div><button id="rNext">›</button>`;
    container.appendChild(nav);
    nav.querySelector('#rPrev').addEventListener('click', ()=>{ riepilogoMonth.setMonth(riepilogoMonth.getMonth()-1); renderMain(); });
    nav.querySelector('#rNext').addEventListener('click', ()=>{ riepilogoMonth.setMonth(riepilogoMonth.getMonth()+1); renderMain(); });

    const oreMese = m.mins/60;
    const mediaOraria = oreMese > 0 ? (m.entrate/oreMese) : null;
    const resaKm = m.km > 0 ? (m.entrate/m.km) : null;

    const card1 = document.createElement('div'); card1.className='card';
    card1.innerHTML = `<h2>${monthPrefix === monthKey(new Date()) ? "Mese in corso" : "Totali del mese"}</h2><div class="stat-grid">
      <div class="stat-box"><div class="lbl">Entrate</div><div class="val green">${fmtMoney(m.entrate)} €</div></div>
      <button type="button" class="stat-box stat-tappabile" data-spese-mese="${monthPrefix}" aria-label="Vedi le spese del mese"><div class="lbl">Spese <span class="stat-freccia" aria-hidden="true">›</span></div><div class="val red">${fmtMoney(m.speseTot)} €</div></button>
      <div class="stat-box"><div class="lbl">Netto</div><div class="val gold">${fmtMoney(m.entrate-m.speseTot)} €</div></div>
      <div class="stat-box"><div class="lbl">Km percorsi</div><div class="val">${m.km.toLocaleString('it-IT')} km</div></div>
      <div class="stat-box"><div class="lbl">Ore lavorate</div><div class="val">${fmtDuration(m.mins)}</div></div>
      <div class="stat-box"><div class="lbl">Giorni con turno</div><div class="val">${Object.entries(state.days).filter(([k,d])=>k.startsWith(monthPrefix)&&d.shiftStart).length}</div></div>
      <div class="stat-box"><div class="lbl">Media oraria</div><div class="val">${mediaOraria!=null ? fmtMoney(mediaOraria)+' €/h' : '—'}</div></div>
      <div class="stat-box"><div class="lbl">Resa al km</div><div class="val">${resaKm!=null ? fmtMoney(resaKm)+' €/km' : '—'}</div></div>
    </div>`;
    container.appendChild(card1);

    renderTipologiaMetodoBreakdown(container, m, 'mese');
    renderDaCorrispondere(container, monthPrefix, yearPrefix);

    const catEntries = Object.entries(m.byCategoria).filter(([k,v])=>v>0).sort((a,b)=>b[1]-a[1]);
    if(catEntries.length>0){
      const card3b = document.createElement('div'); card3b.className='card'; card3b.innerHTML = `<h2>Spese per categoria · mese</h2>`;
      catEntries.forEach(([cat,val])=>{
        const r = document.createElement('div'); r.className='kv-row';
        r.innerHTML = `<span class="k">${CATEGORIA_LABEL[cat]||'Spesa'} <span style="color:var(--ink-faint); font-weight:400; font-size:0.75em;">(${m.byCategoriaCount[cat]||0})</span></span><span class="v">${fmtMoney(val)} €</span>`;
        card3b.appendChild(r);
      });
      container.appendChild(card3b);
    }

    const card4 = document.createElement('div'); card4.className='card';
    card4.innerHTML = `<h2>Totale anno ${riepilogoMonth.getFullYear()}</h2><div class="stat-grid">
      <div class="stat-box"><div class="lbl">Netto annuo</div><div class="val gold">${fmtMoney(y.entrate-y.speseTot)} €</div></div>
      <div class="stat-box"><div class="lbl">Km annui</div><div class="val">${y.km.toLocaleString('it-IT')} km</div></div>
      <div class="stat-box"><div class="lbl">Entrate</div><div class="val green">${fmtMoney(y.entrate)} €</div></div>
      <div class="stat-box"><div class="lbl">Spese</div><div class="val red">${fmtMoney(y.speseTot)} €</div></div>
    </div>`;
    container.appendChild(card4);
  }

  // ---------- Tax calc helpers ----------
  function calcIRPEF(base){
    if(base<=0) return 0;
    let imposta = Math.min(base,28000)*0.23;
    if(base>28000) imposta += (Math.min(base,50000)-28000)*0.33;
    if(base>50000) imposta += (base-50000)*0.43;
    return imposta;
  }
  function calcINPS(baseImponibile, cfg){
    const eccedente = Math.max(0, baseImponibile - cfg.minimale);
    let fisso = cfg.fisso, variabile = eccedente*(cfg.aliquotaEcc/100);
    if(cfg.riduzione35){ fisso*=0.65; variabile*=0.65; }
    return fisso+variabile;
  }

  function monthDeclaration(mkey){
    const agg = aggregateEntries(mkey);
    const s = state.settings;
    let minima = 0;
    METODI.forEach(m=>{ if(s.tracciato[m]) minima += agg.byMetodoEntrata[m]; });
    // La dichiarazione è la somma di ciò che risulta nel Registro corrispettivi giorno per giorno
    // (comprese le correzioni manuali fatte lì): non è più un valore separato da editare qui.
    let dichiarazione = 0;
    Object.keys(state.days).forEach(dk=>{ if(dk.startsWith(mkey)) dichiarazione += corrispettivoEffettivoGiorno(dk); });
    const coefficiente = agg.carburanteReale>0 ? (agg.entrate/agg.carburanteReale) : null;
    const carburanteDichiarato = coefficiente ? (dichiarazione/coefficiente) : 0;
    return {
      incassoReale: agg.entrate,
      contatoreCash: agg.entrate - minima,
      minima, dichiarazione,
      carburanteReale: agg.carburanteReale,
      carburanteCartaReale: agg.carburanteCartaReale,
      coefficiente, carburanteDichiarato,
      // Con la fattura (o un altro documento) una spesa si scarica sempre, comunque sia stata pagata.
      // Senza, vale la stessa regola degli incassi: solo se il metodo è tra quelli tracciati (Impostazioni).
      // Il carburante fa eccezione: si scarica solo se pagato con carta, anche con la fattura.
      altreSpese: agg.altreSpese - agg.altreNonTracciate
    };
  }

  // ---- Forma dell'attività (per anno) ----
  // tipo: 'singolo' | 'collaboratore' | 'familiare'. Se l'anno non ha una scelta, vale quella dell'anno prima.
  function formaAttivita(year){
    let y = year, rec = null, annoScelta = null;
    for(let i = 0; i < 30; i++, y--){ const r = getYearReadonly(`${y}`); if(r && r.forma){ rec = r; annoScelta = y; break; } }
    // Quota e rata del collaboratore restano quelle dell'ultimo anno in cui sono state scritte;
    // i mesi invece valgono solo per il loro anno (un anno nuovo riparte da 12).
    const ultimo = campo => { for(let i = 0, a = year; i < 30; i++, a--){ const v = (getYearReadonly(`${a}`)||{})[campo]; if(v != null) return v; } return null; };
    const proprio = getYearReadonly(`${year}`) || {};
    const r = { forma: rec && rec.forma, quotaFamiliare: ultimo('quotaFamiliare'), collabRata: ultimo('collabRata'),
                mesiFamiliare: proprio.mesiFamiliare, mesiCollab: proprio.mesiCollab, collabDeducibile: rec ? rec.collabDeducibile : undefined };
    const quota = Math.min(49, Math.max(0, Number(r.quotaFamiliare != null ? r.quotaFamiliare : 49)));
    return {
      tipo: r.forma || 'singolo',
      quota,
      famMesi: Math.min(12, Math.max(1, Number(r.mesiFamiliare || 12))),
      collabRata: Number(r.collabRata != null ? r.collabRata : (state.settings.inpsFisso||0)/4),
      collabMesi: Math.min(12, Math.max(1, Number(r.mesiCollab || 12))),
      collabDeducibile: r.collabDeducibile !== false,
      ereditata: annoScelta !== null && annoScelta !== year
    };
  }
  const FORMA_NOME = { singolo:'Tassista singolo', collaboratore:'Con collaboratore', familiare:'Impresa familiare' };
  // Anni tra cui scegliere "da quando vale": dal primo anno con dei dati a oggi.
  function formaAnni(){
    const ora = new Date().getFullYear();
    const conDati = Object.keys(state.days).concat(Object.keys(state.years)).map(k=>parseInt(k,10)).filter(a=> a>=2000 && a<=ora);
    const primo = conDati.length ? Math.min(...conDati) : ora;
    const anni = []; for(let a = ora; a >= primo; a--) anni.push(a);
    return anni;
  }
  const formaMaiScelta = ()=> !Object.values(state.years).some(y=> y && y.forma);
  // La scelta vale da quell'anno in poi, senza doverla ripetere; gli anni prima restano com'erano.
  function impostaForma(tipo, dalAnno){
    ensureYear(`${dalAnno}`).forma = tipo;
    Object.keys(state.years).forEach(k=>{ if(Number(k) > dalAnno && state.years[k] && state.years[k].forma) state.years[k].forma = tipo; });
  }
  // Calcolo di una persona nel regime ordinario: INPS (fisso e minimale in proporzione ai mesi),
  // IRPEF a scaglioni, addizionale regionale.
  function calcPersonaOrdinario(base, mesi, cfg, detrazioni){
    const frazione = (mesi||12)/12;
    const c = Object.assign({}, cfg, { fisso: cfg.fisso*frazione, minimale: cfg.minimale*frazione });
    const inps = base > 0 || frazione > 0 ? calcINPS(base, c) : 0;
    const reddito = Math.max(0, base - inps);
    const irpefLorda = calcIRPEF(reddito);
    const irpefNetta = Math.max(0, irpefLorda - (detrazioni||0));
    const s = state.settings;
    const addRegionale = s.addRegionaleAttiva ? reddito * (s.addRegionalePerc/100) : 0;
    const aliquotaMarginale = reddito > 50000 ? 43 : reddito > 28000 ? 33 : reddito > 0 ? 23 : 0;
    return { base, inps, inpsFisso: c.fisso, reddito, irpefLorda, irpefNetta, addRegionale, aliquotaMarginale,
             totale: irpefNetta + inps + addRegionale };
  }
  // Simulazione impresa familiare: per ogni quota del familiare (0-49%) quanto paga il titolare, il familiare e la famiglia.
  function simulaQuoteFamiliari(year){
    const ts = yearTaxSummary(year);
    const s = state.settings;
    const cfgOrd = { fisso:s.inpsFisso, minimale:s.inpsMinimale, aliquotaEcc:s.inpsAliquotaEcc, riduzione35:false };
    const f = formaAttivita(year);
    const base = ts.ordinario.baseAnteInps;
    const detrMed = ts.ordinario.detrMed;
    const righe = [];
    for(let q = 0; q <= 49; q++){
      const t = calcPersonaOrdinario(base*(1-q/100), 12, cfgOrd, detrMed);
      const fa = calcPersonaOrdinario(base*q/100, f.famMesi, cfgOrd, 0);
      righe.push({ q, titolare: t.totale, familiare: fa.totale, totale: t.totale + fa.totale, aliqT: t.aliquotaMarginale, aliqF: fa.aliquotaMarginale });
    }
    return righe;
  }

  function yearTaxSummary(year){
    let dichiarazioneTot=0, carburanteDichTot=0, altreSpeseTot=0;
    for(let mo=0; mo<12; mo++){
      const mkey = `${year}-${pad(mo+1)}`;
      const d = monthDeclaration(mkey);
      dichiarazioneTot += d.dichiarazione;
      // In Tasse si deduce il carburante pagato davvero con la carta (quello documentato).
      // Il "carburante da dichiarare" calcolato col coefficiente resta solo un'indicazione
      // (nei Corrispettivi) di quanto conviene pagare con la carta.
      carburanteDichTot += d.carburanteCartaReale;
      altreSpeseTot += d.altreSpese;
    }
    const speseMedicheTot = getYearReadonly(`${year}`).speseMediche || 0;
    const ammortamentoTot = getYearReadonly(`${year}`).ammortamentoAutoveicolo || 0;
    const s = state.settings;
    const cfgINPS = { fisso:s.inpsFisso, minimale:s.inpsMinimale, aliquotaEcc:s.inpsAliquotaEcc, riduzione35:s.inpsRiduzione35 };
    const dirittoCamerale = s.dirittoCamerale || 0;

    // Ordinario: il diritto camerale è un costo deducibile, come le altre spese.
    const baseAnteInps = Math.max(0, dichiarazioneTot - carburanteDichTot - altreSpeseTot - ammortamentoTot - dirittoCamerale);
    // La riduzione INPS del 35% esiste solo nel regime forfettario (va chiesta all'INPS): nell'ordinario non si applica mai.
    const cfgOrd = Object.assign({}, cfgINPS, { riduzione35:false });
    const detrMed = (s.detrMedichePerc/100) * Math.max(0, speseMedicheTot - s.franchigiaMediche);
    // Forma dell'attività (vale anno per anno): singolo, con collaboratore, impresa familiare.
    const forma = formaAttivita(year);
    let baseTitolare = baseAnteInps, inpsCollab = 0, familiare = null;
    if(forma.tipo === 'collaboratore'){
      // Il titolare paga l'INPS (rate fisse) del collaboratore; se a suo carico, la deduce dal proprio reddito.
      inpsCollab = forma.collabRata * 4 * (forma.collabMesi/12);
      if(forma.collabDeducibile) baseTitolare = Math.max(0, baseAnteInps - inpsCollab);
    } else if(forma.tipo === 'familiare'){
      // Il reddito si divide secondo la quota del familiare (max 49%): ognuno paga IRPEF, INPS e addizionale sulla sua parte.
      const q = forma.quota/100;
      baseTitolare = baseAnteInps * (1-q);
      familiare = calcPersonaOrdinario(baseAnteInps * q, forma.famMesi, cfgOrd, 0);
      familiare.quota = forma.quota;
    }
    const tit = calcPersonaOrdinario(baseTitolare, 12, cfgOrd, detrMed);
    const inpsOrdinario = tit.inps;
    const redditoIrpef = tit.reddito;
    const irpefLorda = tit.irpefLorda;
    const irpefNetta = tit.irpefNetta;
    const addRegionale = tit.addRegionale;
    // Il diritto camerale è dovuto in ogni caso, in entrambi i regimi: qui lo riaggiungo come costo reale da versare
    // (nell'ordinario ha già ridotto l'imponibile sopra, ma va comunque pagato per intero).
    // Con il collaboratore il titolare paga anche l'INPS del collaboratore.
    const totaleOrdinario = irpefNetta + inpsOrdinario + addRegionale + dirittoCamerale + inpsCollab;

    // Forfettario: nessuna spesa reale deducibile (il coefficiente di redditività le tiene già conto), niente addizionali.
    const aliquotaForfEffettiva = s.regimeVantaggio5 ? 5 : s.aliquotaSostitutiva;
    const redditoForfAnte = dichiarazioneTot * (s.coeffRedditivita/100);
    const inpsForf = calcINPS(redditoForfAnte, cfgINPS);
    const redditoSostitutiva = Math.max(0, redditoForfAnte - inpsForf);
    const impostaSostitutiva = (aliquotaForfEffettiva/100) * redditoSostitutiva;
    const totaleForf = impostaSostitutiva + inpsForf + dirittoCamerale;

    const credito = getYearReadonly(`${year}`).creditoAnnoPrecedente || 0;
    const accontiVersati = getYearReadonly(`${year}`).accontiVersati || 0;
    const sogliaForfettario = 85000;
    const superaSoglia = dichiarazioneTot > sogliaForfettario;
    const vicinoSoglia = !superaSoglia && dichiarazioneTot > sogliaForfettario*0.85;

    // Pagamenti dell'anno dopo, tenuti separati perché sono due cose diverse:
    //  - RATE FISSE INPS: i contributi sul minimale, 4 rate uguali ogni anno (maggio, agosto, novembre, febbraio).
    //    Non sono acconti e non dipendono dal reddito.
    //  - ACCONTI: anticipi sulle tasse dell'anno dopo, calcolati su quelle di quest'anno (metodo storico, 100%):
    //    IRPEF (o imposta sostitutiva) + INPS sulla parte di reddito sopra il minimale.
    //    L'addizionale regionale non ha acconto. Sotto 51,65 euro l'acconto IRPEF non è dovuto.
    //    Ordinario (soggetti ISA, come i tassisti): 50% a giugno e 50% a novembre. Forfettario: 40% e 60%.
    const inpsFissoOrd = cfgINPS.fisso;
    const inpsVarOrd = Math.max(0, inpsOrdinario - inpsFissoOrd);
    const accIrpefOrd = irpefNetta > 51.65 ? irpefNetta : 0;
    const accontoOrdinario = accIrpefOrd + inpsVarOrd;
    const inpsFissoForf = cfgINPS.fisso * (cfgINPS.riduzione35 ? 0.65 : 1);
    const inpsVarForf = Math.max(0, inpsForf - inpsFissoForf);
    const accImpForf = impostaSostitutiva > 51.65 ? impostaSostitutiva : 0;
    const accontoForf = accImpForf + inpsVarForf;


    return {
      dichiarazioneTot, carburanteDichTot, altreSpeseTot, speseMedicheTot, ammortamentoTot, credito, accontiVersati,
      dirittoCamerale, sogliaForfettario, superaSoglia, vicinoSoglia, aliquotaForfEffettiva,
      forma, familiare, inpsCollab, aliquotaMarginale: tit.aliquotaMarginale,
      ordinario: { baseAnteInps, baseTitolare, inpsCollab, inps:inpsOrdinario, redditoIrpef, irpefLorda, detrMed, irpefNetta, addRegionale, totale:totaleOrdinario, totaleNetto:Math.max(0,totaleOrdinario-credito-accontiVersati), acconto:accontoOrdinario, accontoImposta:accIrpefOrd, accontoInps:inpsVarOrd, inpsFisso:inpsFissoOrd, quotaGiugno:0.5, accontoGiugno:accontoOrdinario*0.5, accontoNovembre:accontoOrdinario*0.5, nomeImposta:'IRPEF' },
      forfettario: { redditoForfAnte, inps:inpsForf, redditoSostitutiva, impostaSostitutiva, totale:totaleForf, totaleNetto:Math.max(0,totaleForf-credito-accontiVersati), acconto:accontoForf, accontoImposta:accImpForf, accontoInps:inpsVarForf, inpsFisso:inpsFissoForf, quotaGiugno:0.4, accontoGiugno:accontoForf*0.4, accontoNovembre:accontoForf*0.6, nomeImposta:'Imposta sostitutiva' }
    };
  }

  // ---------- Annualità tab ----------
  function anniConDati(){
    const anni = new Set([annoSelezionato]);
    const oggi = new Date().getFullYear();
    for(let y=2005; y<=oggi; y++) anni.add(y);
    Object.keys(state.days).forEach(k=> anni.add(parseInt(k.slice(0,4),10)));
    return [...anni].sort((a,b)=>a-b);
  }


