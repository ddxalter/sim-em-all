import {sample} from './displacement.js';
import {language,localizePage,t as label} from '../i18n.js';
import {hitTest,crossedStrings} from '../picking.js';
import {keyboard} from '../studio.js';
import * as guitar from '../engine.js';
import {createRig} from './audio.js';
// SIM 'EM ALL · 2026-12-15 01:55 JST · Codex (GPT-6)
'use strict';
(() => {
  const live = () => document.body.dataset.mode === 'keyboard';
  const $ = id => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
  const pressed = el => el.getAttribute('aria-pressed') === 'true';
  const flip = el => {
    el.setAttribute('aria-pressed', !pressed(el));
    return pressed(el);
  };
  localizePage(document);
  $('overview').href=language+'/';
  $('theory').href=language+'/theory.html';
  const otherLanguage=language==='ja'?'en':'ja';
  $('lang').hreflang=otherLanguage;
  $('lang').lang=otherLanguage;
  const notice = $('notice'), dialog = document.querySelector('dialog');
  $('about').onclick = () => dialog.showModal();
  dialog.onclick = e => { if (e.target === dialog) {
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
  }};
  const report = text => {
    notice.textContent = text;
    notice.hidden = false;
  };
  async function asset(file) {
    const response = await fetch(new URL('media/'+file,import.meta.url));
    if (!response.ok) throw Error(file);
    return new Uint8Array(await response.arrayBuffer());
  }
  const json = async file => JSON.parse(new TextDecoder().decode(await asset(file)));

  function transport(song, draw, onNote) {
    const {duration} = song;
    let ctx, rig, ready, profile, keysNode, buffer, paths, revision=0;
    let vibrating=false, waiting=false, runId=0, resume=false;
    let anchor=0, rate=1, loop=false, take='both', voice=false;
    const frames=[new Float32Array(384),new Float32Array(384)];
    const cache=[[],[]];
    const params = {amp:true, cab:true};
    const configure = changes => {
      Object.assign(params, changes);
      rig?.set(params);
    };
    const position = () => anchor;
    const button = $('toggle');
    function sync() {
      button.title = label(voice?'pause':'play');
      button.setAttribute('aria-label', button.title);
      button.setAttribute('aria-busy',String(voice && waiting));
      button.querySelector('use').setAttribute('href', voice ? '#pause' : '#play');
      draw();
    }
    function route() {
      if (!paths) return;
      for (const {side,channel,gain} of paths) {
        const mono = take === (side ? 'R' : 'L');
        gain.gain.setTargetAtTime(mono || (take==='both' && channel===side) ? 1 : 0,ctx.currentTime,.005);
      }
    }
    function keyboardNode() {
      if(keysNode) return;
      const processorOptions=guitar.configure(profile);
      keysNode=new AudioWorkletNode(ctx,'guitar-processor',{
        numberOfInputs:0,outputChannelCount:[1],processorOptions
      });
      keysNode.connect(rig.input);
      keysNode.port.onmessage=({data:m})=>{
        if(!live() || m.type!=='snapshot' || (!m.voices && !vibrating)) return;
        vibrating=m.voices>0;
        sample(song,frames[0],m.strings);
        draw();
      };
      keysNode.onprocessorerror=()=>report(label('processorError'));
      guitar.attach(ctx,keysNode,onNote);
    }
    function prepare() {
      if(buffer) return;
      const length=Math.round(duration*ctx.sampleRate);
      const lead=Math.round(2*ctx.sampleRate);
      buffer=new AudioWorkletNode(ctx,'score-buffer',{
        numberOfInputs:0,outputChannelCount:[2],processorOptions:{length,lead}
      });
      const split=ctx.createChannelSplitter(2), merger=ctx.createChannelMerger(2);
      buffer.connect(split);
      merger.connect(rig.input);
      paths=[];
      const workers=[];
      function fail() {
        workers.forEach(w=>w.terminate());
        buffer?.disconnect();
        merger.disconnect();
        buffer=paths=null;
        resume=false;
        cache.forEach(row=>row.length=0);
        stop();
        report(label('processorError'));
      }
      buffer.onprocessorerror=fail;
      buffer.port.onmessage=({data:m})=>{
        if(!voice || m.runId!==runId) return;
        if(waiting!==m.waiting) {
          waiting=m.waiting;
          button.setAttribute('aria-busy',String(waiting));
        }
        anchor=m.cursor/ctx.sampleRate;
        if(m.type==='end') {
          anchor=duration;
          voice=resume=false;
          frames.forEach(a=>a.fill(0));
          sync();
        } else {
          readFrames(m.cursor);
          draw();
        }
      };
      for(const side of [0,1]) {
        for(const channel of [0,1]) {
          const gain=ctx.createGain();
          gain.gain.value=0;
          split.connect(gain,side).connect(merger,0,channel);
          paths.push({side,channel,gain});
        }
        const worker=new Worker(new URL('./render.js',import.meta.url),{type:'module'});
        workers.push(worker);
        worker.onerror=fail;
        worker.onmessage=({data:{start,pcm,frames:batch,stride,done}})=>{
          cache[side].push(...batch);
          frameStride=stride;
          buffer.port.postMessage({side,start,pcm},[pcm.buffer]);
          if(done) worker.terminate();
        };
        worker.postMessage({profile,song,side,rate:ctx.sampleRate});
      }
      route();
    }
    let frameStride=1;
    function readFrames(cursor) {
      const index=Math.floor(cursor/frameStride)-1;
      frames.forEach((frame,side)=>{
        const values=cache[side][index];
        if(values) frame.set(values);
        else frame.fill(0);
      });
    }
    async function initialize() {
      [profile]=await Promise.all([
        fetch(new URL('../instrument.json',import.meta.url)).then(r=>r.json()),
        ctx.audioWorklet.addModule(new URL('../synth.js',import.meta.url)),
        ctx.audioWorklet.addModule(new URL('./buffer.js',import.meta.url))
      ]);
      rig=createRig(ctx);
      rig.set(params);
    }
    function changeMode() {
      revision++;
      scrubbing=vibrating=false;
      stop();
      if(keysNode) {
        guitar.cancel();
        keysNode.port.postMessage({type:'transport',rate:1,paused:!live(),loop:false});
      }
      frames.forEach(a=>a.fill(0));
      if(!live() && buffer) readFrames(anchor*ctx.sampleRate);
    }
    function update(start) {
      buffer?.port.postMessage({runId:++runId,rate,loop,paused:!voice,start});
    }
    function stop() {
      voice=false;
      update();
      sync();
    }
    function start() {
      if (live()) return;
      if (anchor >= duration) {anchor=0;resume=false;}
      prepare();
      voice=waiting=true;
      update(resume?undefined:Math.round(anchor*ctx.sampleRate));
      resume=true;
      sync();
    }
    async function connect() {
      try {
        ctx ??= new AudioContext({sampleRate:44100,latencyHint:'interactive'});
        const running=ctx.resume();
        ready ??= initialize().catch(e=>{ready=null;throw e;});
        await Promise.all([ready,running]);
        if(live()) keyboardNode();
        return true;
      } catch(e) {
        report(label('audioError'));
        return false;
      }
    }
    async function toggle() {
      if (voice) return stop();
      if (button.disabled || live()) return;
      button.disabled=true;
      const id=revision;
      if (await connect() && id===revision) start();
      button.disabled=false;
    }
    function seek(seconds) {
      resume=false;
      anchor=clamp(seconds,0,duration);
      if(buffer) readFrames(anchor*ctx.sampleRate);
      if (voice && anchor<duration) start();
      else stop();
    }
    button.onclick=toggle;
    $('start').onclick=()=>seek(0);
    $('loop').onclick=()=>{loop=flip($('loop'));update();};
    $('speed').onchange=e=>{rate=Number(e.target.value);update();};
    $('take').onchange=e=>{take=e.target.value;route();sync();};
    const seekbar = $('seek');
    seekbar.max = duration;
    let scrubbing = false;
    seekbar.onpointerdown = () => {
      if (voice) {scrubbing = true; stop(); sync();}
    };
    const finish = () => {
      if (!scrubbing) return;
      scrubbing = false;
      if (anchor < duration) start();
      sync();
    };
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    seekbar.oninput = () => seek(Number(seekbar.value));
    seekbar.onkeydown = e => {
      if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        seek(position() + (['ArrowDown','ArrowLeft'].includes(e.key) ? -.01 : .01));
      }
    };
    document.addEventListener('keydown', e => {
      if (live() || e.code !== 'Space' || e.repeat || dialog.open || e.target.closest('select')) return;
      e.preventDefault();
      toggle();
    });
    return {connect,changeMode,started:()=>!!ready,position, seek, configure, frames, buffering:()=>voice && waiting, playing:() => !!voice, take:() => take};
  }

  function controls(audio) {
    for (const id of ['amp', 'cab']) {
      $(id).onclick = () => audio.configure({[id]: flip($(id))});
    }
    for (const id of ['gain','tone','level']) {
      const input = $(id), dial = input.parentElement, output = dial.nextElementSibling.querySelector('output');
      dial.append(document.createElement('i'));
      const set = n => {
        input.value = clamp(Math.round(n), 0, 100);
        const value = Number(input.value);
        output.value = (value / 10).toFixed(1);
        input.setAttribute('aria-valuetext', output.value);
        dial.style.setProperty('--value', value * 2.7 + 'deg');
        audio.configure({[id]: value / 100});
      };
      let drag;
      input.oninput = () => set(input.value);
      input.onpointerdown = e => {
        e.preventDefault();
        input.focus({preventScroll:true});
        input.setPointerCapture(e.pointerId);
        drag = {x:e.clientX, y:e.clientY, value:Number(input.value)};
      };
      input.onpointermove = e => {
        if (!drag) return;
        set(drag.value + (drag.y - e.clientY + e.clientX - drag.x) * (e.shiftKey ? .15 : .7));
      };
      input.onlostpointercapture = () => { drag = null; };
      input.ondblclick = () => set(input.defaultValue);
      set(input.value);
    }
  }

  // The timeline shows picking gestures, including those not yet synthesized.
  function waveform(song) {
    const canvas = $('waveform'), g = canvas.getContext('2d');
    let bars, selection, w, h;
    return (at, take) => {
      const width = canvas.clientWidth, height = canvas.clientHeight;
      if (!width || !height) return;
      if (width !== w || height !== h || selection !== take) {
        w = width; h = height; selection = take;
        const dpr = Math.min(2, devicePixelRatio);
        canvas.width = Math.round(w*dpr);
        canvas.height = Math.round(h*dpr);
        g.setTransform(dpr,0,0,dpr,0,0);
        const n = Math.ceil(w / (w < 450 ? 2.5 : 3.5));
        bars = new Float32Array(n);
        for (const [side,track] of song.tracks.entries()) {
          if (take === (side ? 'L' : 'R')) continue;
          for (const stroke of track.strokes) for (const p of stroke.picks) {
            const j=Math.floor(p.touch*n/song.duration);
            bars[j]=Math.max(bars[j],Math.min(1,p.depth/2));
          }
          for (const pull of track.pulls) bars[Math.floor(pull.t*n/song.duration)]=.35;
        }
      }
      g.clearRect(0,0,w,h);
      g.fillStyle = '#ffffff20';
      for (let i=1;i<10;i++) g.fillRect(Math.round(i*w/10),0,1,h);
      const step = w/bars.length;
      for (let i=0;i<bars.length;i++) {
        const size = Math.max(2, Math.sqrt(bars[i])*h);
        g.fillStyle = i/bars.length < at ? '#ff8248' : '#97a5b1';
        g.fillRect(i*step,(h-size)/2,step*.66,size);
      }
      canvas.parentElement.style.setProperty('--at', at * 100 + '%');
    };
  }

  function camera(canvas, draw, keys) {
    const views = {
      full: {center:[289,-46,0], eye:[.16,-.34,1], width:1075,height:426,roll:.106},
      right: {center:[85,4,8], eye:[.94,.3,.55], width:312,height:200,roll:.07},
      left: {center:[515,-14,5], eye:[.17,-.31,1], width:343,height:206,roll:.06},
      strings: {center:[163,1,4], eye:[.16,.57,1], width:342,height:140,roll:.055,hideHands:true,magnify:6}
    };
    let current = 'full', params, drag;
    function reset() {
      $('targetNote').hidden=true;
      params = {...views[current],zoom:1,yaw:0,tilt:0};
      draw();
    }
    for (const button of document.querySelectorAll('[data-view]')) {
      button.onclick = () => {
        current = button.dataset.view;
        $('stage').dataset.camera = current;
        for (const other of document.querySelectorAll('[data-view]')) other.setAttribute('aria-pressed', button === other);
        $('hint').textContent = label(current==='strings'?'magnify':live()?'drag':'rotate');
        $('hint').classList.toggle('accent', current === 'strings');
        reset();
      };
    }
    function zoom(by) {
      params.zoom = clamp(params.zoom * by, .65, 4);
      draw();
    }
    function move(yaw,tilt) {
      params.yaw = clamp(yaw,-1.35,1.35);
      params.tilt = clamp(tilt,-1.32,1.32);
      draw();
    }
    $('in').onclick = () => zoom(1.22);
    $('out').onclick = () => zoom(1/1.22);
    $('home').onclick = reset;
    canvas.onwheel = e => {
      if (e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      zoom(Math.exp(-clamp(e.deltaY,-120,120)*.0019));
    };
    let projection;
    const hover=$('targetNote');
    function preview(point,e) {
      hover.hidden=!point?.inside;
      if(hover.hidden) return;
      const r=canvas.getBoundingClientRect();
      const pos=point.fret===null?(guitar.frets[point.s]===null?'×':label('pick')):point.fret+' F';
      hover.textContent=label('hover',{string:point.s,position:pos});
      hover.style.left=clamp(e.clientX-r.left,58,r.width-58)+'px';
      hover.style.top=Math.max(36,e.clientY-r.top)+'px';
    }
    canvas.onpointerleave=()=>{hover.hidden=true;};

    const hit=e=>live() && projection && hitTest(projection,canvas.getBoundingClientRect(),
      e.clientX,e.clientY,GuitarMotion,guitar.frets);
    canvas.onpointerdown=e=>{
      if (drag || e.button!==0) return;
      const point=hit(e);
      hover.hidden=true;
      canvas.setPointerCapture(e.pointerId);
      if(point?.inside) {
        const {s,fret,x}=point;
        drag={id:e.pointerId,kind:fret===null?'pick':'fret',s};
        if(fret===null) keys.pick([s],true,x);
        else keys.fret(s,fret,e.altKey);
      } else drag={id:e.pointerId,kind:'camera',x:e.clientX,y:e.clientY,...params};
    };
    canvas.onpointermove=e=>{
      if (!drag) {
        const point=hit(e);
        preview(point,e);
        canvas.style.cursor=point?.inside?'pointer':'grab';
        return;
      }
      if (drag.id!==e.pointerId) return;
      if (drag.kind==='camera') {
        move(drag.yaw+(e.clientX-drag.x)*.006,drag.tilt+(e.clientY-drag.y)*.006);
      } else if (drag.kind==='pick') {
        const point=hit(e);
        if(!point || point.fret!==null || point.x<0 || point.s===drag.s) return;
        keys.pick(crossedStrings(drag.s,point.s),point.s<drag.s);
        drag.s=point.s;
      }
    };
    canvas.onlostpointercapture=()=>{drag=null;};
    canvas.ondblclick=e=>{if (!hit(e)?.inside) reset();};
    canvas.onkeydown = e => {
      const delta = {ArrowRight:[.10,0],ArrowLeft:[-.10,0],ArrowUp:[0,-.10],ArrowDown:[0,.10]}[e.key];
      if (delta) {e.preventDefault();move(params.yaw+delta[0],params.tilt+delta[1]);}
    };
    reset();
    return {
      params:()=>params,
      capture:cam=>{projection=cam.projection;}
    };
  }

  async function main() {
    const [song,rig,right,left,pick] = await Promise.all([
      json('song.json'),json('rig.json'),
      asset('hand-r.glb'),asset('hand-l.glb'),asset('pick.glb')
    ]);
    const models = {R:HandRig.read(right),L:HandRig.read(left),pick:HandRig.read(pick)};
    const motion = GuitarMotion.prepare(song,rig);
    const canvas = $('guitar');
    let scene, queued = false;
    const schedule = () => {
      if (!queued) {queued = true; requestAnimationFrame(render);}
    };
    const wave = waveform(song);
    const audio = transport(song,schedule,note=>keys.note(note));
    const keys = keyboard(audio,schedule);
    function selectMode(mode) {
      const changed=document.body.dataset.mode!==mode;
      document.body.dataset.mode=mode;
      $('manual').setAttribute('aria-pressed',live());
      $('demo').setAttribute('aria-pressed',!live());
      const url=new URL(location.href);
      if (live()) url.searchParams.delete('mode');
      else url.searchParams.set('mode','showcase');
      history.replaceState(null,'',url);
      url.searchParams.set('lang',otherLanguage);
      $('lang').href=url.href;
      for (const b of document.querySelectorAll('[data-view]')) {
        const view=b.dataset.view;
        const key=live() && view==='right'?'bridge':live() && view==='left'?'neck':view;
        b.textContent=label(key);
      }
      if (!changed) $('hint').textContent=label(live()?'drag':'rotate');
      if(changed) {
        audio.changeMode();
        keys.reset();
        document.querySelector('[data-view=full]').click();
      }
    }
    $('manual').onclick=()=>selectMode('keyboard');
    $('demo').onclick=()=>selectMode('showcase');
    selectMode(document.body.dataset.mode);
    controls(audio);
    const view = camera(canvas,schedule,keys);
    const cues = Array.from(document.querySelectorAll('#cues button'));
    const track = () => song.tracks[Number(audio.take() === 'R')];
    const cueTime = b => (b.hasAttribute('data-pull')
      ? track().pulls[b.dataset.pull] : track().strokes[b.dataset.stroke]).t;
    for (const b of cues) {
      b.style.setProperty('--cue', cueTime(b)/song.duration*100+'%');
      b.onclick = () => audio.seek(cueTime(b) - (audio.playing() ? .055 : 0));
    }
    const format = t => t.toFixed(2).padStart(5,'0');
    $('duration').textContent = ' / ' + format(song.duration) + ' s';
    function render() {
      queued = false;
      if (live()) {
        if (scene) view.capture(scene.frame(keys.frame(),{...view.params(),hideHands:true}));
        return;
      }
      const t = audio.position(), take = audio.take();
      const state = motion.frame(t, Number(take === 'R'));
      state.motion = audio.frames[state.side];
      if (scene) view.capture(scene.frame(state,view.params()));
      wave(t/song.duration, take);
      $('clock').textContent = format(t);
      $('seek').value = t;
      const bar = Math.min(10, Math.floor(t * song.bpm / 240) + 1);
      $('bar').firstChild.nodeValue = String(bar).padStart(2,'0') + ' ';
      $('action').textContent = label(audio.buffering()?'buffering':t>=song.duration?'finished':state.technique);
      $('direction').textContent = t < song.duration && state.dir ? (state.dir < 0 ? '↓' : '↑') : '';
      const active = cues.findLast(b => t >= cueTime(b));
      for (const b of cues) {
        if (b === active) b.setAttribute('aria-current', 'true');
        else b.removeAttribute('aria-current');
      }

    }
    function resize() {
      const factor = Math.min(2,devicePixelRatio,2400/Math.max(1,canvas.clientWidth));
      canvas.width = Math.round(canvas.clientWidth * factor);
      canvas.height = Math.round(canvas.clientHeight * factor);
      schedule();
    }
    function initializeScene() {
      try {
        scene = instrumentScene(canvas,models,rig,song);
        notice.hidden = true;
        resize();
      } catch {
        report(label('graphicsError'));
      }
    }
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      scene = null;
      report(label('recover'));
    });
    canvas.addEventListener('webglcontextrestored', initializeScene);
    initializeScene();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    observer.observe($('waveform'));
    $('toggle').disabled = $('seek').disabled = false;
  }
  main().catch(() => report(location.protocol === 'file:'
    ? label('serverError')
    : label('loadError')));
})();
