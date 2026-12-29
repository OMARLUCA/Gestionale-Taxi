  // ---------- Header ----------
  window.addEventListener('scroll', ()=>{ const h = document.querySelector('header.top'); if(h) h.classList.toggle('scrolled', window.scrollY > 6); }, { passive:true });
  function renderHeader(){
    const GIORNI_ESTESI = ['Domenica','Lunedì','Martedì','Mercoledì','Giovedì','Venerdì','Sabato'];
    document.getElementById('dateLabel').innerHTML = `${fmtDateLabel(viewDate)} <span class="sub">${GIORNI_ESTESI[viewDate.getDay()]}</span>`;
    document.getElementById('todayPill').style.display = isSameDay(viewDate, new Date()) ? 'none' : 'block';
    const ySel = document.getElementById('globalYearSelect');
    const current = viewDate.getFullYear();
    const anni = anniConDati();
    if(!anni.includes(current)) anni.push(current);
    anni.sort((a,b)=>a-b);
    ySel.innerHTML = anni.map(a=>`<option value="${a}"${a===current?' selected':''}>${a}</option>`).join('');
  }
  function switchToYear(y){
    viewDate.setFullYear(y);
    riepilogoMonth.setFullYear(y);
    tasseMonth.setFullYear(y);
    annoSelezionato = y;
    showToast(`Anno di lavoro: ${y}`);
    renderMain();
  }
  document.getElementById('globalYearSelect').addEventListener('change', (e)=> switchToYear(parseInt(e.target.value,10)));
  document.getElementById('prevDay').addEventListener('click', ()=>{ viewDate.setDate(viewDate.getDate()-1); renderMain(); });
  document.getElementById('nextDay').addEventListener('click', ()=>{ viewDate.setDate(viewDate.getDate()+1); renderMain(); });
  document.getElementById('todayPill').addEventListener('click', ()=>{ viewDate = new Date(); viewDate.setHours(0,0,0,0); renderMain(); });

  // ---------- Calendario con pallini entrate/spese ----------
  let calMonthDate = new Date();
  function dayActivity(dayKey){
    const day = state.days[dayKey];
    if(!day || !day.entries || !day.entries.length) return { hasIn:false, hasOut:false };
    let hasIn=false, hasOut=false;
    for(const e of day.entries){ if(e.kind==='entrata') hasIn=true; else hasOut=true; }
    return { hasIn, hasOut };
  }
  function renderCalGrid(){
    const y = calMonthDate.getFullYear(), m = calMonthDate.getMonth();
    document.getElementById('calSheetTitle').textContent = `${MESI_FULL[m]} ${y}`;
    const grid = document.getElementById('calGrid');
    const firstDow = (new Date(y, m, 1).getDay() + 6) % 7; // lunedì=0
    const daysInMonth = new Date(y, m+1, 0).getDate();
    const todayKey = dateKey(new Date());
    let html = ['L','M','M','G','V','S','D'].map(w=>`<div class="wd">${w}</div>`).join('');
    for(let i=0;i<firstDow;i++) html += `<div class="cal-day empty"></div>`;
    for(let d=1; d<=daysInMonth; d++){
      const dk = `${y}-${pad(m+1)}-${pad(d)}`;
      const act = dayActivity(dk);
      const isToday = dk===todayKey;
      const dots = (act.hasIn||act.hasOut) ? `<div class="dots">${act.hasIn?'<span style="background:var(--green);"></span>':''}${act.hasOut?'<span style="background:var(--red);"></span>':''}</div>` : '';
      html += `<div class="cal-day${isToday?' today':''}" data-day="${d}">${d}${dots}</div>`;
    }
    grid.innerHTML = html;
    grid.querySelectorAll('.cal-day[data-day]').forEach(el=>{
      el.addEventListener('click', ()=>{
        viewDate = new Date(y, m, parseInt(el.dataset.day,10));
        document.getElementById('overlayCal').classList.remove('show');
        renderMain();
      });
    });
  }
  document.getElementById('calBtn').addEventListener('click', ()=>{
    calMonthDate = new Date(viewDate.getFullYear(), viewDate.getMonth(), 1);
    renderCalGrid();
    document.getElementById('overlayCal').classList.add('show');
  });
  document.getElementById('closeSheetCal').addEventListener('click', ()=> document.getElementById('overlayCal').classList.remove('show'));
  document.getElementById('overlayCal').addEventListener('click', (e)=>{ if(e.target.id==='overlayCal') document.getElementById('overlayCal').classList.remove('show'); });
  document.getElementById('calPrevMonth').addEventListener('click', ()=>{ calMonthDate.setMonth(calMonthDate.getMonth()-1); renderCalGrid(); });
  document.getElementById('calNextMonth').addEventListener('click', ()=>{ calMonthDate.setMonth(calMonthDate.getMonth()+1); renderCalGrid(); });

  const ALTRO_TABS = ['report','tasse','scadenze','riconciliazione','posteggi'];
  function setActiveTabUI(tab){
    document.querySelectorAll('.bottom-tabs > button[data-tab]').forEach(b=> b.classList.toggle('active', b.dataset.tab===tab));
    document.querySelectorAll('.altro-popover button[data-tab]').forEach(b=> b.classList.toggle('active', b.dataset.tab===tab));
    document.getElementById('altroToggle').classList.toggle('active', ALTRO_TABS.includes(tab));
  }
  function goToTab(tab){
    activeTab = tab;
    setActiveTabUI(tab);
    document.getElementById('altroPopover').classList.remove('show');
    renderMain();
  }
  document.querySelectorAll('.bottom-tabs > button[data-tab], .altro-popover button[data-tab]').forEach(btn=>{
    btn.addEventListener('click', ()=> goToTab(btn.dataset.tab));
  });
  document.getElementById('altroToggle').addEventListener('click', (e)=>{
    e.stopPropagation();
    document.getElementById('altroPopover').classList.toggle('show');
  });
  document.getElementById('altroPopover').addEventListener('click', (e)=> e.stopPropagation());
  document.addEventListener('click', ()=> document.getElementById('altroPopover').classList.remove('show'));

