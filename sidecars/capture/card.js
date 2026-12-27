(() => {
  'use strict';
  const key = Symbol.for('agy.appshot.ctrl.v1');
  const version = '1.5.3';
  if (window[key]?.version === version) return window[key].usable();
  window[key]?.dispose?.();
  const selector = '[data-testid="agent-input-box"]';
  const attachment = '[data-testid="input-attachment"]';
  // P + T are paired drafts made before 1.1. New captures only create D or I.
  const byId = /^AS-([0-9a-f]{32})-([PTID])-(.+)\.(?:png|jpg|txt|pdf)$/i;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const records = new Map(), cards = new Map(), flights = new Map();
  const css = document.createElement('style');
  css.textContent = '[data-appshot-paired]{display:none!important} agy-appshot{display:inline-flex;flex:none;position:relative;align-self:center}';
  css.textContent+=' agy-appshot[data-landing]{visibility:hidden!important;pointer-events:none!important}';
  css.textContent+=' agy-appshot-sent{display:block;flex:none;align-self:center} agy-appshot-sent + [data-appshot-document]{display:none!important}';
  // A verified file name reserves exactly the final card size during the
  // first local read. If decoding fails, restore the native file immediately.
  css.textContent+=' [data-appshot-loading]{box-sizing:border-box!important;position:relative!important;width:min(208px,52vw)!important;height:158px!important;border:none!important;border-radius:11px!important;background:linear-gradient(#8080901b,#80809008 83%,transparent 84%)!important;color:transparent!important;font-size:0!important}'+
    '[data-appshot-loading]{cursor:progress!important}[data-appshot-loading]>*{visibility:hidden!important}'+
    '[data-appshot-loading]::after{content:"正在加载快照…";position:absolute;inset:0 0 26px;display:grid;place-items:center;font:12px "Segoe UI","Microsoft YaHei UI",sans-serif;color:light-dark(#777780,#a2a2ae);opacity:0;animation:agy-shot-wait .14s .18s forwards}'+
    '@keyframes agy-shot-wait{to{opacity:1}}@media(prefers-reduced-motion:reduce){[data-appshot-loading]::after{animation-duration:0s}}';
  css.textContent+=' [data-appshot-settings][aria-expanded=true]{background:var(--secondary,#8882);color:var(--primary,#669df6)}';
  document.head.append(css);
  let observed, scheduled = false, reservation, modal, pending, disposed = false;
  let settingsButton,shortcut='',newAfter60s=false,lastActivity=Date.now();
  // Only interactions count. Rendering tokens or bringing a capture to the
  // foreground must not reset the idle clock before we choose its destination.
  const actions=['pointerdown','keydown','input','wheel'];
  function touch(e){
    if(!e.isTrusted||!newAfter60s)return;
    if(e.type==='keydown'&&['Control','Shift','Meta','Alt'].includes(e.key))return;
    lastActivity=Date.now();
    if(reservation?.switching&&e.type==='pointerdown')reservation.interrupted=true;
  }
  function track(enabled){
    for(const type of actions){
      if(enabled)document.addEventListener(type,touch,{capture:true,passive:true});
      else document.removeEventListener(type,touch,true);
    }
  }
  const addSelector='[data-testid="add-context-button"]';
  function setShortcut(label,auto=newAfter60s) {
    shortcut=label;
    if(newAfter60s!==auto){
      newAfter60s=auto===true;lastActivity=Date.now();track(newAfter60s);
    }
    if(!settingsButton)return;
    const title='应用快照设置'+(label?' · '+label:'')+(newAfter60s?' · 60 秒后新对话':' · 当前对话');
    settingsButton.title=title;
    settingsButton.setAttribute('aria-label',title);
  }
  function mountSettings(box) {
    const plus=box?.querySelector(addSelector);
    if(!plus||typeof window.__agyAppshotOpenShortcutSettings!=='function'){
      settingsButton?.remove();
      return;
    }
    if(!settingsButton){
      settingsButton=document.createElement('button');
      settingsButton.type='button';
      settingsButton.dataset.appshotSettings='';
      settingsButton.setAttribute('aria-haspopup','dialog');
      settingsButton.setAttribute('aria-expanded','false');
      settingsButton.style.cssText='flex:none;align-items:center;justify-content:center;';
      settingsButton.innerHTML='<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h3.6l1.8-3h7.2l1.8 3H21a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/></svg>';
      settingsButton.onmousedown=e=>{e.preventDefault();e.stopPropagation()};
      settingsButton.onclick=e=>{
        e.preventDefault();e.stopPropagation();
        if(!e.isTrusted||pending||reservation||inDialog())return;
        // The isolated settings UI handles the normal path synchronously.
        // Only fall back to the local dialog if the embedded UI is unavailable.
        if(!settingsButton.dispatchEvent(new Event('agy-appshot-toggle',{bubbles:true,cancelable:true})))return;
        const scheme=getComputedStyle(settingsButton).colorScheme;
        const dark=scheme==='dark'||(scheme!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches);
        window.__agyAppshotOpenShortcutSettings?.(dark?'open:dark':'open:light');
      };
      setShortcut(shortcut);
    }
    settingsButton.className=plus.className;
    if(settingsButton.previousElementSibling!==plus)plus.after(settingsButton);
  }
  // Text composition can replace entire Lexical subtrees on every keystroke.
  // Only attachment changes require a layout read and a card reconciliation.
  const observer = new MutationObserver(changes=>{
    const watch=attachment+',agy-appshot,'+addSelector;
    for(const change of changes){
      if(change.target.closest?.('[contenteditable=true]'))continue;
      if(settingsButton&&observed?.isConnected&&!settingsButton.isConnected)return refresh();
      if(change.target.closest?.(attachment))return refresh();
      for(const group of [change.addedNodes,change.removedNodes])
        for(const node of group)
          if(node.nodeType===1&&(node.matches(watch)||node.querySelector(watch)))return refresh();
    }
  });

  // Resolve the live editor's attachment API. Never synthesize keyboard input or submission.
  function getRef(b) {
    let node = b[Object.keys(b).find(k => k.startsWith('__reactFiber$'))];
    for(let n=0; node && n<45; ++n,node=node.return) {
      for(const r of [node.ref?.current,node.memoizedProps?.ref?.current]) {
        if(r && typeof r.getMediaAttachments==='function' && typeof r.setMediaAttachments==='function'
           && typeof r.attachFiles==='function') return r;
      }
    }
  }
  function identify(b) {
    let f=b[Object.keys(b).find(k=>k.startsWith('__reactFiber$'))];
    const ids=[];
    for(let n=0; f && n<45; ++n,f=f.return) {
      for(const k of ['conversationId','cascadeId','projectId','trajectoryId']) {
        const v=f.memoizedProps?.[k];
        if(typeof v==='string' && v) ids.push(v);
      }
    }
    return location.href+'|'+ids.join('|');
  }
  function context() {
    if(disposed) return;
    const boxes=Array.from(document.querySelectorAll(selector)).filter(b=>b.getClientRects().length);
    if(boxes.length!==1) return;
    const b=boxes[0], ref=getRef(b), editor=ref?.lexicalRef?.current;
    const e=editor?.getRootElement?.();
    if(!e||!b.contains(e)||!e.isContentEditable||!editor.isEditable?.())return;
    return {b,ref,editor,e,token:identify(b)};
  }
  const same=(a,b)=>!!(a&&b&&a.b===b.b&&a.editor===b.editor&&a.token===b.token);
  function belongs(m,id){return byId.exec(m?.description||'')?.[1]===id;}
  function part(m){return byId.exec(m?.description||'')?.[2];}
  function parts(r,id){return r.getMediaAttachments().filter(m=>belongs(m,id));}
  function remove(id,c) {
    const now=context();
    if(!same(c,now))return false;
    const all=now.ref.getMediaAttachments(), keep=all.filter(m=>!belongs(m,id));
    if(keep.length===all.length)return false;
    now.ref.setMediaAttachments(keep);
    if(modal?.id===id)modal.close();
    records.delete(id);
    refresh();
    return true;
  }
  function button(label,cls,action) {
    const b=document.createElement('button');
    b.type='button';b.className=cls;b.textContent=label;
    b.onclick=ev=>{ev.preventDefault();ev.stopPropagation();action()};
    return b;
  }
  const inline=m=>m?.payload?.case==='inlineData'?m.payload.value:null;
  const decode=s=>Uint8Array.fromBase64?Uint8Array.fromBase64(s):Uint8Array.from(atob(s),ch=>ch.charCodeAt(0));
  function imageURL(bytes,format='png') {
    if(!bytes?.length)return;
    const prefix='data:image/'+format+';base64,';
    if(bytes.toBase64)return prefix+bytes.toBase64();
    let str='';
    for(let i=0;i<bytes.length;i+=24576)
      str+=String.fromCharCode(...bytes.subarray(i,i+24576));
    return prefix+btoa(str);
  }
  // Read only our two known streams, using byte lengths, not text delimiters.
  // Unknown or damaged PDFs stay accessible through the native attachment UI.
  const maxFileBytes=10*1024*1024;
  function documentPreview(bytes,thumbnail,asBlob=false) {
    if(!bytes?.length||bytes.length>maxFileBytes)return;
    try {
      let at=0;
      function stream(marker,limit) {
        const header=new TextDecoder('latin1').decode(bytes.subarray(at,at+16384));
        const key=header.indexOf(marker);
        if(key<0)throw Error();
        const start=header.indexOf('\nstream\n',key);
        const length=Number(header.slice(header.lastIndexOf(' obj\n',key),start).match(/\/Length (\d+)\b/)?.[1]);
        if(start<0||!Number.isSafeInteger(length)||length<1||length>limit)throw Error();
        const begin=at+start+8;
        at=begin+length;
        if(at>bytes.length||new TextDecoder().decode(bytes.subarray(at,at+9))!=='endstream')throw Error();
        return bytes.subarray(begin,at);
      }
      const meta=JSON.parse(new TextDecoder().decode(stream('/Type /AGShotPreview',1024*1024)));
      const data=stream('/AGShot ',bytes.length);
      const {app,title,text,icon,width,height,partial,head,tail}=meta;
      if(![app,title,text,icon,head,tail].every(x=>typeof x==='string')||!text||
         !Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<8||height<8||width*height>50000000||
         icon.length>131072||head.length>64||tail.length>32)return;
      let src,blob;
      if(asBlob){
        blob=head?new Blob([decode(head),data,decode(tail)],{type:'image/png'}):new Blob([data],{type:'image/jpeg'});
      }else if(thumbnail)src=thumbnail;
      else if(head){
        const a=decode(head),b=decode(tail);
        const png=new Uint8Array(a.length+data.length+b.length);
        png.set(a);png.set(data,a.length);png.set(b,a.length+data.length);
        src=imageURL(png);
      }else src=imageURL(data,'jpeg');
      return {src,blob,app,title:title||app,text,icon,width,height,partial,pdf:true,thumbnail:!!thumbnail};
    }catch{return}
  }
  const palette=':host{color-scheme:inherit;--surface:light-dark(#fff,#262629);--line:light-dark(#e1e2e4,#49494c);--ink:light-dark(#27272a,#eeeef0);--shade:light-dark(#f3f4f5,#373739);font:12px/1.45 "Segoe UI","Microsoft YaHei UI",sans-serif;color:var(--ink)} button{cursor:pointer;color:inherit;border:none;font:inherit;background:none;padding:0}button:focus-visible{outline:2px solid #59a5ff}';
  function showPreview(id,c,history) {
    const draft=records.get(id);
    if(history ? !currentRow(history) : !draft||!same(c,context()))return;
    modal?.close();
    const el=document.createElement('agy-appshot-preview');
    const root=el.attachShadow({mode:'open'});
    root.innerHTML='<style>'+palette+
      'dialog{border:1px solid var(--line);padding:0;border-radius:18px;width:min(1060px,90vw);height:min(820px,86vh);background:var(--surface);color:var(--ink);box-shadow:0 20px 70px #0003;overflow:hidden}dialog[open]{display:flex;flex-direction:column}dialog::backdrop{background:#10101470;backdrop-filter:blur(3px)}header,footer{display:flex;gap:12px;align-items:center;padding:12px 16px}header{border-bottom:1px solid var(--line)}footer{border-top:1px solid var(--line)}strong{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:14px}nav{border-radius:10px;background:var(--shade);padding:3px}button{padding:6px 12px;border-radius:8px;font-size:13px}button[aria-pressed=true],button:hover{background:var(--surface);box-shadow:0 1px 4px #1010101c}button:disabled{opacity:.5;cursor:default}main{background:var(--shade);min-height:0;flex:1;overflow:auto;display:flex;align-items:center;justify-content:center}img{max-height:100%;max-width:100%;object-fit:contain;cursor:zoom-in}main.zoom{display:block}main.zoom img{max-width:none;max-height:none;cursor:zoom-out}pre{width:100%;height:100%;margin:0;padding:23px;box-sizing:border-box;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.65 Consolas,"Microsoft YaHei UI",monospace;user-select:text}small{opacity:.7;flex:1;font-size:12px}footer button{color:light-dark(#bc3535,#ff9797)}</style>'+
      '<dialog aria-label="应用快照"><header><strong></strong><nav></nav></header><main></main><footer><small></small></footer></dialog>';
    const d=root.querySelector('dialog'),main=root.querySelector('main'),bar=root.querySelector('nav');
    // While typing, retain only the small moving image. Decode the full
    // resolution screenshot from the existing native file on explicit preview.
    const image=new Image(),pre=document.createElement('pre');
    const title=root.querySelector('strong'),note=root.querySelector('small');
    const lifetime=new AbortController();
    let objectURL,waiting,updateSource;
    image.onclick=()=>main.classList.toggle('zoom');
    function mode(text) {
      main.className='';main.replaceChildren(text?pre:(waiting||image));
      pic.setAttribute('aria-pressed',!text);txt.setAttribute('aria-pressed',text);
    }
    const pic=button('屏幕截图','picture',()=>mode(false));
    const txt=button('纯文本','text',()=>mode(true));
    txt.disabled=true;
    bar.append(pic,txt);
    note.setAttribute('role','status');
    function display(shot){
      waiting=null;
      title.textContent=image.alt=shot.title;
      pre.textContent=shot.text;
      txt.disabled=!shot.text;
      note.textContent=(shot.app||'应用快照')+(shot.width?'  ·  '+shot.width+' × '+shot.height:'')+
        (shot.pdf?'  ·  图文 PDF（1 个附件）':'')+
        (!shot.text?'  ·  窗口未提供可读文字':shot.partial?'  ·  仅获取到部分文字':'  ·  已附加窗口文字');
      mode(false);
    }
    function releaseImage(){
      image.removeAttribute('src');
      if(objectURL)URL.revokeObjectURL(objectURL);
      objectURL=null;
    }
    const close=()=>{
      lifetime.abort();
      if(d.open)d.close();
      releaseImage();
      el.remove();if(modal?.id===id)modal=null;
    };
    const exit=button('✕','close',close);exit.setAttribute('aria-label','关闭');
    root.querySelector('header').append(exit);
    const footer=root.querySelector('footer');
    if(history){
      // Paint the actual thumbnail synchronously. A slow file must never
      // take over the user's screen by automatically opening a PDF viewer.
      const {canvas,app}=history.thumb;
      waiting=canvas.cloneNode(false);
      waiting.style.cssText='width:100%;height:100%;object-fit:contain';
      waiting.getContext('2d').drawImage(canvas,0,0);
      title.textContent=appName(app);
      mode(false);
      const retry=button('重新加载','retry',load);
      retry.style.color='inherit';footer.append(retry);
      const original=button('打开原文件','original',()=>{
        close();if(currentRow(history)&&history.chip.matches('button'))history.chip.click();
      });
      original.style.color='inherit';footer.append(original);
      updateSource=()=>{
        original.hidden=!history.chip.matches('button');
        if(!retry.hidden&&waiting)void load();
      };
      original.hidden=!history.chip.matches('button');
      const active=()=>!lifetime.signal.aborted&&currentRow(history);
      async function load(){
        retry.hidden=true;
        note.textContent='正在加载原图和文字…';
        const started=performance.now();
        for(const delay of [0,180,450,800]){
          if(delay)await sleep(delay);
          if(!active())return;
          const shot=await readSent(history,undefined,lifetime.signal).catch(()=>null);
          if(!active())return;
          if(shot?.blob){
            objectURL=URL.createObjectURL(shot.blob);
            image.src=objectURL;
            try{
              await image.decode();
              if(active())display(shot);
              return;
            }catch{releaseImage();break}
          }
          if(performance.now()-started>1400)break;
        }
        if(!active())return;
        note.textContent='暂时无法读取原文件，当前显示缩略图。';
        retry.hidden=false;
      }
      void load();
    }else{
      let src=draft.src;
      if(draft.thumbnail){
        const media=parts(c.ref,id)[0],data=inline(media);
        const blob=draft.pdf?documentPreview(data,null,true)?.blob:
          data?.length&&new Blob([data],{type:media.mimeType});
        if(blob)src=objectURL=URL.createObjectURL(blob);
      }
      image.src=src;
      display(draft);
      footer.append(button('移除快照','remove',()=>remove(id,c)));
    }
    d.oncancel=ev=>{ev.preventDefault();close()};
    d.addEventListener('keydown',ev=>ev.stopPropagation());
    d.onclick=ev=>{if(ev.target===d)close()};
    document.body.append(el);modal={id,close,history,updateSource};d.showModal();
  }
  // The host replaces inlineData with a local artifact after sending. Resolve
  // that artifact through its own chip, without storing a second copy on disk.
  const mediaSelector='[data-testid="user-message-media-scroll"]';
  const fileBlock='div[data-no-scroll-jump][data-tooltip-id]';
  const chipSelector='[data-testid="user-message-document-chip"],'+fileBlock;
  const labels=new Map();
  const sent=new Map();
  // React may clear the draft before mounting the sent chip. Bridge only
  // that transition with a small canvas, never another PDF or text copy.
  const handoff=new Map();
  function draftThumb(id){
    const shot=records.get(id);
    if(!shot?.pdf)return;
    const img=cards.get(id)?.node.shadowRoot.querySelector('img.screen');
    if(!img?.naturalWidth||!img.naturalHeight)return;
    try{
      const k=Math.min(1,440/img.naturalWidth,300/img.naturalHeight);
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(img.naturalWidth*k));
      canvas.height=Math.max(1,Math.round(img.naturalHeight*k));
      canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
      return {canvas,app:shot.app,icon:shot.icon};
    }catch{}
  }
  function releaseThumb(id){
    clearTimeout(handoff.get(id)?.expiry);
    handoff.delete(id);
  }
  function keepThumb(id,thumb=draftThumb(id)){
    if(!thumb)return;
    releaseThumb(id);
    if(handoff.size>=6)releaseThumb(handoff.keys().next().value);
    thumb.expiry=setTimeout(()=>releaseThumb(id),15000);
    handoff.set(id,thumb);
  }
  let sentRoot,loading=0;
  const near=new IntersectionObserver(entries=>{
    for(const entry of entries){
      const row=sent.get(entry.target);
      if(!row)continue;
      if(!row.near&&entry.isIntersecting&&!row.invalid)row.due=0;
      row.near=entry.isIntersecting;
    }
    pump();
  },{rootMargin:'300px'});
  function chipId(chip){
    if(!chip.closest(mediaSelector))return;
    // Before the host has a local URI (or when its PDF viewer is off)
    // the same mediaItem is rendered as a block with a filename span.
    if(!chip.matches(fileBlock))return /AS-([a-f0-9]{32})-D-/i.exec(chip.ariaLabel||'')?.[1];
    for(const item of chip.children){
      if(item.localName!=='span')continue;
      const match=/^AS-([a-f0-9]{32})-D-/i.exec(item.textContent);
      if(match)return match[1];
    }
  }
  function chipInfo(chip,resolve=true){
    const id=chipId(chip);
    if(!id)return;
    // The host reuses the same DOM node as it replaces optimistic media
    // with a local file. Its current and alternate props can differ.
    const info={id};
    let f=chip[Object.keys(chip).find(k=>k.startsWith('__reactFiber$'))];
    for(let i=0;f&&i<6;i++,f=f.return){
      for(const p of [f.memoizedProps,f.alternate?.memoizedProps]){
        const m=p?.mediaItem;
        if(m?.mimeType!=='application/pdf')continue;
        const match=/^AS-([0-9a-f]{32})-D-[\p{L}\p{N}._ -]{1,40}\.pdf$/iu.exec(m.description||'');
        if(match?.[1]!==id)continue;
        info.matched=true;
        if(!resolve)return info;
        const bytes=inline(m);
        if(bytes instanceof Uint8Array&&bytes.length)return {...info,bytes};
        if(!m.uri){info.pending=true;continue}
        if(info.url||typeof p.resolveUrl!=='function')continue;
        try{
          const href=p.resolveUrl(m.uri);
          if(!href){info.pending=true;continue}
          if(typeof href!=='string')continue;
          const url=new URL(href,location.href);
          if(url.origin===location.origin&&!url.username&&!url.password&&
            /^\/static\/artifacts\/[a-f0-9-]{36}\/\.user_uploaded\/media_[a-z0-9_-]+\.pdf$/i.test(url.pathname))info.url=url;
        }catch{info.pending=true}
      }
    }
    return info;
  }
  function currentRow(r){
    return !disposed&&r.chip.isConnected&&sentRoot?.contains(r.chip)&&sent.get(r.chip)===r&&chipId(r.chip)===r.id;
  }
  // Local responses may be streamed or compressed. Enforce the same
  // decoded size bound even when Content-Length is absent or misleading.
  async function boundedPdf(response){
    const size=Number(response.headers.get('content-length'));
    if(!response.ok||response.status===204||(size===0&&response.headers.has('content-length'))){
      await response.body?.cancel();throw Error('pending');
    }
    if(size>maxFileBytes||!/^application\/(pdf|octet-stream)\b/i.test(response.headers.get('content-type')||'')){
      await response.body?.cancel();return;
    }
    if(!response.body)throw Error('pending');
    const reader=response.body.getReader();
    let used=0,bytes;
    try{
      for(;;){
        const {value,done}=await reader.read();
        if(done)break;
        const next=used+value.length;
        if(next>maxFileBytes){await reader.cancel();return}
        if(!bytes||next>bytes.length){
          const grown=new Uint8Array(Math.min(maxFileBytes,Math.max(next,bytes?bytes.length*2:size||65536)));
          if(bytes)grown.set(bytes);
          bytes=grown;
        }
        bytes.set(value,used);used=next;
      }
    }finally{reader.releaseLock()}
    if(!used)throw Error('pending');
    return bytes.subarray(0,used);
  }
  async function readSent(r,info=chipInfo(r.chip),signal=r.abort.signal) {
    if(!info||info.id!==r.id)return;
    let {bytes,url}=info;
    if(!bytes?.length){
      if(!url)return;
      const response=await fetch(url,{redirect:'error',mode:'same-origin',cache:'no-store',
        signal:AbortSignal.any([signal,AbortSignal.timeout(4000)])});
      bytes=await boundedPdf(response);
      if(!bytes)return;
    }
    if(!currentRow(r)||bytes[0]!==37||bytes[1]!==80||bytes[2]!==68||bytes[3]!==70)return;
    return documentPreview(bytes,null,true);
  }
  function appName(app){
    const names={msedge:'Microsoft Edge',chrome:'Google Chrome',firefox:'Firefox',code:'Visual Studio Code',
      explorer:'文件资源管理器',weixin:'微信',wechat:'微信',antigravity:'Antigravity',notepad:'记事本',window:'应用快照'};
    return Object.hasOwn(names,app.toLowerCase())?names[app.toLowerCase()]:app||'应用快照';
  }
  function sentCard(r,canvas,name,icon){
    const host=document.createElement('agy-appshot-sent');
    const root=host.attachShadow({mode:'open'});
    const style=document.createElement('style');
    style.textContent=palette+
      ':host{font:13px/18px "Segoe UI","Microsoft YaHei UI",sans-serif;color:inherit}'+
      'button{display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:132px auto;justify-items:center;position:relative;width:208px;max-width:52vw;border-radius:11px;outline-offset:2px}'+
      'canvas{display:block;width:100%;height:auto;max-height:132px;align-self:start;object-fit:cover;object-position:top center;border-radius:10px;mask-image:linear-gradient(#000 12%,#000d 36%,transparent 100%)}'+
      'img{position:absolute;top:110px;width:25px;height:25px;object-fit:contain;filter:drop-shadow(0 1px 3px #0002)}'+
      'span{display:block;max-width:100%;margin:6px 0 2px;font-weight:500;text-overflow:ellipsis;white-space:nowrap;overflow:hidden}'+
      'button:hover canvas{filter:brightness(1.09)}button:hover span{text-decoration:underline;text-underline-offset:3px}';
    const open=button('','shot',()=>{if(!inDialog())showPreview('sent-'+r.id,null,r)});
    open.setAttribute('aria-label','查看 '+name+' 快照');open.title='点击查看截图和文字';
    const label=document.createElement('span');label.textContent=name;
    open.append(canvas);
    if(icon){
      const img=new Image();img.alt='';img.onerror=()=>img.remove();
      img.src='data:image/png;base64,'+icon;open.append(img);
    }
    open.append(label);root.append(style,open);
    return host;
  }
  function preventFileOpen(event){
    event.preventDefault();
    event.stopImmediatePropagation();
  }
  function stopLoading(r){
    clearTimeout(r.placeholder);
    r.chip.removeEventListener('click',preventFileOpen,true);
    delete r.chip.dataset.appshotLoading;
  }
  function reserveSlot(r){
    if(r.reserved||!currentRow(r))return;
    r.reserved=true;r.chip.dataset.appshotLoading='';
    r.chip.addEventListener('click',preventFileOpen,true);
    r.placeholder=setTimeout(()=>stopLoading(r),2300);
  }
  function placeSent(r,canvas,shot){
    if(!currentRow(r))return;
    stopLoading(r);
    r.url=null;r.inline=null;
    canvas.setAttribute('aria-hidden','true');
    r.thumb={canvas,app:shot.app,icon:shot.icon};
    r.card=sentCard(r,canvas,appName(shot.app),shot.icon);
    near.unobserve(r.chip);
    r.chip.before(r.card);r.chip.dataset.appshotDocument='';
    releaseThumb(r.id);
  }
  function useThumb(r){
    const thumb=handoff.get(r.id)||draftThumb(r.id);
    if(!thumb||!chipInfo(r.chip,false)?.matched)return false;
    placeSent(r,thumb.canvas,thumb);
    return true;
  }
  async function paintSent(r,info){
    const shot=await readSent(r,info);
    if(!shot?.blob||!currentRow(r))return;
    // A 208 x 132 CSS-pixel card needs at most two samples per pixel on
    // normal displays. Keep the existing upper bound for high-DPI screens.
    const scale=Math.max(2,devicePixelRatio);
    const k=Math.min(1,520/shot.width,520/shot.height,scale*Math.max(208/shot.width,132/shot.height));
    const bitmap=await createImageBitmap(shot.blob,{resizeWidth:Math.max(1,Math.round(shot.width*k)),
      resizeHeight:Math.max(1,Math.round(shot.height*k)),resizeQuality:'high'});
    try{
      if(!currentRow(r))return;
      const canvas=document.createElement('canvas');
      canvas.width=bitmap.width;canvas.height=bitmap.height;
      canvas.getContext('2d').drawImage(bitmap,0,0);
      placeSent(r,canvas,shot);
    }finally{bitmap.close()}
  }
  // The original two attempts could both occur before the upload was
  // resolved. Recheck only visible unresolved chips on the existing idle
  // tick, and back off actual requests independently from metadata checks.
  const delays=[180,650,1600,3500,8000,16000,30000,60000];
  function defer(r){
    const delay=delays[Math.min(r.tries++,delays.length-1)];
    r.due=performance.now()+delay;
    if(delay<1500)r.retry=setTimeout(()=>{r.retry=0;pump()},delay+5);
  }
  function pump(){
    if(disposed||loading>=2)return;
    for(const r of sent.values()){
      if(!r.near||r.card||r.running||r.retry||!currentRow(r))continue;
      if(useThumb(r))continue;
      const info=chipInfo(r.chip);
      const source=info?.bytes||info?.url?.pathname;
      if(!source){
        if(r.tries<2)defer(r);
        continue;
      }
      const sameSource=typeof source==='string'?r.url===source:r.inline?.deref()===source;
      if(sameSource&&(r.invalid||performance.now()<r.due))continue;
      if(!sameSource){
        r.url=typeof source==='string'?source:null;
        r.inline=info.bytes?new WeakRef(info.bytes):null;
        r.tries=0;r.invalid=false;
      }
      reserveSlot(r);
      r.running=true;loading++;
      paintSent(r,info).then(()=>{
        // A malformed PDF must remain accessible through the native UI.
        if(!r.card&&currentRow(r))r.invalid=true;
      }).catch(()=>{
        if(currentRow(r))defer(r);
      }).finally(()=>{
        // Hold the same slot across both short retries. After that the
        // native file is usable while background recovery backs off.
        if(sent.get(r.chip)===r&&!r.card&&!r.retry)stopLoading(r);
        r.running=false;
        loading--;pump();
      });
      if(loading>=2)break;
    }
  }
  function forget(r,remount=false){
    sent.delete(r.chip);near.unobserve(r.chip);r.abort.abort();clearTimeout(r.retry);
    stopLoading(r);
    if(remount&&r.thumb)keepThumb(r.id,r.thumb);
    r.card?.remove();delete r.chip.dataset.appshotDocument;
    if(modal?.history===r)modal.close();
  }
  function clearLabels(){
    for(const observer of labels.values())observer.disconnect();
    labels.clear();
  }
  function watchChip(chip,replaced){
    if(disposed||!sentRoot?.contains(chip))return;
    if(chip.matches(fileBlock)&&chip.closest(mediaSelector)&&!labels.has(chip)){
      // React can reuse a static chip for a different item. Observe just
      // these small file labels, not every token in a streaming response.
      const changes=new MutationObserver(()=>watchChip(chip));
      changes.observe(chip,{subtree:true,childList:true,characterData:true});
      labels.set(chip,changes);
    }
    const id=chipId(chip),old=sent.get(chip);
    if(old&&old.id===id){
      if(old.card){
        if(old.card.nextElementSibling!==chip)chip.before(old.card);
        chip.dataset.appshotDocument='';
      }
      return;
    }
    if(old)forget(old,true);
    if(!id)return;
    const reuse=replaced?.get(id);
    if(reuse&&chipInfo(chip,false)?.matched){
      replaced.delete(id);
      sent.delete(reuse.chip);delete reuse.chip.dataset.appshotDocument;
      reuse.chip=chip;sent.set(chip,reuse);
      chip.before(reuse.card);chip.dataset.appshotDocument='';
      if(modal?.history===reuse)modal.updateSource();
      return;
    }
    const r={chip,id,tries:0,due:0,abort:new AbortController()};
    sent.set(chip,r);
    if(useThumb(r))return;
    // Reserve before the first paint, without fetching off-screen files.
    // Never suppress an ordinary file based on its name alone.
    const info=chipInfo(chip);
    if(info?.pending||info?.url||info?.bytes?.length>=8)reserveSlot(r);
    near.observe(chip);
  }
  function checkChips(node,replaced){
    if(node.matches(chipSelector))watchChip(node,replaced);
    for(const chip of node.querySelectorAll(chipSelector))watchChip(chip,replaced);
  }
  const historyObserver=new MutationObserver(changes=>{
    let structural=false;
    const added=[];
    for(const change of changes){
      if(observed?.contains(change.target))continue;
      if(change.type==='attributes'){
        if(change.target.matches(chipSelector))added.push(change.target);
        continue;
      }
      if(change.target.closest?.(mediaSelector))structural=true;
      else for(const child of change.removedNodes){
        if(child.nodeType===1&&(child.matches(mediaSelector)||child.querySelector(mediaSelector))){
          structural=true;break;
        }
      }
      for(const node of change.addedNodes)if(node.nodeType===1&&node.localName!=='agy-appshot-sent')added.push(node);
    }
    // Preserve the card and an open preview when a block becomes a button
    // in one React commit. Only the same verified snapshot can adopt it.
    const replaced=new Map();
    if(structural){
      for(const [chip,observer] of labels)if(!sentRoot?.contains(chip)){
        observer.disconnect();labels.delete(chip);
      }
      for(const r of sent.values()){
        if(!r.chip.isConnected||!sentRoot?.contains(r.chip)){
          if(r.card&&!replaced.has(r.id))replaced.set(r.id,r);
          else forget(r,true);
        }else if(r.card&&r.card.nextElementSibling!==r.chip)watchChip(r.chip);
      }
    }
    for(const node of added)checkChips(node,replaced);
    for(const r of replaced.values())forget(r,true);
  });
  const viewSelector='[data-testid="conversation-view"]';
  // A navigation may leave the previous view on screen until its successor
  // is ready. Catch that commit before paint without watching the document
  // during normal editing or waiting for the idle reconciliation tick.
  let navigationTimer;
  const navigationMount=new MutationObserver(()=>{
    if(!sentRoot?.isConnected&&document.querySelector(viewSelector))refresh();
  });
  function stopNavigationWatch(){
    clearTimeout(navigationTimer);
    navigationMount.disconnect();
  }
  function expectView(){
    stopNavigationWatch();
    if(!document.body||!location.pathname.startsWith('/c/'))return;
    navigationMount.observe(document.body,{childList:true,subtree:true});
    navigationTimer=setTimeout(stopNavigationWatch,2500);
  }
  function watchHistory(box){
    const root=box?.closest(viewSelector)||document.querySelector(viewSelector);
    if(sentRoot===root)return;
    historyObserver.disconnect();clearLabels();
    for(const r of sent.values())forget(r);
    sentRoot=root;
    if(!root)return;
    stopNavigationWatch();
    historyObserver.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-label','data-tooltip-id']});
    checkChips(root);
  }
  let navRefresh;
  function entered(event){
    if(document.hidden||disposed)return;
    if(event.type==='currententrychange'||!sentRoot?.isConnected)expectView();
    refresh();
    for(const row of sent.values())if(!row.card&&!row.invalid)row.due=0;
    pump();
    clearTimeout(navRefresh);
    navRefresh=setTimeout(refresh,180);
  }
  document.addEventListener('visibilitychange',entered);
  window.navigation?.addEventListener('currententrychange',entered);
  // One DOM image throughout. The attachment occupies its final layout slot
  // while the image is on the compositor layer. Move that same node into the
  // slot on one paint, with no crossfade or new bitmap at the handoff.
  function settle(f) {
    if(!f||flights.get(f.id)!==f)return;
    flights.delete(f.id);
    clearTimeout(f.timeout);
    cancelAnimationFrame(f.raf);
    f.animation?.cancel();
    const img=f.img,host=f.host;
    if(host){
      img.removeAttribute('style');img.className='screen';
      img.removeAttribute('data-ag-flying');
      host.shadowRoot.querySelector('.frame').prepend(img);
      delete host.dataset.landing;
    }else img.remove();
  }
  function settleAll(){for(const f of flights.values())settle(f)}
  window.addEventListener('blur',settleAll);
  window.addEventListener('resize',settleAll);
  document.addEventListener('visibilitychange',settleAll);
  const position=(x,y,k)=>'translate3d('+x+'px,'+y+'px,0) scale('+k+')';
  function preview(s){
    if(disposed||!document.hasFocus()||document.hidden||reservation?.id!==s.id||pending||
       !same(reservation.c,context())||!s.png||inDialog()||matchMedia('(prefers-reduced-motion: reduce)').matches)return false;
    settleAll();
    const img=new Image();
    img.alt='';img.draggable=false;img.src='data:image/png;base64,'+s.png;
    const f={id:s.id,img};
    flights.set(s.id,f);
    f.timeout=setTimeout(()=>settle(f),5800);
    img.decode().then(()=>{
      if(flights.get(s.id)!==f||f.landing)return;
      const k=Math.min(1,innerWidth*.46/img.naturalWidth,innerHeight*.45/img.naturalHeight);
      const w=f.w=img.naturalWidth*k,h=f.h=img.naturalHeight*k;
      const origin=(p,len,size)=>Math.min(len-size/2-8,Math.max(size/2+8,len*(p>=0&&p<=1?p:.5)));
      const x=origin(s.x,innerWidth,w),y=origin(s.y,innerHeight,h);
      img.dataset.agFlying=s.id;
      img.style.cssText='position:fixed;z-index:2147483646;pointer-events:none;user-select:none;display:block;'+
        'object-fit:contain;max-width:none;max-height:none;box-sizing:border-box;margin:0;padding:0;border:0;'+
        'border-radius:10px;transform-origin:50% 50%;will-change:transform,opacity;'+
        'width:'+w+'px;height:'+h+'px;left:'+(-w/2)+'px;top:'+(-h/2)+'px';
      document.body.append(img);
      f.animation=img.animate([
        {transform:position(x,y,1),opacity:0},
        {transform:position(x,y,.81),opacity:1,offset:.38},
        {transform:position(x,y,.68),opacity:1}
      ],{duration:220,easing:'cubic-bezier(.22,.63,.38,1)',fill:'both'});
    }).catch(()=>settle(f));
    return true;
  }
  function land(f){
    f.landing=true;
    clearTimeout(f.timeout);
    f.timeout=setTimeout(()=>settle(f),650);
    f.raf=requestAnimationFrame(()=>{
      if(flights.get(f.id)!==f)return;
      try{
        if(!f.img.isConnected||!f.host?.isConnected||!f.w||document.hidden)return settle(f);
        const frame=f.host.shadowRoot.querySelector('.frame');
        const r=frame.getBoundingClientRect();
        if(!r.width||!r.height||r.left<0||r.right>innerWidth||r.bottom>innerHeight)return settle(f);
        const current=getComputedStyle(f.img);
        const start={transform:current.transform,opacity:current.opacity};
        const target=position(r.left+r.width/2,r.top+r.height/2,Math.min(frame.clientWidth/f.w,frame.clientHeight/f.h));
        f.animation?.cancel();
        f.animation=f.img.animate([start,{transform:target,opacity:1}],
          {duration:260,easing:'cubic-bezier(.24,.12,.18,1)',fill:'both'});
        f.animation.onfinish=()=>settle(f);
        // If the editor grows as the user types, keep the endpoint on its card.
        let x=r.left,y=r.top;
        function track(){
          if(flights.get(f.id)!==f)return;
          const rect=frame.getBoundingClientRect();
          if(!rect.width||!f.host.isConnected)return settle(f);
          if(Math.abs(x-rect.left)>.25||Math.abs(y-rect.top)>.25){
            x=rect.left;y=rect.top;
            f.animation.effect.setKeyframes([start,{transform:position(x+rect.width/2,y+rect.height/2,
              Math.min(frame.clientWidth/f.w,frame.clientHeight/f.h)),opacity:1}]);
          }
          f.raf=requestAnimationFrame(track);
        }
        f.raf=requestAnimationFrame(track);
      }catch{settle(f)}
    });
  }
  function card(id,c,shot) {
    const host=document.createElement('agy-appshot');
    host.dataset.shot=id;
    const root=host.attachShadow({mode:'open'});
    root.innerHTML='<style>'+palette+
      ':host{width:104px;margin:3px 3px 2px 0}.open{display:flex;flex-direction:column;align-items:center;width:100%;gap:5px}.frame{width:100px;height:65px;display:flex;align-items:center;justify-content:center;border:1px solid var(--line);border-radius:10px;box-shadow:0 1px 3px #0001;background:var(--surface);position:relative}.open:hover .frame{border-color:#999}.screen{width:100%;height:100%;object-fit:contain;border-radius:9px}.icon{position:absolute;width:16px;height:16px;left:calc(50% - 10px);bottom:-8px;padding:2px;background:var(--surface);border-radius:6px;box-shadow:0 1px 4px #0002}.label{font-size:11px;line-height:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;margin-top:4px}.delete{position:absolute;right:-4px;top:-6px;width:19px;height:19px;display:grid;place-items:center;line-height:16px;border:1px solid var(--line);border-radius:50%;box-shadow:0 1px 4px #0002;background:var(--surface);opacity:0;transition:opacity 100ms}.delete:focus-visible,:host(:hover) .delete{opacity:1}.delete:hover{background:var(--shade)}</style>';
    const open=button('','open',()=>showPreview(id,c));
    open.title=shot.title;open.setAttribute('aria-label','预览应用快照 '+shot.title);
    open.innerHTML='<span class="frame"></span><span class="label"></span>';
    const flight=flights.get(id);
    if(flight){
      host.dataset.landing='';
      flight.host=host;
    }else{
      const img=new Image();img.className='screen';img.alt='';img.src=shot.src;
      open.querySelector('.frame').append(img);
    }
    if(shot.icon){
      const icon=new Image();icon.className='icon';icon.alt='';icon.src='data:image/png;base64,'+shot.icon;
      open.querySelector('.frame').append(icon);
    }
    open.querySelector('.label').textContent=shot.title;
    const del=button('✕','delete',()=>remove(id,c));del.title='移除快照';del.setAttribute('aria-label','移除快照');
    root.append(open,del);
    return host;
  }
  function refresh() {
    if(scheduled||disposed)return;
    scheduled=true;
    queueMicrotask(()=>{scheduled=false;render()});
  }
  function render() {
    if(disposed)return;
    const c=context(),b=c?.b;
    watchHistory(b);
    if(b!==observed) {
      observer.disconnect();observed=b;
      if(b)observer.observe(b,{subtree:true,childList:true});
    }
    if(!settingsButton?.isConnected||!b?.contains(settingsButton))mountSettings(b);
    const all=c?.ref.getMediaAttachments()||[];
    const nodes=b?[...b.querySelectorAll(attachment)]:[];
    const keep=new Set(), hidden=new Set();
    for(const media of all) {
      const m=byId.exec(media.description||'');
      if(!m||m[2]==='T')continue;
      const doc=m[2]==='D';
      if(doc?media.mimeType!=='application/pdf':!media.mimeType?.startsWith('image/'))continue;
      const id=m[1],paired=all.filter(x=>belongs(x,id));
      if(doc&&paired.length!==1)continue;
      const txt=paired.find(x=>part(x)==='T'&&x.mimeType==='text/plain');
      if(m[2]==='P'&&!txt)continue;
      // Match by the stable capture id, never fold someone else's existing attachment.
      const anchors=nodes.filter(n=>n.querySelector('[data-testid="input-attachment-remove"]')?.ariaLabel?.includes('AS-'+id+'-'));
      if(anchors.length!==paired.length)continue;
      if(!records.has(id)&&doc){
        const recovered=documentPreview(inline(media));
        if(!recovered)continue;
        records.set(id,recovered);
      }else if(!records.has(id)) {
        const src=imageURL(inline(media),media.mimeType==='image/jpeg'?'jpeg':'png')||anchors.find(n=>n.querySelector('img'))?.querySelector('img')?.src;
        if(!src)continue;
        const text=txt?.payload?.case==='inlineData'?new TextDecoder().decode(txt.payload.value):'';
        if(txt&&!text)continue;
        records.set(id,{src,title:m[3],text});
      }
      const item=records.get(id);
      if(item.text&&!doc&&!txt)continue;
      keep.add(id);
      for(const n of anchors)hidden.add(n);
      let v=cards.get(id);
      if(!v||!same(v.context,c)){
        v?.node.remove();
        v={context:c,node:card(id,c,item)};cards.set(id,v);
      }
      if(v.node.nextSibling!==anchors[0])anchors[0].before(v.node);
      const flight=flights.get(id);
      if(flight?.host===v.node&&!flight.landing)land(flight);
    }
    for(const [id,v] of cards)if(!keep.has(id)){
      settle(flights.get(id));
      if(!all.some(m=>belongs(m,id)))keepThumb(id);
      v.node.remove();cards.delete(id);
      if(modal?.id===id)modal.close();
    }
    for(const [id] of records)if(!keep.has(id)&&id!==pending&&!all.some(m=>belongs(m,id)))records.delete(id);
    for(const n of document.querySelectorAll('[data-appshot-paired]'))if(!hidden.has(n))n.removeAttribute('data-appshot-paired');
    for(const n of hidden)if(!n.hasAttribute('data-appshot-paired'))n.setAttribute('data-appshot-paired','');
  }
  const interval=setInterval(()=>{
    if(document.hidden)return;
    if(!sentRoot?.isConnected)watchHistory(observed?.isConnected?observed:null);
    if(sent.size)pump();
    if(!observed?.isConnected||document.querySelector(selector)!==observed||
       (settingsButton&&!settingsButton.isConnected)||[...cards.values()].some(v=>!v.node.isConnected))refresh();
  },1500);
  function cancel(id) {
    const r=reservation;
    if(!r||r.id!==id)return;
    const f=flights.get(id);
    if(f&&!f.host)settle(f);
    clearTimeout(r.timeout);
    document.removeEventListener('keydown',r.guard,true);
    document.removeEventListener('click',r.guard,true);
    reservation=null;
  }
  function inDialog(){
    return modal||document.querySelector('dialog[open],[role=dialog][aria-modal=true]');
  }
  function hasDraft(c){
    return !!(c.editor.isComposing?.()||c.e.textContent.length||c.ref.getMediaAttachments().length||
      c.b.querySelector(attachment+',[data-lexical-decorator=true],[data-testid=send-button]'));
  }
  function begin(id){
    const c=context();
    if(!c||pending||inDialog()||!(/^[a-f0-9]{32}$/.test(id)))return false;
    if(settingsButton?.ariaExpanded==='true')document.dispatchEvent(new Event('agy-appshot-dismiss'));
    if(reservation)cancel(reservation.id);
    // Typing can begin immediately. Keep the original draft from being sent
    // without the pending file, including while OCR or PDF generation runs.
    const guard=ev=>{
      const send=ev.type==='keydown'?ev.key==='Enter'&&!ev.isComposing&&ev.keyCode!==229&&!ev.shiftKey:
        !!ev.target.closest?.('[data-testid="send-button"]');
      const r=reservation;
      if(send&&r?.id===id&&ev.target.closest?.(selector)&&(r.switching||same(r.c,context()))){
        ev.preventDefault();ev.stopImmediatePropagation();
      }
    };
    const fresh=newAfter60s&&Date.now()-lastActivity>60000&&/^\/c\/[^/]+\/?$/.test(location.pathname)&&!hasDraft(c);
    reservation={id,c,guard,fresh,time:performance.now(),timeout:setTimeout(()=>cancel(id),11500)};
    document.addEventListener('keydown',guard,true);document.addEventListener('click',guard,true);
    return true;
  }
  function focusEditor(c){
    if(document.activeElement===c.e)return;
    c.e.focus({preventScroll:true});
    if(document.activeElement===c.e)return;
    // Some host builds require a mousedown on the editable node before focus.
    const bounds=c.e.getBoundingClientRect();
    const opts={bubbles:true,cancelable:true,view:window,button:0,clientX:bounds.left+5,clientY:bounds.top+5};
    c.e.dispatchEvent(new MouseEvent('mousedown',opts));
    c.e.focus({preventScroll:true});
    c.e.dispatchEvent(new MouseEvent('mouseup',opts));
  }
  async function openFresh(r) {
    // Use only the host's own New Conversation action. Never reuse the old
    // composer on an ambiguous navigation or attach to a different chat.
    const choices=document.querySelectorAll('[data-testid="new-conversation-button"]');
    if(choices.length!==1||choices[0].getAttribute('href')!=='/'||
       choices[0].matches('[aria-disabled=true],:disabled')||choices[0].target==='_blank')return false;
    const old=location.href;
    r.switching=true;
    choices[0].click();
    for(let i=0;i<60;i++){
      await sleep(25);
      if(reservation!==r||r.interrupted||inDialog()||document.hidden||!document.hasFocus())return false;
      if(location.href===old)continue;
      if(location.pathname!=='/')return false;
      const c=context();
      if(!c||c.e===r.c.e||c.b.closest('[data-testid="conversation-view"]'))continue;
      if(hasDraft(c))return false;
      r.c=c;r.switching=false;r.fresh=false;
      focusEditor(c);
      return same(c,context());
    }
    return false;
  }
  function prepare(id){
    if(reservation?.id!==id||inDialog())return false;
    if(document.visibilityState!=='visible'||!document.hasFocus())return null;
    const c=reservation.c;
    if(!same(c,context()))return false;
    if(reservation.fresh&&newAfter60s&&Date.now()-lastActivity>60000&&!hasDraft(c))
      return openFresh(reservation);
    focusEditor(c);
    return true;
  }
  async function attach(s) {
    if(pending||!reservation||reservation.switching||s.id!==reservation.id)return false;
    const {id,c,time}=reservation;
    try{
      if(performance.now()-time>6500||!same(c,context())||document.visibilityState!=='visible'||
         !document.hasFocus()||inDialog())return false;
      const result=await insert(s,c,id);
      if(result)lastActivity=Date.now();
      return result;
    }finally{cancel(id)}
  }
  async function insert(s,c,id) {
    const title=(s.title||s.app||'应用快照').replace(/[\x00-\x1f]/g,' ').slice(0,260);
    const tag=(s.app||'Window').replace(/[^\p{L}\p{N}._ -]/gu,'_').slice(0,40);
    if((s.text&&!s.pdf)||(!s.pdf&&!s.png&&!s.jpeg))return false;
    const bytes=decode(s.pdf||s.png||s.jpeg);
    const mime=s.pdf?'application/pdf':s.jpeg?'image/jpeg':'image/png';
    const name='AS-'+id+(s.pdf?'-D-':'-I-')+tag+(s.pdf?'.pdf':s.jpeg?'.jpg':'.png');
    const file=new File([bytes],name,{type:mime});
    const thumbnail=flights.get(id)?.img.src;
    const shot=s.pdf?documentPreview(bytes,thumbnail):{src:thumbnail||'data:'+mime+';base64,'+(s.png||s.jpeg),thumbnail:!!thumbnail,title,app:s.app,icon:s.icon,text:'',width:s.width,height:s.height,partial:s.partial};
    if(!shot)return false;
    pending=id;
    records.set(id,shot);
    try {
      const current=context();
      if(!same(c,current))throw Error('changed');
      await current.ref.attachFiles([file]);
      for(let i=0;i<40;i++) {
        await sleep(25);
        const now=context();
        if(!same(c,now))throw Error('changed');
        const added=parts(now.ref,id);
        if(added.length!==1)continue;
        if(added[0].mimeType!==mime||(s.pdf&&inline(added[0])?.length!==bytes.length))throw Error('file changed');
        render();
        const el=cards.get(id)?.node;
        if(!el?.isConnected)continue;
        if(document.hasFocus()&&document.activeElement===document.body)focusEditor(c);
        setTimeout(()=>{
          if(same(c,context())&&document.hasFocus()&&document.activeElement===document.body)
            focusEditor(c);
        },140);
        return {focused:!document.hasFocus()||document.activeElement!==document.body};
      }
      throw Error('attachment');
    }catch{
      remove(id,c);records.delete(id);return false;
    }finally {
      pending=null;
    }
  }
  function dispose(){
    settleAll();
    track(false);
    stopNavigationWatch();
    clearTimeout(navRefresh);
    document.removeEventListener('visibilitychange',entered);
    window.navigation?.removeEventListener('currententrychange',entered);
    window.removeEventListener('blur',settleAll);
    window.removeEventListener('resize',settleAll);
    document.removeEventListener('visibilitychange',settleAll);
    if(reservation)cancel(reservation.id);
    disposed=true;clearInterval(interval);observer.disconnect();modal?.close();
    historyObserver.disconnect();near.disconnect();clearLabels();
    for(const id of handoff.keys())releaseThumb(id);
    for(const row of sent.values())forget(row);
    for(const v of cards.values())v.node.remove();
    for(const n of document.querySelectorAll('[data-appshot-paired]'))n.removeAttribute('data-appshot-paired');
    document.dispatchEvent(new Event('agy-appshot-dismiss'));
    settingsButton?.remove();records.clear();cards.clear();css.remove();delete window[key];
  }
  function editorFor(id){
    const c=context();
    return same(c,cards.get(id)?.context)&&!modal&&parts(c.ref,id).length?c.e:null;
  }
  window[key]={version,usable:()=>!!context(),setShortcut,begin,prepare,preview,attach,cancel,editorFor,dispose};
  if(!document.querySelector(viewSelector))expectView();
  refresh();return !!context();
})()
