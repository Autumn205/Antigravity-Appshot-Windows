import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir=dirname(fileURLToPath(import.meta.url));
const marker=join(dir,'paused');
const settings=JSON.parse(readFileSync(join(dir,'host.json'),'utf8').replace(/^\uFEFF/,''));
const api='window[Symbol.for("agy.appshot.ctrl.v1")]';
const script=readFileSync(join(dir,'card.js'),'utf8');
const panelScript=readFileSync(join(dir,'panel.js'),'utf8');
const panelApi='globalThis[Symbol.for("agy.appshot.panel.v1")]';
const panelWorld='AntigravityAppshotPanel';
const panelBinding='__agyAppshotSaveOptions';
const applyRequest=/^[a-f0-9]{32} (?:DualCtrl|(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:[A-Z0-9]|F[1-9]|F1[013-9]|F2[0-4])) [01]$/;
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let child, link, shot, busy=false, stopping=false, last='', owner=0, lastHost=Date.now();
let completed=0, failed=0, shortcut='',shortcutName='DualCtrl',newAfter60s=false;
const binding='__agyAppshotOpenShortcutSettings';
const workerIdleMs=15000;

// One capture at a time. Launch while the helper is reading the window, never
// pass window data in arguments or files, and release the worker when idle.
let worker;
function endWorker(w=worker){
  if(!w||w!==worker)return;
  worker=null;
  clearTimeout(w.timer);
  w.reply?.(null);
  if(w.process.exitCode===null)w.process.kill();
}
function warmWorker(){
  if(worker)return worker;
  const p=spawn(settings.python,['-I','-B','-u',join(dir,'snapshot.py')],
    {windowsHide:true,stdio:['pipe','pipe','ignore']});
  const w=worker={process:p};
  const stop=()=>endWorker(w);
  w.timer=setTimeout(stop,workerIdleMs);
  p.on('error',stop);p.on('exit',stop);p.stdin.on('error',stop);
  createInterface({input:p.stdout,crlfDelay:Infinity}).on('line',line=>{
    if(worker!==w||!w.reply)return stop();
    clearTimeout(w.timer);
    const reply=w.reply;w.reply=null;
    w.timer=setTimeout(stop,workerIdleMs);
    reply(line.length<=13981016?line:null);
  });
  return w;
}
function singleFile(msg){
  const hasText=!!msg.text?.trim();
  if(!hasText&&Buffer.byteLength(msg.png,'base64')<=10*1024*1024)return Promise.resolve({...msg,text:''});
  const w=warmWorker();
  return new Promise(resolve=>{
    if(w.reply)return resolve(null);
    clearTimeout(w.timer);
    w.timer=setTimeout(()=>endWorker(w),4200);
    w.reply=data=>{
      if(hasText&&data?.startsWith('JVBERi0'))return resolve({id:msg.id,app:msg.app,pdf:data});
      if(!hasText&&data?.startsWith('/9j/'))return resolve({...msg,png:undefined,text:'',jpeg:data});
      resolve(null);
    };
    w.process.stdin.write(JSON.stringify(msg)+'\n');
  });
}

function state(status) {
  const key=[status,owner,completed,failed,shortcut,newAfter60s].join('|');
  if(last===key)return;
  last=key;
  // No user window data, file contents, debugger addresses or conversation ids in logs.
  const info={status,host:owner,bridge:process.pid,helper:child?.pid,completed,failed,shortcut,newAfter60s,at:new Date().toISOString()};
  try {writeFileSync(join(dir,'status.json'),JSON.stringify(info))} catch{}
  console.log('Appshot '+status);
}
function command(line) {
  if(child?.stdin.writable)child.stdin.write(line+'\n');
}
async function getJSON(port,path) {
  const r=await fetch('http://127.0.0.1:'+port+path,{redirect:'error',signal:AbortSignal.timeout(1100)});
  if(!r.ok||!r.headers.get('content-type')?.includes('json'))throw Error('metadata');
  return r.json();
}
function safeFrame(url) {
  try {
    const u=new URL(url);
    return ['http:','https:'].includes(u.protocol)&&['127.0.0.1','localhost','[::1]'].includes(u.hostname)
      && /^\/(?:$|index\.html$|(?:c|p|app|workbench|chat|project|conversation|agent|workspace|home)(?:\/|$))/.test(u.pathname);
  }catch{return false}
}
async function find(port) {
  const info=await getJSON(port,'/json/version');
  const prefix='ws://127.0.0.1:'+port+'/devtools/';
  if(!info.webSocketDebuggerUrl?.startsWith(prefix+'browser/')||!/Antigravity/i.test(info['User-Agent'])||!/Electron/i.test(info['User-Agent']))return;
  const targets=(await getJSON(port,'/json/list')).filter(t=>t.type==='page'&&safeFrame(t.url)&&
     /antigravity/i.test(t.title)&&t.webSocketDebuggerUrl?.startsWith(prefix+'page/'));
  if(targets.length!==1)return;
  return targets[0];
}

