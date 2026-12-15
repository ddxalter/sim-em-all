// SIM ’EM ALL · 2026-12-15 JST · Codex (GPT-6)
import * as guitar from './engine.js';
const {params,frets}=guitar;
import {tuning,openShapes,barreShapes,barre} from './chords.js';
const $=id=>document.getElementById(id);
import {t} from './i18n.js';

export function handleKeyDown(e,base,press,cancel) {
  if (e.key==='Escape') {
    if (e.target===base) base.blur();
    cancel();
    return;
  }
  if (e.target===base) {
    if (e.key==='Enter') base.blur();
    if (e.code!=='Space') return;
  }
  const code=e.key==='Shift'?'Shift':e.code;
  if (!/^(Space|Shift|Digit[1-6]|Key[UJMXLSDFG])$/.test(code)) return;
  if (code==='Space') e.preventDefault();
  if (!e.repeat) press(code);
}

export function keyboard(audio,draw) {
  const enabled=()=>document.body.dataset.mode==='keyboard';
  const now=()=>performance.now()/1000;
  const last=Array(6).fill(-1);
  let generation=0, preset=null;
  let root={s:6,f:0};
  const isBarre=()=>Object.hasOwn(barreShapes,params.chordMode);
  const names=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'];
  function flash(s) {
    last[6-s]=now();
    const cell=$(s+'-'+frets[s]);
    if (!cell) return;
    clearTimeout(cell.timer);
    cell.classList.add('lit');
    cell.timer=setTimeout(()=>cell.classList.remove('lit'),140);
  }
  function show({string,fret}) {
    const midi=tuning[string-1]+fret;
    $('pitch').textContent=names[midi%12]+(Math.floor(midi/12)-1);
    $('detail').textContent=t("detail",{string,fret});
  }
  function controls() {
    $('mute').textContent=params.muteOn?t('palm'):'';
    $('palm').setAttribute('aria-pressed',params.muteOn);
    for(const b of document.querySelectorAll('[data-mode-input]'))
      b.setAttribute('aria-pressed',!preset && b.dataset.modeInput===params.chordMode);
    for(const b of $('openChords').querySelectorAll('button'))
      b.setAttribute('aria-pressed',b.textContent===preset);
    for(let s=1;s<=6;s++) {
      const muted=frets[s]===null;
      $('row'+s).textContent=s+(muted?' ×':'');
      $('row'+s).classList.toggle('muted',muted);
    }
    $('chug').textContent=t(params.light?'light':'heavy');
    for(const el of document.querySelectorAll('.held')) el.classList.remove('held');
    for(let s=1;s<=6;s++) $(s+'-'+frets[s])?.classList.add('held');
    draw();
  }
  async function gesture(fn) {
    const id=generation;
    if (!enabled() || !await audio.connect() || id!==generation || !enabled()) return;
    fn();
    controls();
  }
  function press(code,down=true) {
    gesture(()=>{
      const before={...frets};
      guitar.press(code,down);
      if (['Space','KeyU','KeyJ'].includes(code)) {
        for(let s=1;s<=6;s++) if(frets[s]!==null) flash(s);
      } else if (code.startsWith('Digit')) flash(7-Number(code.at(-1)));
      else if (/^Key[SDFG]$/.test(code)) {
        for(let s=1;s<=6;s++) if(before[s]!==frets[s]) flash(s);
      }
      if (code==='KeyX') $('technique').textContent=t('stopped');
    });
  }
  for(const [id,code] of Object.entries({strike:'Space',up:'KeyU',alt:'KeyJ',chug:'KeyL',palm:'KeyM',silence:'KeyX'}))
    $(id).onclick=()=>press(code);
  function flashShape() {
    for(let s=1;s<=6;s++) if(frets[s]!==null) flash(s);
  }
  function fret(s,f,legato=false) {
    gesture(()=>{
      if (!guitar.playFret(s,f,legato)) return;
      preset=null;
      if(!legato) {
        root={s,f};
        if(isBarre()) $('base').value=Math.min(20,f);
      }
      if(legato) flash(s);
      else {
        flashShape();
        if(!isBarre()) show({string:s,fret:f});
      }
    });
  }
  function pick(strings,down,x) {
    gesture(()=>{
      if(x!==undefined) {
        $('pick').value=Math.round(x);
        params.pluckPosMm=+$('pick').value;
      }
      for(const s of strings) if(frets[s]!==null) {
        guitar.pickString(s,down);
        flash(s);
      }
    });
  }
  function playBarre() {
    const base=Math.min(20,Math.max(0,Math.round(Number($('base').value))));
    $('base').value=base;
    if (!isBarre()) params.chordMode='E';
    const form=params.chordMode;
    root={s:form.startsWith('A')?5:6,f:base};
    preset=null;
    gesture(()=>{guitar.playShape(barre(form,base));flashShape();});
  }
  $('base').oninput=()=>{
    if($('base').value!=='' && $('base').validity.valid) playBarre();
  };
  $('base').onchange=()=>{
    if($('base').value==='' || !$('base').validity.valid) playBarre();
  };
  for(const b of document.querySelectorAll('[data-mode-input]')) {
    b.onclick=()=>{
      params.chordMode=b.dataset.modeInput;
      if(isBarre()) playBarre();
      else fret(root.s,root.f);
    };
  }
  for(const [name,shape] of Object.entries(openShapes)) {
    const b=document.createElement('button');
    b.textContent=name;
    b.title=shape.map(f=>f??'×').join(' · ');
    b.onclick=()=>gesture(()=>{
      preset=name;
      params.chordMode='single';
      const index=shape.findIndex(f=>f!==null);
      root={s:6-index,f:shape[index]};
      guitar.playShape(shape);
      flashShape();
    });
    $('openChords').append(b);
  }
  $('pick').oninput=()=>{params.pluckPosMm=+$('pick').value;};
  const neck = $('neck');
  function cell(tag,text) {
    const el = document.createElement(tag);
    el.textContent = text;
    neck.append(el);
    return el;
  }
  cell('span','');
  for (let f=0;f<=22;f++) cell('span',f);
  for (let s=1;s<=6;s++) {
    const button = cell('button',s);
    button.id='row'+s;
    button.title = t('pickString',{string:s,key:7-s});
    button.onclick = () => press('Digit'+(7-s));
    for (let f=0;f<=22;f++) {
      const el = cell('button','');
      el.id = s+'-'+f;
      el.setAttribute('aria-label',t("detail",{string:s,fret:f}));
      el.className = 'wire' + (f===0 ? ' open' : '');
      if ((s===3 && [3,5,7,9,15,17,19,21].includes(f)) || (f===12 && [2,5].includes(s))) el.classList.add('dot');
      el.style.setProperty('--gauge',(1+s*.6)+'px');
      const hit = e => fret(s,f,e.altKey);
      el.onpointerdown = e => { if (!e.button) hit(e); };
      el.onclick = e => { if (!e.detail) hit(e); };
    }
  }
  window.addEventListener('keydown',e=>{
    if (!enabled() || document.querySelector('dialog').open || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    handleKeyDown(e,$('base'),press,()=>{
      generation++;
      guitar.cancel();
      $('technique').textContent=t('stopped');
      controls();
    });
  });
  window.addEventListener('keyup',e=>{
    const code=e.key==='Shift'?'Shift':e.code;
    if (enabled() && audio.started() && /^(Shift|Key[SDFG])$/.test(code)) press(code,false);
  });
  window.addEventListener('blur',()=>{
    if (enabled()) { guitar.releaseKeys(); controls(); }
  });
  show({string:6,fret:0});
  controls();
  return {
    fret,pick,
    note(note) {show(note);$('technique').textContent=t('live');},
    reset() {
      generation++;
      last.fill(-1);
      $('technique').textContent=t('ready');
      controls();
    },
    frame() {
      return {t:now(),motion:audio.frames[0],
        state:last.map((t,i)=>({t,fret:frets[6-i]??-1}))};
    },
  };
}
