// Real-browser theme regression: no dependencies, no publication, ephemeral HTTP server.
const fs=require('fs'),path=require('path'),os=require('os'),http=require('http');
const {spawn}=require('child_process'),assert=require('assert/strict');
const output=path.resolve(__dirname,'../theme-check');fs.mkdirSync(output,{recursive:true});
const server=http.createServer((req,res)=>{
  const name=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  const file=path.resolve(__dirname,'.'+(name==='/'?'/index.html':name));
  if(!file.startsWith(__dirname+path.sep)){res.writeHead(403).end();return;}
  fs.readFile(file,(error,data)=>{
    if(error){res.writeHead(404).end();return;}
    res.setHeader('Content-Type',({'html':'text/html; charset=utf-8','js':'text/javascript','css':'text/css','svg':'image/svg+xml'})[path.extname(file).slice(1)]||'application/octet-stream');res.end(data);
  });
});
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'mfwtw-theme-'));
const chrome=spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',[
  '--headless=new','--enable-unsafe-swiftshader','--no-first-run','--no-default-browser-check','--hide-scrollbars',
  '--remote-debugging-port=0','--user-data-dir='+profile,'about:blank'
],{stdio:'inherit'});
chrome.on('error',error=>console.error('Chrome launch error:',error));
chrome.on('exit',code=>{if(code)console.error('Chrome exit:',code);});
let socket;const pending=new Map(),errors=[],responses=[];let sequence=0;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/';
  const portFile=path.join(profile,'DevToolsActivePort');
  for(let n=0;!fs.existsSync(portFile)&&n<100;n++)await delay(100);
  assert(fs.existsSync(portFile),'Chrome DevTools did not start');
  const port=fs.readFileSync(portFile,'utf8').split('\n')[0];
  const tabs=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  socket=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  socket.onmessage=event=>{
    const message=JSON.parse(event.data);
    if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails);
    if(message.method==='Network.responseReceived'&&message.params.response.status>=400)responses.push(message.params.response.url);
    const p=pending.get(message.id);if(p){pending.delete(message.id);message.error?p.reject(message.error):p.resolve(message.result);}
  };
  const call=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
  const evaluate=async expression=>{const r=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
  await call('Runtime.enable');await call('Page.enable');await call('Network.enable');
  await call('Page.addScriptToEvaluateOnNewDocument',{source:`window.__frames=new Set();window.__paint={};const raf=window.requestAnimationFrame.bind(window),caf=window.cancelAnimationFrame.bind(window);window.requestAnimationFrame=cb=>{let id=raf(t=>{__frames.delete(id);cb(t);});__frames.add(id);return id;};window.cancelAnimationFrame=id=>{__frames.delete(id);caf(id);};const paint=CanvasRenderingContext2D.prototype.drawImage;CanvasRenderingContext2D.prototype.drawImage=function(...args){if(this.canvas.id)__paint[this.canvas.id]=(__paint[this.canvas.id]||0)+1;return paint.apply(this,args);};`});
  const media=async(dark,reduced)=>{
    await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:dark?'dark':'light'},{name:'prefers-reduced-motion',value:reduced?'reduce':'no-preference'}]});
    // MediaQueryList change events are delivered by the rendering lifecycle, not
    // synchronously with CDP's response. Drain two frames instead of racing a timer.
    await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  };
  const viewport=async(width,height)=>call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
  const navigate=async()=>{await call('Page.navigate',{url});for(let i=0;i<150;i++){await delay(50);if(await evaluate("document.readyState==='complete'&&!!document.getElementById('theme-toggle')"))return;}throw Error('Page timed out');};
  const state=()=>evaluate(`(()=>{const group=document.querySelector('.vortex-art');return{theme:document.documentElement.dataset.theme,pressed:document.getElementById('theme-toggle').getAttribute('aria-pressed'),label:document.getElementById('theme-toggle').getAttribute('aria-label'),meta:document.querySelector('meta[name="theme-color"]').content,artwork:{filter:getComputedStyle(group).filter,pageFilters:[document.documentElement,document.body,document.querySelector('.stage')].map(n=>getComputedStyle(n).filter),grouped:['cosmos','flow'].every(id=>document.getElementById(id).parentElement===group),separateStars:document.getElementById('stardust').parentElement!==group,canvases:['cosmos','flow'].map(id=>{const c=document.getElementById(id),style=getComputedStyle(c),rect=c.getBoundingClientRect();return{id,visible:style.display!=='none'&&style.visibility==='visible'&&rect.width>0&&rect.height>0,width:c.width,height:c.height};}),obsolete:!!document.getElementById('night-orbits')||!!document.querySelector('script[src*="night-orbits"]')},overflow:document.documentElement.scrollWidth>innerWidth,frames:__frames.size,paint:{...__paint}};})()`);
  const assertArtwork=(s,dark)=>{assert(s.artwork.grouped&&s.artwork.separateStars,'only the shared cosmos/flow composition is grouped');assert.equal(s.artwork.obsolete,false,'no independent night renderer');assert.deepEqual(s.artwork.pageFilters,['none','none','none'],'no page-wide/stage filter');assert(s.artwork.canvases.every(c=>c.visible&&c.width>0&&c.height>0),'both shared canvases are visible and sized');if(dark)assert.notEqual(s.artwork.filter,'none','dark palette filters the shared group');else assert.equal(s.artwork.filter,'none','light uses the original palette');};
  const shot=async name=>{const s=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});fs.writeFileSync(path.join(output,name+'.png'),Buffer.from(s.data,'base64'));};
  const click=async()=>{await evaluate("document.getElementById('theme-toggle').click()");await delay(150);};
  await viewport(1600,1000);await media(false,true);await navigate();
  let s=await state();assert.equal(s.theme,'light');assert.equal(s.frames,0);assertArtwork(s,false);await shot('desktop-light');
  // Keep the actual nodes and every raw pixel in page memory. CSS filters must
  // change the presentation only, not replace, clear, resize, or redraw a canvas.
  const rawBefore=await evaluate(`(()=>{window.__readRaw=c=>{const ctx=c.getContext('2d');if(ctx)return new Uint8Array(ctx.getImageData(0,0,c.width,c.height).data);const gl=c.getContext('webgl');if(!gl)throw Error('Missing shared flow WebGL context');const pixels=new Uint8Array(c.width*c.height*4);gl.readPixels(0,0,c.width,c.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);return pixels;};window.__sharedBefore=['cosmos','flow'].map(id=>{const node=document.getElementById(id);return{node,width:node.width,height:node.height,pixels:__readRaw(node)};});const pixels=__sharedBefore[0].pixels;return{bytes:__sharedBefore.map(s=>s.pixels.length),nonuniform:pixels.some((value,index)=>index%4!==3&&value!==pixels[index%4])};})()`);
  assert(rawBefore.nonuniform,'pixel comparison covers the actual pencil drawing, not an empty canvas');
  const lightPaint=s.paint;await click();s=await state();assert.equal(s.theme,'dark');assert.equal(s.pressed,'true');assert.equal(s.meta,'#090b12');assert.equal(s.frames,0);assert(!s.overflow);assertArtwork(s,true);
  const rawAfter=await evaluate(`__sharedBefore.map(before=>{const node=document.getElementById(before.node.id),pixels=__readRaw(node);return{id:node.id,sameNode:node===before.node,sameSize:node.width===before.width&&node.height===before.height,equalPixels:pixels.length===before.pixels.length&&pixels.every((value,index)=>value===before.pixels[index])};})`);
  for(const canvas of rawAfter){assert(canvas.sameNode,'same '+canvas.id+' canvas survives toggle');assert(canvas.sameSize,'same '+canvas.id+' backing store dimensions');assert(canvas.equalPixels,'raw '+canvas.id+' pixels are unchanged by CSS-only theme switching');}
  assert.deepEqual(s.paint,lightPaint,'reduced-motion toggle does not repaint the shared canvas');await shot('desktop-dark');
  const staticPaint=s.paint;await delay(250);assert.deepEqual((await state()).paint,staticPaint,'reduced motion must not repaint');
  await navigate();assert.equal((await state()).theme,'dark','explicit theme survives reload');
  await media(false,false);await delay(400);s=await state();assert.equal(s.frames,1,'one shared renderer loops in dark');assertArtwork(s,true);const darkPaint=s.paint.cosmos||0;await delay(200);s=await state();assert((s.paint.cosmos||0)>darkPaint,'the existing cosmos renderer animates in dark too');
  await evaluate("scrollTo({top:innerHeight+500,behavior:'instant'})");await delay(400);s=await state();assert.equal(s.frames,0,'shared dark RAF pauses offscreen');const offscreenPaint=s.paint;await delay(200);assert.deepEqual((await state()).paint,offscreenPaint,'offscreen shared canvas does not repaint');await shot('desktop-dark-content');
  await evaluate("scrollTo({top:0,behavior:'instant'})");await delay(300);assert.equal((await state()).frames,1);await evaluate("window.__movingNodes=['cosmos','flow'].map(id=>document.getElementById(id))");await click();s=await state();assert.equal(s.theme,'light');assert.equal(s.frames,1,'one shared renderer loops in light');assertArtwork(s,false);assert(await evaluate("__movingNodes.every(node=>document.getElementById(node.id)===node)"),'animated theme switches preserve canvas identity');const lightCount=s.paint.cosmos||0;await delay(200);assert((await state()).paint.cosmos>lightCount,'same cosmos renderer continues in light');
  await evaluate("scrollTo({top:innerHeight+500,behavior:'instant'})");await delay(400);assert.equal((await state()).frames,0,'shared light RAF pauses offscreen');await evaluate("scrollTo({top:0,behavior:'instant'})");await delay(300);assert.equal((await state()).frames,1,'shared light RAF resumes onscreen');
  await media(true,true);assert.equal((await state()).theme,'light','explicit light wins over system dark');
  await evaluate("localStorage.removeItem('mfwtw-theme')");await navigate();assert.equal((await state()).theme,'dark','system dark used with no preference');
  await media(false,true);assert.equal((await state()).theme,'light','unselected theme follows live system preference');
  await evaluate("dispatchEvent(new StorageEvent('storage',{key:'unrelated',newValue:'dark'}))");assert.equal((await state()).theme,'light','unrelated storage key is ignored');
  await evaluate("dispatchEvent(new StorageEvent('storage',{key:'mfwtw-theme',newValue:'dark'}))");assert.equal((await state()).theme,'dark','theme storage event synchronizes tabs');
  await evaluate("dispatchEvent(new StorageEvent('storage',{key:null,newValue:null}))");assert.equal((await state()).theme,'light','storage clear returns to the system preference');
  const sizes=[[375,812],[320,740],[768,1024],[1024,768]];
  for(const [width,height] of sizes){
    await viewport(width,height);await media(false,true);await navigate();
    if((await state()).theme!=='light')await click();s=await state();assert(!s.overflow);assertArtwork(s,false);await shot(width+'-light');
    await click();s=await state();assert(!s.overflow);assert.equal(s.frames,0);assertArtwork(s,true);await shot(width+'-dark');
    const overlap=await evaluate(`(()=>{const a=document.getElementById('theme-toggle').getBoundingClientRect(),b=document.querySelector('nav').getBoundingClientRect();return a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;})()`);assert(!overlap,'navigation does not overlap switch at '+width);
  }
  // Keyboard activation uses the native button, with a visible focus affordance.
  await evaluate("document.getElementById('theme-toggle').focus()");await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Enter',code:'Enter',text:'\r',windowsVirtualKeyCode:13});await call('Input.dispatchKeyEvent',{type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});await delay(150);assert.equal((await state()).theme,'light','Enter activates the theme button');
  // Storage denial must not prevent manual switching or throw at boot.
  const denied=await call('Page.addScriptToEvaluateOnNewDocument',{source:`Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Storage denied','SecurityError');}});`});
  await viewport(1600,1000);await media(true,true);await navigate();assert.equal((await state()).theme,'dark');await click();assert.equal((await state()).theme,'light');await call('Page.removeScriptToEvaluateOnNewDocument',{identifier:denied.identifier});
  await call('Emulation.setScriptExecutionDisabled',{value:true});await navigate();await shot('no-js');assert.equal(await evaluate("getComputedStyle(document.getElementById('theme-toggle')).display"),'none');await call('Emulation.setScriptExecutionDisabled',{value:false});
  assert.deepEqual(errors,[],'no browser exceptions');assert.deepEqual(responses.filter(x=>!x.endsWith('/favicon.ico')),[],'no missing resources');
  const report={passed:true,viewports:[1600,...sizes.map(s=>s[0])],checks:['shared light/dark pencil composition','same canvas identity','unchanged raw reduced-motion pixels','group-only palette filter','both canvases visible in dark','persistence','system preference','storage key/events','keyboard','storage denial','no JavaScript','reduced motion','one active shared animation in both themes','offscreen pause in both themes','mobile navigation'],rawPixels:{bytes:rawBefore.bytes,canvases:rawAfter},screenshots:output};
  fs.writeFileSync(path.join(output,'results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));await call('Browser.close');
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>{if(socket)socket.close();chrome.kill();server.close();});
