<script>
(function(){
  "use strict";

  // Ambiente (vero o di prova): lo imposta solo la versione di prova, prima di tutto il resto.
  // Nella versione vera non esiste e tutto resta com'era: stesse chiavi, stesse tabelle.
  const AMBIENTE = window.__AMBIENTE || {};
  const PREFISSO_MEMORIA = AMBIENTE.prefissoMemoria || '';

  if(!window.storage){
    window.storage = {
      async get(key){
        const v = localStorage.getItem(PREFISSO_MEMORIA + key);
        if(v===null) throw new Error('not found');
        return { key, value: v, shared:false };
      },
      async set(key, value){
        localStorage.setItem(PREFISSO_MEMORIA + key, value);
        return { key, value, shared:false };
      },
      async delete(key){
        localStorage.removeItem(PREFISSO_MEMORIA + key);
        return { key, deleted:true, shared:false };
      },
      async list(prefix){
        const keys = Object.keys(localStorage)
          .filter(k=> k.startsWith(PREFISSO_MEMORIA))
          .map(k=> k.slice(PREFISSO_MEMORIA.length))
          .filter(k=> !prefix || k.startsWith(prefix));
        return { keys, prefix, shared:false };
      }
    };
  }

