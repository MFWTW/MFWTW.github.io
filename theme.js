/* Theme boot happens before paint in the head; this is the interactive layer. */
(function(){
  'use strict';
  var root=document.documentElement;
  var button=document.getElementById('theme-toggle');
  var meta=document.querySelector('meta[name="theme-color"]');
  var media=window.matchMedia('(prefers-color-scheme: dark)');
  var key='mfwtw-theme',explicit=false;
  try{var stored=localStorage.getItem(key);explicit=stored==='dark'||stored==='light';}catch(_){}
  function apply(theme){
    root.dataset.theme=theme;
    var dark=theme==='dark';
    if(button){
      button.setAttribute('aria-pressed',String(dark));
      button.setAttribute('aria-label',dark?'切换到浅色模式':'切换到深色模式');
      button.title=dark?'切换到浅色模式':'切换到深色模式';
    }
    if(meta)meta.content=dark?'#090b12':'#fbf9f2';
    window.dispatchEvent(new CustomEvent('site-theme-change',{detail:{theme:theme}}));
  }
  if(button)button.addEventListener('click',function(){
    explicit=true;
    var theme=root.dataset.theme==='dark'?'light':'dark';
    try{localStorage.setItem(key,theme);}catch(_){}
    apply(theme);
  });
  function onSystem(){if(!explicit)apply(media.matches?'dark':'light');}
  if(media.addEventListener)media.addEventListener('change',onSystem);
  else if(media.addListener)media.addListener(onSystem);
  window.addEventListener('storage',function(event){
    if(event.key!==key&&event.key!==null)return;
    explicit=event.newValue==='dark'||event.newValue==='light';
    apply(explicit?event.newValue:(media.matches?'dark':'light'));
  });
  apply(root.dataset.theme==='dark'?'dark':'light');
}());
