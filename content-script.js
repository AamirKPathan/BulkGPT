// massGPT content script
(function(){
  if(window.__bulkgpt_injected) return; window.__bulkgpt_injected = true;

  const CHAT_ITEM_SELECTOR = '[role="listitem"], .chat, li'; // adjust for target site

  function $(sel, root=document) { return root.querySelector(sel); }
  function $all(sel, root=document) { return Array.from(root.querySelectorAll(sel)); }
  const sleep = ms => new Promise(r=>setTimeout(r, ms));

  // cache for loaded data-URLs
  const __bulkgpt_img_cache = {};
  async function loadImageDataUrl(path){
    if(__bulkgpt_img_cache[path]) return __bulkgpt_img_cache[path];
    try{
      const url = chrome?.runtime?.getURL(path);
      if(!url) throw new Error('no runtime url');
      const res = await fetch(url, {cache: 'no-store'});
      if(!res.ok) throw new Error('fetch failed');
      const blob = await res.blob();
      const dataUrl = await new Promise((resolve,reject)=>{
        const fr = new FileReader();
        fr.onerror = reject;
        fr.onload = ()=> resolve(fr.result);
        fr.readAsDataURL(blob);
      });
      __bulkgpt_img_cache[path] = dataUrl;
      return dataUrl;
    }catch(e){
      // fallback: try to return runtime URL if available, otherwise empty string
      try{ const fallback = chrome?.runtime?.getURL(path); if(fallback) return fallback; }catch(_){ }
      console.warn('BulkGPT: failed to load image', path, e);
      return '';
    }
  }

  // inject theme CSS from extension file (dawned.app styles)
  try{
    const url = chrome?.runtime?.getURL('bulkgpt-theme.css');
    if(url){
      fetch(url).then(r=>r.text()).then(css=>{
        const theme = document.createElement('style');
        theme.textContent = css;
        document.head.appendChild(theme);
      }).catch(()=>{});
    }
  }catch(e){}

  const style = document.createElement('style');
  style.textContent = `
  :root{--bulkgpt-bg:#0f1720;--bulkgpt-panel:#0b1216;--bulkgpt-accent:#7c5cff;--bulkgpt-danger:#ef5350;--bulkgpt-text:#e6eef8}
  #bulkgpt-panel{position:fixed;left:12px;top:12px;z-index:2147483647;width:340px;max-width:calc(100% - 24px);border-radius:12px;background:var(--bulkgpt-panel);color:var(--bulkgpt-text);box-shadow:0 10px 30px rgba(2,6,23,.6);font-family:Inter,ui-sans-serif,system-ui,Segoe UI,Roboto,Helvetica,Arial,sans-serif;transition:transform .18s ease,opacity .18s ease}
  #bulkgpt-panel.bulkgpt-collapsed{width:56px;height:56px;border-radius:12px;overflow:hidden;cursor:pointer}
  .bulkgpt-header{display:flex;align-items:center;justify-content:space-between;padding:10px 12px}
  .bulkgpt-title{font-weight:600;font-size:14px;display:flex;align-items:center;gap:8px}
  .bulkgpt-title .logo{width:20px;height:20px;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;overflow:hidden}
  .bulkgpt-logo-img{width:20px;height:20px;display:block;object-fit:cover}
  .bulkgpt-collapsed .bulkgpt-title .logo{width:36px;height:36px;border-radius:8px}
  .bulkgpt-collapsed .bulkgpt-logo-img{width:36px;height:36px}
  .bulkgpt-actions button{background:transparent;border:0;color:var(--bulkgpt-text);padding:6px;border-radius:8px;cursor:pointer}
  .bulkgpt-actions button:hover{background:rgba(255,255,255,0.03)}
  .bulkgpt-body{padding:10px 12px;border-top:1px solid rgba(255,255,255,0.03)}
  .bulkgpt-collapsed .bulkgpt-body{display:none}
  .bulkgpt-controls{display:flex;gap:8px;flex-wrap:wrap}
  .bulkgpt-controls .btn{flex:1;padding:8px 10px;border-radius:8px;border:0;background:rgba(255,255,255,0.03);color:var(--bulkgpt-text);cursor:pointer}
  .bulkgpt-controls .btn.primary{background:var(--bulkgpt-accent);color:#fff}
  .bulkgpt-footer{margin-top:10px}
  .bulkgpt-footer .btn{width:100%;padding:10px;border-radius:10px;border:0;background:var(--bulkgpt-danger);color:#fff;cursor:pointer}
  .bulkgpt-selected{outline:3px solid rgba(124,92,255,0.9) !important;position:relative}
  `;
  document.head.appendChild(style);

  function createPanel(){
    if(document.getElementById('bulkgpt-panel')) return document.getElementById('bulkgpt-panel');
    const panel = document.createElement('div');
    panel.id = 'bulkgpt-panel';
    panel.innerHTML = `
      <div class="bulkgpt-header">
        <div class="bulkgpt-title"><span class="logo"><img class="bulkgpt-logo-img"/></span>BulkGPT</div>
        <div class="bulkgpt-actions">
          <button id="bulkgpt-minimize" title="Minimize">▾</button>
          <button id="bulkgpt-close" title="Close">✕</button>
        </div>
      </div>
      <div class="bulkgpt-body">
        <div class="bulkgpt-controls">
          <button id="bulkgpt-toggle" class="btn">Select</button>
          <button id="bulkgpt-selectAll" class="btn">All</button>
          <button id="bulkgpt-clear" class="btn">Clear</button>
        </div>
        <div class="bulkgpt-footer">
          <button id="bulkgpt-delete" class="btn">Delete Selected</button>
        </div>
      </div>
    `;
    // ensure very high z-index and append
    panel.style.zIndex = '2147483647';
    document.body.appendChild(panel);
    // ensure logo image is set immediately so it displays
    try{
      const img = panel.querySelector('.bulkgpt-logo-img');
      if(img){
          loadImageDataUrl('icons/Frame_2.webp').then(data=>{
            if(data) img.src = data;
            else {
              try{ const fallback = chrome?.runtime?.getURL('icons/Frame_2.webp'); if(fallback) img.src = fallback; }catch(e){ console.warn('BulkGPT: no image fallback available'); }
            }
          }).catch(()=>{});
        img.style.width = '20px';
        img.style.height = '20px';
        img.style.display = 'block';
      }
    }catch(e){}
    return panel;
  }

  // expose a global helper so background/service worker can open the panel
  try{
    window.__bulkgpt_showPanel = function(){
      try{
        const p = createPanel();
        attachPanelEvents();
        p.classList.remove('bulkgpt-collapsed');
        // ensure logo is expanded
        const logo = p.querySelector('.logo');
        try{ const img = logo.querySelector('.bulkgpt-logo-img'); const expandedUrl = chrome?.runtime?.getURL('icons/Frame_2.webp'); if(img && expandedUrl) img.src = expandedUrl; }catch(e){}
        p.scrollIntoView({behavior:'smooth',block:'center'});
        return true;
      }catch(e){return false}
    };
  }catch(e){}

  let panel = createPanel();

  // Start maximized (no collapsed class)
  let selecting = false;
  const selected = new Set();

  function toggleSelectMode(){
    selecting = !selecting;
    document.getElementById('bulkgpt-toggle').textContent = selecting ? 'Done' : 'Select';
    if(!selecting) document.activeElement.blur();
  }

  function mark(el, flag){
    if(flag){ el.classList.add('bulkgpt-selected'); selected.add(el); }
    else { el.classList.remove('bulkgpt-selected'); selected.delete(el); }
  }

  document.addEventListener('click', (e)=>{
    if(!selecting) return;
    const el = e.target.closest(CHAT_ITEM_SELECTOR);
    if(!el) return;
    e.preventDefault(); e.stopPropagation();
    const isSel = selected.has(el);
    mark(el, !isSel);
  }, true);

  document.getElementById('bulkgpt-toggle').addEventListener('click', ()=>toggleSelectMode());
  document.getElementById('bulkgpt-selectAll').addEventListener('click', ()=>{
    $all(CHAT_ITEM_SELECTOR).forEach(el=>mark(el, true));
  });
  document.getElementById('bulkgpt-clear').addEventListener('click', ()=>{
    Array.from(selected).forEach(el=>mark(el,false));
  });

  async function clickIfExists(el){ if(!el) return false; el.click(); await sleep(250); return true; }

  async function deleteElement(el){
    const direct = el.querySelector('button[aria-label*="Delete"], button[title*="Delete"], .delete, .trash, [data-action="delete"]');
    if(direct){ await clickIfExists(direct); await sleep(300); await clickConfirm(); return true; }
    const menu = el.querySelector('button[aria-label*="More"], button[title*="More"], .menu, .ellipsis');
    if(menu){
      await clickIfExists(menu);
      await sleep(300);
      const candidates = $all('button,div[role="menuitem"],a');
      const item = candidates.find(n=>/delete/i.test(n.innerText));
      if(item){ await clickIfExists(item); await sleep(300); await clickConfirm(); return true; }
    }
    try{ el.remove(); return true; } catch(e){ return false; }
  }

  async function clickConfirm(){
    const buttons = $all('button');
    const ok = buttons.find(b=>/confirm|delete|ok|yes/i.test(b.innerText));
    if(ok){ ok.click(); await sleep(300); return true; }
    return false;
  }

  async function deleteSelected(){
    const items = Array.from(selected);
    if(items.length===0){ alert('No items selected'); return; }
    if(!confirm(`Delete ${items.length} selected item(s)?`)) return;
    for(const el of items){
      await deleteElement(el);
      mark(el,false);
      await sleep(250);
    }
    alert('Done');
  }

  document.getElementById('bulkgpt-delete').addEventListener('click', ()=>{ deleteSelected(); });

  // minimize / close behavior
  function attachPanelEvents(){
    panel = document.getElementById('bulkgpt-panel');
    if(!panel) return;
    const minimizeBtn = panel.querySelector('#bulkgpt-minimize');
    const closeBtn = panel.querySelector('#bulkgpt-close');
    const logo = panel.querySelector('.logo');

    function setCollapsedStyles(isCollapsed){
      if(isCollapsed){
        panel.classList.add('bulkgpt-collapsed');
        // set trash icon as img src
        try{
          const url = chrome?.runtime?.getURL('icons/Frame_4.webp');
          const img = logo.querySelector('.bulkgpt-logo-img');
          if(img){
            // try data-url first
            loadImageDataUrl('icons/Frame_4.webp').then(data=>{
              if(data) img.src = data;
              else if(url) img.src = url;
            }).catch(()=>{ if(url) img.src = url; });
          }
          if(url) logo.style.borderRadius = '8px';
        }catch(e){console.warn('BulkGPT: failed to set collapsed logo', e)}
      }else{
        panel.classList.remove('bulkgpt-collapsed');
        // restore expanded logo
        try{
          const img = logo.querySelector('.bulkgpt-logo-img');
          if(img){
            loadImageDataUrl('icons/Frame_2.webp').then(data=>{ if(data) img.src = data; else { try{ const fallback = chrome?.runtime?.getURL('icons/Frame_2.webp'); if(fallback) img.src = fallback; }catch(e){} } }).catch(()=>{});
          }
        }catch(e){}
        logo.style.borderRadius = '6px';
      }
    }

    minimizeBtn?.addEventListener('click', (ev)=>{
      ev.stopPropagation();
      const collapsed = panel.classList.toggle('bulkgpt-collapsed');
      setCollapsedStyles(collapsed);
    });
    closeBtn?.addEventListener('click', (ev)=>{ ev.stopPropagation(); panel.remove(); });

    // clicking the collapsed panel expands it
    panel.addEventListener('click', (ev)=>{
      if(panel.classList.contains('bulkgpt-collapsed')){
        ev.stopPropagation();
        setCollapsedStyles(false);
      }
    });
    // other controls
    panel.querySelector('#bulkgpt-toggle')?.addEventListener('click', (ev)=>{ ev.stopPropagation(); toggleSelectMode(); });
    panel.querySelector('#bulkgpt-selectAll')?.addEventListener('click', (ev)=>{ ev.stopPropagation(); $all(CHAT_ITEM_SELECTOR).forEach(el=>mark(el, true)); });
    panel.querySelector('#bulkgpt-clear')?.addEventListener('click', (ev)=>{ ev.stopPropagation(); Array.from(selected).forEach(el=>mark(el,false)); });
    panel.querySelector('#bulkgpt-delete')?.addEventListener('click', (ev)=>{ ev.stopPropagation(); deleteSelected(); });
  }

  attachPanelEvents();

  // Ensure panel persists: if site removes or re-renders, re-insert it.
  const observer = new MutationObserver((mutations)=>{
    if(!document.getElementById('bulkgpt-panel')){
      panel = createPanel();
      attachPanelEvents();
    }
  });
  observer.observe(document.documentElement || document.body, {childList:true,subtree:true});

  // Also re-insert on history navigation (SPA)
  const origPush = history.pushState;
  history.pushState = function(){ origPush.apply(this, arguments); setTimeout(()=>{ if(!document.getElementById('bulkgpt-panel')){ panel = createPanel(); attachPanelEvents(); } }, 50); };
  const origReplace = history.replaceState;
  history.replaceState = function(){ origReplace.apply(this, arguments); setTimeout(()=>{ if(!document.getElementById('bulkgpt-panel')){ panel = createPanel(); attachPanelEvents(); } }, 50); };
  window.addEventListener('popstate', ()=>{ if(!document.getElementById('bulkgpt-panel')){ panel = createPanel(); attachPanelEvents(); } });

  // periodic safety net
  const safety = setInterval(()=>{ if(!document.getElementById('bulkgpt-panel')){ panel = createPanel(); attachPanelEvents(); } }, 1000);
  // stop safety net after 30s
  setTimeout(()=>clearInterval(safety), 30000);

})();
