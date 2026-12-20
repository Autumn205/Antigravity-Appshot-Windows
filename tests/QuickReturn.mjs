/** Isolated draft tests. Only a synthetic in-memory editor is used. */
import {createRequire} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import assert from 'node:assert/strict';

const require=createRequire(import.meta.url);
const runtime=join(homedir(),'.cache','codex-runtimes','codex-primary-runtime','dependencies','node','node_modules','playwright');
const {chromium}=require(existsSync(runtime)?runtime:'playwright');
const browser=await chromium.launch({channel:'msedge',headless:true});
try {
  const page=await browser.newPage();
  await page.setContent('<section data-testid="agent-input-box"><div contenteditable="true">保留草稿</div><button data-testid="send-button">测试</button></section>');
  await page.evaluate(()=>{
    const box=document.querySelector('section'),editor=box.querySelector('div');
    const media=[];
    const ref={
      lexicalRef:{current:{getRootElement:()=>editor,isEditable:()=>true}},
      getMediaAttachments:()=>media,
      setMediaAttachments(items){media.splice(0,media.length,...items)},
      async attachFiles(files){
        await new Promise(r=>setTimeout(r,100));
        for(const f of files){
          media.push({description:f.name,mimeType:f.type,payload:{case:'inlineData',value:new Uint8Array(await f.arrayBuffer())}});
          const a=document.createElement('span');a.dataset.testid='input-attachment';
          const b=document.createElement('button');b.dataset.testid='input-attachment-remove';b.ariaLabel=f.name;
          a.append(b);box.prepend(a);
        }
      }
    };
    const props={conversationId:'test-chat'};
    box.__reactFiber$test={memoizedProps:props,ref:{current:ref}};
    const canvas=document.createElement('canvas');
    canvas.width=420;canvas.height=265;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#098871';ctx.fillRect(0,0,420,265);
    ctx.fillStyle='white';ctx.font='bold 39px sans-serif';ctx.fillText('AG-CTRL-TEST',45,147);
    const image={title:'AG-CTRL-TEST',app:'Example',text:'',png:canvas.toDataURL().split(',')[1]};
    const enter=(extra={})=>editor.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,...extra}));
    const send=()=>box.querySelector('[data-testid="send-button"]').dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));
    window.test={props,media,image,editor,send,enter};
  });
  await page.evaluate(readFileSync(new URL('../sidecars/capture/card.js',import.meta.url),'utf8'));
  // Headless Edge keeps documents visible even when its native window is
  // minimized. Simulate the hidden interval explicitly on this mock page.
  const restoring=await page.evaluate(()=>{
    const api=window[Symbol.for('agy.appshot.ctrl.v1')],id='c'.repeat(32);
    Object.defineProperty(document,'visibilityState',{value:'hidden',configurable:true});
    const began=api.begin(id),hidden=api.prepare(id);
    delete document.visibilityState;
    const visible=api.prepare(id);
    api.cancel(id);
    return [began,hidden,visible,test.enter(),test.media.length];
  });
  assert.deepEqual(restoring,[true,null,true,true,0]);
  const prep=await page.evaluate(()=>{
    const api=window[Symbol.for('agy.appshot.ctrl.v1')];
    const {editor,media,send,enter}=test;
    const id='a'.repeat(32);
    Object.assign(test,{api,id});
    return [api.begin(id),api.prepare(id),document.activeElement===editor,media.length,
            enter(),send(),enter({isComposing:true}),enter({shiftKey:true})];
  });
  assert.deepEqual(prep,[true,true,true,0,false,false,true,true]);
  await page.keyboard.press('End');
  await page.keyboard.insertText('，正在输入');
  await page.evaluate(async()=>{
    const {id,image,api}=test;
    if(!api.preview({id,...image,x:.6,y:.54}))throw Error('missing preview');
    await new Promise(r=>setTimeout(r,80));
    const moving=document.querySelector('[data-ag-flying]');
    if(!moving?.isConnected)throw Error('missing image');
    test.original=moving;
    test.frames=[];
    function sample(){
      const card=document.querySelector('agy-appshot');
      const placed=card?.shadowRoot.querySelector('img.screen');
      const rect=moving.getBoundingClientRect();
      test.frames.push({count:document.querySelectorAll('[data-ag-flying]').length+(placed?1:0),
        x:rect.x+rect.width/2,y:rect.y+rect.height/2,placed:!!placed,
        double:!!(card&&getComputedStyle(card).visibility==='visible'&&document.querySelector('[data-ag-flying]'))});
      if(!placed&&test.frames.length<200)requestAnimationFrame(sample);
    }
    sample();
  });
  const ready=await page.evaluate(async()=>{
    const {api,id,image,editor,media,send,enter}=test;
    const attaching=api.attach({id,...image});
    const guarded=!enter()&&!send();
    const ok=await attaching;
    return [guarded,!!ok,media.length,editor.innerText,document.activeElement===editor,enter(),send()];
  });
  assert.deepEqual(ready,[true,true,1,'保留草稿，正在输入',true,true,true]);
  await page.waitForFunction(()=>test.frames.at(-1).placed,{},{timeout:1800});
  const motion=await page.evaluate(()=>{
    const img=document.querySelector('agy-appshot').shadowRoot.querySelector('img.screen');
    const frames=test.frames,a=frames.at(-2),b=frames.at(-1);
    return {sameImage:img===test.original,overlaps:frames.filter(f=>f.double||f.count!==1).length,
      frames:frames.length,jump:Math.hypot(a.x-b.x,a.y-b.y)};
  });
  console.log('Handoff',motion);
  assert.ok(motion.sameImage&&motion.frames>5&&motion.overlaps===0&&motion.jump<6);
  const cancelled=await page.evaluate(async()=>{
    const {api,props,image,media,send,enter}=test;
    const id='b'.repeat(32);
    api.begin(id);api.prepare(id);api.preview({id,...image,x:.25,y:.25});
    props.conversationId='different-chat';
    const changed=await api.attach({id,...image});
    api.begin(id);api.cancel(id);
    const stale=await api.attach({id,...image});
    api.begin(id);api.dispose();
    return [changed,stale,media.length,send(),enter(),!document.querySelector('[data-ag-flying]')];
  });
  assert.deepEqual(cancelled,[false,false,1,true,true,true]);
  console.log('PASS hidden/visible transition, early focus, concurrent Chinese input, send protection, IME, chat change and cancellation');
} finally {await browser.close()}
