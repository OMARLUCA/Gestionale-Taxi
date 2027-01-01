  // ===================== CONTROLLO FATTURE =====================
  // Legge l'elenco delle fatture ricevute (Excel o CSV, anche di programmi diversi) e lo abbina alle spese:
  // le spese che trovano la loro fattura vengono segnate "Ho la fattura", e quindi contano nelle tasse.
  // Tutto sul telefono: nessun servizio esterno. Non aggiunge e non elimina spese: lo decide l'utente.
  const FATT_GIORNI = 70;      // distanza massima tra fattura e spesa
  const fattCent = n => Math.round(n * 100);

  function fattNumero(v){
    if(typeof v === 'number') return v;
    let s = String(v == null ? '' : v).replace(/[€\s']/g, '');
    if(!s) return null;
    const vir = s.lastIndexOf(','), pun = s.lastIndexOf('.');
    if(vir > pun) s = s.replace(/\./g, '').replace(',', '.');        // 1.234,56
    else if(pun > vir && vir >= 0) s = s.replace(/,/g, '');          // 1,234.56
    return /^[+-]?\d+(\.\d+)?$/.test(s) ? parseFloat(s) : null;
  }
  function fattData(v){
    const fa = (a,m,g)=> (a>=2000 && a<=2100 && m>=1 && m<=12 && g>=1 && g<=31) ? `${a}-${pad(m)}-${pad(g)}` : null;
    if(typeof v === 'number'){ const d = XLSX.SSF.parse_date_code(v); return d ? fa(d.y, d.m, d.d) : null; }
    const s = String(v == null ? '' : v).trim();
    let m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/.exec(s); if(m) return fa(+m[1], +m[2], +m[3]);
    m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4}|\d{2})(?!\d)/.exec(s);
    return m ? fa(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]) : null;
  }

  // Trova la riga dei titoli e a cosa servono le colonne. Se non ci riesce, 'manca' è vero e si chiede all'utente.
  function fattColonne(righe){
    const cerca = (t, ...regole)=>{ for(const r of regole){ const i = t.findIndex(x=> r.test(x)); if(i >= 0) return i; } return -1; };
    for(let r = 0; r < Math.min(righe.length, 20); r++){
      const t = righe[r].map(x=> String(x == null ? '' : x).trim().toLowerCase());
      if(t.filter(Boolean).length < 2) continue;
      const data = cerca(t, /^data$/, /^data.*(fattura|documento|emissione|doc)/, /emissione/, /^data(?!.*(consegna|ricezione|registrazione|scadenza))/);
      const imponibile = cerca(t, /imponibile/), imposta = cerca(t, /imposta/, /^iva\b(?!.*(partita|%))/);
      let importo = cerca(t, /^totale( (fattura|documento))?$/, /^(totale|importo)(?!.*(imponibile|imposta|iva)).*$/);
      if(importo === imponibile) importo = -1;
      if(data < 0 || (importo < 0 && imponibile < 0)) continue;
      return { riga:r, data, importo, imponibile, imposta,
        fornitore: cerca(t, /denominazione.*(fornitore|cedente)/, /^fornitore$/, /ragione sociale|cedente|emittente|mittente/, /denominazione/, /fornitore(?!.*(iva|fiscale))/),
        numero: cerca(t, /^numero/, /^n[.°]/), tipo: cerca(t, /^tipo documento/, /^tipo/) };
    }
    return null;
  }
  async function fattLeggi(blob, nome){
    if(typeof XLSX === 'undefined') await window.caricaLibrerie();
    if(typeof XLSX === 'undefined') throw new Error('lettore Excel non caricato');
    let wb;
    if(contEst(nome) === 'csv'){
      const b = await blob.arrayBuffer();
      let testo = new TextDecoder('utf-8').decode(b);
      if(testo.includes('\uFFFD')) testo = new TextDecoder('windows-1252').decode(b);
      // I valori restano come sono scritti: le virgole e le date italiane le interpreto io.
      wb = XLSX.read(testo.replace(/^\uFEFF/, ''), { type:'string', raw:true });
    } else wb = XLSX.read(await blob.arrayBuffer(), { type:'array' });
    for(const n of wb.SheetNames){
      const righe = XLSX.utils.sheet_to_json(wb.Sheets[n], { header:1, raw:true, defval:null, blankrows:false });
      if(righe.length > 1) return righe;
    }
    return [];
  }
  function fattEstrai(righe, col){
    const out = [];
    for(const r of righe.slice(col.riga + 1)){
      const data = fattData(r[col.data]);
      const tot = col.importo >= 0 ? fattNumero(r[col.importo]) : (()=>{ const a = fattNumero(r[col.imponibile]); return a == null ? null : a + (col.imposta >= 0 ? fattNumero(r[col.imposta]) || 0 : 0); })();
      if(!data || tot == null) continue;
      const tipo = col.tipo >= 0 ? String(r[col.tipo] || '') : '';
      out.push({ data, importo: fattCent(tot) / 100, nota: tot < 0 || /nota.*credito|td04/i.test(tipo),
        fornitore: col.fornitore >= 0 ? String(r[col.fornitore] || '').trim() : '', numero: col.numero >= 0 ? String(r[col.numero] || '').trim() : '' });
    }
    return out;
  }

  const fattGiorni = (a,b)=> Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);
  // Abbina fatture e spese. Ogni fattura e ogni spesa si usano una volta sola.
  function fattAbbina(fatture){
    const visti = new Set();
    const F = fatture.filter(f=>{ // la stessa fattura può stare in due elenchi caricati insieme
      const k = [f.data, f.importo, f.fornitore.toLowerCase(), f.numero].join('|');
      if(f.nota || f.importo <= 0 || (f.numero && visti.has(k))) return false;
      visti.add(k); return true;
    }).map(f=> Object.assign({ c: fattCent(f.importo), spese: null }, f)).sort((a,b)=> a.data < b.data ? -1 : 1);
    const S = [];
    Object.keys(state.days).forEach(g=> (state.days[g].entries || []).forEach(e=>{ if(e && e.kind === 'spesa') S.push({ g, e, c: fattCent(e.importo), cat: spesaCategoria(e), presa:false }); }));
    // 1) stesso importo: prima le coppie con le date più vicine
    const coppie = [];
    F.forEach(f=> S.forEach(s=>{ if(s.c === f.c){ const d = Math.abs(fattGiorni(f.data, s.g)); if(d <= FATT_GIORNI) coppie.push({ f, s, d: d + (s.cat === 'carburante' && s.e.metodo !== 'carta' ? 30 : 0) }); } }));
    coppie.sort((a,b)=> a.d - b.d).forEach(({ f, s })=>{ if(!f.spese && !s.presa){ f.spese = [s]; s.presa = true; } });
    // 2) più fatture dello stesso giorno = una spesa sola (es. Telepass + Autostrade)
    S.filter(s=> !s.presa && s.cat !== 'carburante').forEach(s=>{
      const perGiorno = {};
      F.forEach(f=>{ if(!f.spese && f.c < s.c && Math.abs(fattGiorni(f.data, s.g)) <= 10) (perGiorno[f.data] = perGiorno[f.data] || []).push(f); });
      for(const g of Object.values(perGiorno)){
        const n = Math.min(g.length, 8); let ok = null;
        for(let m = 1; m < (1 << n) && !ok; m++){ const x = g.filter((_,i)=> i < n && m >> i & 1); if(x.length > 1 && x.reduce((t,f)=> t + f.c, 0) === s.c) ok = x; }
        if(ok){ ok.forEach(f=> f.spese = [s]); s.presa = true; break; }
      }
    });
    // 3) una fattura = due o tre spese dello stesso tipo nei giorni prima (es. carburante fatturato insieme)
    F.filter(f=> !f.spese).forEach(f=>{
      const v = S.filter(s=> !s.presa && s.c < f.c && (s.cat !== 'carburante' || s.e.metodo === 'carta') && fattGiorni(s.g, f.data) >= -10 && fattGiorni(s.g, f.data) <= 31);
      let ok = null;
      for(let i = 0; i < v.length && !ok; i++) for(let j = i + 1; j < v.length && !ok; j++){
        if(v[j].cat !== v[i].cat) continue;
        if(v[i].c + v[j].c === f.c){ ok = [v[i], v[j]]; break; }
        for(let k = j + 1; k < v.length; k++) if(v[k].cat === v[i].cat && v[i].c + v[j].c + v[k].c === f.c){ ok = [v[i], v[j], v[k]]; break; }
      }
      if(ok){ f.spese = ok; ok.forEach(s=> s.presa = true); }
    });
    const dal = F.length ? F[0].data : '', al = F.length ? F[F.length-1].data : '';
    const tr = state.settings.tracciato || {};
    return { F, dal, al,
      daSegnare: S.filter(s=> s.presa && s.cat !== 'carburante' && !s.e.fattura),
      mancanti: F.filter(f=> !f.spese),
      // Spese che oggi contano nelle tasse ma non hanno trovato una fattura: doppioni o documento da cercare
      senza: S.filter(s=> !s.presa && !s.e.fattura && s.g >= dal && s.g <= al && s.cat !== 'commissioni_carte' && (s.cat === 'carburante' ? s.e.metodo === 'carta' : tr[s.e.metodo] !== false)).sort((a,b)=> a.g < b.g ? -1 : 1) };
  }

  const overlayFatt = document.getElementById('overlayFatture'), fattCorpo = document.getElementById('fattCorpo');
  const chiudiFatt = ()=> overlayFatt.classList.remove('show');
  document.getElementById('closeFatt').addEventListener('click', chiudiFatt);
  overlayFatt.addEventListener('click', e=>{ if(e.target === overlayFatt) chiudiFatt(); });

  const fattRiga = (a,b,c)=> `<div class="fatt-riga"><span><b>${escapeHtml(a)}</b><small>${escapeHtml(b)}</small></span><span>${fmtMoney(c)} €</span></div>`;
  const fattGruppo = (t, righe)=> righe.length ? `<details class="fatt-gruppo"><summary>${t} (${righe.length})</summary>${righe.join('')}</details>` : '';

  function fattMostra(fatture){
    const r = fattAbbina(fatture);
    const trovate = r.F.length - r.mancanti.length, n = r.daSegnare.length;
    if(!r.F.length){ fattCorpo.innerHTML = '<div class="empty-state">In questo file non ho trovato fatture con data e importo.</div>'; return; }
    fattCorpo.innerHTML = `<div class="kv-row"><span class="k">Periodo</span><span class="v">${fmtDataIt(r.dal)} – ${fmtDataIt(r.al)}</span></div>
      <div class="kv-row"><span class="k">Fatture nel file</span><span class="v">${r.F.length} · ${fmtMoney(r.F.reduce((t,f)=> t + f.c, 0) / 100)} €</span></div>
      <div class="kv-row"><span class="k">Trovate tra le spese</span><span class="v">${trovate}</span></div>
      ${fattGruppo('Fatture che mancano tra le spese', r.mancanti.map(f=> fattRiga(f.fornitore || 'Fattura', `${fmtDataIt(f.data)}${f.numero ? ' · n. ' + f.numero : ''}`, f.importo)))}
      ${fattGruppo('Spese che contano ma senza fattura', r.senza.map(s=> fattRiga(CATEGORIA_LABEL[s.cat] || 'Spesa', `${fmtDataIt(s.g)}${s.e.nota ? ' · ' + s.e.nota : ''}`, s.e.importo)))}
      ${fattGruppo('Spese da segnare con la fattura', r.daSegnare.map(s=> fattRiga(CATEGORIA_LABEL[s.cat] || 'Spesa', `${fmtDataIt(s.g)}${s.e.nota ? ' · ' + s.e.nota : ''}`, s.e.importo)))}
      <button class="save-btn" id="fattSegna" style="margin-top:16px;" ${n ? '' : 'disabled'}>${n ? (n === 1 ? 'Segna 1 spesa con fattura' : `Segna ${n} spese con fattura`) : 'Già tutto segnato'}</button>
      <div class="subnote">Il controllo non aggiunge e non elimina spese. Le commissioni delle carte non sono in elenco: il loro documento è l'estratto conto.</div>`;
    document.getElementById('fattSegna').addEventListener('click', async e=>{
      e.currentTarget.disabled = true;
      // Le voci possono essere state ricaricate dal cloud nel frattempo: le ritrovo per codice
      const ids = new Set(r.daSegnare.map(s=> s.e.id)); let fatte = 0;
      Object.values(state.days).forEach(d=> (d.entries || []).forEach(x=>{ if(x && x.kind === 'spesa' && ids.has(x.id) && !x.fattura){ x.fattura = true; fatte++; } }));
      await saveState();
      chiudiFatt(); showToast(fatte === 1 ? '1 spesa segnata con fattura' : fatte + ' spese segnate con fattura');
      renderMain();
    });
  }
  // Formato mai visto: chiedo una volta quali sono le colonne e me lo ricordo per i file uguali.
  const fattChiave = righe => PREFISSO_MEMORIA + 'fatture-colonne-' + (righe[0] || []).map(x=> String(x == null ? '' : x).trim().toLowerCase()).join('|').slice(0, 300);
  function fattChiediColonne(righe, chiave){
    return new Promise(res=>{
      const larg = Math.max(...righe.slice(0, 5).map(r=> r.length));
      const es = i => righe.slice(0, 3).map(r=> String(r[i] == null ? '' : r[i]).slice(0, 18)).filter(Boolean).join(' · ') || 'vuota';
      const opz = Array.from({ length: larg }, (_,i)=> `<option value="${i}">${i + 1}: ${escapeHtml(es(i))}</option>`).join('');
      const campo = (id, t, extra)=> `<div class="form-row"><label for="${id}">${t}</label><select id="${id}">${extra || ''}${opz}</select></div>`;
      fattCorpo.innerHTML = `<div class="subnote" style="margin:0 0 12px;">Non conosco questo formato. Dimmi quali colonne usare: la prossima volta faccio da solo.</div>
        ${campo('fattColData', 'Data della fattura')}${campo('fattColImp', 'Importo totale')}${campo('fattColForn', 'Fornitore', '<option value="-1">Non c\'è</option>')}
        <button class="save-btn" id="fattColOk">Continua</button>`;
      document.getElementById('fattColOk').addEventListener('click', ()=>{
        const v = id => +document.getElementById(id).value;
        const col = { riga:-1, data:v('fattColData'), importo:v('fattColImp'), imponibile:-1, imposta:-1, fornitore:v('fattColForn'), numero:-1, tipo:-1 };
        if(!fattEstrai(righe, col).length){ showToast('Con queste colonne non trovo date e importi'); return; }
        try{ localStorage.setItem(chiave, JSON.stringify(col)); }catch(e){}
        res(col);
      });
    });
  }
  // files: [{ blob, nome }]
  async function fattControlla(files){
    fattCorpo.innerHTML = '<div class="empty-state">Leggo le fatture…</div>';
    overlayFatt.classList.add('show');
    try{
      let tutte = [];
      for(const f of files){
        const righe = await fattLeggi(f.blob, f.nome);
        if(!righe.length) continue;
        let col = fattColonne(righe);
        if(!col){
          const chiave = fattChiave(righe);
          try{ col = JSON.parse(localStorage.getItem(chiave) || 'null'); }catch(e){}
          if(!col) col = await fattChiediColonne(righe, chiave);
        }
        tutte = tutte.concat(fattEstrai(righe, col));
      }
      fattMostra(tutte);
    }catch(e){
      if(navigator.onLine) segnalaErrore('controllo fatture', e);
      fattCorpo.innerHTML = '<div class="empty-state">Non riesco a leggere questo file. Prova a scaricarlo di nuovo in Excel o CSV.</div>';
    }
  }
  const fattLeggibile = nome => ['csv','xls','xlsx'].includes(contEst(nome));
