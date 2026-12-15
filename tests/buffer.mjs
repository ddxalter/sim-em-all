// 2026-12-15 JST · Codex (GPT-6)
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Playback} from '../web/showcase/buffer.js';
import {renderTake} from '../web/showcase/render.js';

function setup() {
  const messages=[];
  const buffer=new Playback(12,6,m=>messages.push(m));
  const load=(side,start,n)=>buffer.receive({side,start,
    pcm:Float32Array.from({length:n},(_,i)=>start+i+1+side*20)});
  function next() {
    const out=[new Float32Array(2),new Float32Array(2)];
    buffer.read(out);
    return out.map(a=>[...a]);
  }
  const play=(opts={})=>buffer.receive({runId:1,paused:false,rate:1,loop:false,...opts});
  return {buffer,messages,load,next,play};
}

test('stereo waits for the slower producer and recovers without dropping samples',()=>{
  const {buffer,messages,load,next,play}=setup();
  play({start:0});
  load(0,0,12);load(1,0,4);
  assert.deepEqual(next(),[[0,0],[0,0]]);
  load(1,4,2);
  assert.deepEqual(next(),[[1,2],[21,22]]);
  assert.deepEqual(next(),[[3,4],[23,24]]);
  next();next();
  assert.equal(buffer.cursor,4);
  assert.equal(messages.filter(m=>m.type==='underrun').length,1);
  load(1,6,6);
  assert.deepEqual(next(),[[5,6],[25,26]]);
});

test('pause, fractional resume, forward seek, wrap and end use one sample clock',()=>{
  const {messages,load,next,play}=setup();
  play({start:8,rate:.25});
  for(const side of [0,1]) load(side,0,12);
  assert.deepEqual(next()[0],[9,9.25]);
  play({paused:true});
  assert.deepEqual(next()[0],[0,0]);
  play({rate:.25});
  assert.deepEqual(next()[0],[9.5,9.75]);
  play({start:11,loop:true});
  assert.deepEqual(next(),[[12,1],[32,21]]);
  play({start:11,runId:2});
  assert.deepEqual(next()[0],[12,0]);
  assert.equal(messages.at(-1).type,'end');
  assert.equal(messages.at(-1).runId,2);
});

test('worker renders contiguous pickup and motion chunks through the first attack',()=>{
  const read=file=>JSON.parse(readFileSync(new URL('../web/'+file,import.meta.url)));
  const profile=read('instrument.json'), song=read('showcase/media/song.json');
  song.duration=1.46;
  let n=0,frames=0,ringing=false,moving=false,done=false;
  renderTake({profile,song,side:0,rate:44100},m=>{
    assert.equal(m.start,n);
    assert.ok(m.pcm.every(Number.isFinite));
    ringing ||= m.pcm.some(x=>Math.abs(x)>.001);
    moving ||= m.frames.some(f=>f.some(x=>Math.abs(x)>.001));
    n+=m.pcm.length;
    frames+=m.frames.length;
    assert.equal(frames,Math.floor(n/m.stride));
    done=m.done;
  });
  assert.equal(n,Math.round(song.duration*44100));
  assert.ok(ringing && moving && done);
});
