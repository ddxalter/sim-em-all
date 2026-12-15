// 2026-12-15 JST · Codex (GPT-6)
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {shapeAt,barre,openShapes,tuning} from '../web/chords.js';
import * as guitar from '../web/engine.js';
import {crossedStrings,hitTest} from '../web/picking.js';

test('every string and fret can anchor either power chord',()=>{
  for (let s=1;s<=6;s++) for(let f=0;f<=22;f++) for (const n of [2,3]) {
    const shape=shapeAt(s,f,'power'+n);
    assert.equal(shape[6-s],f);
    const notes=[];
    shape.forEach((v,i)=>{
      if (v===null) return;
      assert.ok(Number.isInteger(v) && v>=0 && v<=22);
      notes.push(tuning[5-i]+v-tuning[s-1]-f);
    });
    assert.equal(notes.length,n);
    assert.ok(notes.some(delta=>(delta+36)%12===7));
    if(n===3) assert.ok(notes.some(delta=>Math.abs(delta)===12));
  }
  assert.deepEqual(shapeAt(4,4,'power3'),[null,null,4,6,7,null]);
  assert.deepEqual(shapeAt(3,4,'power3'),[null,null,null,4,7,7]);
  assert.deepEqual(shapeAt(1,22,'single'),[null,null,null,null,null,22]);
});

test('barre shapes transpose, preserving muted strings',()=>{
  assert.deepEqual(barre('E',1),openShapes.F);
  assert.deepEqual(barre('A',0),openShapes.A);
  assert.deepEqual(barre('Em',5),[5,7,7,5,5,5]);
  assert.deepEqual(barre('Am',7),[null,7,9,9,8,7]);
  assert.throws(()=>barre('Am',21));
});

test('both stroke directions skip muted strings, including interior gaps',()=>{
  guitar.configure(JSON.parse(readFileSync(new URL('../web/instrument.json',import.meta.url))));
  const messages=[];
  guitar.attach({sampleRate:48000},{port:{postMessage:m=>messages.push(m)}},()=>{},false);
  const last=()=>messages.findLast(m=>m.type==='stroke').strings;
  guitar.playShape(openShapes.E);
  guitar.playShape(openShapes.D);
  assert.deepEqual(messages.findLast(m=>m.type==='damp').strings,[5,6]);
  assert.deepEqual(last().map(n=>n.s),[4,3,2,1]);
  guitar.playShape([0,null,2,null,3,null]);
  assert.deepEqual(last().map(n=>n.s),[6,4,2]);
  guitar.press('KeyU');
  assert.deepEqual(last().map(n=>n.s),[2,4,6]);
  assert.ok(messages.filter(m=>m.type==='stroke').every(m=>m.strings.every(n=>!n.stop && n.fret!==null)));
  const total=messages.length;
  guitar.pickString(5);
  assert.equal(messages.length,total);
  guitar.press('Digit2');
  assert.ok(last()[0].muteId);
});

test('inverse projection recovers frets and body lanes after camera rotation',()=>{
  const motion={lane:(s,x)=>(s-3.5)*(53.1-17.6*x/628.65)/5-.5*(1-x/628.65),fretX:f=>628.65*2**(-f/12)};
  const rect={left:50,top:40,width:1050,height:500};
  const p=[.002,-.0004,0,-.6,.0003,.003,0,.1];
  const point=(s,x)=>{
    const y=motion.lane(s,x);
    const cx=rect.left+rect.width*(1+p[0]*x+p[1]*y+p[3])/2;
    const cy=rect.top+rect.height*(1-p[4]*x-p[5]*y-p[7])/2;
    return hitTest(p,rect,cx,cy,motion,{});
  };
  for(let s=1;s<=6;s++) {
    for(let f=1;f<=22;f++){
      const hit=point(s,(motion.fretX(f)+motion.fretX(f-1))/2);
      assert.ok(hit.inside);
      assert.equal(hit.s,s);
      assert.equal(hit.fret,f);
    }
    assert.equal(point(s,100).fret,null);
    assert.equal(point(s,630).fret,0);
  }
  assert.deepEqual(crossedStrings(6,1),[5,4,3,2,1]);
  assert.deepEqual(crossedStrings(1,5),[2,3,4,5]);
});
