  // ---------- Init ----------
  // ---------- Controllo delle date ----------
  // Su iPhone basta un tocco sbagliato sulla rotella dell'anno per finire nel 7026 (è già successo).
  // Per tutti i campi data dell'app accetto solo anni dal 2000 all'anno prossimo: una data fuori da
  // questo intervallo non arriva nemmeno al salvataggio, il campo torna com'era e compare un avviso.
  (function controlloDate(){
    const ANNO_MIN = 2000;
    const annoMax = ()=> new Date().getFullYear() + 1;
    const valida = v => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ''); return !!m && +m[1] >= ANNO_MIN && +m[1] <= annoMax(); };
    const prima = new WeakMap();
    const ricorda = e => { const el = e.target; if(el && el.type === 'date') prima.set(el, el.value); };
    document.addEventListener('focusin', ricorda, true);
    document.addEventListener('pointerdown', ricorda, true);
    function controlla(e){
      const el = e.target;
      if(!el || el.type !== 'date' || el.value === '' || valida(el.value)) return;
      e.stopImmediatePropagation(); e.preventDefault();
      const vecchio = prima.get(el);
      el.value = valida(vecchio) ? vecchio : '';
      showToast(`Data non valida: l'anno deve essere tra ${ANNO_MIN} e ${annoMax()}`);
    }
    document.addEventListener('input', controlla, true);
    document.addEventListener('change', controlla, true);
  })();

  (async function init(){
    try{
      const handled = await authGate();   // true se Supabase è configurato (gestisce login+sync)
      if(!handled){                        // altrimenti: comportamento identico a prima
        await loadState();
        renderMain();
      }
      applicaZoom();                       // rispetta l'impostazione salvata fin dall'avvio
    } finally {
      if(window.nascondiSplash) window.nascondiSplash();
    }
  })();

})();
</script>
