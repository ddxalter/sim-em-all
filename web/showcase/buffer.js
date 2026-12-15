// 2026-12-15 JST · Codex (GPT-6)
// One clock for both channels. Never advance through missing samples.
export class Playback {
  constructor(length,lead,send) {
    this.channels=[new Float32Array(length),new Float32Array(length)];
    this.length=length;
    this.lead=lead;
    this.send=send;
    this.ready=[0,0];
    this.cursor=0;
    this.paused=true;
    this.rate=1;
    this.untilTick=0;
  }
  receive(m) {
    if(m.pcm) {
      this.channels[m.side].set(m.pcm,m.start);
      this.ready[m.side]=m.start+m.pcm.length;
      return;
    }
    if(m.start!==undefined) {
      this.cursor=Math.max(0,Math.min(this.length-1,m.start));
      this.waiting=true;
    }
    if (!m.paused && this.cursor>=this.length) this.cursor=0;
    this.runId=m.runId;
    this.rate=m.rate;
    this.loop=m.loop;
    this.paused=m.paused;
    this.untilTick=0;
  }
  notify(type) {
    this.send({type,runId:this.runId,cursor:this.cursor,waiting:this.waiting});
  }
  read(out) {
    if(this.paused) return;
    const end=Math.min(this.ready[0],this.ready[1]);
    const n=out[0].length;
    if(end<this.length && end-this.cursor<Math.max(Math.ceil(n*this.rate)+1,this.waiting?this.lead:0)) {
      if(!this.waiting) {
        this.waiting=true;
        this.notify('underrun');
      }
      return;
    }
    this.waiting=false;
    for(let i=0;i<n;i++) {
      const j=Math.floor(this.cursor),f=this.cursor-j;
      for(let side=0;side<2;side++) {
        const data=this.channels[side];
        out[side][i]=data[j]+f*((data[j+1]??0)-data[j]);
      }
      this.cursor+=this.rate;
      if(this.cursor>=this.length) {
        if(this.loop) this.cursor-=this.length;
        else {
          this.paused=true;
          this.notify('end');
          return;
        }
      }
    }
    this.untilTick-=n;
    if(this.untilTick<=0) {
      this.notify('clock');
      this.untilTick=512;
    }
  }
}

if(typeof registerProcessor==='function') {
  registerProcessor('score-buffer',class extends AudioWorkletProcessor {
    constructor({processorOptions:{length,lead}}) {
      super();
      this.buffer=new Playback(length,lead,m=>this.port.postMessage(m));
      this.port.onmessage=({data})=>this.buffer.receive(data);
    }
    process(inputs,outputs) {
      this.buffer.read(outputs[0]);
      return true;
    }
  });
}
