  // ===================== CONTABILITÀ: documenti da inviare e inviati =====================
  // I file stanno nello spazio file di Supabase (cassetta privata: ognuno vede solo i suoi), non nel
  // telefono. L'elenco sta in una tabella sua ('documenti'), separata dal registro: questa sezione
  // non scrive mai nei dati di corse, spese, turni o corrispettivi.
  const CONT_CASSETTA = AMBIENTE.cassettaDocumenti || 'documenti';
  // [chiave, nome, di solito va inviato]
  const CONT_CAT = [
    ['corrispettivi', 'Corrispettivi', true],
    ['libro', 'Libro corrispettivi', false],
    ['nexi', 'Nexi', true],
    ['amex', 'Amex', true],
    ['bollo', 'Bollo', true],
    ['f24', 'F24', false],
    ['unico', 'Modello Unico', false],
    ['fatture', 'Fatture ricevute', false],
    ['altro', 'Altro', true]
  ];
  const CONT_TIPI = {
    pdf:'application/pdf', csv:'text/csv', xls:'application/vnd.ms-excel',
    xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', heic:'image/heic', zip:'application/zip'
  };
  const CONT_MAX = 20 * 1024 * 1024;
  const CONT_MESI_AVVISO = 2; // dopo quanti mesi un documento non inviato fa comparire l'avviso in Oggi

  let azLista = []; // documenti azienda: stessa tabella, elenco separato (25-documenti-azienda.js)
  const eAzienda = d => String(d.categoria).startsWith('az_');
  let contLista = [], contUtente = null, contCaricati = false, contInCorso = null, contErrore = false;
  let contVista = 'da_inviare', contCartella = null;
  const contEsclusi = new Set();   // documenti tolti dalla spunta in "Da inviare"
  const contFile = new Map();      // file già scaricati in questa apertura dell'app

  const contNomeCat = k => (CONT_CAT.find(c=>c[0]===k) || [k, k])[1];
  const contMaiuscola = s => s.charAt(0).toUpperCase() + s.slice(1);
  const contPeso = b => b < 1048576 ? Math.max(1, Math.round(b/1024)) + ' KB' : (b/1048576).toFixed(1).replace('.', ',') + ' MB';
  const contPeriodo = d => (d.mese==null ? '' : contMaiuscola(MESI_FULL[d.mese]) + ' ') + d.anno;
  const contData = s => new Date(s).toLocaleDateString('it-IT');
  const contEst = nome => { const m = /\.([a-z0-9]+)$/i.exec(nome || ''); return m ? m[1].toLowerCase() : ''; };
  // Mese e anno scritti nel nome del file: "AMEX GIUGNO 26", "Prospetto_2026_09", "ricevuta_12-07-2026".
  // Se nel nome ci sono più mesi diversi (es. "gennaio-marzo") non indovino.
  function contPeriodoDaNome(nome){
    const s = ' ' + String(nome || '').replace(/\.[^.]+$/, '').toLowerCase().replace(/[_\s]+/g, ' ') + ' ';
    const buono = a => a >= 2000 && a <= new Date().getFullYear() + 1;
    // Niente "lookbehind" nelle espressioni: sugli iPhone non aggiornati bloccherebbe tutta l'app.
    let anno = s.split(/[^0-9]+/).filter(x=>x.length===4).map(Number).filter(buono)[0];
    const parole = s.replace(/[^a-z0-9àèéìòù]+/g, ' ').trim().split(' ');
    const trovati = [];
    parole.forEach((w,k)=>{
      const i = MESI_FULL.findIndex(m=> w===m || w===m.slice(0,3));
      if(i<0) return;
      if(!trovati.includes(i)) trovati.push(i);
      const dopo = parole[k+1] || '';
      if(anno===undefined && /^\d{2}$/.test(dopo) && buono(2000 + +dopo)) anno = 2000 + +dopo;
    });
    let mese = trovati.length===1 ? trovati[0] : undefined;
    if(!trovati.length){
      const g = /[^0-9]\d{1,2}[ .\-](\d{1,2})[ .\-](20\d{2})[^0-9]/.exec(s);                 // 12-07-2026
      const a = g ? null : /[^0-9](20\d{2})[ .\-]?(0[1-9]|1[0-2])[^0-9]/.exec(s);            // 2026 09
      const b = g || a ? null : /[^0-9](0?[1-9]|1[0-2])[ .\-](20\d{2})[^0-9]/.exec(s);       // 09-2026
      const n = g ? +g[1] : a ? +a[2] : b ? +b[1] : 0;
      if(n>=1 && n<=12) mese = n - 1;
      if(g && buono(+g[2])) anno = +g[2];
    }
    return { anno, mese };
  }
  // In ogni elenco: prima chi non ha mese, poi da gennaio a dicembre, poi per nome.
  const contOrdina = (a,b)=> a.anno-b.anno || (a.mese==null?-1:a.mese)-(b.mese==null?-1:b.mese) || a.titolo.localeCompare(b.titolo, 'it');
  // Dentro una categoria tengo insieme i documenti dello stesso tipo ("Estratto conto …", "Riepilogo …"):
  // il tipo è il nome senza mese, anno e numeri. I corrispettivi sono già tutti dello stesso tipo.
  function contSerie(d){
    if(d.categoria==='corrispettivi' || d.categoria==='libro') return '';
    return d.titolo.replace(/\(\d+\)/g, ' ').split(/[\s_\-\/.]+/)
      .filter(w=> w && !/^\d+$/.test(w) && !MESI_FULL.some(m=> w.toLowerCase()===m || w.toLowerCase()===m.slice(0,3))).join(' ').trim();
  }
  function contPerTipo(docs){
    const serie = new Map();
    docs.slice().sort(contOrdina).forEach(d=>{
      const nome = contSerie(d), k = nome.toLowerCase();
      if(!serie.has(k)) serie.set(k, { nome: contMaiuscola(nome), docs: [] });
      serie.get(k).docs.push(d);
    });
    const tutte = Array.from(serie.values());
    if(tutte.length < 2 || !tutte.some(s=>s.docs.length > 1)) return [{ nome:'', docs: docs.slice().sort(contOrdina) }];
    const gruppi = tutte.filter(s=>s.docs.length > 1).sort((a,b)=>a.nome.localeCompare(b.nome, 'it'));
    const soli = tutte.filter(s=>s.docs.length===1).map(s=>s.docs[0]).sort(contOrdina);
    if(soli.length) gruppi.push({ nome:'Altri', docs: soli });
    return gruppi;
  }
  const contDisponibile = () => cloudOn() && !!currentUser;
  const contChiaveLocale = () => PREFISSO_MEMORIA + 'contabilita-elenco-' + currentUser.id;

  // Se cambia l'utente su questo telefono, l'elenco dell'altro sparisce subito dalla memoria.
  function contPreparaUtente(){
    const id = currentUser && currentUser.id || null;
    if(id === contUtente) return;
    contUtente = id; contLista = []; azLista = []; azScelti.clear(); azComune = ''; contCaricati = false; contInCorso = null; contErrore = false;
    contEsclusi.clear(); contFile.clear(); contCartella = null;
    if(id){ try{ contLista = JSON.parse(localStorage.getItem(contChiaveLocale()) || '[]'); }catch(e){ contLista = []; } }
  }
  function contRicordaElenco(){ try{ localStorage.setItem(contChiaveLocale(), JSON.stringify(contLista)); }catch(e){} }

  function contCarica(){
    contPreparaUtente();
    if(!contDisponibile()) return Promise.resolve(false);
    if(contInCorso) return contInCorso;
    const io = contUtente;
    contInCorso = (async ()=>{
      try{
        const { data, error } = await sb.from(TAB('documenti')).select('*').order('creato_il', { ascending:false });
        if(error) throw error;
        if(io !== contUtente) return false;
        contLista = (data || []).filter(d=>!eAzienda(d)); azLista = (data || []).filter(eAzienda); contCaricati = true; contErrore = false;
        contRicordaElenco();
        return true;
      }catch(e){
        if(io === contUtente){ contErrore = true; if(navigator.onLine) segnalaErrore('contabilità: elenco', e); }
        return false;
      }finally{ if(io === contUtente) contInCorso = null; }
    })();
    return contInCorso;
  }

  async function contSalvaFile(blob, dati){
    const est = contEst(dati.nome_file);
    const tipo = CONT_TIPI[est];
    if(!tipo) throw new Error('tipo non ammesso');
    const id = (crypto.randomUUID ? crypto.randomUUID() : ([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g, c=>(c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c/4).toString(16)));
    const percorso = `${currentUser.id}/${dati.anno}/${id}.${est}`;
    const corpo = new Blob([blob], { type: tipo });
    const su = await sb.storage.from(CONT_CASSETTA).upload(percorso, corpo, { contentType: tipo, upsert: false });
    if(su.error) throw su.error;
    const { data, error } = await sb.from(TAB('documenti')).insert(Object.assign({
      id, percorso, tipo, dimensione: corpo.size, mese: null
    }, dati, { titolo: dati.titolo.slice(0,200), nome_file: dati.nome_file.slice(-200) })).select().single();
    if(error){ await sb.storage.from(CONT_CASSETTA).remove([percorso]); throw error; } // niente file orfani
    (eAzienda(data) ? azLista : contLista).unshift(data); contFile.set(id, corpo); contRicordaElenco();
    return data;
  }
  async function contElimina(docs){
    if(!docs.length) return;
    const ids = docs.map(d=>d.id);
    const f = await sb.storage.from(CONT_CASSETTA).remove(docs.map(d=>d.percorso));
    if(f.error) throw f.error;
    const r = await sb.from(TAB('documenti')).delete().in('id', ids);
    if(r.error) throw r.error;
    contLista = contLista.filter(d=>!ids.includes(d.id)); azLista = azLista.filter(d=>!ids.includes(d.id));
    ids.forEach(id=>{ contFile.delete(id); contEsclusi.delete(id); });
    contRicordaElenco();
  }
  async function contCambiaStato(docs, stato){
    const ids = docs.map(d=>d.id);
    const campi = { stato, inviato_il: stato==='inviato' ? new Date().toISOString() : null };
    const { data, error } = await sb.from(TAB('documenti')).update(campi).in('id', ids).select('id');
    if(error) throw error;
    if((data || []).length !== ids.length) throw new Error('stato non aggiornato');
    contLista.forEach(d=>{ if(ids.includes(d.id)) Object.assign(d, campi); });
    contRicordaElenco();
  }
  // Cambia nome, tipo, mese e anno. Col nome nuovo cambia anche il nome del file allegato alle mail; il contenuto no.
  async function contModifica(d, campi){
    if(campi.titolo !== d.titolo) campi.nome_file = campi.titolo.replace(/[\/\\:*?"<>|]/g, '-').slice(0, 190) + '.' + (contEst(d.nome_file) || 'pdf');
    const { data, error } = await sb.from(TAB('documenti')).update(campi).eq('id', d.id).select('id');
    if(error) throw error;
    if((data || []).length !== 1) throw new Error('documento non aggiornato');
    Object.assign(d, campi);
    const inLista = contLista.find(x=>x.id===d.id); if(inLista && inLista!==d) Object.assign(inLista, campi);
    contRicordaElenco();
  }
  async function contPrendiFile(d){
    if(contFile.has(d.id)) return contFile.get(d.id);
    const { data, error } = await sb.storage.from(CONT_CASSETTA).download(d.percorso);
    if(error) throw error;
    const b = new Blob([data], { type: d.tipo });
    contFile.set(d.id, b);
    return b;
  }
  // Scarico in anticipo i file da inviare: iPhone apre la condivisione solo se parte subito dopo il tocco,
  // quindi quando premi "Invia" devono essere già pronti. Oltre 25 MB lascio perdere.
  let contPreparo = false;
  async function contPreparaFile(docs){
    const manca = docs.filter(d=>!contFile.has(d.id));
    if(contPreparo || !manca.length || !navigator.onLine || docs.reduce((s,d)=>s + d.dimensione, 0) > 25 * 1024 * 1024) return;
    contPreparo = true;
    try{ for(const d of manca){ if(activeTab!=='contabilita' && activeTab!=='documenti') break; await contPrendiFile(d); } }catch(e){}
    contPreparo = false;
  }
  // Doppioni: confronto il contenuto vero (solo con i documenti che hanno lo stesso peso, quindi è veloce);
  // se il contenuto è diverso ma il nome del file è lo stesso lo segnalo comunque.
  async function contTrovaDoppioni(files){
    const uguali = new Map(), visti = [];
    const stessi = async (a,b)=>{ const x = new Uint8Array(await a.arrayBuffer()), y = new Uint8Array(await b.arrayBuffer()); return x.length===y.length && x.every((v,i)=> v===y[i]); };
    for(const f of files){
      let trovato = null;
      for(const d of contLista.filter(d=> +d.dimensione===f.size)) if(await stessi(f, await contPrendiFile(d))){ trovato = `"${f.name}" c'è già, si chiama "${d.titolo}" (Contabilità ${d.anno})`; break; }
      if(!trovato) for(const v of visti) if(v.size===f.size && await stessi(f, v)){ trovato = `"${f.name}" è uguale a "${v.name}"`; break; }
      if(!trovato){
        const d = contLista.find(d=> d.nome_file.toLowerCase()===f.name.toLowerCase());
        if(d) trovato = `"${f.name}": c'è già un file con questo nome, ma il contenuto è diverso`;
      }
      if(trovato) uguali.set(f, trovato);
      visti.push(f);
    }
    return uguali;
  }
  function contNomiUnici(docs){
    const usati = {};
    return docs.map(d=>{
      const n = d.nome_file.replace(/[\/\\:*?"<>|]/g, '-'), k = n.toLowerCase();
      usati[k] = (usati[k] || 0) + 1;
      return usati[k] === 1 ? n : n.replace(/(\.[^.]+)?$/, ` (${usati[k]})$1`);
    });
  }
  function contAvvisoErrore(dove, e){
    if(navigator.onLine) segnalaErrore('contabilità: ' + dove, e);
    showToast(navigator.onLine ? 'Non riuscito: riprova tra poco' : 'Serve la connessione per questa operazione');
  }

  // ---------- Libro dell'anno: contiene già i mesi, quindi i mensili non servono più ----------
  async function contProponiPulizia(anno){
    if(anno >= new Date().getFullYear()) return; // anno non finito: il libro non è ancora completo
    const mensili = contLista.filter(d=>d.categoria==='corrispettivi' && d.anno===anno && d.mese!=null && d.stato!=='da_inviare'); // quelli ancora da inviare restano
    if(!mensili.length) return;
    const ok = await askConfirm(`Togliere i mensili del ${anno}?`,
      `Il libro ${anno} contiene già tutti i mesi. Elimino ${mensili.length===1 ? 'il corrispettivo mensile salvato' : 'i ' + mensili.length + ' corrispettivi mensili salvati'} in Contabilità? I dati delle corse non cambiano.`, 'Elimina', 'Tieni');
    if(!ok) return;
    try{ await contElimina(mensili); showToast('Mensili eliminati, resta il libro'); }
    catch(e){ contAvvisoErrore('pulizia mensili', e); }
  }

  // Chiamata quando si crea un PDF nei Corrispettivi: il mese finisce da solo in "Da inviare",
  // il libro annuale non si invia: va direttamente nella cartella dell'anno.
  async function contDaGestionale(anno, mese, blob, nomeFile){
    contPreparaUtente();
    if(!contDisponibile()) return;
    try{
      if(!contCaricati && !(await contCarica())) throw new Error('elenco non disponibile');
      const categoria = mese==null ? 'libro' : 'corrispettivi';
      const uguali = contLista.filter(d=>d.categoria===categoria && d.anno===anno && d.mese===mese);
      if(mese==null){
        const titolo = nomeCorrispettivi(anno, null);
        await contSalvaFile(blob, { categoria, anno, mese, stato:'archivio', nome_file:nomeFile, titolo });
        await contElimina(uguali.filter(d=>d.stato!=='inviato' && d.titolo===titolo)); // la copia precedente lascia il posto alla nuova
        showToast(`Libro messo in Contabilità ${anno}`);
        await contProponiPulizia(anno);
        return;
      }
      if(uguali.some(d=>d.stato!=='da_inviare')){
        const periodo = `${contMaiuscola(MESI_FULL[mese])} ${anno}`;
        const ok = await askConfirm('Già inviato', `Il corrispettivo di ${periodo} risulta già inviato. Metto anche questa nuova versione tra i documenti da inviare?`, 'Sì, aggiungi', 'No');
        if(!ok) return;
      }
      await contSalvaFile(blob, { categoria, anno, mese, stato:'da_inviare', nome_file:nomeFile, titolo:nomeCorrispettivi(anno, mese) });
      await contElimina(uguali.filter(d=>d.stato==='da_inviare')); // la versione vecchia non ancora inviata lascia il posto alla nuova
      showToast('Messo in Contabilità, da inviare');
    }catch(e){
      if(navigator.onLine) segnalaErrore('contabilità: dal gestionale', e);
      showToast('PDF creato, ma non salvato in Contabilità');
    }
  }

  // ---------- Avviso in Oggi ----------
  // Il conto parte dalla fine del mese a cui si riferisce il documento; se non ha un mese, da quando è stato caricato.
  function contInRitardo(d, adesso){
    if(d.stato !== 'da_inviare') return false;
    const c = new Date(d.creato_il);
    const da = d.mese!=null ? new Date(d.anno, d.mese + 1, 1) : new Date(c.getFullYear(), c.getMonth(), c.getDate());
    return (adesso || new Date()) >= new Date(da.getFullYear(), da.getMonth() + CONT_MESI_AVVISO, da.getDate());
  }
  // I documenti da sollecitare li mostra la striscia degli avvisi (renderAvvisi, in 13-scadenze.js).
  function contDaSollecitare(){
    contPreparaUtente();
    return contDisponibile() ? contLista.filter(d=>contInRitardo(d)) : [];
  }
  async function contPrimaLettura(){ return contDisponibile() && !contCaricati && !contErrore ? contCarica() : false; }

  // ---------- Schermata ----------
  function contRiga(d, conSpunta){
    const el = document.createElement('div'); el.className = 'entry-swipe';
    const sotto = d.stato==='da_inviare' ? `${contNomeCat(d.categoria)} · ${contPeriodo(d)}` : `${contPeriodo(d)} · ${d.stato==='inviato' ? 'Inviato il ' + contData(d.inviato_il) : 'Solo da conservare'}`;
    el.innerHTML = `<div class="entry-delete-reveal" role="button">Elimina</div><div class="entry-row-content cont-riga">${conSpunta ? `<label class="cont-spunta"><input type="checkbox" ${contEsclusi.has(d.id) ? '' : 'checked'} aria-label="Includi nell'invio"></label>` : ''}
      <button type="button" class="cont-apri"><span class="cont-testo"><b>${escapeHtml(d.titolo)}</b><span>${escapeHtml(sotto)} · ${contPeso(d.dimensione)}</span>${conSpunta && contInRitardo(d) ? '<em>In ritardo</em>' : ''}</span><span class="cont-freccia">›</span></button></div>`;
    const riga = el.querySelector('.cont-riga');
    riga.addEventListener('click', e=>{ if(riga._suppressClick){ e.preventDefault(); e.stopPropagation(); } }, true);
    el.querySelector('.cont-apri').addEventListener('click', ()=> contApriDettaglio(d));
    el.querySelector('.entry-delete-reveal').addEventListener('click', async ()=>{
      if(!await askConfirm('Eliminare il documento?', `"${d.titolo}" viene eliminato dal cloud e non si può recuperare.`, 'Elimina')) return;
      try{
        await contElimina([d]);
        const y = window.scrollY; renderMain(); window.scrollTo(0, y); // resto dov'ero nell'elenco
        showToast('Documento eliminato');
      }catch(err){ contAvvisoErrore('elimina', err); }
    });
    return el;
  }

  function renderContabilita(container){
    contPreparaUtente();
    if(!contDisponibile()){
      container.innerHTML = '<div class="card"><h2>Contabilità</h2><div class="empty-state">Accedi con il tuo account per usare questa sezione.</div></div>';
      return;
    }
    if(!contCaricati && !contInCorso && !contErrore) contCarica().then(()=>{ if(activeTab==='contabilita') renderMain(); });
    const daInviare = contLista.filter(d=>d.stato==='da_inviare').sort(contOrdina);
    const messi = contLista.filter(d=>d.stato!=='da_inviare');

    const scelta = document.createElement('div'); scelta.className = 'regime-toggle';
    scelta.innerHTML = `<button type="button" data-v="da_inviare">Da inviare${daInviare.length ? ` (${daInviare.length})` : ''}</button><button type="button" data-v="inviati">Inviati</button>`;
    scelta.querySelectorAll('button').forEach(b=>{
      b.classList.toggle('active', b.dataset.v===contVista);
      b.addEventListener('click', ()=>{ contVista = b.dataset.v; contCartella = null; renderMain(); });
    });
    container.appendChild(scelta);

    if(contErrore){
      const a = document.createElement('div'); a.className = 'card';
      a.innerHTML = '<div class="subnote" style="margin:0 0 10px;">Elenco non aggiornato: il cloud non risponde.</div><button class="save-btn secondary">Riprova</button>';
      a.querySelector('button').addEventListener('click', ()=>{ contErrore = false; renderMain(); });
      container.appendChild(a);
    }

    if(contVista==='da_inviare') contDisegnaDaInviare(container, daInviare);
    else if(contCartella==null) contDisegnaCartelle(container, messi, daInviare);
    else contDisegnaCartella(container, contCartella, messi, daInviare);
  }

  function contDisegnaDaInviare(container, docs){
    const card = document.createElement('div'); card.className = 'card';
    card.innerHTML = '<h2>Da inviare</h2><div class="cont-lista"></div>';
    const lista = card.querySelector('.cont-lista');
    if(!docs.length) lista.innerHTML = `<div class="empty-state">${contCaricati ? 'Non c\'è niente da inviare.' : contErrore ? 'Elenco non disponibile.' : 'Carico l\'elenco…'}</div><div class="subnote">I corrispettivi arrivano qui da soli quando crei il PDF.</div>`;
    const invia = document.createElement('button'); invia.className = 'save-btn'; invia.style.marginTop = '12px';
    const scelti = ()=> docs.filter(d=>!contEsclusi.has(d.id));
    // Documenti che non vanno spediti da qui: si spostano tutti insieme quelli con la spunta.
    const sposta = document.createElement('div'); sposta.className = 'cont-sposta';
    sposta.innerHTML = '<button type="button" class="save-btn secondary" data-s="inviato">Già inviati</button><button type="button" class="save-btn secondary" data-s="archivio">Solo da conservare</button>';
    sposta.querySelectorAll('button').forEach(b=> b.addEventListener('click', async ()=>{
      const ds = scelti(), n = ds.length, arch = b.dataset.s==='archivio';
      if(!n) return;
      if(n>1 && !await askConfirm(`Spostare ${n} documenti?`, arch ? 'Passano nella cartella dell\'anno come "solo da conservare", senza inviarli.' : 'Passano nella cartella dell\'anno come già inviati, con la data di oggi.', 'Sposta')) return;
      sposta.querySelectorAll('button').forEach(x=> x.disabled = true);
      try{ await contCambiaStato(ds, b.dataset.s); showToast(n===1 ? 'Spostato nella cartella' : n + ' documenti spostati nella cartella'); renderMain(); }
      catch(e){ contAvvisoErrore('sposta', e); scrivi(); }
    }));
    const scrivi = ()=>{ const n = scelti().length; sposta.querySelectorAll('button').forEach(x=> x.disabled = !n); invia.textContent = n ? (n===1 ? 'Invia 1 documento' : `Invia ${n} documenti`) : 'Nessun documento scelto'; invia.disabled = !n; };
    docs.forEach(d=>{
      const r = contRiga(d, true);
      r.querySelector('input').addEventListener('change', e=>{ if(e.target.checked) contEsclusi.delete(d.id); else contEsclusi.add(d.id); scrivi(); });
      lista.appendChild(r);
    });
    attachSwipeToDelete(lista);
    contPreparaFile(docs);
    if(docs.length){ scrivi(); invia.addEventListener('click', ()=> contInvia(scelti(), invia, scrivi)); card.appendChild(invia);
      const nota = document.createElement('div'); nota.className = 'subnote'; nota.textContent = 'Quando tocchi Invia, il testo della mail viene copiato: se la mail è vuota, tieni premuto nello spazio del testo e tocca Incolla.';
      card.appendChild(nota); card.appendChild(sposta); }
    container.appendChild(card);

    const agg = document.createElement('button'); agg.className = 'save-btn secondary'; agg.textContent = '+ Aggiungi documenti';
    agg.addEventListener('click', contApriAggiungi);
    container.appendChild(agg);
  }

  function contDisegnaCartelle(container, messi, daInviare){
    const card = document.createElement('div'); card.className = 'card';
    card.innerHTML = '<h2>Cartelle</h2><div class="cont-lista"></div>';
    const lista = card.querySelector('.cont-lista');
    const annoOra = new Date().getFullYear();
    const anni = Array.from(new Set(messi.map(d=>d.anno).concat(annoOra))).sort((a,b)=>b-a);
    anni.forEach(anno=>{
      const n = messi.filter(d=>d.anno===anno).length, manca = daInviare.filter(d=>d.anno===anno).length;
      const stato = manca ? `${manca} ancora da inviare` : anno>=annoOra ? 'In corso' : 'Tutto inviato ✓';
      const el = document.createElement('div'); el.className = 'cont-riga';
      el.innerHTML = `<button type="button" class="cont-apri"><svg class="cont-cartella" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg><span class="cont-testo"><b>Contabilità ${anno}</b><span>${n===1 ? '1 documento' : n + ' documenti'} · ${stato}</span></span><span class="cont-freccia">›</span></button>`;
      el.querySelector('button').addEventListener('click', ()=>{ contCartella = anno; renderMain(); });
      lista.appendChild(el);
    });
    container.appendChild(card);
  }

  function contDisegnaCartella(container, anno, messi, daInviare){
    const docs = messi.filter(d=>d.anno===anno);
    const indietro = document.createElement('button'); indietro.type = 'button'; indietro.className = 'cont-indietro'; indietro.textContent = '‹ Cartelle';
    indietro.addEventListener('click', ()=>{ contCartella = null; renderMain(); });
    container.appendChild(indietro);
    const card = document.createElement('div'); card.className = 'card';
    card.innerHTML = `<h2>Contabilità ${anno}</h2>`;
    if(!docs.length) card.insertAdjacentHTML('beforeend', '<div class="empty-state">Cartella ancora vuota.</div>');
    CONT_CAT.forEach(([k, nome])=>{
      const gruppo = docs.filter(d=>d.categoria===k);
      if(!gruppo.length) return;
      card.insertAdjacentHTML('beforeend', `<div class="cont-gruppo">${nome}</div><div></div>`);
      const elenco = card.lastElementChild;
      contPerTipo(gruppo).forEach(s=>{
        if(s.nome) elenco.insertAdjacentHTML('beforeend', `<div class="cont-tipo">${escapeHtml(s.nome)}</div>`);
        s.docs.forEach(d=> elenco.appendChild(contRiga(d, false)));
      });
    });
    attachSwipeToDelete(card);
    container.appendChild(card);
    const manca = daInviare.filter(d=>d.anno===anno).length;
    if(manca) card.insertAdjacentHTML('beforeend', `<div class="subnote">${manca===1 ? 'Un documento' : manca + ' documenti'} del ${anno} ${manca===1 ? 'è' : 'sono'} ancora da inviare.</div>`);
    if(docs.length){
      const z = document.createElement('button'); z.className = 'save-btn secondary'; z.textContent = 'Scarica tutta la cartella';
      z.addEventListener('click', ()=> contScaricaCartella(anno, docs, z));
      container.appendChild(z);
    }
  }

  async function contScaricaCartella(anno, docs, btn){
    const testo = btn.textContent;
    btn.disabled = true; btn.textContent = 'Preparo la cartella…';
    try{
      if(typeof JSZip==='undefined') await window.caricaLibrerie();
      if(typeof JSZip==='undefined') throw new Error('libreria zip non caricata');
      const zip = new JSZip(), radice = zip.folder(`Contabilità ${anno}`);
      for(const [k, nome] of CONT_CAT){
        const gruppo = docs.filter(d=>d.categoria===k); if(!gruppo.length) continue;
        const nomi = contNomiUnici(gruppo), dir = radice.folder(nome);
        for(let i=0; i<gruppo.length; i++) dir.file(nomi[i], await (await contPrendiFile(gruppo[i])).arrayBuffer());
      }
      const blob = await zip.generateAsync({ type:'blob' });
      clearBackupTempBlocks();
      offerFileDownload(btn, blob, `Contabilità ${anno}.zip`, 'application/zip', 'Scarica il file ZIP');
      btn.textContent = 'Cartella pronta: salvala qui sotto';
    }catch(e){ contAvvisoErrore('scarica cartella', e); btn.textContent = testo; }
    btn.disabled = false;
  }

  // Invio: prepara i file e apre il foglio di condivisione (Mail, Gmail…) con gli allegati già dentro.
  // Se annulli, resta tutto in "Da inviare". Se la preparazione dura troppo, iPhone vuole un secondo tocco.
  // Con gli allegati, la posta dell'iPhone può scartare il testo: lo copio anche, così basta incollarlo.
  // La firma è quella di chi usa l'app: il campo "Firma nelle mail", altrimenti il conducente del registro.
  function contTestoMail(){
    const r = state.settings.registro;
    const firma = (r.firma || r.conducente || '').trim();
    return 'Buongiorno,\ncon la presente invio i documenti in allegato.\n\nCordiali saluti' + (firma ? '\n\n' + firma : '');
  }
  async function contInvia(docs, btn, ripristina){
    if(!docs.length || btn.disabled) return;
    btn.disabled = true; btn.textContent = 'Preparo i file…';
    try{ navigator.clipboard.writeText(contTestoMail()).catch(()=>{}); }catch(e){}
    let fatto = false;
    try{
      const blobs = await Promise.all(docs.map(contPrendiFile));
      const nomi = contNomiUnici(docs);
      const files = docs.map((d,i)=> new File([blobs[i]], nomi[i], { type: d.tipo }));
      if(!(navigator.canShare && navigator.canShare({ files }))){
        showToast('Da questo dispositivo non posso allegare: apri il documento e invialo a mano');
      } else {
        const oggetto = docs.length===1 ? docs[0].titolo : 'Documenti contabilità';
        await navigator.share({ files, title: oggetto, text: contTestoMail() });
        fatto = true;
      }
    }catch(e){
      if(e && e.name==='NotAllowedError'){ btn.disabled = false; btn.textContent = 'Pronti: tocca ancora per inviare'; showToast('File pronti: tocca ancora Invia'); return; }
      if(!(e && e.name==='AbortError')) contAvvisoErrore('invio', e);
    }
    if(fatto){
      try{ await contCambiaStato(docs, 'inviato'); showToast(docs.length===1 ? 'Spostato tra gli inviati' : 'Spostati tra gli inviati'); }
      catch(e){ contAvvisoErrore('segna inviati', e); }
      document.getElementById('overlayDocDettaglio').classList.remove('show');
      if(activeTab==='contabilita') renderMain();
      return;
    }
    btn.disabled = false; ripristina();
  }

  // ---------- Foglio: dettaglio di un documento ----------
  const overlayDocDett = document.getElementById('overlayDocDettaglio');
  const chiudiDocDett = ()=> overlayDocDett.classList.remove('show');
  let contDettUrl = null;
  document.getElementById('closeDocDett').addEventListener('click', chiudiDocDett);
  overlayDocDett.addEventListener('click', e=>{ if(e.target===overlayDocDett) chiudiDocDett(); });
  function contApriDettaglio(d){
    const corpo = document.getElementById('docDettCorpo');
    document.getElementById('docDettTitolo').textContent = d.titolo;
    corpo.dataset.id = d.id;
    corpo.innerHTML = `<div class="kv-row"><span class="k">Tipo</span><span class="v">${contNomeCat(d.categoria)}</span></div>
      <div class="kv-row"><span class="k">Periodo</span><span class="v">${contPeriodo(d)}</span></div>
      <div class="kv-row"><span class="k">Stato</span><span class="v">${d.stato==='inviato' ? 'Inviato il ' + contData(d.inviato_il) : d.stato==='archivio' ? 'Solo da conservare' : 'Da inviare'}</span></div>
      <a class="save-btn cont-link" data-a="apri" aria-disabled="true">Preparo il file…</a>
      <button class="save-btn secondary" data-a="modifica">Modifica nome, mese o anno</button>
      ${d.categoria==='fatture' && fattLeggibile(d.nome_file) ? '<button class="save-btn secondary" data-a="fatture">Confronta con le spese</button>' : ''}
      <button class="save-btn secondary" data-a="invia">${d.stato==='inviato' ? 'Invia di nuovo' : 'Invia'}</button>
      ${[['inviato','Segna come già inviato'],['archivio','Solo da conservare'],['da_inviare','Rimetti tra quelli da inviare']].filter(x=>x[0]!==d.stato).map(x=>`<button class="save-btn secondary" data-stato="${x[0]}">${x[1]}</button>`).join('')}
      <button class="cont-elimina" data-a="elimina">Elimina documento</button>`;
    const q = a=> corpo.querySelector(`[data-a="${a}"]`);
    q('modifica').addEventListener('click', ()=> contApriModifica(d));
    if(q('fatture')) q('fatture').addEventListener('click', async ()=>{
      try{ const blob = await contPrendiFile(d); chiudiDocDett(); fattControlla([{ blob, nome: d.nome_file }]); }catch(err){ contAvvisoErrore('confronta fatture', err); }
    });
    q('invia').addEventListener('click', e=>{ const b = e.currentTarget, t = d.stato==='inviato' ? 'Invia di nuovo' : 'Invia'; contInvia([d], b, ()=>{ b.textContent = t; }); });
    corpo.querySelectorAll('[data-stato]').forEach(x=> x.addEventListener('click', async e=>{
      const b = e.currentTarget; b.disabled = true;
      try{ await contCambiaStato([d], b.dataset.stato); chiudiDocDett(); renderMain(); }
      catch(err){ contAvvisoErrore('cambia stato', err); b.disabled = false; }
    }));
    q('elimina').addEventListener('click', async ()=>{
      if(!await askConfirm('Eliminare il documento?', `"${d.titolo}" viene eliminato dal cloud e non si può recuperare.`, 'Elimina')) return;
      try{ await contElimina([d]); chiudiDocDett(); showToast('Documento eliminato'); renderMain(); }
      catch(err){ contAvvisoErrore('elimina', err); }
    });
    overlayDocDett.classList.add('show');
    contCollegaApri(d, corpo, q('apri'));
  }
  function contCollegaApri(d, corpo, link){
    contPrendiFile(d).then(b=>{
      if(corpo.dataset.id !== d.id) return;
      if(contDettUrl) URL.revokeObjectURL(contDettUrl);
      contDettUrl = URL.createObjectURL(b);
      link.href = contDettUrl; link.target = '_blank'; link.rel = 'noopener'; link.removeAttribute('aria-disabled'); link.textContent = 'Apri il documento';
    }).catch(e=>{ if(corpo.dataset.id === d.id) link.textContent = navigator.onLine ? 'File non disponibile' : 'Serve la connessione per aprirlo'; if(navigator.onLine) segnalaErrore('contabilità: apri', e); });
  }

  // Stesso foglio del dettaglio: al posto dei tasti compaiono i campi da cambiare.
  function contApriModifica(d){
    const corpo = document.getElementById('docDettCorpo'), ora = new Date().getFullYear();
    const anni = Array.from({ length: 8 }, (_,i)=> ora + 1 - i); if(!anni.includes(d.anno)) anni.push(d.anno);
    corpo.dataset.id = '';
    corpo.innerHTML = `<div class="form-row"><label for="docModNome">Nome</label><input type="text" id="docModNome" maxlength="120" autocomplete="off"></div>
      <div class="form-row"><label for="docModCat">Tipo</label><select id="docModCat">${CONT_CAT.map(([k,n])=>`<option value="${k}">${n}</option>`).join('')}</select></div>
      <div class="cont-due"><div class="form-row"><label for="docModMese">Mese</label><select id="docModMese"><option value="">Nessun mese</option>${MESI_FULL.map((m,i)=>`<option value="${i}">${contMaiuscola(m)}</option>`).join('')}</select></div>
      <div class="form-row"><label for="docModAnno">Anno</label><select id="docModAnno">${anni.map(a=>`<option value="${a}">${a}</option>`).join('')}</select></div></div>
      <button class="save-btn" id="docModSalva">Salva</button><button class="save-btn secondary" id="docModAnnulla">Annulla</button>`;
    const nome = document.getElementById('docModNome'), cat = document.getElementById('docModCat'), mese = document.getElementById('docModMese'), anno = document.getElementById('docModAnno');
    nome.value = d.titolo; cat.value = d.categoria; mese.value = d.mese==null ? '' : String(d.mese); anno.value = String(d.anno);
    const scelta = ()=>({ categoria: cat.value, mese: mese.value==='' ? null : +mese.value, anno: +anno.value });
    const automatico = ()=>{ const s = scelta(); return `${contNomeCat(s.categoria)} ${contPeriodo(s)}`; };
    // Se il nome è quello dato dall'app ("Bollo 2027") segue da solo i cambi; se l'hai scritto tu non lo tocco.
    let ultimo = automatico();
    [cat, mese, anno].forEach(x=> x.addEventListener('change', ()=>{ const a = automatico(); if(nome.value.trim()===ultimo) nome.value = a; ultimo = a; }));
    document.getElementById('docModAnnulla').addEventListener('click', ()=> contApriDettaglio(d));
    document.getElementById('docModSalva').addEventListener('click', async e=>{
      const b = e.currentTarget, titolo = nome.value.trim();
      if(!titolo){ showToast('Scrivi un nome'); return; }
      b.disabled = true;
      try{ await contModifica(d, Object.assign(scelta(), { titolo })); chiudiDocDett(); showToast('Documento aggiornato'); renderMain(); }
      catch(err){ contAvvisoErrore('modifica', err); b.disabled = false; }
    });
  }

  // ---------- Foglio: aggiungi documenti ----------
  const overlayDocAgg = document.getElementById('overlayDocAggiungi');
  let contAggCat = 'nexi', contAggInvia = true, contAggFile = [], contAggUsato = false;
  const chiudiDocAgg = ()=> overlayDocAgg.classList.remove('show');
  document.getElementById('closeDocAgg').addEventListener('click', chiudiDocAgg);
  overlayDocAgg.addEventListener('click', e=>{ if(e.target===overlayDocAgg) chiudiDocAgg(); });
  function contScegliCat(k){
    contAggCat = k;
    document.querySelectorAll('#docAggCat .chip').forEach(c=> c.classList.toggle('active', c.dataset.cat===k));
    contScegliInvio(CONT_CAT.find(c=>c[0]===k)[2]);
    // Le categorie che non vanno a mese partono senza mese
    const conMese = ['corrispettivi','nexi','amex'].includes(k), m = new Date(); m.setDate(1); m.setMonth(m.getMonth()-1);
    document.getElementById('docAggMese').value = conMese ? String(m.getMonth()) : '';
    // Ogni cartella raccoglie l'anno di lavoro: a gennaio si sta ancora chiudendo quello prima, quindi
    // propongo l'anno del mese scorso. L'Unico va nell'anno dei redditi, cioè quello prima della presentazione.
    document.getElementById('docAggAnno').value = String(k==='unico' ? new Date().getFullYear() - 1 : m.getFullYear());
  }
  function contScegliInvio(v){
    contAggInvia = v;
    document.querySelectorAll('#docAggInvio button').forEach(b=> b.classList.toggle('active', (b.dataset.v==='si')===v));
  }
  function contMostraScelti(){
    document.getElementById('docAggScelti').textContent = !contAggFile.length ? 'PDF, Excel, CSV o foto, fino a 20 MB'
      : contAggFile.length===1 ? contAggFile[0].name : contAggFile.length + ' file scelti: mese e anno li leggo dal nome di ogni file, se mancano valgono quelli qui sotto';
  }
  document.getElementById('docAggCat').innerHTML = CONT_CAT.map(([k, n])=>`<div class="chip chip-sm" data-cat="${k}">${n}</div>`).join('');
  document.querySelectorAll('#docAggCat .chip').forEach(c=> c.addEventListener('click', ()=>{ contScegliCat(c.dataset.cat); contPeriodoDalFile(); }));
  document.querySelectorAll('#docAggInvio button').forEach(b=> b.addEventListener('click', ()=> contScegliInvio(b.dataset.v==='si')));
  document.getElementById('docAggMese').innerHTML = '<option value="">Nessun mese</option>' + MESI_FULL.map((m,i)=>`<option value="${i}">${contMaiuscola(m)}</option>`).join('');
  ['docAggFile','docAggFoto'].forEach(id=> document.getElementById(id).addEventListener('change', e=>{
    const tutti = Array.from(e.target.files || []); e.target.value = '';
    contAggFile = tutti.filter(f=> CONT_TIPI[contEst(f.name)] && f.size > 0 && f.size <= CONT_MAX);
    if(contAggFile.length < tutti.length) showToast('Alcuni file non vanno bene: tipo non ammesso o oltre 20 MB');
    contMostraScelti(); contPeriodoDalFile();
  }));
  // Con un solo file scelto riempio mese e anno dal nome: si vedono e si possono correggere prima di salvare.
  function contPeriodoDalFile(){
    if(contAggFile.length !== 1 || contAggCat==='unico') return; // nell'Unico l'anno del nome è quello di presentazione
    const p = contPeriodoDaNome(contAggFile[0].name), sel = document.getElementById('docAggAnno');
    if(p.mese!==undefined) document.getElementById('docAggMese').value = String(p.mese);
    if(p.anno!==undefined && Array.from(sel.options).some(o=>+o.value===p.anno)) sel.value = String(p.anno);
  }
  function contApriAggiungi(){
    const ora = new Date().getFullYear();
    document.getElementById('docAggAnno').innerHTML = Array.from({ length: 8 }, (_,i)=> ora + 1 - i).map(a=>`<option value="${a}">${a}</option>`).join('');
    contAggFile = []; contMostraScelti();
    document.getElementById('docAggNome').value = '';
    const invio = contAggInvia; // riparto dall'ultimo tipo e dall'ultima scelta fatti
    contScegliCat(contAggCat);
    if(contAggUsato) contScegliInvio(invio);
    overlayDocAgg.classList.add('show');
  }
  document.getElementById('docAggSalva').addEventListener('click', async e=>{
    const btn = e.currentTarget;
    if(!contAggFile.length){ showToast('Scegli prima il file'); return; }
    const nome = document.getElementById('docAggNome').value.trim();
    const anno = +document.getElementById('docAggAnno').value, mv = document.getElementById('docAggMese').value, mese = mv==='' ? null : +mv;
    const cat = contAggCat, stato = contAggInvia ? 'da_inviare' : 'archivio', quanti = contAggFile.length;
    let file = contAggFile.slice();
    const base = f=> f.name.replace(/\.[^.]+$/, '') || f.name;
    btn.disabled = true;
    let salvati = 0;
    try{
      btn.textContent = 'Controllo i doppioni…';
      if(!contCaricati && !(await contCarica())) throw new Error('elenco non disponibile');
      const doppi = await contTrovaDoppioni(file);
      if(doppi.size){
        const righe = Array.from(doppi.values());
        const ok = await askConfirm(doppi.size===1 ? 'Documento già presente?' : doppi.size + ' documenti già presenti?',
          righe.slice(0,4).join('. ') + (righe.length>4 ? ` e altri ${righe.length-4}` : '') + '.', 'Carica lo stesso', 'Salta');
        if(!ok){
          file = file.filter(f=> !doppi.has(f)); contAggFile = file.slice(); contMostraScelti();
          if(!file.length){ btn.disabled = false; btn.textContent = 'Salva'; showToast('Niente da caricare: c\'era già'); return; }
        }
      }
      const piuFile = quanti > 1;
      for(const f of file){
        btn.textContent = file.length>1 ? `Carico ${salvati+1} di ${file.length}…` : 'Carico…';
        const titolo = piuFile ? (nome || (cat==='fatture' && fattLeggibile(f.name)) ? `${nome || 'Fatture ricevute ' + anno} ${salvati+1}` : base(f)) : nome || (cat==='altro' || (cat==='fatture' && !fattLeggibile(f.name)) ? base(f) : `${contNomeCat(cat)} ${contPeriodo({ anno, mese })}`);
        const p = piuFile && cat!=='unico' ? contPeriodoDaNome(f.name) : {};
        await contSalvaFile(f, { categoria:cat, anno: p.anno===undefined ? anno : p.anno, mese: p.mese===undefined ? mese : p.mese, stato, titolo, nome_file:f.name });
        contAggFile = contAggFile.filter(x=>x!==f); salvati++; // se si interrompe, riprovando non ricarico quelli già salvati
      }
      chiudiDocAgg(); contAggUsato = true;
      showToast(salvati===1 ? 'Documento salvato' : salvati + ' documenti salvati');
      if(stato==='archivio'){ contVista = 'inviati'; contCartella = anno; } else contVista = 'da_inviare';
      if(cat==='libro') await contProponiPulizia(anno);
      const elenchi = cat==='fatture' ? file.filter(f=> fattLeggibile(f.name)) : [];
      if(elenchi.length) fattControlla(elenchi.map(f=>({ blob:f, nome:f.name })));
    }catch(err){ contAvvisoErrore('carica file', err); contMostraScelti(); }
    btn.disabled = false; btn.textContent = 'Salva';
    if(activeTab==='contabilita') renderMain();
  });
