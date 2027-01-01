  // ---------- Tasse tab ----------
  // Riepilogo compatto di tutti i mesi dell'anno: incassi, spese e dichiarazione in sequenza.
  function renderRiepilogoMensileTasse(container, year){
    const card = document.createElement('div'); card.className='card';
    card.innerHTML = `<h2>Riepilogo mensile · ${year}</h2>`;
    const table = document.createElement('div'); table.className='mes-table';
    table.innerHTML = `<div class="mes-row mes-head"><span class="mm">Mese</span><span>Incassi</span><span>Spese</span><span>Dich.</span></div>`;
    let totIncassi=0, totSpese=0, totDich=0, righe=0;
    for(let mo=0; mo<12; mo++){
      const mk = `${year}-${pad(mo+1)}`;
      const agg = aggregateEntries(mk);
      const dd = monthDeclaration(mk);
      if(agg.entrate===0 && agg.speseTot===0 && dd.dichiarazione===0) continue;
      righe++;
      totIncassi += agg.entrate; totSpese += agg.speseTot; totDich += dd.dichiarazione;
      const row = document.createElement('div'); row.className='mes-row';
      row.innerHTML = `<span class="mm">${MESI[mo]}</span><span>${fmtMoney(agg.entrate)} €</span><span>${fmtMoney(agg.speseTot)} €</span><span>${fmtMoney(dd.dichiarazione)} €</span>`;
      table.appendChild(row);
    }
    if(righe===0){
      const empty = document.createElement('div'); empty.className='subnote'; empty.style.padding='10px 0';
      empty.textContent = `Nessun dato ancora per il ${year}.`;
      table.appendChild(empty);
    } else {
      const totRow = document.createElement('div'); totRow.className='mes-row mes-total';
      totRow.innerHTML = `<span class="mm">Tot.</span><span>${fmtMoney(totIncassi)} €</span><span>${fmtMoney(totSpese)} €</span><span>${fmtMoney(totDich)} €</span>`;
      table.appendChild(totRow);
    }
    card.appendChild(table);
    container.appendChild(card);
  }

  function renderTasse(container){
    const year = annoSelezionato;

    const nav = document.createElement('div'); nav.className='month-nav';
    nav.innerHTML = `<div class="lbl" style="margin:0 auto;">Anno ${year}</div>`;
    container.appendChild(nav);
    const navHint = document.createElement('div'); navHint.className='subnote'; navHint.style.cssText='text-align:center; margin-top:-6px; margin-bottom:10px;';
    navHint.textContent = 'Per cambiare anno usa il selettore in alto nella schermata.';
    container.appendChild(navHint);

    const disc = document.createElement('div'); disc.className='disclaimer';
    disc.textContent = 'Stima semplificata per pianificare gli accantonamenti. Non sostituisce il commercialista: verifica sempre aliquote, gestione INPS e importi effettivi prima di dichiarare.';
    container.appendChild(disc);

    renderRiepilogoMensileTasse(container, year);

    const cMed = document.createElement('div'); cMed.className='card';
    cMed.innerHTML = `<h2>Spese mediche · anno ${year}</h2>`;
    const yRecMed = getYearReadonly(`${year}`);
    const medRow = document.createElement('div'); medRow.className='input-row';
    medRow.innerHTML = `<label>Spese mediche sostenute nell'anno</label><input type="number" step="1" id="medInput" value="${yRecMed.speseMediche.toFixed(2)}">`;
    cMed.appendChild(medRow);
    const medNote = document.createElement('div'); medNote.className='subnote';
    medNote.textContent = 'Un unico totale per l\'intero anno, non più da inserire mese per mese.';
    cMed.appendChild(medNote);
    container.appendChild(cMed);
    medRow.querySelector('#medInput').addEventListener('input', (e)=>{
      const val = parseFloat(e.target.value);
      clearTimeout(medTO);
      medTO = setTimeout(async ()=>{
        const yrec = ensureYear(`${year}`);
        yrec.speseMediche = isNaN(val) ? 0 : val;
        await saveState();
      }, 500);
    });
    medRow.querySelector('#medInput').addEventListener('blur', (e)=>{
      clearTimeout(medTO);
      const val = parseFloat(e.target.value);
      const yrec = ensureYear(`${year}`);
      yrec.speseMediche = isNaN(val) ? 0 : val;
      saveState();
    });

    const cAmm = document.createElement('div'); cAmm.className='card';
    cAmm.innerHTML = `<h2>Ammortamento autoveicolo · anno ${year}</h2>`;
    const yRecAmm = getYearReadonly(`${year}`);
    const ammRow = document.createElement('div'); ammRow.className='input-row';
    ammRow.innerHTML = `<label>Quota di ammortamento dell'anno</label><input type="number" step="1" id="ammInput" value="${yRecAmm.ammortamentoAutoveicolo.toFixed(2)}">`;
    cAmm.appendChild(ammRow);
    const ammNote = document.createElement('div'); ammNote.className='subnote';
    ammNote.textContent = 'Dato annuale, calcolato dal commercialista in base al costo e al piano di ammortamento del veicolo. Riduce la base imponibile solo nel regime ordinario: nel forfettario non si deducono le spese reali.';
    cAmm.appendChild(ammNote);
    container.appendChild(cAmm);
    ammRow.querySelector('#ammInput').addEventListener('input', (e)=>{
      const val = parseFloat(e.target.value);
      clearTimeout(ammTO);
      ammTO = setTimeout(async ()=>{
        const yrec = ensureYear(`${year}`);
        yrec.ammortamentoAutoveicolo = isNaN(val) ? 0 : val;
        await saveState();
      }, 500);
    });
    ammRow.querySelector('#ammInput').addEventListener('blur', (e)=>{
      clearTimeout(ammTO);
      const val = parseFloat(e.target.value);
      const yrec = ensureYear(`${year}`);
      yrec.ammortamentoAutoveicolo = isNaN(val) ? 0 : val;
      saveState();
    });

    // Annual comparison
    const ts = yearTaxSummary(year);

    const yRec = getYearReadonly(`${year}`);
    const kmLavoroAnno = aggregateEntries(`${year}`).km;
    const kmIniEff = kmInizioEffettivo(year);
    const c4b = document.createElement('div'); c4b.className='card';
    c4b.innerHTML = `<h2>Chilometri ${year} · lavoro vs personali</h2>`;
    const kmGrid = document.createElement('div'); kmGrid.className='km-grid';
    const annoChiuso = year < new Date().getFullYear();
    const kmFinEff = kmFineEffettivo(year);
    const finAMano = !!(yRec.kmFinaleAMano && typeof yRec.kmFinale==='number');
    const iniAMano = typeof yRec.kmIniziale==='number';
    const notaKm = aMano => `<div class="km-origine">${aMano ? 'scritto a mano · svuota per tornare automatico' : 'automatico · puoi correggerlo'}</div>`;
    kmGrid.innerHTML = `<div class="field"><label>Km a inizio anno</label><input type="number" inputmode="numeric" id="kmIniInput" value="${kmIniEff!==null ? kmIniEff : ''}" placeholder="es. 84200">${notaKm(iniAMano)}</div>
      <div class="field"><label>${annoChiuso ? 'Km a fine anno' : 'Km attuali (ultimo turno)'}</label><input type="number" inputmode="numeric" id="kmFinInput" value="${kmFinEff!==null ? kmFinEff : ''}" placeholder="es. 97650">${notaKm(finAMano)}</div>`;
    c4b.appendChild(kmGrid);
    const kmResultWrap = document.createElement('div');
    c4b.appendChild(kmResultWrap);
    function renderKmResult(){
      const ini = parseFloat(document.getElementById('kmIniInput').value);
      const fin = parseFloat(document.getElementById('kmFinInput').value);
      kmResultWrap.innerHTML='';
      if(!isNaN(ini) && !isNaN(fin) && fin>=ini){
        const kmTotali = fin-ini;
        const kmPersonali = Math.max(0, kmTotali - kmLavoroAnno);
        kmResultWrap.innerHTML = `
          <div class="kv-row"><span class="k">Km totali percorsi (contachilometri)</span><span class="v">${kmTotali.toLocaleString('it-IT')} km</span></div>
          <div class="kv-row"><span class="k">Km di lavoro (somma turni registrati)</span><span class="v">${kmLavoroAnno.toLocaleString('it-IT')} km</span></div>
          <div class="kv-row total"><span class="k">Km personali (per differenza)</span><span class="v">${kmPersonali.toLocaleString('it-IT')} km</span></div>`;
      } else {
        kmResultWrap.innerHTML = `<div class="subnote">Inserisci entrambi i km del contachilometri per vedere il calcolo.</div>`;
      }
    }
    const kmNote = document.createElement('div'); kmNote.className='subnote';
    kmNote.textContent = `I km di fine anno si prendono da soli dall'ultimo turno chiuso dell'anno; quelli di inizio anno sono i km di fine ${year-1}. Puoi correggerli a mano: se svuoti un campo torna automatico.`;
    c4b.appendChild(kmNote);
    container.appendChild(c4b);
    renderKmResult();
    // Salva solo ciò che è stato cambiato a mano: un campo uguale al valore automatico resta automatico,
    // un campo svuotato torna automatico.
    function salvaKmAnnoValori(){
      const ini = document.getElementById('kmIniInput').value.trim();
      const fin = document.getElementById('kmFinInput').value.trim();
      const yr = ensureYear(`${year}`);
      const iniAuto = kmFineEffettivo(year-1);
      if(ini === '' || (iniAuto !== null && parseFloat(ini) === iniAuto && typeof yr.kmIniziale !== 'number')) yr.kmIniziale = null;
      else yr.kmIniziale = parseFloat(ini);
      const finAuto = kmFineAuto(year);
      if(fin === ''){ yr.kmFinaleAMano = false; if(finAuto !== null) yr.kmFinale = null; }
      else if(finAuto !== null && parseFloat(fin) === finAuto && !yr.kmFinaleAMano){ /* resta automatico */ }
      else { yr.kmFinale = parseFloat(fin); yr.kmFinaleAMano = true; }
    }
    function scheduleKmSave(){
      clearTimeout(kmAnnoTO);
      kmAnnoTO = setTimeout(async ()=>{
        salvaKmAnnoValori();
        await saveState();
      }, 500);
    }
    function salvaKmAnnoSubito(){
      clearTimeout(kmAnnoTO);
      salvaKmAnnoValori();
      saveState();
    }
    document.getElementById('kmIniInput').addEventListener('input', ()=>{ renderKmResult(); scheduleKmSave(); });
    document.getElementById('kmFinInput').addEventListener('input', ()=>{ renderKmResult(); scheduleKmSave(); });
    document.getElementById('kmIniInput').addEventListener('blur', salvaKmAnnoSubito);
    document.getElementById('kmFinInput').addEventListener('blur', salvaKmAnnoSubito);

    const c4c = document.createElement('div'); c4c.className='card';
    c4c.innerHTML = `<h2>Credito dall'anno precedente</h2>`;
    const credRow = document.createElement('div'); credRow.className='input-row';
    credRow.innerHTML = `<label>Eccedenza/credito ${year-1} da scomputare</label><input type="number" step="1" id="creditoInput" value="${ts.credito.toFixed(2)}">`;
    c4c.appendChild(credRow);
    const credNote = document.createElement('div'); credNote.className='subnote';
    credNote.textContent = `Se la dichiarazione dei redditi ${year-1} ha chiuso a credito (es. acconti versati in eccesso), inserisci qui l'importo: verrà scomputato dal totale dovuto per il ${year} in entrambi i regimi.`;
    c4c.appendChild(credNote);
    container.appendChild(c4c);
    credRow.querySelector('#creditoInput').addEventListener('input', (e)=>{
      const val = parseFloat(e.target.value);
      clearTimeout(credTO);
      credTO = setTimeout(async ()=>{
        const yrec = ensureYear(`${year}`);
        yrec.creditoAnnoPrecedente = isNaN(val) ? 0 : Math.max(0,val);
        await saveState();
      }, 500);
    });
    credRow.querySelector('#creditoInput').addEventListener('blur', (e)=>{
      clearTimeout(credTO);
      const val = parseFloat(e.target.value);
      const yrec = ensureYear(`${year}`);
      yrec.creditoAnnoPrecedente = isNaN(val) ? 0 : Math.max(0,val);
      saveState();
    });

    const c4d = document.createElement('div'); c4d.className='card';
    c4d.innerHTML = `<h2>Acconti già versati nell'anno</h2>`;
    const accVersRow = document.createElement('div'); accVersRow.className='input-row';
    accVersRow.innerHTML = `<label>INPS e imposte già pagati con F24 nel ${year}</label><input type="number" step="1" id="accVersInput" value="${ts.accontiVersati.toFixed(2)}">`;
    c4d.appendChild(accVersRow);
    const accVersNote = document.createElement('div'); accVersNote.className='subnote';
    accVersNote.textContent = `Diverso dal credito sopra: qui inserisci gli acconti regolarmente versati durante l'anno (di solito quelli indicati nella dichiarazione ${year-1}, salvo cambi importanti negli incassi). Anche questo viene scomputato dal totale dovuto.`;
    c4d.appendChild(accVersNote);
    container.appendChild(c4d);
    accVersRow.querySelector('#accVersInput').addEventListener('input', (e)=>{
      const val = parseFloat(e.target.value);
      clearTimeout(accVersTO);
      accVersTO = setTimeout(async ()=>{
        const yrec = ensureYear(`${year}`);
        yrec.accontiVersati = isNaN(val) ? 0 : Math.max(0,val);
        await saveState();
      }, 500);
    });
    accVersRow.querySelector('#accVersInput').addEventListener('blur', (e)=>{
      clearTimeout(accVersTO);
      const val = parseFloat(e.target.value);
      const yrec = ensureYear(`${year}`);
      yrec.accontiVersati = isNaN(val) ? 0 : Math.max(0,val);
      saveState();
    });

    // ---- Forma dell'attività (anno per anno) ----
    const cForma = document.createElement('div'); cForma.className='card';
    const fa = ts.forma;
    const yRecForma = getYearReadonly(`${year}`);
    cForma.innerHTML = `<h2>Forma dell'attività · ${year}</h2>
      <div class="regime-toggle forma-toggle">
        <button data-f="singolo" class="${fa.tipo==='singolo'?'active':''}">Singolo</button>
        <button data-f="collaboratore" class="${fa.tipo==='collaboratore'?'active':''}">Con collaboratore</button>
        <button data-f="familiare" class="${fa.tipo==='familiare'?'active':''}">Impresa familiare</button>
      </div>
      ${fa.ereditata ? `<div class="subnote">Scelta presa dall'anno precedente: toccane una per fissarla sul ${year}.</div>` : ''}
      <div id="formaDettagli"></div>`;
    const det = cForma.querySelector('#formaDettagli');
    const salvaForma = (campi)=>{ const yr = ensureYear(`${year}`); if(!yr.forma) yr.forma = fa.tipo; Object.assign(yr, campi); saveState(); renderMain(); };
    if(fa.tipo === 'singolo'){
      det.innerHTML = `<div class="subnote">Tutto il reddito è del titolare, che paga solo i propri contributi.</div>`;
    } else if(fa.tipo === 'collaboratore'){
      det.innerHTML = `<div class="subnote">Il collaboratore (es. coniuge o parente) lavora sulla stessa macchina nelle tue ore. Il reddito resta tutto tuo, ma paghi anche i suoi contributi INPS.</div>
        <div class="input-row"><label>Rata fissa INPS del collaboratore (ogni 3 mesi)</label><input type="number" inputmode="decimal" step="0.01" id="collabRataInput" value="${fa.collabRata.toFixed(2)}"></div>
        <div class="input-row"><label>Mesi di collaborazione nel ${year}</label><input type="number" inputmode="numeric" min="1" max="12" id="collabMesiInput" value="${fa.collabMesi}"></div>
        
        <div class="subnote">I contributi del collaboratore li paga e li deduce il titolare, perché il reddito è uno solo.</div>
        <div class="kv-row total"><span class="k">INPS del collaboratore nel ${year}</span><span class="v">${fmtMoney(ts.inpsCollab)} €</span></div>
`;
      det.querySelector('#collabRataInput').addEventListener('change', e=>{ const v=parseFloat(String(e.target.value).replace(',','.')); if(v>=0) salvaForma({ collabRata:v }); });
      det.querySelector('#collabMesiInput').addEventListener('change', e=>{ const v=parseInt(e.target.value,10); if(v>=1&&v<=12) salvaForma({ mesiCollab:v }); });
    } else {
      const sim = simulaQuoteFamiliari(year);
      const att = sim[fa.quota] || sim[sim.length-1];
      // La quota migliore: quella con il totale più basso; se il risparmio è sotto 1 euro, tengo quella attuale.
      const minimo = sim.reduce((a,b)=> b.totale < a.totale ? b : a, sim[0]);
      const testoMigliore = q => {
        const r = sim[q];
        if(r.totale - minimo.totale < 1) return `Con questa divisione la famiglia paga già il minimo possibile.`;
        return `La famiglia paga meno con <b>${100-minimo.q}% a te e ${minimo.q}% al familiare</b>: ${fmtMoney(minimo.totale)} € in tutto, ${fmtMoney(r.totale-minimo.totale)} € in meno. <button type="button" class="mini-btn" id="usaMigliore">Usa questa</button>`;
      };
      const F = ts.familiare;
      det.innerHTML = `<div class="subnote">Il reddito dell'impresa si divide tra te e il familiare. Il titolare deve avere almeno il 51%.</div>
        <div class="quota-riga"><span>Tu <b id="qTit">${100-fa.quota}%</b></span><input type="range" min="0" max="49" step="1" id="quotaRange" value="${fa.quota}" aria-label="Quota del familiare"><span>Familiare <b id="qFam">${fa.quota}%</b></span></div>
        <div class="quota-tabella">
          <div class="kv-row"><span class="k">Tu paghi</span><span class="v" id="qPagT">${fmtMoney(att.titolare)} €</span></div>
          <div class="kv-row"><span class="k">Il familiare paga</span><span class="v" id="qPagF">${fmtMoney(att.familiare)} €</span></div>
          <div class="kv-row total"><span class="k">Totale famiglia</span><span class="v" id="qPagTot">${fmtMoney(att.totale)} €</span></div>
          <div class="subnote" id="qAliq">Scaglione IRPEF: tu ${att.aliqT}%, familiare ${att.aliqF}%</div>
        </div>
        <div class="quota-migliore" id="qMig">${testoMigliore(fa.quota)}</div>
        <div class="input-row"><label>Mesi di impresa familiare nel ${year}</label><input type="number" inputmode="numeric" min="1" max="12" id="famMesiInput" value="${fa.famMesi}"></div>
        <div class="kv-row"><span class="k">Reddito del familiare (${fa.quota}%)</span><span class="v">${fmtMoney(F ? F.base : 0)} €</span></div>
        <div class="kv-row"><span class="k">INPS del familiare (di cui rate fisse ${fmtMoney(F ? F.inpsFisso : 0)} €)</span><span class="v">${fmtMoney(F ? F.inps : 0)} €</span></div>
        <div class="kv-row"><span class="k">IRPEF del familiare</span><span class="v">${fmtMoney(F ? F.irpefNetta : 0)} €</span></div>
        <div class="subnote">I totali qui sotto (regime ordinario) sono quelli del titolare, sulla sua quota. Stima senza detrazioni personali: verifica col commercialista.</div>`;
      const range = det.querySelector('#quotaRange');
      range.addEventListener('input', ()=>{
        const q = parseInt(range.value,10), r = sim[q];
        det.querySelector('#qTit').textContent = (100-q)+'%'; det.querySelector('#qFam').textContent = q+'%';
        det.querySelector('#qPagT').textContent = fmtMoney(r.titolare)+' €';
        det.querySelector('#qPagF').textContent = fmtMoney(r.familiare)+' €';
        det.querySelector('#qPagTot').textContent = fmtMoney(r.totale)+' €';
        det.querySelector('#qAliq').textContent = `Scaglione IRPEF: tu ${r.aliqT}%, familiare ${r.aliqF}%`;
        det.querySelector('#qMig').innerHTML = testoMigliore(q);
      });
      range.addEventListener('change', ()=> salvaForma({ quotaFamiliare: parseInt(range.value,10) }));
      det.addEventListener('click', e=>{ if(e.target && e.target.id === 'usaMigliore') salvaForma({ quotaFamiliare: minimo.q }); });
      det.querySelector('#famMesiInput').addEventListener('change', e=>{ const v=parseInt(e.target.value,10); if(v>=1&&v<=12) salvaForma({ mesiFamiliare:v }); });
    }
    cForma.querySelectorAll('.forma-toggle button').forEach(b=> b.addEventListener('click', ()=>{
      const yr = ensureYear(`${year}`); yr.forma = b.dataset.f; saveState(); renderMain();
    }));
    container.appendChild(cForma);

    const c5 = document.createElement('div'); c5.className='card';
    c5.innerHTML = `<h2>Confronto regimi · anno ${year}</h2>`;
    if(ts.superaSoglia){
      const w = document.createElement('div'); w.className='disclaimer'; w.style.cssText='border-color:var(--red-line, #c4453b); color:var(--red, #c4453b);';
      w.textContent = `Attenzione: la dichiarazione annua (${fmtMoney(ts.dichiarazioneTot)} €) supera la soglia di ${fmtMoney(ts.sogliaForfettario)} € per restare nel regime forfettario.`;
      c5.appendChild(w);
    } else if(ts.vicinoSoglia){
      const w = document.createElement('div'); w.className='disclaimer';
      w.textContent = `Ti stai avvicinando alla soglia di ${fmtMoney(ts.sogliaForfettario)} € per il regime forfettario (dichiarazione attuale: ${fmtMoney(ts.dichiarazioneTot)} €).`;
      c5.appendChild(w);
    }
    const toggle = document.createElement('div'); toggle.className='regime-toggle';
    toggle.innerHTML = `<button data-r="ordinario" class="${tasseRegime==='ordinario'?'active':''}">Ordinario</button>
      <button data-r="forfettario" class="${tasseRegime==='forfettario'?'active':''}">Forfettario</button>
      <button data-r="confronto" class="${tasseRegime==='confronto'?'active':''}">Entrambi</button>`;
    c5.appendChild(toggle);

    function s_fisso(){ return state.settings.inpsFisso || 0; }
    function accontiRow(o, annoRif){
      const y1 = annoRif+1, y2 = annoRif+2;
      const rata = o.inpsFisso/4;
      const pG = Math.round(o.quotaGiugno*100), pN = 100-pG;
      // La 4ª rata fissa dell'anno si paga a febbraio, a parte: la tolgo dal saldo per non contarla due volte.
      const diff = o.totale - ts.credito - ts.accontiVersati - rata;
      const credito = diff < -0.005 ? -diff : 0, debito = diff > 0.005 ? diff : 0;
      const rateAnno = rata*4; // febbraio (4ª del ${annoRif}) + maggio, agosto, novembre
      const totaleAnno = Math.max(0, rateAnno + o.acconto + debito - credito);
      // Tre riquadri: si vede solo il totale, grande; toccando si apre il dettaglio con date e importi.
      return `
        <div class="piano-testa">Nel ${y1} paghi in tutto <b>${fmtMoney(totaleAnno)} €</b></div>
        <details class="piano-tile piano-paga">
          <summary><span class="piano-nome">Rate fisse INPS<small>4 rate uguali, non dipendono dall'incasso</small></span><span class="piano-importo">${fmtMoney(rateAnno)} €</span></summary>
          <div class="piano-dett">
            <div class="input-row"><label>Importo di ogni rata</label><input type="number" inputmode="decimal" step="0.01" class="rata-fissa-input" data-fattore="${(o.inpsFisso && s_fisso()) ? (o.inpsFisso/s_fisso()) : 1}" value="${rata.toFixed(2)}"></div>
            <div class="kv-row"><span class="k">16 febbraio ${y1} · 4ª rata del ${annoRif}</span><span class="v">${fmtMoney(rata)} €</span></div>
            <div class="kv-row"><span class="k">16 maggio ${y1}</span><span class="v">${fmtMoney(rata)} €</span></div>
            <div class="kv-row"><span class="k">20 agosto ${y1}</span><span class="v">${fmtMoney(rata)} €</span></div>
            <div class="kv-row"><span class="k">16 novembre ${y1}</span><span class="v">${fmtMoney(rata)} €</span></div>
            <div class="subnote">La 4ª rata del ${y1} si paga il 16 febbraio ${y2}.</div>
          </div>
        </details>
        <details class="piano-tile piano-paga">
          <summary><span class="piano-nome">Acconti ${y1}<small>anticipi sulle tasse, ${pG}% giugno e ${pN}% novembre</small></span><span class="piano-importo">${fmtMoney(o.acconto)} €</span></summary>
          <div class="piano-dett">
            <div class="kv-row"><span class="k">${o.nomeImposta}</span><span class="v">${fmtMoney(o.accontoImposta)} €</span></div>
            <div class="kv-row"><span class="k">INPS sopra il minimale</span><span class="v">${fmtMoney(o.accontoInps)} €</span></div>
            <div class="kv-row"><span class="k">30 giugno ${y1}</span><span class="v">${fmtMoney(o.accontoGiugno)} €</span></div>
            <div class="kv-row"><span class="k">30 novembre ${y1}</span><span class="v">${fmtMoney(o.accontoNovembre)} €</span></div>
          </div>
        </details>
        <details class="piano-tile ${credito ? 'piano-credito' : 'piano-paga'}">
          <summary><span class="piano-nome">Saldo ${annoRif}<small>${credito ? 'credito: si scala dagli acconti' : 'da pagare il 30 giugno ' + y1}</small></span><span class="piano-importo">${credito ? '− ' + fmtMoney(credito) : fmtMoney(debito)} €</span></summary>
          <div class="piano-dett">
            <div class="kv-row"><span class="k">Dovuto ${annoRif}</span><span class="v">${fmtMoney(o.totale)} €</span></div>
            <div class="kv-row"><span class="k">Già versato (F24 ${annoRif})</span><span class="v">${fmtMoney(ts.accontiVersati + ts.credito)} €</span></div>
            <div class="kv-row"><span class="k">4ª rata INPS ${annoRif} (si paga a febbraio, a parte)</span><span class="v">${fmtMoney(rata)} €</span></div>
            <div class="kv-row total"><span class="k">${credito ? 'Credito' : 'Da pagare a giugno'}</span><span class="v">${fmtMoney(credito || debito)} €</span></div>
            <div class="subnote">Stima col metodo storico: verifica col commercialista.</div>
          </div>
        </details>`;
    }
    function nettoRow(o){
      if(ts.credito<=0 && ts.accontiVersati<=0) return '';
      let rows = '';
      if(ts.credito>0) rows += `<div class="kv-row"><span class="k">− Credito ${year-1}</span><span class="v">${fmtMoney(ts.credito)} €</span></div>`;
      if(ts.accontiVersati>0) rows += `<div class="kv-row"><span class="k">− Acconti già versati nel ${year}</span><span class="v">${fmtMoney(ts.accontiVersati)} €</span></div>`;
      // Se ho già versato più del dovuto, mostro il credito a mio favore invece di un semplice zero.
      // La 4ª rata fissa INPS dell'anno si paga a febbraio dell'anno dopo, per conto suo: la tengo fuori dal saldo.
      const rata4 = (o.inpsFisso||0)/4;
      const differenza = o.totale - ts.credito - ts.accontiVersati - rata4;
      if(rata4 > 0) rows += `<div class="kv-row"><span class="k">− 4ª rata INPS (si paga a febbraio, a parte)</span><span class="v">${fmtMoney(rata4)} €</span></div>`;
      if(differenza < -0.005){
        rows += `<div class="kv-row total"><span class="k">Credito a tuo favore</span><span class="v" style="color:var(--green)">${fmtMoney(-differenza)} €</span></div>
          <div class="subnote">Hai già versato più del dovuto stimato: al saldo non paghi niente e il credito si scala dagli acconti.</div>`;
      } else {
        rows += `<div class="kv-row total"><span class="k">Da versare al saldo (giugno)</span><span class="v">${fmtMoney(Math.max(0,differenza))} €</span></div>`;
      }
      return rows;
    }

    function ordinarioBlock(){
      const o = ts.ordinario;
      const el = document.createElement('div');
      el.innerHTML = `<div class="kv-row"><span class="k">Dichiarazione annua</span><span class="v">${fmtMoney(ts.dichiarazioneTot)} €</span></div>
        <div class="kv-row"><span class="k">− Carburante pagato con carta</span><span class="v">${fmtMoney(ts.carburanteDichTot)} €</span></div>
        <div class="kv-row"><span class="k">− Altre spese</span><span class="v">${fmtMoney(ts.altreSpeseTot)} €</span></div>
        <div class="kv-row"><span class="k">− Ammortamento autoveicolo</span><span class="v">${fmtMoney(ts.ammortamentoTot)} €</span></div>
        <div class="kv-row"><span class="k">− Diritto camerale (deducibile)</span><span class="v">${fmtMoney(ts.dirittoCamerale)} €</span></div>
        <div class="kv-row"><span class="k">Base ante INPS</span><span class="v">${fmtMoney(o.baseAnteInps)} €</span></div>
        ${ts.forma.tipo==='familiare' ? `<div class="kv-row"><span class="k">Tua quota (${100-ts.forma.quota}%)</span><span class="v">${fmtMoney(o.baseTitolare)} €</span></div>` : ''}
        ${ts.forma.tipo==='collaboratore' && ts.forma.collabDeducibile ? `<div class="kv-row"><span class="k">− Contributi del collaboratore (dedotti)</span><span class="v">${fmtMoney(o.inpsCollab)} €</span></div>` : ''}
        <div class="kv-row"><span class="k">Contributi INPS</span><span class="v">${fmtMoney(o.inps)} €</span></div>
        <div class="kv-row"><span class="k">Reddito imponibile IRPEF</span><span class="v">${fmtMoney(o.redditoIrpef)} €</span></div>
        <div class="kv-row"><span class="k">IRPEF lorda (scaglioni)</span><span class="v">${fmtMoney(o.irpefLorda)} €</span></div>
        <div class="kv-row"><span class="k">− Detrazione spese mediche 19%</span><span class="v">${fmtMoney(o.detrMed)} €</span></div>
        <div class="kv-row"><span class="k">IRPEF netta</span><span class="v">${fmtMoney(o.irpefNetta)} €</span></div>
        ${state.settings.addRegionaleAttiva ? `<div class="kv-row"><span class="k">+ Addizionale regionale ${state.settings.addRegionalePerc}%</span><span class="v">${fmtMoney(o.addRegionale)} €</span></div>` : ''}
        <div class="kv-row"><span class="k">+ Diritto camerale (da versare)</span><span class="v">${fmtMoney(ts.dirittoCamerale)} €</span></div>
        ${o.inpsCollab > 0 ? `<div class="kv-row"><span class="k">+ INPS del collaboratore (da versare)</span><span class="v">${fmtMoney(o.inpsCollab)} €</span></div>` : ''}
        <div class="kv-row total"><span class="k">Totale dovuto</span><span class="v">${fmtMoney(o.totale)} €</span></div>
        ${nettoRow(o)}
        
        ${accontiRow(o, year)}`;
      return el;
    }
    function forfettarioBlock(){
      const f = ts.forfettario;
      const el = document.createElement('div');
      el.innerHTML = `<div class="kv-row"><span class="k">Dichiarazione annua</span><span class="v">${fmtMoney(ts.dichiarazioneTot)} €</span></div>
        <div class="kv-row"><span class="k">× Coefficiente redditività ${state.settings.coeffRedditivita}%</span><span class="v">${fmtMoney(f.redditoForfAnte)} €</span></div>
        <div class="kv-row"><span class="k">Contributi INPS</span><span class="v">${fmtMoney(f.inps)} €</span></div>
        <div class="kv-row"><span class="k">Reddito netto imponibile</span><span class="v">${fmtMoney(f.redditoSostitutiva)} €</span></div>
        <div class="kv-row"><span class="k">Imposta sostitutiva ${ts.aliquotaForfEffettiva}%${state.settings.regimeVantaggio5?' (regime di vantaggio)':''}</span><span class="v">${fmtMoney(f.impostaSostitutiva)} €</span></div>
        <div class="kv-row"><span class="k">+ Diritto camerale</span><span class="v">${fmtMoney(ts.dirittoCamerale)} €</span></div>
        <div class="subnote">Nel forfettario le spese reali (incluso ammortamento) e le addizionali regionali/comunali non si applicano: il coefficiente presume già i costi.</div>
        <div class="kv-row total"><span class="k">Totale dovuto</span><span class="v">${fmtMoney(f.totale)} €</span></div>
        ${nettoRow(f)}
        
        ${accontiRow(f, year)}`;
      return el;
    }
    const blockWrap = document.createElement('div'); blockWrap.style.marginTop='10px';
    if(tasseRegime==='ordinario'){ blockWrap.innerHTML=''; blockWrap.appendChild((()=>{const h=document.createElement('div'); h.className='subnote'; h.style.marginBottom='6px'; h.textContent='Spese reali dedotte analiticamente.'; return h;})()); blockWrap.appendChild(ordinarioBlock()); }
    else if(tasseRegime==='forfettario'){ blockWrap.appendChild(forfettarioBlock()); }
    else {
      const half1 = document.createElement('div'); half1.innerHTML = `<div class="subnote" style="margin-bottom:6px; font-weight:600; color:var(--ink);">Regime ordinario</div>`;
      half1.appendChild(ordinarioBlock());
      const half2 = document.createElement('div'); half2.style.marginTop='16px'; half2.innerHTML = `<div class="subnote" style="margin-bottom:6px; font-weight:600; color:var(--ink);">Regime forfettario</div>`;
      half2.appendChild(forfettarioBlock());
      blockWrap.appendChild(half1); blockWrap.appendChild(half2);
    }
    c5.appendChild(blockWrap);
    container.appendChild(c5);

    toggle.querySelectorAll('button').forEach(b=>{
      b.addEventListener('click', ()=>{ tasseRegime = b.dataset.r; renderMain(); });
    });
  }


  // Rate fisse INPS: cambiando l'importo di una rata nel piano pagamenti, si aggiornano tutte
  // (e anche il contributo fisso annuo nelle Impostazioni, che è lo stesso dato: rata x 4).
  document.addEventListener('change', ev=>{
    const inp = ev.target;
    if(!inp.classList || !inp.classList.contains('rata-fissa-input')) return;
    const v = parseFloat(String(inp.value).replace(',', '.'));
    if(!(v > 0)) return;
    const fattore = parseFloat(inp.dataset.fattore) || 1; // forfettario con riduzione 35%: 0,65
    state.settings.inpsFisso = Math.round((v * 4 / fattore) * 100) / 100;
    saveState();
    renderMain();
    showToast(`Rate fisse INPS aggiornate: ${fmtMoney(v)} € ciascuna`);
  });
