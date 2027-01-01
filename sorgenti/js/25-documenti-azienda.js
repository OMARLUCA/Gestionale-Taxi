  // ===================== DOCUMENTI AZIENDA =====================
  // Licenza, patente, carta d'identità… da tenere pronti e mandare ai Comuni per le ZTL.
  // Stanno nella stessa cassetta privata della Contabilità, con tipi che cominciano per 'az_':
  // contCarica li separa, quindi non compaiono mai tra i documenti per il commercialista.
  const AZ_TIPI = [
    ['az_licenza', 'Licenza'],
    ['az_rent', 'Iscrizione al RENT'],
    ['az_ruolo', 'Iscrizione al ruolo conducenti'],
    ['az_patente', 'Patente'],
    ['az_kb', 'KB'],
    ['az_identita', 'Carta di identità'],
    ['az_altro', 'Altri documenti']
  ];
  const AZ_MAX_MAIL = 20 * 1024 * 1024; // oltre, molte caselle di posta rifiutano la mail
  const azScelti = new Set();
  let azComune = '', azCarico = null;
  const azNome = k => (AZ_TIPI.find(t=>t[0]===k) || [k, 'Documento'])[1];

  // Le foto del telefono pesano molto: le porto a 2000 punti, sempre leggibili ma adatte a una mail.
  async function azAlleggerisci(f){
    if(!/^image\//.test(f.type) && !['jpg','jpeg','png','heic'].includes(contEst(f.name))) return f;
    const url = URL.createObjectURL(f);
    try{
      const im = await new Promise((ok,no)=>{ const i = new Image(); i.onload = ()=> ok(i); i.onerror = no; i.src = url; });
      const k = Math.min(1, 2000 / Math.max(im.naturalWidth, im.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth*k); c.height = Math.round(im.naturalHeight*k);
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
      const b = await new Promise(ok=> c.toBlob(ok, 'image/jpeg', 0.85));
      return b ? new File([b], 'foto.jpg', { type:'image/jpeg' }) : f;
    }catch(e){ return f; }finally{ URL.revokeObjectURL(url); }
  }

  async function azAggiungi(tipo, files){
    if(azCarico || !files.length) return;
    azCarico = tipo; renderMain();
    let fatti = 0;
    try{
      if(!contCaricati && !(await contCarica())) throw new Error('elenco non disponibile');
      for(const orig of files){
        const f = await azAlleggerisci(orig), est = contEst(f.name);
        if(!['pdf','jpg','jpeg','png','heic'].includes(est)){ showToast('Vanno bene solo PDF e foto'); continue; }
        if(f.size > CONT_MAX){ showToast('File troppo grande: massimo 20 MB'); continue; }
        // "Patente", poi "Patente 2" per il retro. Per gli altri documenti tengo il nome del file.
        const base = tipo==='az_altro' && !/^(image|foto|img_?\d*)\./i.test(orig.name) ? orig.name.replace(/\.[^.]+$/, '') : tipo==='az_altro' ? 'Documento' : azNome(tipo);
        let titolo = base, n = 1;
        while(azLista.some(d=> d.titolo===titolo)) titolo = `${base} ${++n}`;
        await contSalvaFile(f, { categoria:tipo, anno:new Date().getFullYear(), stato:'archivio', titolo, nome_file:titolo.replace(/[\/\\:*?"<>|]/g, '-') + '.' + est });
        fatti++;
      }
      if(fatti) showToast(fatti===1 ? 'Documento salvato' : fatti + ' documenti salvati');
    }catch(e){ contAvvisoErrore('documenti azienda', e); }
    azCarico = null;
    if(activeTab==='documenti'){ const y = window.scrollY; renderMain(); window.scrollTo(0, y); }
  }

  function azTesto(){
    const r = state.settings.registro, firma = (r.firma || r.conducente || '').trim(), targa = (r.targa1 || '').trim().toUpperCase(), c = azComune.trim();
    return 'Buongiorno,\ncon la presente invio i documenti in allegato per la richiesta di accesso alla ZTL'
      + (c ? ' del Comune di ' + c : '') + (targa ? ' con il taxi targato ' + targa : ' con il taxi')
      + '.\n\nCordiali saluti' + (firma ? '\n\n' + firma : '');
  }
  // ztl = true: testo per il Comune. Altrimenti manda solo il file, senza testo.
  async function azInvia(docs, btn, ztl, ripristina){
    if(!docs.length || btn.disabled) return;
    if(docs.reduce((s,d)=> s + d.dimensione, 0) > AZ_MAX_MAIL){ showToast('Troppo pesanti per una sola mail: togline qualcuno'); return; }
    btn.disabled = true; btn.textContent = 'Preparo i file…';
    if(ztl) try{ navigator.clipboard.writeText(azTesto()).catch(()=>{}); }catch(e){}
    try{
      const blobs = await Promise.all(docs.map(contPrendiFile)), nomi = contNomiUnici(docs);
      const files = docs.map((d,i)=> new File([blobs[i]], nomi[i], { type:d.tipo }));
      if(!(navigator.canShare && navigator.canShare({ files }))) showToast('Da questo dispositivo non posso allegare: apri il documento e invialo a mano');
      else await navigator.share(ztl ? { files, title:'Richiesta accesso ZTL' + (azComune.trim() ? ' - Comune di ' + azComune.trim() : ''), text:azTesto() } : { files });
    }catch(e){
      if(e && e.name==='NotAllowedError'){ btn.disabled = false; btn.textContent = 'Pronti: tocca ancora per inviare'; return; }
      if(!(e && e.name==='AbortError')) contAvvisoErrore('invio documenti azienda', e);
    }
    btn.disabled = false; ripristina(); // le spunte restano: gli stessi documenti servono per il Comune dopo
  }

  function renderDocumentiAzienda(container){
    contPreparaUtente();
    if(!contDisponibile()){
      container.innerHTML = '<div class="card"><h2>Documenti azienda</h2><div class="empty-state">Accedi con il tuo account per usare questa sezione.</div></div>';
      return;
    }
    if(!contCaricati && !contInCorso && !contErrore) contCarica().then(()=>{ if(activeTab==='documenti') renderMain(); });
    const card = document.createElement('div'); card.className = 'card';
    card.innerHTML = '<h2>Documenti azienda</h2>';
    if(contErrore){
      card.insertAdjacentHTML('beforeend', '<div class="subnote" style="margin:0 0 10px;">Elenco non aggiornato: il cloud non risponde.</div><button class="save-btn secondary">Riprova</button>');
      card.querySelector('button').addEventListener('click', ()=>{ contErrore = false; renderMain(); });
    }
    const invio = document.createElement('div'); invio.className = 'card';
    const scelti = ()=> AZ_TIPI.flatMap(([k])=> azDi(k)).filter(d=> azScelti.has(d.id));
    const azDi = k => azLista.filter(d=> d.categoria===k).sort((a,b)=> a.creato_il < b.creato_il ? -1 : 1);

    AZ_TIPI.forEach(([k, nome])=>{
      const docs = azDi(k), g = document.createElement('div'); g.className = 'az-gruppo';
      g.innerHTML = `<div class="az-testa"><b>${nome}</b><label class="az-piu">${azCarico===k ? 'Salvo…' : docs.length ? 'Aggiungi' : 'Carica'}<input type="file" multiple accept="application/pdf,image/*" aria-label="Carica ${nome}" ${azCarico ? 'disabled' : ''}></label></div>`;
      g.querySelector('input').addEventListener('change', e=>{ const f = Array.from(e.target.files || []); e.target.value = ''; azAggiungi(k, f); });
      docs.forEach(d=>{
        const r = document.createElement('div'); r.className = 'cont-riga';
        r.innerHTML = `<label class="cont-spunta"><input type="checkbox" ${azScelti.has(d.id) ? 'checked' : ''} aria-label="Scegli ${escapeHtml(d.titolo)}"></label>
          <button type="button" class="cont-apri"><span class="cont-testo"><b>${escapeHtml(d.titolo)}</b><span>${contEst(d.nome_file)==='pdf' ? 'PDF' : 'Foto'} · ${contPeso(d.dimensione)}</span></span><span class="cont-freccia">›</span></button>`;
        r.querySelector('input').addEventListener('change', e=>{ if(e.target.checked) azScelti.add(d.id); else azScelti.delete(d.id); aggiorna(); });
        r.querySelector('.cont-apri').addEventListener('click', ()=> azApri(d));
        g.appendChild(r);
      });
      card.appendChild(g);
    });
    container.appendChild(card);

    invio.innerHTML = `<h2>Invia per la ZTL</h2><div class="form-row"><label for="azComune">Comune</label><input type="text" id="azComune" maxlength="60" autocomplete="off" placeholder="es. Monza"></div>
      <button class="save-btn"></button><div class="subnote">Spunta i documenti da allegare. Quando tocchi Invia, il testo per il Comune viene copiato: se la mail è vuota, tieni premuto nello spazio del testo e tocca Incolla.</div>`;
    const btn = invio.querySelector('.save-btn'), campo = invio.querySelector('#azComune');
    campo.value = azComune; campo.addEventListener('input', ()=>{ azComune = campo.value; });
    function aggiorna(){
      const s = scelti();
      btn.disabled = !s.length; btn.textContent = !s.length ? 'Scegli i documenti' : s.length===1 ? 'Invia 1 documento' : `Invia ${s.length} documenti`;
      contPreparaFile(s);
    }
    btn.addEventListener('click', ()=> azInvia(scelti(), btn, true, aggiorna));
    container.appendChild(invio);
    aggiorna();
  }

  // Stesso foglio del dettaglio usato dalla Contabilità
  function azApri(d){
    const corpo = document.getElementById('docDettCorpo'), titolo = document.getElementById('docDettTitolo');
    titolo.textContent = d.titolo; corpo.dataset.id = d.id;
    corpo.innerHTML = `<div class="kv-row"><span class="k">Tipo</span><span class="v">${azNome(d.categoria)}</span></div>
      <div class="kv-row"><span class="k">Caricato il</span><span class="v">${contData(d.creato_il)}</span></div>
      <a class="save-btn cont-link" data-a="apri" aria-disabled="true">Preparo il file…</a>
      <button class="save-btn secondary" data-a="manda">Condividi</button>
      <div class="form-row" style="margin-top:16px;"><label for="azNuovoNome">Nome</label><input type="text" id="azNuovoNome" maxlength="120" autocomplete="off"></div>
      <button class="save-btn secondary" data-a="nome">Salva il nome</button>
      <button class="cont-elimina" data-a="elimina">Elimina documento</button>`;
    const q = a=> corpo.querySelector(`[data-a="${a}"]`), campo = corpo.querySelector('#azNuovoNome');
    campo.value = d.titolo;
    q('manda').addEventListener('click', e=>{ const b = e.currentTarget; azInvia([d], b, false, ()=>{ b.textContent = 'Condividi'; }); });
    q('nome').addEventListener('click', async e=>{
      const b = e.currentTarget, t = campo.value.trim();
      if(!t){ showToast('Scrivi un nome'); return; }
      b.disabled = true;
      try{ await contModifica(d, { titolo:t }); chiudiDocDett(); showToast('Nome aggiornato'); renderMain(); }
      catch(err){ contAvvisoErrore('rinomina', err); b.disabled = false; }
    });
    q('elimina').addEventListener('click', async ()=>{
      if(!await askConfirm('Eliminare il documento?', `"${d.titolo}" viene eliminato dal cloud e non si può recuperare.`, 'Elimina')) return;
      try{ await contElimina([d]); azScelti.delete(d.id); chiudiDocDett(); showToast('Documento eliminato'); renderMain(); }
      catch(err){ contAvvisoErrore('elimina', err); }
    });
    overlayDocDett.classList.add('show');
    contCollegaApri(d, corpo, q('apri'));
  }
