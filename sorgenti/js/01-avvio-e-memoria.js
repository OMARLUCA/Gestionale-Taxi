<script>
(function(){
  "use strict";

  if(!window.storage){
    window.storage = {
      async get(key){
        const v = localStorage.getItem(key);
        if(v===null) throw new Error('not found');
        return { key, value: v, shared:false };
      },
      async set(key, value){
        localStorage.setItem(key, value);
        return { key, value, shared:false };
      },
      async delete(key){
        localStorage.removeItem(key);
        return { key, deleted:true, shared:false };
      },
      async list(prefix){
        const keys = Object.keys(localStorage).filter(k=> !prefix || k.startsWith(prefix));
        return { keys, prefix, shared:false };
      }
    };
  }

