// 2026-12-15 JST · Codex (GPT-6)
// One dedicated worker per take. The score is finite, so keep the whole
// generated take for instant loops and seeks after the first pass.
import * as guitar from '../engine.js';
import {GuitarSynth,SNAPSHOT_EVERY} from '../synth.js';
import {contactSegment,fretClearances} from '../physics.js';
import {sample} from './displacement.js';

class ScoreSynth extends GuitarSynth {
  // The producer can wait for the exact modes before starting each contact.
  contactModes(kind,s,note) {
    const palm=this.palm(), key=[kind,s,note,palm].join('|');
    if (!this.modes.has(key)) {
      const [fret,hand]=String(note).split('@').map(Number);
      const length=kind==='lift'?0:fret;
      const {contacts,fingers}=guitar.contactPatch(kind,palm,s,fret,hand);
      const xs=this.action?fretClearances(this.action,s,this.set.scale,length).xs:[];
      const modes=contactSegment(this.set.strings[s],length,
        Math.min(this.params.fmax,.45*this.rateHz),this.params,contacts,xs);
      this.modes.set(key,{...modes,fingers});
    }
    return this.modes.get(key);
  }
}

export function renderTake({profile,song,side,rate},send) {
  const processorOptions=guitar.configure(profile);
  const frames=[];
  const synth=new ScoreSynth({processorOptions},{postMessage(m) {
    if(m.type!=='snapshot' || m.t>song.duration) return;
    const frame=new Float32Array(384);
    sample(song,frame,m.strings);
    frames.push(frame);
  }},rate);
  guitar.attach({sampleRate:rate},{port:{postMessage:m=>synth.onMessage(m)}},()=>{},false);
  synth.onMessage({type:'play',song:guitar.score(song,side,true)});
  const total=Math.round(song.duration*rate);
  const block=new Float32Array(128);
  for(let start=0;start<total;start+=8192) {
    const pcm=new Float32Array(Math.min(8192,total-start));
    for(let i=0;i<pcm.length;i+=block.length) {
      synth.render(block,block.length);
      pcm.set(block.subarray(0,pcm.length-i),i);
    }
    send({start,pcm,frames:frames.splice(0),stride:SNAPSHOT_EVERY,done:start+pcm.length===total});
  }
}

if (typeof WorkerGlobalScope!=='undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage=({data})=>renderTake(data,chunk=>{
    self.postMessage(chunk,[chunk.pcm.buffer,...chunk.frames.map(f=>f.buffer)]);
  });
}
