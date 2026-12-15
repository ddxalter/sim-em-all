// 2026-12-15 JST · Codex (GPT-6)
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as guitar from '../web/engine.js';

const json = name => JSON.parse(readFileSync(new URL('../web/'+name,import.meta.url)));
const song = json('showcase/media/song.json');
const options = guitar.configure(json('instrument.json'));
let Processor;
globalThis.AudioWorkletProcessor = class {
  port = {postMessage:message=>this.receive(message)};
};
globalThis.registerProcessor = (_,Ctor) => { Processor=Ctor; };
await import('../web/synth.js');

function instrument(rate) {
  globalThis.sampleRate=rate;
  const wrapper=new Processor({processorOptions:options});
  const proc=wrapper.synth;
  const messages=[];
  wrapper.receive=m=>messages.push(m);
  const send=m=>proc.onMessage(m);
  guitar.attach({sampleRate:rate},{port:{postMessage:send}},()=>{},false);
  const block=new Float32Array(128);
  const outputs=[[block]];
  function render(n) {
    let peak=0;
    for(let i=0;i<n;i++) {
      block.fill(0);
      wrapper.process([],outputs);
      for(const x of block) peak=Math.max(peak,Math.abs(x));
    }
    assert.ok(Number.isFinite(peak));
    return peak;
  }
  return {proc,send,render,messages};
}

test('keyboard strokes, palm, legato and silence',()=>{
  const {proc,render}=instrument(48000);
  guitar.press('Space');
  assert.ok(render(80)>0);
  guitar.press('Shift');
  assert.equal(proc.palm(),'mute');
  guitar.press('KeyJ');
  assert.ok(render(80)>0);
  guitar.press('Shift',false);
  assert.equal(proc.palm(),'none');
  guitar.press('Digit1');
  render(20);
  guitar.press('KeyD');
  assert.equal(guitar.frets[6],2);
  assert.ok(render(20)>0);
  guitar.press('KeyD',false);
  assert.equal(guitar.frets[6],0);
  guitar.press('KeyX');
  assert.equal(proc.palm(),'stop');
  guitar.cancel();
  assert.equal(render(20),0);
});

for (const [side,rate] of [[0,44100],[1,48000]]) test('full take '+side+' at '+rate,()=>{
  const {send,render,messages}=instrument(rate);
  const track=guitar.score(song,side,true);
  send({type:'play',song:track,runId:1});
  assert.equal(render(100),0);
  assert.ok(render(Math.ceil(song.duration*rate/128))>0);
  assert.equal(messages.filter(m=>m.type==='end').length,1);
  const shown=messages.filter(m=>m.type==='note');
  assert.equal(shown.length,song.tracks[side].pulls.length+song.tracks[side].strokes.reduce((n,e)=>
    n+e.picks.filter(p=>e.frets[6-p.string]>=0).length,0));
  assert.ok(messages.some(m=>m.strings?.some(v=>v.qh.some(x=>Math.abs(x)>0))));
});

test('seek, slow playback, pause, loop and stop',()=>{
  const {proc,render,send}=instrument(44100);
  const track=guitar.score(song,0,true);
  send({type:'play',song:track,start:6,rate:.25,loop:true});
  assert.ok(render(150)>0);
  const t=proc.elapsed;
  render(10);
  assert.equal(proc.elapsed-t,320);
  send({type:'transport',rate:.25,paused:true,loop:true});
  assert.equal(render(10),0);
  assert.equal(proc.elapsed-t,320);
  send({type:'transport',rate:1,paused:false,loop:true});
  proc.elapsed=Math.ceil(track.duration*44100);
  render(1);
  assert.equal(proc.elapsed,0);
  guitar.cancel();
  assert.equal(render(20),0);
});

test('contact solver replaces temporary palm damping on a ringing string',async()=>{
  const {contactSegment,fretClearances}=await import('../web/physics.js');
  const {proc,render,send}=instrument(48000);
  guitar.press('Digit1');
  render(30);
  guitar.press('Shift');
  const p=proc.params;
  const xs=fretClearances(options.action,6,proc.set.scale,0).xs;
  const contacts=[{x0:(p.mutePosMm-p.muteWidthMm/2)*.001,
    x1:(p.mutePosMm+p.muteWidthMm/2)*.001,c:p.muteDamping}];
  const modes=contactSegment(proc.set.strings[6],0,p.fmax,p,contacts,xs);
  send({type:'modes',cfg:p.contactCfg.fret.mute,kind:'fret',s:6,note:'0',modes});
  assert.ok(proc.voices[6].some(v=>v.coupled===modes));
  assert.ok(render(40)>0);
  guitar.press('Shift',false);
  guitar.cancel();
});

test('Alt-click preserves muted strings, the next stroke and the legato target',()=>{
  const sent=[];
  guitar.attach({sampleRate:48000},{port:{postMessage:m=>sent.push(m)}},()=>{},false);
  for(const [shape,muted,played] of [
    [[null,null,null,null,null,5],5,[1]],
    [[null,null,0,2,3,2],6,[4,3,2,1]]
  ]) {
    guitar.playShape(shape);
    sent.length=0;
    for(const f of [0,3]) assert.equal(guitar.playFret(muted,f,true),false);
    assert.equal(guitar.frets[muted],null);
    assert.deepEqual(sent,[]);
    guitar.press('KeyS');
    assert.equal(sent.at(-1).s,played[0]);
    guitar.press('KeyS',false);
    guitar.press('Space');
    assert.deepEqual(sent.at(-1).strings.map(item=>item.s),played);
    assert.equal(guitar.playFret(1,7,true),true);
    assert.equal(guitar.frets[1],7);
  }
});

test('Escape blurs the barre input and silences the first time',async()=>{
  const {handleKeyDown}=await import('../web/studio.js');
  const {render}=instrument(48000);
  guitar.press('Space');
  assert.ok(render(30)>0);
  let blurred=false;
  const base={blur(){blurred=true;}};
  const key=code=>handleKeyDown({key:code,code,target:base},base,assert.fail,guitar.cancel);
  key('Digit1');
  assert.equal(blurred,false);
  key('Escape');
  assert.equal(blurred,true);
  assert.equal(render(20),0);
});
