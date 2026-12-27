/** Sent-message regressions with both desktop chip shapes. Offline, synthetic data only. */
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {fileURLToPath} from 'node:url';

const runtime=join(homedir(),'.cache','codex-runtimes','codex-primary-runtime','dependencies');
const pw=join(runtime,'node','node_modules','playwright');
const {chromium}=createRequire(import.meta.url)(existsSync(pw)?pw:'playwright');
const python=join(runtime,'python','python.exe');
const base=fileURLToPath(new URL('../sidecars/capture/',import.meta.url));
const source=readFileSync(join(base,'card.js'),'utf8');
const pdf=spawnSync(process.env.APPSHOT_PYTHON||(existsSync(python)?python:'python'),['-I','-B','-c',
  'import sys,io; sys.path.insert(0,sys.argv[1]); import snapshot as s; s.prepare(); '+
  'b=io.BytesIO();s.Image.new("RGB",(1440,900),"teal").save(b,"PNG");'+
  'sys.stdout.buffer.write(s.convert(dict(app="Code",title="Sample",text="TEST CARD",width=1440,height=900,png=s.encoded(b.getvalue()))))',base]);
assert.equal(pdf.status,0,pdf.stderr?.toString());
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
  const page=await browser.newPage({viewport:{width:1200,height:760}});
  const errors=[],reads=[],unexpected=[];
  let hold=false,fail=false,delayed;
  page.setDefaultTimeout(4500);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin==='http://127.0.0.1:37777'){
      if(url.pathname==='/c/fixture')return route.fulfill({contentType:'text/html',body:'<main></main>'});
      if(url.pathname.endsWith('/media_sample.pdf')){
        reads.push(Date.now());
        if(hold)await new Promise(resolve=>{delayed=resolve});
        if(fail)return route.fulfill({status:404,body:'pending'});
        return route.fulfill({body:pdf.stdout,contentType:'application/pdf'});
      }
    }
    unexpected.push(url.origin);return route.abort();
  });
  await page.goto('http://127.0.0.1:37777/c/fixture');
  await page.addStyleTag({content:'body{margin:0;background:#0b0c0f;color:#eee;color-scheme:dark;font:14px "Segoe UI"}aside{display:flex;gap:8px;justify-content:end;padding:22px}aside>button,aside>div{box-sizing:border-box;width:194px;height:64px;background:#23252a;border-radius:10px}aside span{color:#f44} [contenteditable]{padding:16px}'});
  await page.evaluate(base64=>{
    const t=window.t={opens:0,reads:0};
    const main=document.querySelector('main');
    t.create=()=>{
      const view=t.view=document.createElement('section');
      view.dataset.testid='conversation-view';
      const row=t.row=document.createElement('aside');
      row.dataset.testid='user-message-media-scroll';
      view.append(row);main.replaceChildren(view);
    };
    t.make=(ch,kind,options={})=>{
      const name=ch?'AS-'+ch.repeat(32)+'-D-Example IDE':'ordinary';
      const desc=name+'.pdf';
      const node=document.createElement(kind==='block'?'div':'button');
      node.dataset.tooltipId='example-pdf-'+ch;
      node.dataset.noScrollJump='true';
      if(kind!=='block'){
        node.dataset.testid='user-message-document-chip';
        node.ariaLabel='Open '+name;node.onclick=()=>t.opens++;
      }
      node.innerHTML='<span>PDF</span><span></span>';node.lastChild.textContent=name;
      const item={description:desc,mimeType:'application/pdf',uri:options.pending?'':'local',
        payload:{case:'inlineData',value:options.inline?Uint8Array.fromBase64(base64):new Uint8Array()}};
      node.__reactFiber$fixture={return:{memoizedProps:{mediaItem:item,resolveUrl:()=>{
        t.reads++;
        return options.path||'/static/artifacts/12345678-1234-1234-1234-123456789012/.user_uploaded/media_sample.pdf';
      }}}};
      return node;
    };
    t.displayed=chip=>chip.previousElementSibling?.localName==='agy-appshot-sent'&&getComputedStyle(chip).display==='none';
    t.create();
    t.first=t.make('1','block',{inline:true});
    t.other=t.make('','block',{inline:true});
    t.row.append(t.first,t.other);
  },pdf.stdout.toString('base64'));
  await page.evaluate(source);
  await page.waitForFunction(()=>t.displayed(t.first),null,{timeout:1500});
  const first=await page.evaluate(()=>({converted:t.displayed(t.first),ordinary:t.displayed(t.other)}));
  console.log('Static file block',first);
  assert.deepEqual(first,{converted:true,ordinary:false});
  assert.equal(reads.length,0);
  const cards=page.locator('agy-appshot-sent'),preview=page.locator('agy-appshot-preview');
  const size=await cards.locator('canvas').evaluate(c=>[c.width,c.height]);
  assert.deepEqual(size,[422,264]);
  const fitsWidth=await cards.locator('canvas').evaluate(c=>{
    const bounds=c.getBoundingClientRect();
    return Math.abs(bounds.width-208)<.1&&Math.abs(bounds.height-bounds.width*c.height/c.width)<.1;
  });
  assert.ok(fitsWidth,'landscape screenshots should keep their full width');
  console.log('Thumbnail pixels for 1440 x 900',size[0]*size[1],'previous',520*325);
  await cards.locator('button').click();
  await preview.locator('img').evaluate(img=>img.decode());
  assert.equal(await preview.locator('.original:visible').count(),0);
  await preview.locator('.text').click();
  // A remount must not dismiss the preview, reset the selected tab or
  // cause an extra read, even when the resolver is not yet available.
  const replaced=await page.evaluate(async()=>{
    t.first.replaceWith(t.second=t.make('1','button',{pending:true}));
    await new Promise(requestAnimationFrame);
    return {converted:t.displayed(t.second),cards:document.querySelectorAll('agy-appshot-sent').length};
  });
  assert.deepEqual(replaced,{converted:true,cards:1});
  assert.equal(await preview.locator('pre').innerText(),'TEST CARD');
  assert.equal(await preview.locator('.original:visible').count(),1);
  await page.keyboard.press('Escape');
  await preview.waitFor({state:'detached'});
  assert.equal(reads.length,0);
  console.log('PASS static block, unchanged ordinary PDF and synchronous replacement by clickable chip');
  // Slow local files must never auto-open the PDF. The preview is usable
  // from the very first frame and the user chooses whether to retry.
  await cards.locator('button').click();
  await preview.waitFor({state:'attached',timeout:380});
  assert.equal(await preview.locator('canvas').count(),1);
  await preview.locator('.retry').waitFor({state:'visible'});
  assert.equal(await page.evaluate(()=>t.opens),0);
  await page.evaluate(()=>{t.second.__reactFiber$fixture.return.memoizedProps.mediaItem.uri='ready'});
  await preview.locator('.retry').click();
  await preview.locator('button.text').click();
  assert.equal(await preview.locator('pre').innerText(),'TEST CARD');
  await preview.locator('.original').click();
  assert.equal(await page.evaluate(()=>t.opens),1);
  assert.equal(reads.length,1);
  console.log('PASS first-frame preview, timeout, manual retry, text and explicit original file');
  // Interleaving a host element may break the adjacent-sibling CSS rule.
  await page.evaluate(()=>t.second.before(document.createElement('i')));
  await page.waitForFunction(()=>t.displayed(t.second));
  assert.equal(await cards.count(),1);
  // A stalled read must not bring the dialog back after Escape.
  hold=true;
  await cards.locator('button').click();
  await preview.waitFor({state:'attached',timeout:380});
  await page.keyboard.press('Escape');
  await preview.waitFor({state:'detached'});
  hold=false;delayed?.();
  await page.waitForTimeout(120);
  assert.equal(await preview.count(),0);
  assert.equal(await page.evaluate(()=>t.opens),1);
  console.log('PASS host reordering, close while loading and no late reopen');
  const initial=await page.evaluate(async()=>{
    t.batch=['2','3','4','5'].map(ch=>t.make(ch,'button'));
    t.row.replaceChildren(...t.batch);
    await new Promise(requestAnimationFrame);
    return t.batch.every(chip=>chip.hasAttribute('data-appshot-loading')||t.displayed(chip));
  });
  assert.ok(initial,'a native PDF badge was visible on the first frame');
  await page.waitForFunction(()=>t.batch.every(t.displayed));
  const count=reads.length;
  const batch=await page.evaluate(async()=>{
    const start=performance.now();
    let misses=0;
    for(let i=0;i<10;i++){
      t.batch=['2','3','4','5'].map(ch=>t.make(ch,i%2?'button':'block'));
      t.row.replaceChildren(...t.batch);
      await new Promise(requestAnimationFrame);
      if(!t.batch.every(t.displayed)||document.querySelectorAll('agy-appshot-sent').length!==4)misses++;
    }
    return {misses,ms:Math.round(performance.now()-start)};
  });
  console.log('Four snapshots, ten remounts',batch,'extra reads',reads.length-count);
  assert.equal(batch.misses,0);assert.equal(reads.length,count);
  const after=await page.evaluate(()=>t.reads);
  await page.waitForTimeout(1650);
  assert.equal(await page.evaluate(()=>t.reads),after);
  await page.evaluate(()=>{
    const mismatch=t.make('6','block',{inline:true});
    mismatch.lastChild.textContent='AS-'+'7'.repeat(32)+'-D-Example IDE';
    t.row.replaceChildren(mismatch,t.make('7','block',{path:'https://outside.invalid/unsafe.pdf'}),t.make('','button'));
  });
  await page.waitForTimeout(390);
  assert.equal(await cards.count(),0);
  assert.equal(await page.locator('[data-appshot-loading]').count(),0);
  assert.deepEqual(unexpected,[]);
  // Changing the text of a non-clickable chip reuses the underlying node.
  await page.evaluate(()=>{
    const node=t.node=t.make('8','block',{inline:true});
    t.row.replaceChildren(node);
  });
  await page.waitForFunction(()=>t.displayed(t.node));
  await page.evaluate(()=>{
    t.node.__reactFiber$fixture.return.memoizedProps.mediaItem.description='ordinary.pdf';
    t.node.lastChild.firstChild.data='ordinary';
  });
  await page.waitForFunction(()=>!t.displayed(t.node));
  assert.equal(await cards.count(),0);
  await page.evaluate(()=>{
    const name='AS-'+'9'.repeat(32)+'-D-Example IDE';
    t.node.__reactFiber$fixture.return.memoizedProps.mediaItem.description=name+'.pdf';
    t.node.lastChild.firstChild.data=name;
    t.node.append(document.createElement('div'));
  });
  await page.waitForFunction(()=>t.displayed(t.node));
  // An unrelated conversation must not inherit a pending preview.
  await cards.locator('button').click();
  await preview.waitFor({state:'attached'});
  await page.evaluate(()=>t.row.replaceChildren(t.make('','block')));
  await preview.waitFor({state:'detached'});
  // Native document remains usable when the local artifact is unavailable.
  fail=true;
  await page.evaluate(()=>t.row.replaceChildren(t.missing=t.make('a','button')));
  await page.waitForFunction(()=>t.missing.hasAttribute('data-appshot-loading'));
  await page.evaluate(()=>t.missing.click());
  assert.equal(await page.evaluate(()=>t.opens),1,'loading should not trigger the PDF viewer');
  await page.waitForFunction(()=>getComputedStyle(t.missing).display!=='none'&&!t.missing.hasAttribute('data-appshot-loading'),null,{timeout:2900});
  await page.evaluate(()=>t.missing.click());
  assert.equal(await page.evaluate(()=>t.opens),2,'a missing file should recover the native button');
  await page.evaluate(()=>{
    t.row.replaceChildren();
    // Chunked responses do not declare their decoded size up front.
    const oldFetch=window.fetch;
    t.stream={reads:0,cancelled:false};
    window.fetch=(url,...args)=>{
      if(!url.pathname.endsWith('media_large.pdf'))return oldFetch(url,...args);
      const source=new ReadableStream({
        pull(controller){
          if(++t.stream.reads>16)return controller.close();
          controller.enqueue(new Uint8Array(1024*1024));
        },
        cancel(){t.stream.cancelled=true}
      });
      return Promise.resolve(new Response(source,{headers:{'Content-Type':'application/pdf'}}));
    };
    t.row.append(t.large=t.make('b','button',{
      path:'/static/artifacts/12345678-1234-1234-1234-123456789012/.user_uploaded/media_large.pdf'
    }));
  });
  await page.waitForFunction(()=>t.stream.cancelled&&!t.large.hasAttribute('data-appshot-loading'));
  assert.equal(await page.evaluate(()=>t.stream.reads<=12&&!t.displayed(t.large)),true);
  console.log('PASS oversized streamed media aborted and native file restored');
  // A slow navigation can replace the whole view after the early refresh.
  // Even then the old attachment badge should not survive the first frame.
  await page.evaluate(()=>history.pushState({},'','/c/next'));
  await page.waitForTimeout(345);
  const firstFrame=await page.evaluate(async()=>{
    t.create();
    t.row.append(t.next=t.make('c','block',{inline:true}));
    await new Promise(requestAnimationFrame);
    return t.displayed(t.next)||t.next.hasAttribute('data-appshot-loading');
  });
  assert.ok(firstFrame,'a late conversation view showed a PDF chip');
  await page.waitForFunction(()=>t.displayed(t.next));
  console.log('PASS late conversation mount, no first-frame PDF');
  await page.evaluate(()=>window[Symbol.for('agy.appshot.ctrl.v1')].dispose());
  const total=reads.length;
  await page.waitForTimeout(900);
  assert.equal(reads.length,total);
  assert.equal(await page.locator('agy-appshot-sent,[data-appshot-loading],[data-appshot-document]').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS no extra reads for remounts or idle cards, identity, external exclusion, fallback, cleanup');
}finally{await browser.close()}