class Bridge {
  constructor(port,t) {
    this.port=port;this.id=t.id;this.url=t.url;this.count=0;this.requests=new Map();
    this.ws=new WebSocket(t.webSocketDebuggerUrl);
    this.ws.onmessage=event=>{
      const m=JSON.parse(event.data);
      if(m.method==='Runtime.executionContextCreated'){
        const ctx=m.params.context;
        if(ctx.auxData?.isDefault&&ctx.auxData?.frameId===this.frame&&ctx.origin===this.origin){
          this.context=ctx.uniqueId;this.contextId=ctx.id;
        }
        if(!ctx.auxData?.isDefault&&ctx.auxData?.frameId===this.frame&&ctx.name===panelWorld){
          this.panel=ctx;
        }
      }
      // A renderer may ask to open our local dialog, never write settings or
      // trigger a capture. The helper checks the foreground HWND again.
      if(m.method==='Runtime.bindingCalled'&&link===this&&this.context&&
         m.params.executionContextId===this.contextId&&m.params.name===binding&&
           !stopping&&!shot){
          switch(m.params.payload){
            case 'open:dark': command('settings dark');break;
            case 'open:light': command('settings light');break;
            case 'open': command('settings');break;
          }
      }
      // Only this frame's isolated world can submit a bounded pair of options.
      // Native code checks the foreground window and validates the key again.
      if(m.method==='Runtime.bindingCalled'&&link===this&&this.context&&this.bound===this.context&&
         this.panelReady&&m.params.executionContextId===this.panel?.id&&m.params.name===panelBinding&&
         !stopping&&!shot&&m.params.payload.length<64&&applyRequest.test(m.params.payload)){
        command('configure '+m.params.payload);
      }
      if(m.method==='Runtime.executionContextsCleared'||(this.context&&m.method==='Runtime.executionContextDestroyed'&&m.params.executionContextUniqueId===this.context))this.context=null;
      if(m.method==='Runtime.executionContextsCleared'||(m.method==='Runtime.executionContextDestroyed'&&this.panel&&m.params.executionContextId===this.panel.id)){
        this.panel=null;this.panelReady=false;this.bound=null;
      }
      const q=this.requests.get(m.id);if(!q)return;
      clearTimeout(q.timer);this.requests.delete(m.id);
      if(m.error||m.result?.exceptionDetails)q.reject(Error('page'));else q.resolve(m.result);
    };
    this.ws.onclose=()=>{
      for(const q of this.requests.values()){clearTimeout(q.timer);q.reject(Error('closed'))}
      this.requests.clear();
      if(link===this){link=null;if(!stopping){command('ready 0');state('reconnecting')}}
    };
  }
  async connect(){
    await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>reject(Error('timeout')),2000);
      this.ws.onopen=()=>{clearTimeout(timeout);resolve()};
      this.ws.onerror=()=>{clearTimeout(timeout);reject(Error('socket'))};
    });
    const frame=(await this.call('Page.getFrameTree')).frameTree.frame;
    if(frame.url!==this.url||!safeFrame(frame.url))throw Error('unexpected-frame');
    this.frame=frame.id;this.origin=new URL(frame.url).origin;
    await this.call('Runtime.enable');
    if(!this.context)throw Error('no-context');
    return this.install();
  }
  async install(){
    if(!this.context)throw Error('no-context');
    if(this.bound!==this.context){
      const context=this.context;
      await this.call('Runtime.addBinding',{name:binding,executionContextId:this.contextId});
      this.panelReady=false;
      try{
        const {executionContextId}=await this.call('Page.createIsolatedWorld',{frameId:this.frame,worldName:panelWorld});
        if(this.context!==context||this.panel?.id!==executionContextId)throw Error('changed');
        await this.call('Runtime.addBinding',{name:panelBinding,executionContextId});
        this.panelReady=await this.panelEval(panelScript)===true;
      }catch{/* The native settings entry stays usable on older hosts. */}
      if(this.context!==context)throw Error('context-changed');
      this.bound=context;
    }
    const usable=await this.eval(script);
    await this.updateLabel();
    return usable;
  }
  async panelEval(expression){
    if(!this.panel)return;
    const r=await this.call('Runtime.evaluate',{expression,uniqueContextId:this.panel.uniqueId,returnByValue:true,silent:true},1400);
    return r.result?.value;
  }
  async updateLabel(){
    await Promise.all([
      this.eval(api+'?.setShortcut?.('+JSON.stringify(shortcut)+','+newAfter60s+')'),
      this.panelReady&&this.panelEval(panelApi+'?.sync('+JSON.stringify(shortcutName)+','+newAfter60s+')').catch(()=>{})
    ]);
  }
  // Pass binaries as parameters instead of compiling a unique multi-megabyte
  // source string per shot. The document must still be the one we reserved.
  async deliver(context,method,value,timeout){
    if(!context||this.context!==context||!['preview','attach'].includes(method))throw Error('changed');
    const r=await this.call('Runtime.callFunctionOn',{
      uniqueContextId:context,functionDeclaration:'function(file){return '+api+'.'+method+'(file)}',
      arguments:[{value}],returnByValue:true,awaitPromise:true,silent:true
    },timeout);
    return r?.result?.value;
  }
  call(method,params={},timeout=3000){
    return new Promise((resolve,reject)=>{
      if(this.ws.readyState!==1)return reject(Error('closed'));
      const id=++this.count;
      const timer=setTimeout(()=>{this.requests.delete(id);reject(Error('timeout'))},timeout);
      this.requests.set(id,{resolve,reject,timer});
      this.ws.send(JSON.stringify({id,method,params}));
    });
  }
  async eval(expression,timeout=3000) {
    if(!this.context)throw Error('no-context');
    const r=await this.call('Runtime.evaluate',{expression,uniqueContextId:this.context,returnByValue:true,awaitPromise:true,silent:true},timeout);
    return r?.result?.value;
  }
  async focus(id){
    if(!this.context)return;
    const r=await this.call('Runtime.evaluate',{expression:api+'.editorFor('+JSON.stringify(id)+')',uniqueContextId:this.context,silent:true});
    const objectId=r.result?.objectId;
    if(!objectId||r.result?.subtype!=='node')return;
    try{await this.call('DOM.focus',{objectId},850)}
    finally{await this.call('Runtime.releaseObject',{objectId})}
  }
  close(){try{this.ws.close()}catch{}}
}

