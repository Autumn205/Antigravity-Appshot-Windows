// Executed in a separate Chromium world on the verified desktop chat frame.
// The page may request that the popover open, but cannot call the save binding.
(() => {
  'use strict';
  const token=Symbol.for('agy.appshot.panel.v1');
  globalThis[token]?.dispose();
  const apply=globalThis.__agyAppshotSaveOptions;
  if(typeof apply!=='function'||!HTMLElement.prototype.showPopover)return false;

  let saved={name:'DualCtrl',auto:false}, active;
  const icons={
    camera:'<path d="M3 7h3.6l1.8-3h7.2l1.8 3H21a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/>',
    x:'<path d="M6 6l12 12M6 18 18 6"/>',
    pen:'<path d="M14 5l5 5m-16 11 5.5-1L21 7.5a1.7 1.7 0 0 0 0-2.4L18.9 3a1.7 1.7 0 0 0-2.4 0L4 15.5Z"/>',
    chat:'<path d="M20.5 15a3 3 0 0 1-3 3H10l-6 3v-4.3a3 3 0 0 1-1-2.2V7a3 3 0 0 1 3-3h11.5a3 3 0 0 1 3 3Z"/>',
    time:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.6 2"/>',
    reset:'<path d="M3 4v6h6M4 9a8.5 8.5 0 1 1 1.9 9.2"/>'
  };
  const icon=id=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+icons[id]+'</svg>';
  const markup=`<style>
    :host {
      --ink:var(--foreground,light-dark(#1c1d24,#f2f2f5));
      --sub:var(--secondary-foreground,light-dark(#515566,#c4c4ce));
      --soft:color-mix(in srgb,var(--ink) 64%,transparent);
      --base:var(--secondary,light-dark(#fff,#1c1c22));
      --line:color-mix(in srgb,var(--ink) 11%,transparent);
      --well:var(--muted,light-dark(#edf0f6,#141418));
      --action:var(--primary,light-dark(#2563cc,#669df6));
      --selection:color-mix(in srgb,var(--action) 17%,var(--base));
      --accent:color-mix(in srgb,var(--action) 73%,var(--ink));
      --danger:light-dark(#af281f,#ffaba5);
      position:fixed;inset:auto;margin:0;padding:0;box-sizing:border-box;
      width:min(332px,calc(100vw - 16px));border:1px solid var(--line);
      border-radius:var(--nux-radius-lg,13px);overflow:auto;overscroll-behavior:contain;
      color-scheme:inherit;background:var(--base);color:var(--ink);
      box-shadow:0 12px 36px #0003,0 2px 8px #0002;outline:0;user-select:none;
      font:13px/1.45 "Google Sans Flex","Google Sans","Segoe UI","Microsoft YaHei UI",sans-serif;text-align:left;
      -webkit-app-region:no-drag;
    }
    :host::backdrop{background:transparent;pointer-events:none}
    *{box-sizing:border-box}
    header,footer,button,.line,.keys,.edit,.modes{display:flex;align-items:center}
    header{gap:8px;padding:12px 12px 9px 16px}
    header>svg{width:17px;height:17px;color:var(--accent)}
    strong{font-size:14px;font-weight:600}
    svg{width:15px;height:15px;flex:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;fill:none}
    button{justify-content:center;gap:6px;padding:0 12px;min-height:30px;color:var(--sub);border:0;
      background:none;cursor:pointer;font:inherit;border-radius:8px;white-space:nowrap;outline:none}
    button:enabled:hover{background-color:color-mix(in srgb,var(--ink) 7%,transparent);color:var(--ink)}
    button:focus-visible{outline:2px solid var(--action);outline-offset:1px}
    button:disabled{cursor:default;opacity:.49}
    #close{margin-left:auto;width:26px;min-height:26px;padding:0}
    #close svg{width:17px;height:17px}
    main{padding:0 16px 13px}
    .line{justify-content:space-between;color:var(--sub);margin:1px 0 7px}
    .caption{font-weight:500}
    #record{background:var(--well);border:1px solid var(--line);justify-content:space-between;
      gap:5px;width:100%;min-height:44px;border-radius:9px;padding:7px 10px;color:var(--ink)}
    #record:hover,#record:focus-visible{border-color:var(--soft)}
    #record.listening{background:var(--selection);border-color:var(--action);color:var(--accent)}
    #record.invalid{border-color:var(--danger)}
    .keys{gap:5px;flex-wrap:wrap;line-height:18px}
    kbd{font:500 12px/21px "Segoe UI","Microsoft YaHei UI",sans-serif;color:var(--ink);
      min-width:22px;padding:0 7px;text-align:center;border-radius:5px;
      background:color-mix(in srgb,var(--base) 95%,var(--ink));
      border:1px solid var(--line);box-shadow:0 1px 1px #0001}
    .keys i{font-style:normal;color:var(--soft);font-size:12px}
    .edit{font-size:12px;gap:4px;color:var(--sub)}
    #record:hover .edit{color:var(--accent)}
    #info,#hint{color:var(--soft);font-size:12px;line-height:18px}
    #hint{margin-top:7px}
    #info{font-size:11.5px;text-align:right;max-width:73%}
    #info:empty{display:none}
    #info.error{color:var(--danger)}
    .target{margin-top:14px}
    .modes{padding:3px;border-radius:9px;background:var(--well);gap:3px}
    .modes button{flex:1 0 0;padding:0 4px;min-height:31px;font-size:12.5px;border-radius:7px}
    .modes [aria-checked=true],.modes [aria-checked=true]:hover{background:var(--selection);color:var(--accent);font-weight:600}
    footer{padding:10px 16px 11px 10px;gap:5px;border-top:1px solid var(--line)}
    #reset{font-size:12px;padding:0 6px;margin-right:auto}
    #save,#cancel{min-width:60px}
    #save{background:var(--action);color:var(--primary-foreground,#fff);font-weight:600}
    #save:enabled:hover{filter:brightness(1.09)}
    kbd{background:light-dark(#fff,color-mix(in srgb,var(--base) 94%,var(--ink)))}
    @media(forced-colors:active){[aria-checked=true],#save,kbd{border:1px solid Highlight}}
    @media(max-width:320px){.edit svg,.modes svg,.edit span{display:none}main{padding-inline:10px}.keys{gap:3px}kbd{padding-inline:4px}}
  </style>
  <header>${icon('camera')}<strong>快照设置</strong><button id="close" aria-label="关闭">${icon('x')}</button></header>
  <main>
    <div class="line"><span class="caption">截图快捷键</span><span id="info" role="status"></span></div>
    <button id="record" aria-describedby="info"><span class="keys"></span><span class="edit"></span></button>
    <div class="line caption target" id="label">目标对话</div>
    <div class="modes" role="radiogroup" aria-labelledby="label" aria-describedby="hint">
      <button role="radio" id="current">${icon('chat')}当前对话</button>
      <button role="radio" id="after">${icon('time')}60 秒后新建</button>
    </div>
    <div id="hint"></div>
  </main>
  <footer><button id="reset">${icon('reset')}恢复默认</button><button id="cancel">取消</button><button id="save">保存</button></footer>`;

  function keyName(e){
    if(e.metaKey||e.isComposing||e.keyCode===229)return;
    const code=e.code;
    const fn=/^F(?:[1-9]|1[013-9]|2[0-4])$/.test(code);
    if(!fn&&(!(e.ctrlKey||e.altKey)||!/^(?:Key[A-Z]|Digit[0-9])$/.test(code)))return;
    const name=(e.ctrlKey?'Ctrl+':'')+(e.altKey?'Alt+':'')+(e.shiftKey?'Shift+':'')+(fn?code:code.slice(-1));
    if(!/^(?:Ctrl\+[ACVXZYSFPNOTWR]|Ctrl\+Shift\+[VZ]|Alt\+F4)$/.test(name))return name;
  }

  function show(anchor){
    const element=document.createElement('agy-appshot-panel');
    element.id='agy-appshot-panel';
    element.setAttribute('popover','manual');
    element.setAttribute('role','dialog');
    element.setAttribute('aria-label','快照设置');
    element.tabIndex=-1;
    const root=element.attachShadow({mode:'closed'});
    root.innerHTML=markup;
    const get=sel=>root.querySelector(sel);
    const record=get('#record'), save=get('#save'), reset=get('#reset'), info=get('#info');
    const options=[get('#current'),get('#after')];
    const controller=new AbortController();
    const listen=(target,type,fn)=>target?.addEventListener(type,fn,{capture:true,signal:controller.signal});
    const pressed=new Set(),draft={...saved},previous=document.activeElement;
    const composer=anchor.closest('[data-testid="agent-input-box"]');
    let listening=false, pending='', timer, frame, resize;
    const session={close,accept,result};
    active=session;
    function close(restore=false){
      if(active!==session)return;
      active=null;
      clearTimeout(timer);cancelAnimationFrame(frame);resize?.disconnect();controller.abort();
      anchor.setAttribute('aria-expanded','false');anchor.removeAttribute('aria-controls');
      if(element.matches(':popover-open'))element.hidePopover();
      element.remove();
      if(restore&&anchor.isConnected){
        const target=previous?.isConnected&&composer?.contains(previous)?previous:anchor;
        target.focus({preventScroll:true});
      }
    }
    function position(){
      if(active!==session)return;
      const b=anchor.getBoundingClientRect();
      if(!anchor.isConnected||!composer?.contains(anchor)||b.width===0||b.bottom<=0||b.top>=innerHeight)return close();
      const gap=8,margin=8,above=b.top-gap-margin,below=innerHeight-b.bottom-gap-margin;
      const up=element.scrollHeight+2<=above||above>=below;
      const clamp=(v,min,max)=>Math.max(min,Math.min(v,max));
      const style=element.style;
      style.maxHeight=Math.max(48,Math.floor(up?above:below))+'px';
      style.left=clamp(Math.round(b.left-12),margin,innerWidth-element.offsetWidth-margin)+'px';
      style.top=clamp(Math.round(up?b.top-gap-element.offsetHeight:b.bottom+gap),margin,innerHeight-element.offsetHeight-margin)+'px';
      style.transformOrigin=Math.round(b.left+b.width/2-parseFloat(style.left))+'px '+(up?'bottom':'top');
    }
    function schedule(){
      cancelAnimationFrame(frame);frame=requestAnimationFrame(position);
    }
    function update(message='',error=false){
      const keys=get('.keys'),edit=get('.edit');
      keys.replaceChildren();
      if(listening){
        keys.textContent='请按下快捷键';
        edit.textContent='Esc 取消';
      }else{
        const names=draft.name==='DualCtrl'?['左 Ctrl','右 Ctrl']:draft.name.split('+');
        for(const name of names){
          if(keys.childNodes.length){const plus=document.createElement('i');plus.textContent='+';keys.append(plus);}
          const k=document.createElement('kbd');k.textContent=name;keys.append(k);
        }
        edit.innerHTML=icon('pen')+'<span>修改</span>';
      }
      record.classList.toggle('listening',listening);
      record.classList.toggle('invalid',error);
      record.setAttribute('aria-pressed',String(listening));
      record.setAttribute('aria-label',listening?'取消录制':'修改截图快捷键，'+keys.textContent);
      record.disabled=!!pending;
      info.classList.toggle('error',error);
      info.textContent=message||(listening?'Ctrl / Alt + 字母或数字，或功能键':'');
      for(const [i,option] of options.entries()){
        const selected=i===Number(draft.auto);
        option.setAttribute('aria-checked',String(selected));
        option.tabIndex=selected?0:-1;
        option.disabled=!!pending;
      }
      get('#hint').textContent=draft.auto?'空闲超过 60 秒，下次截图新建对话。有草稿时不切换。':'每次截图都追加到当前对话的草稿中。';
      reset.disabled=!!pending||(!listening&&!draft.auto&&draft.name==='DualCtrl');
      save.disabled=listening||!!pending;
      save.textContent=pending?'保存中…':'保存';
      position();
    }
    function stopRecording(){pressed.clear();listening=false;}
    function accept(name){
      if(!listening||pending)return;
      stopRecording();draft.name=name;update();save.focus({preventScroll:true});
    }
    function result(id,error){
      if(!pending||id!==pending)return;
      clearTimeout(timer);pending='';
      if(error){update(error,true);record.focus({preventScroll:true});return;}
      saved={...draft};close(true);
    }
    function commit(){
      if(listening||pending||!document.hasFocus())return;
      if(draft.auto===saved.auto&&draft.name===saved.name)return close(true);
      const id=crypto.randomUUID().replaceAll('-','');
      pending=id;
      update();
      timer=setTimeout(()=>result(id,'没有收到保存确认，请重新打开面板检查。'),3200);
      try{apply(id+' '+draft.name+' '+Number(draft.auto));}
      catch{result(id,'连接已断开，请重新打开面板。');}
    }
    function choose(auto){
      stopRecording();draft.auto=auto;update();
    }
    function keydown(e){
      if(!e.isTrusted||!e.composedPath().includes(element))return;
      e.stopImmediatePropagation();
      if(e.key==='Escape'){
        e.preventDefault();
        if(listening){stopRecording();update();}else close(true);
        return;
      }
      if(e.key==='Tab'){
        if(listening){stopRecording();update();}
        return;
      }
      if(listening){
        e.preventDefault();
        if(e.repeat||e.isComposing)return;
        if(e.code==='ControlLeft'||e.code==='ControlRight'){
          pressed.add(e.code);
          if(pressed.size===2&&!e.shiftKey&&!e.altKey&&!e.metaKey)accept('DualCtrl');
          return;
        }
        if(['Control','Alt','Shift','Meta','AltGraph'].includes(e.key))return;
        const name=keyName(e);
        if(name)accept(name);
        else update('请换个组合，如 Ctrl + Shift + J',true);
        return;
      }
      if(!pending&&options.includes(root.activeElement)&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
        e.preventDefault();choose(!draft.auto);options[Number(draft.auto)].focus({preventScroll:true});
      }else if(e.key==='Enter'&&!root.activeElement){
        e.preventDefault();if(!e.repeat)commit();
      }
    }
    function onClick(e){
      const button=e.target.closest?.('button');
      if(!button||button.disabled||!e.isTrusted)return;
      e.preventDefault();e.stopPropagation();
      switch(button.id){
        case 'cancel':case 'close':return close(true);
        case 'record':pressed.clear();listening=!listening;update();break;
        case 'current':case 'after':choose(button===options[1]);break;
        case 'reset':draft.name='DualCtrl';choose(false);break;
        case 'save':commit();break;
      }
    }

    try{
      document.body.append(element);
      element.showPopover();
      anchor.setAttribute('aria-expanded','true');anchor.setAttribute('aria-controls',element.id);
      update();
      element.focus({preventScroll:true});
      listen(root,'click',onClick);
      listen(window,'keydown',keydown);
      listen(window,'keyup',e=>{
        if(e.composedPath().includes(element)){pressed.delete(e.code);e.stopImmediatePropagation();}
      });
      const outside=e=>{
        const path=e.composedPath();
        if(!path.includes(element)&&!path.includes(anchor))close();
      };
      listen(window,'pointerdown',outside);
      listen(window,'focusin',outside);
      listen(window,'blur',e=>{if(e.target===window)close();});
      listen(window,'resize',schedule);
      listen(window,'scroll',schedule);
      listen(window.navigation,'currententrychange',()=>close());
      listen(document,'visibilitychange',()=>{if(document.hidden)close();});
      resize=new ResizeObserver(schedule);
      for(const target of [anchor,composer,element])resize.observe(target);
      if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
        element.animate([{opacity:0},{opacity:1}],{duration:95,easing:'ease-out'});
      }
    }catch(error){close();throw error;}
  }

  function toggle(e){
    const anchor=e.target;
    if(!anchor.matches?.('[data-testid="agent-input-box"] button[data-appshot-settings]')||
       !anchor.previousElementSibling?.matches('[data-testid="add-context-button"]'))return;
    if(active)active.close(true);
    else show(anchor);
    e.preventDefault();
  }
  function dismiss(){active?.close();}
  document.addEventListener('agy-appshot-toggle',toggle,true);
  document.addEventListener('agy-appshot-dismiss',dismiss,true);
  globalThis[token]={
    sync(name,auto){saved={name,auto};},
    result(id,error){active?.result(id,error);},
    useCurrent(){if(!active)return false;active.accept(saved.name);return true;},
    dispose(){
      dismiss();
      document.removeEventListener('agy-appshot-toggle',toggle,true);
      document.removeEventListener('agy-appshot-dismiss',dismiss,true);
      delete globalThis[token];
    }
  };
  return true;
})()
