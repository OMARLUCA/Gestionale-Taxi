  // ===================== Abbonamento =====================
  // Il server risponde solo a chi deve pagare: per tutti gli altri qui non compare niente.
  let abbonamento = null;
  const abbGiorni = ()=> abbonamento && abbonamento.scadenza ? Math.round((new Date(abbonamento.scadenza+'T12:00') - new Date(new Date().toDateString()+' 12:00')) / 864e5) : null;
  const abbData = g=> g.slice(0,10).split('-').reverse().join('/');
  const abbEuro = n=> Number(n).toLocaleString('it-IT', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits:2 }) + ' €';
  async function abbonamentoLeggi(){
    if(!cloudOn() || !currentUser || AMBIENTE.nome === 'prova') return;
    try{ const { data, error } = await sb.rpc('mio_abbonamento'); if(error) return; abbonamento = data || null; }catch(_){ return; }
    abbonamentoDisegna();
    if(abbonamento && activeTab === 'oggi' && !document.querySelector('.overlay.show')) renderMain();
  }
  // Una voce nella striscia degli avvisi, solo quando c'è da fare qualcosa.
  function abbonamentoAvviso(){
    if(!abbonamento || abbonamento.segnalato) return [];
    const g = abbGiorni(), vai = ()=>{ openSettingsSheet(); setTimeout(()=>{ const s = document.getElementById('abbonamentoSection'); if(s) s.scrollIntoView({ block:'start' }); }, 60); };
    if(abbonamento.piano !== 'pagamento') return [{ testo:'Abbonamento', quando:'da attivare', vai }];
    if(g == null || g > 15) return [];
    return [{ testo:'Abbonamento', rossa:g < 0, quando:g < 0 ? 'scaduto' : g === 0 ? 'scade oggi' : `scade tra ${g} gg`, vai }];
  }
  function abbonamentoDisegna(){
    let s = document.getElementById('abbonamentoSection');
    if(!abbonamento){ if(s) s.remove(); return; }
    if(!s){ s = document.createElement('div'); s.className = 'settings-section'; s.id = 'abbonamentoSection'; s.style.scrollMarginTop = '24px'; const r = document.getElementById('radioSection'); r.parentNode.insertBefore(s, r); }
    const a = abbonamento, g = abbGiorni(), attivo = a.piano === 'pagamento' && g != null && g >= 0;
    const stato = a.segnalato ? 'Pagamento segnalato. Si attiva appena viene controllato.' : attivo ? `Attivo fino al ${abbData(a.scadenza)}.` : a.piano === 'pagamento' && g != null ? `Scaduto il ${abbData(a.scadenza)}.` : 'Non ancora attivo.';
    const paga = !a.segnalato && (!attivo || g <= 30);
    const link = /^https:\/\/(www\.)?(paypal\.me|paypal\.com)\//i.test(a.paypal) ? a.paypal.replace(/\/+$/, '') + (/paypal\.me\/[^\/]+\/?$/i.test(a.paypal) ? '/' + Number(a.prezzo).toFixed(2).replace(/\.00$/, '') + 'EUR' : '') : '';
    const causale = 'Gestionale Taxi, ' + currentUser.email;
    s.innerHTML = `<h4>Abbonamento</h4><div class="subnote" style="font-size:14px; margin:0 0 10px;"><b>${stato}</b>${paga ? ` Un anno costa <b>${abbEuro(a.prezzo)}</b> e non si rinnova da solo.` : ''}</div>`
      + (!paga ? '' : (link ? `<a class="save-btn" data-abb="paypal" href="${escapeHtml(link)}" target="_blank" rel="noopener" style="display:block; text-align:center; text-decoration:none; margin-bottom:10px;">Paga con PayPal</a>` : '')
      + (a.iban ? `<div style="padding:12px 14px; border-radius:14px; background:var(--surface-2); border:1px solid var(--border); margin-bottom:10px; font-size:14px; line-height:1.5;"><b>Bonifico</b><br>Intestato a ${escapeHtml(a.intestatario)}<br><span style="font-variant-numeric:tabular-nums; overflow-wrap:anywhere;">${escapeHtml(a.iban.replace(/(.{4})/g, '$1 ').trim())}</span><br>Causale: ${escapeHtml(causale)}<button type="button" class="save-btn" data-abb="copia" style="margin-top:10px; background:var(--surface) !important; color:var(--ink) !important; border:1px solid var(--border) !important; box-shadow:none !important;">Copia IBAN</button></div>` : '')
      + `<button type="button" class="save-btn" data-abb="fatto" style="background:var(--surface) !important; color:var(--ink) !important; border:1px solid var(--border) !important; box-shadow:none !important;">Ho pagato</button><div class="subnote" style="margin-top:8px;">Dopo aver pagato torna qui e tocca “Ho pagato”.</div>`);
    s.onclick = async e=>{
      const b = e.target.closest('[data-abb]'); if(!b) return;
      if(b.dataset.abb === 'paypal') s.dataset.come = 'paypal';
      if(b.dataset.abb === 'copia'){ s.dataset.come = 'bonifico'; try{ await navigator.clipboard.writeText(a.iban); showToast('IBAN copiato'); }catch(_){ showToast('Tieni premuto sull\'IBAN per copiarlo'); } }
      if(b.dataset.abb === 'fatto'){
        const come = s.dataset.come || (link ? 'paypal' : 'bonifico'); b.disabled = true; b.textContent = 'Un attimo…';
        let error; try{ ({ error } = await sb.rpc('segnala_pagamento', { come })); }catch(x){ error = x; }
        if(error){ b.disabled = false; b.textContent = 'Ho pagato'; showToast('Non riuscito, riprova'); return; }
        abbonamento.segnalato = new Date().toISOString(); abbonamentoDisegna(); showToast('Grazie, segnalazione inviata'); if(activeTab === 'oggi') renderMain();
      }
    };
  }

