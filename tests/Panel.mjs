// Two renderer worlds in an isolated local fixture. No real editor, global shortcut or settings writes.
import {createRequire} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
import assert from 'node:assert/strict';

const pw=join(homedir(),'.cache','codex-runtimes','codex-primary-runtime','dependencies','node','node_modules','playwright');
const {chromium}=createRequire(import.meta.url)(existsSync(pw)?pw:'playwright');
const source=file=>readFileSync(new URL('../sidecars/capture/'+file,import.meta.url),'utf8');
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
  const page=await browser.newPage({viewport:{width:690,height:492}});
  page.setDefaultTimeout(3500);
  const errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><main></main>'}));
  await page.goto('http://127.0.0.1:37777/c/example');
  await page.addStyleTag({content:'body{color-scheme:dark;--primary:#669DF6;--background:#0b0b0e;--secondary:#1c1c22;--foreground:#f2f2f5;--secondary-foreground:#c4c4ce;--muted:#141418;background:var(--background);font:13px "Segoe UI",sans-serif}body.light{color-scheme:light;--primary:#2762bb;--secondary:#f4f5f9;--background:#fafbfe;--muted:#eceff5;--foreground:#20232c;--secondary-foreground:#4d5667}section{position:fixed;bottom:20px;left:17%;width:66%;background:var(--secondary);color:var(--foreground);border:1px solid #8884;padding:12px;border-radius:14px}button{width:28px;height:28px;background:none;color:inherit;border:0;vertical-align:middle;border-radius:50%}div{margin:0 6px 20px}button svg{vertical-align:middle}'});
  await page.evaluate(()=>{
    window.fallback=0;window.__agyAppshotOpenShortcutSettings=()=>window.fallback++;
    document.querySelector('main').innerHTML='<section data-testid="agent-input-box"><div contenteditable>保留已有草稿</div><button data-testid="add-context-button">+</button></section>';
    const b=document.querySelector('section'),e=b.querySelector('div');
    const ref={getMediaAttachments(){return []},attachFiles(){},setMediaAttachments(){},
      lexicalRef:{current:{isEditable:()=>true,getRootElement:()=>e}}};
    b.__reactFiber$fixture={memoizedProps:{conversationId:'example'},ref:{current:ref}};
  });
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Runtime.enable');
  const frameId=(await cdp.send('Page.getFrameTree')).frameTree.frame.id;
  const {executionContextId:id}=await cdp.send('Page.createIsolatedWorld',{frameId,worldName:'AntigravityAppshotPanel'});
  cdp.on('Runtime.bindingCalled',event=>{if(event.executionContextId===id)requests.push(event.payload)});
  await cdp.send('Runtime.addBinding',{name:'__agyAppshotSaveOptions',executionContextId:id});
  const ui=async expression=>{
    const r=await cdp.send('Runtime.evaluate',{contextId:id,expression,returnByValue:true});
    if(r.exceptionDetails)throw Error(r.result.description);
    return r.result.value;
  };
  // Keep a reference to the closed shadow only inside this test world.
  await ui('const attach=Element.prototype.attachShadow; Element.prototype.attachShadow=function(o){const root=attach.call(this,o);if(this.localName==="agy-appshot-panel")globalThis.testRoot=root;return root};const q=s=>testRoot.querySelector(s)');
  assert.equal(await ui(source('panel.js')),true);
  await ui('const api=globalThis[Symbol.for("agy.appshot.panel.v1")];api.sync("DualCtrl",false)');
  assert.equal(await page.evaluate(source('card.js')),true);
  assert.equal(await page.evaluate(()=>typeof window.__agyAppshotSaveOptions),'undefined');
  const camera=page.locator('[data-appshot-settings]'),panel=page.locator('agy-appshot-panel');
  const click=async name=>{
    const {x,y}=await ui('(()=>{const r=q("#'+name+'").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
    await page.mouse.click(x,y);
  };
  const open=async()=>{
    await camera.click();await panel.waitFor({state:'visible'});await page.waitForTimeout(145);
    assert.equal(await camera.getAttribute('aria-expanded'),'true');
    assert.equal(await panel.evaluate(el=>el.shadowRoot===null),true);
  };
  const closed=async()=>{
    await panel.waitFor({state:'detached'});
    assert.equal(await camera.getAttribute('aria-expanded'),'false');
  };
  await camera.evaluate(b=>b.click());await closed();
  await open();
  let p=await panel.boundingBox(),a=await camera.boundingBox();
  assert.ok(Math.abs(p.y+p.height+8-a.y)<2&&Math.abs(p.x-a.x)<20);
  if(process.env.APPSHOT_UI_CHECK)await page.screenshot({path:'dist/build/panel-dark.png'});
  await ui('q("#after").click();q("#save").click()');
  assert.equal(await ui('q("#current").ariaChecked'),'true');
  assert.equal(requests.length,0);
  await click('after');
  assert.equal(await ui('q("#after").ariaChecked'),'true');
  await page.mouse.click(10,20);await closed();
  await open();assert.equal(await ui('q("#current").ariaChecked'),'true');
  await camera.click();await closed();
  await open();
  await click('record');await page.keyboard.press('Control+c');
  assert.equal(await ui('q("#record").classList.contains("invalid")&&q("#save").disabled'),true);
  await page.keyboard.press('Escape');assert.equal(await ui('q("#save").disabled'),false);
  await page.keyboard.press('Escape');await closed();
  await open();await click('record');await page.keyboard.press('Control+Shift+j');
  assert.equal(await ui('q(".keys").textContent'),'Ctrl+Shift+J');
  await click('after');await click('save');await page.waitForTimeout(40);
  assert.equal(requests.length,1);
  assert.match(requests[0],/^[a-f0-9]{32} Ctrl\+Shift\+J 1$/);
  await ui('api.result("'+requests[0].split(' ')[0]+'","快捷键已被占用")');
  assert.equal(await ui('q("#info").textContent'),'快捷键已被占用');
  await click('record');
  for(const type of ['rawKeyDown','keyUp'])await cdp.send('Input.dispatchKeyEvent',{type,modifiers:11,key:'F24',code:'F24',windowsVirtualKeyCode:135});
  assert.equal(await ui('q(".keys").textContent'),'Ctrl+Alt+Shift+F24');
  if(process.env.APPSHOT_UI_CHECK)await page.screenshot({path:'dist/build/panel-long.png'});
  await page.keyboard.press('Enter');await page.waitForTimeout(40);
  assert.match(requests[1],/^[a-f0-9]{32} Ctrl\+Alt\+Shift\+F24 1$/);
  await ui('api.sync("Ctrl+Alt+Shift+F24",true);api.result("'+requests[1].split(' ')[0]+'",null)');
  await closed();
  await page.evaluate(()=>document.body.className='light');
  await open();assert.equal(await ui('q("#after").ariaChecked'),'true');
  if(process.env.APPSHOT_UI_CHECK)await page.screenshot({path:'dist/build/panel-light.png'});
  await click('record');await page.keyboard.down('ControlLeft');await page.keyboard.down('ControlRight');
  await page.keyboard.up('ControlRight');await page.keyboard.up('ControlLeft');
  assert.equal(await ui('q(".keys").textContent'),'左 Ctrl+右 Ctrl');
  await click('record');await ui('api.useCurrent()');
  assert.equal(await ui('q(".keys").textContent'),'Ctrl+Alt+Shift+F24');
  await click('reset');assert.equal(await ui('q("#current").ariaChecked'),'true');
  await click('cancel');await closed();
  await page.setViewportSize({width:305,height:440});
  await page.evaluate(()=>{const b=document.querySelector('section');b.style.cssText='top:4px;bottom:auto;width:80px;left:166px';});
  await open();p=await panel.boundingBox();a=await camera.boundingBox();
  assert.ok(p.x>=7&&p.x+p.width<=298&&p.y>=a.y+a.height&&p.y+p.height<=433);
  assert.equal(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  if(process.env.APPSHOT_UI_CHECK)await page.screenshot({path:'dist/build/panel-narrow.png'});
  await page.evaluate(()=>history.pushState({},'','/c/another'));await closed();
  await open();await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await closed();
  await open();await page.evaluate(()=>document.querySelector('section div').click());
  await page.locator('section div').click();await closed();
  assert.equal(await page.locator('section div').textContent(),'保留已有草稿');
  assert.equal(requests.length,2);
  assert.equal(await page.evaluate(()=>window.fallback),0);
  await open();await ui('api.dispose()');await closed();
  await page.evaluate(()=>window[Symbol.for('agy.appshot.ctrl.v1')].dispose());
  assert.deepEqual(errors,[]);
  console.log('PASS isolated popup, bounds, light dismiss, Esc, trusted input, hotkeys, rollback, save, draft, navigation and disposal');
}finally{await browser.close()}