async function reconcile(msg) {
  if(stopping||busy||shot)return;
  busy=true;
  try {
    owner=msg.pid;
    if(owner)lastHost=Date.now();
    let target,port;
    if(owner && link && msg.ports.includes(link.port)) {
      port=link.port;
      target=await find(port).catch(()=>null);
    }else if(owner) {
      for(const p of msg.ports) {
        target=await find(p).catch(()=>null);
        if(target){port=p;break;}
      }
    }
    if(stopping||shot)return;
    if(link && (!target||link.id!==target.id||!link.context||link.port!==port)){
      link.close();link=null;command('ready 0');
    }
    if(!target) {
      command('ready 0');state(owner?'waiting-for-debugger':'waiting-for-app');return;
    }
    let usable;
    if(!link){
      const conn=new Bridge(port,target);
      try{usable=await conn.connect()}catch(e){conn.close();throw e}
      link=conn;
    } else {
      usable=await link.eval(api+'?.usable()');
      if(usable===undefined||link.bound!==link.context)usable=await link.install();
    }
    command('ready '+(usable?1:0));
    state(usable?'ready':'waiting-for-chat');
  }catch(err){
    if(!shot){command('ready 0');link?.close();link=null;state('connecting')}
  }finally{busy=false}
}
function finish(s,result) {
  if(shot!==s)return;
  shot=null;
  if(!result&&s.conn&&s.conn===link&&s.context===link.context)
    void link.eval(api+'?.cancel('+JSON.stringify(s.id)+')',850).catch(()=>{});
  if(result){completed++}else{failed++}
  command(['finish',s.id,result?'1':s.encodeFailed?'encode':'0'].join(' '));
  state(result?'attached':'cancelled');
}
function live(s) {
  return shot===s&&link&&s.conn===link&&s.context===link.context&&Date.now()-s.started<6000;
}
async function openComposer(s,native) {
  if(!await s.valid||!live(s))return false;
  // The helper normally has already restored the correct HWND. Only use the
  // existing local page as an immediate fallback, never after a delayed upload.
  if(!native&&Date.now()-s.started<750)await s.conn.call('Page.bringToFront');
  for(let n=0;n<38&&live(s);n++){
    const result=await s.conn.eval(api+'.prepare('+JSON.stringify(s.id)+')');
    if(result!==null)return result===true;
    await wait(25);
  }
  return false;
}
async function handle(msg) {
  if(stopping)return;
  if(msg.kind==='host')return reconcile(msg);
  if(msg.kind==='hostShortcut'){
    const used=link?.panelReady&&await link.panelEval(panelApi+'?.useCurrent()').catch(()=>false);
    if(!used)command('wrong-window');
    return;
  }
  if(msg.kind==='configured'){
    if(link?.panelReady)await link.panelEval(panelApi+'?.result('+JSON.stringify(msg.id)+','+JSON.stringify(msg.error)+')').catch(()=>{});
    return;
  }
  if(msg.kind==='hotkey'&&typeof msg.label==='string'&&msg.label.length<=48){
    shortcut=msg.label;shortcutName=msg.name;newAfter60s=msg.newAfter60s===true;
    if(link)await link.updateLabel().catch(()=>{});
    state(last.split('|')[0]||'starting');
    return;
  }
  if(msg.kind==='begin'){
    if(!/^[a-f0-9]{32}$/.test(msg.id))return;
    const conn=link;
    shot={id:msg.id,conn,context:conn?.context,started:Date.now(),
      valid:conn?conn.eval(api+'.begin('+JSON.stringify(msg.id)+')').catch(()=>false):Promise.resolve(false)};
    if(conn)warmWorker();
    return;
  }
  const s=shot;
  if(!s||s.id!==msg.id)return;
  try{
    if(msg.kind==='expired'||msg.kind==='failed')return finish(s,false);
    if(!live(s))return finish(s,false);
    if(msg.kind==='focus'){
      s.front=openComposer(s,msg.native).catch(()=>false);
      if(!await s.front)finish(s,false);
      return;
    }
    if(msg.kind==='preview'){
      // Send the small preview without waiting for PDF encoding or animation.
      if(s.front&&await s.front&&live(s)&&!s.attaching)
        await s.conn.deliver(s.context,'preview',msg,1000).catch(()=>{});
      return;
    }
    if(msg.kind!=='capture'||!s.front||!await s.valid||!live(s))return finish(s,false);
    const [focused,file]=await Promise.all([s.front,singleFile(msg).catch(()=>null)]);
    if(!focused||!live(s))return finish(s,false);
    if(!file){s.encodeFailed=true;return finish(s,false)}
    s.attaching=true;
    const result=await s.conn.deliver(s.context,'attach',file,7000);
    finish(s,result);
    if(result&&!result.focused&&link===s.conn&&s.context===link.context)await link.focus(s.id).catch(()=>{});
  }catch{finish(s,false)}
}
async function stop(code) {
  if(stopping)return;
  stopping=true;
  endWorker();
  clearInterval(watch);
  command('ready 0');command('exit');
  if(link) {
    try{await link.panelEval(panelApi+'?.dispose()')}catch{}
    try{await link.eval(api+'?.dispose()',800)}catch{}
    try{await link.call('Runtime.removeBinding',{name:panelBinding},450)}catch{}
    try{await link.call('Runtime.removeBinding',{name:binding},450)}catch{}
    link.close();
  }
  state(code?'error':'stopped');
  setTimeout(()=>{if(child?.exitCode===null)child.kill();process.exit(code)},170);
}
let counter=0;
const watch=setInterval(()=>{
  if(stopping)return;
  if(existsSync(marker))return void stop(0);
  if(++counter%5===0)command('host');
  if(Date.now()-lastHost>60000&&!process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR)void stop(0);
},600);
process.on('SIGINT',()=>stop(0));process.on('SIGTERM',()=>stop(0));
process.on('uncaughtException',()=>stop(1));
process.on('unhandledRejection',()=>stop(1));
if(existsSync(marker))process.exit(0);
if(typeof WebSocket==='undefined'){state('node-22-required');process.exit(1)}
child=spawn(join(dir,'Appshot.exe'),settings.appPaths,{windowsHide:true,stdio:['pipe','pipe','ignore']});
child.on('error',()=>stop(1));
child.stdin.on('error',()=>{if(!stopping)stop(1)});
child.on('exit',code=>{if(!stopping)stop(code===4?0:1)});
createInterface({input:child.stdout,crlfDelay:Infinity}).on('line',line=>{
  try {handle(JSON.parse(line)).catch(()=>state('error'))}catch{state('bad-response')}
});
state('starting');
command('sound '+(settings.sound===false?'0':'1'));
command('host');
