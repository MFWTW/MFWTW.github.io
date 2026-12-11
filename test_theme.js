const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict');
const source=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const html=source('index.html'),css=source('theme.css'),workflow=source('.github/workflows/pages.yml');
assert(html.includes('data-theme-boot')&&html.includes('id="theme-toggle"')&&html.includes('href="theme.css"'));
for(const file of ['theme.css','theme.js'])assert(workflow.includes(file),'deployment stages '+file);
assert(!workflow.includes('night-orbits.js'),'deployment excludes obsolete night renderer');
assert(!/night-orbits/.test(html+css),'no independent night canvas, script, or CSS');
const group=html.match(/<div\b(?=[^>]*class="[^"]*\bvortex-art\b[^"]*")(?=[^>]*aria-hidden="true")[^>]*>([\s\S]*?)<\/div>/);
assert(group,'shared artwork has an aria-hidden wrapper');
assert.match(group[1],/^\s*<canvas\b[^>]*id="cosmos"[^>]*><\/canvas>\s*<canvas\b[^>]*id="flow"[^>]*><\/canvas>\s*$/,'only cosmos and flow belong to the filtered composition');
assert(!group[1].includes('stardust'),'stardust stays outside the artwork group');
const styles=html.match(/<style>([\s\S]*?)<\/style>/)[1]+'\n'+css;
const rules=[...styles.replace(/\/\*[\s\S]*?\*\//g,'').matchAll(/([^{}]+)\{([^{}]*)\}/g)];
const groupRule=rules.find(([,selector,body])=>selector.trim()==='.vortex-art'&&/position\s*:\s*absolute/.test(body));
assert(groupRule,'shared artwork is absolutely positioned');
for(const declaration of [/inset\s*:\s*0(?:[;\s]|$)/,/z-index\s*:\s*0(?:[;\s]|$)/,/isolation\s*:\s*isolate/])assert.match(groupRule[2],declaration);
assert(rules.some(([,selector,body])=>selector.includes('[data-theme="dark"]')&&selector.trim().endsWith('.vortex-art')&&/filter\s*:\s*invert\(1\)\s+hue-rotate\(180deg\)\s+saturate\(\.65\)\s+brightness\(1\.15\)/.test(body)),'dark mode filters the existing composition as one group');
for(const [,selector,body] of rules){
  if(!/(?:^|;)\s*filter\s*:/.test(body))continue;
  for(const item of selector.split(','))assert(!/(?:^|\s)(?:html|body|:root|\.stage)(?:\[[^\]]*\])?\s*$/.test(item.trim()),'never filter the whole page/stage: '+item.trim());
}
function themeCase(saved,system=false,deny=false){
  const root={dataset:{theme:saved|| (system?'dark':'light')}},attributes={},handlers={},events=[],media={matches:system,addEventListener:(n,fn)=>media.change=fn};
  const button={setAttribute:(k,v)=>attributes[k]=v,addEventListener:(n,fn)=>button.click=fn};
  const meta={};let value=saved;
  const window={matchMedia:()=>media,addEventListener:(n,fn)=>handlers[n]=fn,dispatchEvent:e=>events.push(e)};
  const sandbox={window,document:{documentElement:root,getElementById:()=>button,querySelector:()=>meta},CustomEvent:function(type,init){this.type=type;this.detail=init.detail;}};
  Object.defineProperty(sandbox,'localStorage',{get(){if(deny)throw Error('Storage denied');return{getItem:()=>value,setItem:(k,v)=>{assert.equal(k,'mfwtw-theme');value=v;}};}});
  vm.runInNewContext(source('theme.js'),sandbox);
  return{root,attributes,button,meta,media,handlers,events,value:()=>value};
}
let t=themeCase('dark');assert.equal(t.attributes['aria-pressed'],'true');assert.equal(t.meta.content,'#090b12');t.button.click();assert.equal(t.value(),'light');assert.equal(t.root.dataset.theme,'light');assert.equal(t.attributes['aria-label'],'切换到深色模式');
t.media.matches=true;t.media.change();assert.equal(t.root.dataset.theme,'light');t.handlers.storage({key:'unrelated',newValue:'dark'});assert.equal(t.root.dataset.theme,'light');t.handlers.storage({key:'mfwtw-theme',newValue:'dark'});assert.equal(t.root.dataset.theme,'dark');t.handlers.storage({key:null,newValue:null});assert.equal(t.root.dataset.theme,'dark');t.media.matches=false;t.media.change();assert.equal(t.root.dataset.theme,'light');
t=themeCase(null,true,true);t.button.click();assert.equal(t.root.dataset.theme,'light');assert.equal(t.events.length,2);
t=themeCase(null,false);t.media.matches=true;t.media.change();assert.equal(t.root.dataset.theme,'dark','no explicit preference follows system changes');
const script=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes("var cv=document.getElementById('cosmos')"));
assert(script,'main shared renderer exists');
assert(!/isNight|site-theme-change/.test(script),'main renderer is theme-agnostic: switching is CSS-only');
function sharedCase(theme='light',reduced=false,withObserver=true){
  const handlers={},queue=new Map(),contexts=[];let id=0,observer=null;
  const root={dataset:{theme}},motion={matches:reduced,addEventListener:(n,fn)=>motion.change=fn};
  const stage={getBoundingClientRect:()=>({width:1600,height:1000,top:0,bottom:1000})};
  function canvas(){
    const gradient={addColorStop(){}},ctx={};
    for(const method of ['setTransform','fillRect','save','restore','translate','scale','rotate','clip','beginPath','arc','ellipse','moveTo','lineTo','closePath','fill','stroke','drawImage','clearRect'])ctx[method]=()=>{};
    ctx.createLinearGradient=ctx.createRadialGradient=()=>gradient;
    const c={width:0,height:0,style:{},getContext:type=>type==='2d'?ctx:null,getBoundingClientRect:stage.getBoundingClientRect,closest:()=>stage};
    contexts.push(ctx);return c;
  }
  const cosmos=canvas(),flow=canvas(),stars=canvas();
  const doc={hidden:false,documentElement:root,getElementById:name=>name==='cosmos'?cosmos:name==='flow'?flow:name==='top'?stage:stars,querySelector:()=>stage,createElement:canvas,addEventListener:(n,fn)=>handlers[n]=fn};
  const win={devicePixelRatio:1,innerWidth:1600,innerHeight:1000,matchMedia:()=>motion,addEventListener:(n,fn)=>handlers[n]=fn};
  const raf=fn=>{queue.set(++id,fn);return id;},caf=n=>queue.delete(n);
  const sandbox={window:win,document:doc,Math,console,requestAnimationFrame:raf,cancelAnimationFrame:caf};
  if(withObserver){
    const IO=function(callback){observer={callback,observed:[],observe(target){this.observed.push(target);},disconnect(){}};return observer;};
    sandbox.IntersectionObserver=win.IntersectionObserver=IO;
  }
  const expose=`window.__scene={state:function(){return{spin:spin,time:time,strokes:strokes,core:core,rings:rings,layer:layerA,staticLayer:sLayer,ready:lReady};}};`;
  const instrumented=script.replace('function draw(){','function draw(){window.__draws=(window.__draws||0)+1;').replace('\n})();','\n'+expose+'\n})();');
  vm.runInNewContext(instrumented,sandbox);
  const tick=ts=>{const callbacks=[...queue.values()];queue.clear();callbacks.forEach(fn=>fn(ts));};
  return{root,doc,motion,handlers,queue,tick,cosmos,flow,state:()=>win.__scene.state(),draws:()=>win.__draws||0,observer:()=>observer,theme(next){root.dataset.theme=next;if(handlers['site-theme-change'])handlers['site-theme-change']({detail:{theme:next}});}};
}
for(const initialTheme of ['light','dark']){
  const s=sharedCase(initialTheme);assert.equal(s.draws(),1,'one initial frame in '+initialTheme);assert.equal(s.queue.size,1,'one shared RAF in '+initialTheme);assert(s.state().ready,'initial projected snapshot is ready');
  s.tick(16);s.tick(32);const before=s.state(),draws=s.draws(),queued=[...s.queue.keys()];
  s.theme(initialTheme==='light'?'dark':'light');assert.equal(s.draws(),draws,'CSS-only toggle does not repaint synchronously');assert.deepEqual([...s.queue.keys()],queued,'toggle preserves the existing pending RAF');
  let after=s.state();assert.equal(after.spin,before.spin,'switch must not reset phase');assert.equal(after.time,before.time,'switch must not reset elapsed time');
  s.tick(48);after=s.state();assert(after.spin>before.spin&&after.time>before.time,'same motion continues across theme toggle');
  for(const key of ['strokes','core','rings','layer','staticLayer'])assert.equal(after[key],before[key],'theme switch retains '+key+' canvas/geometry memory');
  assert.equal(s.draws(),draws+1);assert.equal(s.queue.size,1,'no second renderer starts');
  s.doc.hidden=true;s.handlers.visibilitychange();assert.equal(s.queue.size,0);const paused=s.draws();s.tick(64);assert.equal(s.draws(),paused,'document.hidden pauses rendering');
  s.doc.hidden=false;s.handlers.visibilitychange();assert.equal(s.queue.size,1,'foreground resumes shared renderer');
  s.motion.matches=true;s.motion.change();assert.equal(s.queue.size,0);const still=s.draws();s.tick(80);assert.equal(s.draws(),still,'reduced motion never loops');
  s.theme(initialTheme);assert.equal(s.draws(),still,'reduced-motion theme toggle leaves raw canvas unchanged');
  s.motion.matches=false;s.motion.change();assert.equal(s.queue.size,1);
  const observer=s.observer();assert(observer&&observer.observed.length,'main renderer observes artwork visibility');
  observer.callback([{isIntersecting:false,target:observer.observed[0]}]);assert.equal(s.queue.size,0,'offscreen artwork pauses');
  s.doc.hidden=true;s.handlers.visibilitychange();s.doc.hidden=false;s.handlers.visibilitychange();s.motion.matches=true;s.motion.change();s.motion.matches=false;s.motion.change();assert.equal(s.queue.size,0,'visibility/motion changes cannot restart offscreen rendering');
  const offscreen=s.draws();s.tick(96);assert.equal(s.draws(),offscreen,'offscreen artwork has no recurring paints');
  observer.callback([{isIntersecting:true,target:observer.observed[0]}]);assert.equal(s.queue.size,1,'onscreen artwork resumes');
  observer.callback([{isIntersecting:true,target:observer.observed[0]}]);assert.equal(s.queue.size,1,'repeated observer events never duplicate RAF');
}
for(const theme of ['light','dark']){
  const s=sharedCase(theme,true,false);assert.equal(s.draws(),1,'one static frame in '+theme);assert.equal(s.queue.size,0,'reduced-motion startup never loops');s.motion.matches=false;s.motion.change();assert.equal(s.queue.size,1,'renderer works without IntersectionObserver');
}
console.log('Theme: shared artwork/filter scope, obsolete asset removal, deployment allowlist, persistence/system/storage/denial; shared renderer: dark+light, preserved geometry/phase, one RAF, hidden/reduced/offscreen pause, no-observer fallback — passed.');
