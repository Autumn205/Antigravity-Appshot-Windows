/** Offline tests in a mock desktop renderer. Never contact real chats or send anything. */
import {createRequire} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const runtime=join(homedir(),'.cache','codex-runtimes','codex-primary-runtime','dependencies');
const pw=join(runtime,'node','node_modules','playwright');
const {chromium}=createRequire(import.meta.url)(existsSync(pw)?pw:'playwright');
const python=join(runtime,'python','python.exe');
const base=fileURLToPath(new URL('../sidecars/capture/',import.meta.url));
const pdf=spawnSync(process.env.APPSHOT_PYTHON||(existsSync(python)?python:'python'),['-I','-B','-c',
  'import sys, io; sys.path.insert(0,sys.argv[1]); import snapshot as s; s.prepare(); '+
  'f=io.BytesIO();s.Image.new("RGB",(1600,900),"teal").save(f,"PNG");'+
  'sys.stdout.buffer.write(s.convert(dict(app="msedge",title="Test",text="AG-OFFSCREEN",width=1600,height=900,png=s.encoded(f.getvalue()))))',base]);
assert.equal(pdf.status,0,pdf.stderr?.toString());
const source=readFileSync(join(base,'card.js'),'utf8');
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
  const page=await browser.newPage();
  const requests=[],errors=[];
  let transient=0;
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.pathname==='/c/example')return route.fulfill({contentType:'text/html',body:'<main></main>'});
    requests.push(url.pathname);
    if(url.pathname.endsWith('media_slow.pdf')){
      if(++transient<=2)return route.fulfill({status:404,body:'pending'});
      return route.fulfill({body:pdf.stdout,contentType:'application/pdf'});
    }
    if(url.pathname.endsWith('media_test.pdf'))return route.fulfill({body:pdf.stdout,contentType:'application/pdf'});
    await route.abort();
  });
  await page.goto('http://127.0.0.1:37777/c/example');
  await page.evaluate(base64=>{
    const test=window.t={seq:0,opens:0,settings:0,now:Date.now(),base64};
    Date.now=()=>test.now;
    window.__agyAppshotOpenShortcutSettings=payload=>{test.settings++;test.settingTheme=payload};
    const node=(tag,id,parent)=>{
      const n=document.createElement(tag);
      n.dataset.testid=id;parent.append(n);return n;
    };
    const main=document.querySelector('main');
    test.compose=parent=>{
      const b=node('section','agent-input-box',parent);
      const e=node('div','editor',b);e.contentEditable='true';e.textContent='';
      node('button','add-context-button',b).textContent='+';
      const ref=test.ref={items:[],getMediaAttachments(){return this.items},attachFiles(){},setMediaAttachments(){},
        lexicalRef:{current:{isEditable:()=>true,isComposing:()=>false,getRootElement:()=>e}}};
      b.__reactFiber$fixture={memoizedProps:{conversationId:location.pathname},ref:{current:ref}};
      test.e=e;
    };
    const nav=node('a','new-conversation-button',document.body);
    nav.href='/';nav.textContent='New';nav.onclick=e=>{
      e.preventDefault();test.seq++;
      if(test.navMode==='wrong'){history.pushState({},'','/c/wrong');return}
      history.pushState({},'','/');main.replaceChildren();test.compose(main);
    };
    test.newChat=()=>{
      history.pushState({},'','/c/example');
      main.replaceChildren();
      const chat=node('section','conversation-view',main);
      test.row=node('div','user-message-media-scroll',chat);
      test.compose(chat);
    };
    test.chip=(id,kind)=>{
      const doc=node('button','user-message-document-chip',test.row);
      const desc=id?'AS-'+id+'-D-msedge.pdf':'other.pdf';
      doc.ariaLabel='Open '+desc.slice(0,-4);doc.textContent='PDF';
      const item={mimeType:'application/pdf',description:desc,uri:'artifact',
        payload:{case:'inlineData',value:kind==='inline'?Uint8Array.fromBase64(base64):kind==='bad'?new Uint8Array([37,80,68,70,45]):new Uint8Array()}};
      const uri=kind==='external'?'https://elsewhere.invalid/file.pdf':
        '/static/artifacts/12345678-1234-1234-1234-123456789012/.user_uploaded/media_test.pdf';
      doc.__reactFiber$fixture={return:{memoizedProps:{mediaItem:item,resolveUrl:()=>uri}}};
      doc.onclick=()=>test.opens++;
      return doc;
    };
    test.newChat();test.one=test.chip('a'.repeat(32),'file');test.other=test.chip();
    test.chip('c'.repeat(32),'external');test.chip('d'.repeat(32),'bad');
  },pdf.stdout.toString('base64'));
  await page.evaluate(source);
  await page.evaluate(()=>{t.api=window[Symbol.for('agy.appshot.ctrl.v1')];t.api.setShortcut('Ctrl + Shift + J',false)});
  const camera=page.locator('[data-appshot-settings]');
  await camera.evaluate(b=>b.click());
  assert.equal(await page.evaluate(()=>t.settings),0);
  for(const theme of ['dark','light']){
    await page.evaluate(mode=>document.body.style.colorScheme=mode,theme);
    await camera.click();
    assert.equal(await page.evaluate(()=>t.settingTheme),'open:'+theme);
  }
  assert.equal(await page.evaluate(()=>t.settings),2);
  await page.waitForSelector('agy-appshot-sent');
  const thumb=page.locator('agy-appshot-sent').first();
  assert.equal(await thumb.locator('span').innerText(),'Microsoft Edge');
  assert.equal(await page.evaluate(()=>getComputedStyle(t.one).display),'none');
  assert.equal(await page.locator('[data-testid=user-message-document-chip]:visible').count(),3);
  await thumb.locator('button').click();
  const preview=page.locator('agy-appshot-preview');
  await preview.waitFor({state:'attached'});
  await preview.locator('img').evaluate(img=>img.decode());
  assert.equal(await preview.locator('img').evaluate(img=>img.naturalWidth),1600);
  await preview.locator('button.text').click();
  assert.equal(await preview.locator('pre').innerText(),'AG-OFFSCREEN');
  assert.equal(await preview.locator('.remove').count(),0);
  await preview.locator('.original').click();
  assert.equal(await page.evaluate(()=>t.opens),1);
  await page.evaluate(()=>{t.one.remove();t.chip('b'.repeat(32),'inline')});
  await page.waitForFunction(()=>document.querySelectorAll('agy-appshot-sent').length===1&&
    document.querySelector('agy-appshot-sent').nextElementSibling.ariaLabel.includes('bbb'));
  assert.equal(requests.length,2); // visible PDF and click for original
  console.log('PASS sent thumbnail, original size, text, native PDF, inline history, unrelated files, malformed data and external URL exclusion');
  // The host can swap only its React props, without any mutation to the
  // document chip. Simulate a resolver that stays unavailable past 750 ms.
  await page.evaluate(()=>{
    const doc=t.late=t.chip('1'.repeat(32),'file');
    const f=doc.__reactFiber$fixture.return;
    const pending={...f.memoizedProps,resolveUrl:()=>null};
    t.allowLate=()=>{f.alternate={memoizedProps:f.ready}};
    f.ready=f.memoizedProps;
    f.memoizedProps=pending;
    const empty=t.empty=t.chip('2'.repeat(32),'file');
    const p=empty.__reactFiber$fixture.return.memoizedProps;
    delete p.mediaItem.uri;
    const slow=t.slow=t.chip('3'.repeat(32),'file');
    const s=slow.__reactFiber$fixture.return.memoizedProps;
    const path=s.resolveUrl().replace('media_test','media_slow');
    s.resolveUrl=()=>path;
    t.badgeFrames=0;
    function checkFrame(){
      if(!slow.isConnected||getComputedStyle(slow).display==='none')return;
      if(!slow.hasAttribute('data-appshot-loading'))t.badgeFrames++;
      requestAnimationFrame(checkFrame);
    }
    requestAnimationFrame(checkFrame);
    const abandoned=t.chip('4'.repeat(32),'file');
    abandoned.__reactFiber$fixture.return.memoizedProps.resolveUrl=()=>null;
    t.abandoned=abandoned;
  });
  await page.waitForTimeout(1150);
  assert.equal(await page.evaluate(()=>getComputedStyle(t.late).display==='none'),false);
  await page.evaluate(()=>{
    t.allowLate();
    t.empty.__reactFiber$fixture.return.memoizedProps.mediaItem.uri='ready';
    t.abandoned.remove();
    t.abandoned.__reactFiber$fixture.return.memoizedProps.resolveUrl=()=>'/static/artifacts/12345678-1234-1234-1234-123456789012/.user_uploaded/media_abandoned.pdf';
  });
  await page.waitForFunction(()=>[t.late,t.empty,t.slow].every(node=>
    getComputedStyle(node).display==='none'&&node.previousElementSibling?.localName==='agy-appshot-sent'
  ),null,{timeout:5200});
  assert.equal(transient,3);
  assert.equal(await page.evaluate(()=>t.badgeFrames),0,'red PDF appeared during a transient missing file');
  assert.equal(requests.length,7);
  await page.evaluate(()=>{t.late.previousElementSibling.remove()});
  await page.waitForFunction(()=>t.late.previousElementSibling?.localName==='agy-appshot-sent');
  assert.equal(requests.length,7);
  console.log('PASS delayed metadata, stale and alternate props, two unavailable reads, detached row and remounted card');
  // Clear the draft one frame before mounting a sent message with no
  // readable artifact. Its own thumbnail can still be shown immediately.
  await page.evaluate(async()=>{
    t.newChat();
    await new Promise(resolve=>setTimeout(resolve,20));
    t.ref.attachFiles=async files=>{
      for(const file of files){
        const item={description:file.name,mimeType:file.type,payload:{case:'inlineData',value:new Uint8Array(await file.arrayBuffer())}};
        t.ref.items.push(item);
        const node=t.anchor=document.createElement('span');
        node.dataset.testid='input-attachment';
        const del=document.createElement('button');del.dataset.testid='input-attachment-remove';del.ariaLabel=file.name;
        node.append(del);t.e.before(node);
      }
    };
    const id='5'.repeat(32);
    if(!t.api.begin(id)||!await t.api.prepare(id)||!await t.api.attach({id,app:'msedge',pdf:t.base64}))throw Error('draft not attached');
  });
  await page.locator('agy-appshot img.screen').evaluate(img=>img.decode());
  await page.evaluate(()=>{t.ref.items.length=0;t.anchor.remove()});
  await page.waitForFunction(()=>!document.querySelector('agy-appshot'));
  await page.evaluate(()=>{
    const doc=t.fast=t.chip('5'.repeat(32),'file');
    delete doc.__reactFiber$fixture.return.memoizedProps.mediaItem.uri;
  });
  await page.waitForFunction(()=>t.fast.previousElementSibling?.localName==='agy-appshot-sent',null,{timeout:1000});
  assert.equal(await page.locator('agy-appshot-sent canvas').evaluate(c=>c.width),440);
  assert.equal(requests.length,7);
  await page.locator('agy-appshot-sent button').click();
  await page.waitForTimeout(260);
  await page.evaluate(()=>{t.fast.__reactFiber$fixture.return.memoizedProps.mediaItem.uri='ready'});
  await preview.locator('button.text').click();
  assert.equal(await preview.locator('pre').innerText(),'AG-OFFSCREEN');
  await preview.locator('.close').click();
  assert.equal(requests.length,8);
  console.log('PASS immediate draft thumbnail reuse before file availability, then full preview from the sent file');
  const values=await page.evaluate(async()=>{
    const {api}=t,id='f'.repeat(32);
    const attempt=async(ms)=>{
      t.now+=ms;
      if(!api.begin(id))throw Error('reservation rejected');
      const prepared=await api.prepare(id);
      api.cancel(id);
      return [prepared,t.seq];
    };
    const results=[await attempt(120000)];
    api.setShortcut('Ctrl',true);
    results.push(await attempt(60000));
    t.e.textContent='draft';
    results.push(await attempt(1));
    if(t.e.textContent!=='draft')throw Error('draft lost');
    t.e.textContent='';t.ref.items=[{description:'other'}];
    results.push(await attempt(5000));t.ref.items=[];
    t.attempt=attempt;
    return results;
  });
  assert.deepEqual(values,[[true,0],[true,0],[true,0],[true,0]]);
  await page.locator('[data-testid=editor]').click();
  assert.deepEqual(await page.evaluate(()=>t.attempt(59000)),[true,0]);
  assert.deepEqual(await page.evaluate(()=>t.attempt(1001)),[true,1]);
  assert.deepEqual(await page.evaluate(()=>t.attempt(180000)),[true,1]);
  assert.deepEqual(await page.evaluate(()=>{t.newChat();t.navMode='wrong';return t.attempt(90000)}),[false,2]);
  await page.evaluate(()=>t.api.dispose());
  assert.equal(await page.locator('[data-appshot-settings],agy-appshot-sent,[data-appshot-document]').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS default, exactly 60s, draft and attachment protection, interaction reset, 60.001s, home, unexpected chat and cleanup');
}finally{await browser.close()}
