  function renderEventiCard(container, dayKey){
    const card = document.createElement('div'); card.className='card';
    const evts = (state.eventi && state.eventi[dayKey]) || [];
    const head = document.createElement('div');
    head.style.cssText='display:flex; align-items:center; justify-content:space-between; gap:8px;';
    const nTurno = evts.filter(e=>e.tipo==='turno_libero').length;
    const nNorm = evts.length - nTurno;
    const aperto = eventiCardAperta === dayKey;
    let badge;
    if(evts.length===0) badge = `<span class="ev-badge ev-badge-vuoto">nessuno</span>`;
    else badge = (nTurno?`<span class="ev-badge ev-badge-turno">🟢 Turno libero</span>`:'') + (nNorm?`<span class="ev-badge ev-badge-ev">${nNorm} ${nNorm===1?'evento':'eventi'}</span>`:'');
    const toggle = document.createElement('button');
    toggle.type='button'; toggle.className='ev-toggle';
    toggle.setAttribute('aria-expanded', aperto?'true':'false');
    toggle.innerHTML = `<span class="ev-chev${aperto?' su':''}">›</span><h2 style="margin:0; font-size:inherit;">📅 Eventi in città</h2>${badge}`;
    toggle.addEventListener('click', ()=>{ eventiCardAperta = aperto ? null : dayKey; renderMain(); });
    head.appendChild(toggle);
    const importBtn = document.createElement('button');
    importBtn.className='mini-btn';
    importBtn.textContent='＋ PDF';
    importBtn.style.cssText='font-size:13px; padding:6px 12px; border-radius:8px; background:var(--surface-2); color:var(--ink); border:1px solid var(--border);';
    head.appendChild(importBtn);
    card.appendChild(head);

    const fileInput = document.createElement('input');
    fileInput.type='file'; fileInput.accept='.pdf,application/pdf'; fileInput.style.display='none';
    card.appendChild(fileInput);
    importBtn.addEventListener('click', ()=> fileInput.click());
    fileInput.addEventListener('change', async (ev)=>{
      const f = ev.target.files && ev.target.files[0]; ev.target.value='';
      if(!f) return;
      importBtn.textContent='…'; importBtn.disabled=true;
      try{ await importEventiFromFile(f); }
      catch(e){ console.error(e); showToast('Errore nella lettura del PDF'); }
      finally{ importBtn.textContent='＋ PDF'; importBtn.disabled=false; }
    });

    const list = document.createElement('div');
    list.style.cssText='margin-top:10px;';
    if(!aperto) list.style.display='none';
    else list.className='ev-apre';
    if(evts.length===0){
      list.innerHTML = `<div class="subnote">Nessun evento per oggi. Tocca “＋ PDF” per importare il calendario mensile di Fiera Milano.</div>`;
    } else {
      const turnoLibero = evts.filter(e=>e.tipo==='turno_libero');
      const normali = evts.filter(e=>e.tipo!=='turno_libero');

      function rigaEvento(ev, isTurnoLibero){
        const row = document.createElement('div');
        if(isTurnoLibero){
          row.style.cssText='padding:12px 14px; margin-bottom:10px; background:var(--green-soft); border:1.5px solid var(--green-line); border-radius:10px;';
        } else {
          row.style.cssText='padding:10px 12px; margin-bottom:8px; background:var(--surface-2); border:1px solid var(--border); border-left:3px solid var(--amber-line); border-radius:9px;';
        }
        let html = '';
        if(isTurnoLibero){
          html += `<div style="font-size:14px; font-weight:700; letter-spacing:0.02em; color:var(--green);">🟢 Turno libero</div>`;
        } else {
          html += `<div style="font-weight:700; font-size:15px; color:var(--ink);">${escapeHtml(ev.nome)}</div>`;
        }
        if(ev.sede) html += `<div style="font-size:13px; color:var(--ink-muted); margin-top:2px;">📍 ${escapeHtml(ev.sede)}</div>`;
        if(ev.orario) html += `<div style="font-size:13px; ${isTurnoLibero?'font-weight:600; color:var(--green);':'color:var(--ink-muted);'} margin-top:2px;">🕐 ${escapeHtml(ev.orario)}</div>`;
        if(ev.periodo && !isTurnoLibero) html += `<div style="font-size:11px; color:var(--ink-faint); margin-top:3px;">${escapeHtml(ev.periodo)}</div>`;
        row.innerHTML = html;
        const del = document.createElement('button');
        del.textContent='✕'; del.title='Rimuovi';
        del.style.cssText='float:right; background:none; border:none; color:var(--ink-faint); font-size:14px; cursor:pointer; margin-top:-2px;';
        del.addEventListener('click', async ()=>{
          const ok = await askConfirm('Rimuovere l\'evento?', escapeHtml(ev.nome), 'Rimuovi');
          if(!ok) return;
          state.eventi[dayKey] = state.eventi[dayKey].filter(x=>x!==ev);
          if(state.eventi[dayKey].length===0) delete state.eventi[dayKey];
          await saveState(); renderMain();
        });
        row.insertBefore(del, row.firstChild);
        return row;
      }

      turnoLibero.forEach(ev=> list.appendChild(rigaEvento(ev, true)));
      normali.forEach(ev=> list.appendChild(rigaEvento(ev, false)));
    }
    card.appendChild(list);
    container.appendChild(card);
  }
  // ===================== fine Bacheca eventi =====================

