  // ---------- Init ----------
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
