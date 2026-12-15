// SIM ’EM ALL · 2026-12-15 JST · Codex (GPT-6)
// All shapes run from string 6 to string 1. Zero is open, null is muted.
export const tuning = [64,59,55,50,45,40];
export const openShapes = {
  C:  [null,3,2,0,1,0], D: [null,null,0,2,3,2], Dm:[null,null,0,2,3,1],
  E:  [0,2,2,1,0,0], Em:[0,2,2,0,0,0], F:[1,3,3,2,1,1],
  G:  [3,2,0,0,0,3], A: [null,0,2,2,2,0], Am:[null,0,2,2,1,0],
  A7: [null,0,2,0,2,0], B7:[null,2,1,2,0,2], D7:[null,null,0,2,1,2],
  E7: [0,2,0,1,0,0], G7:[3,2,0,0,0,1]
};
export const barreShapes = {
  E:[0,2,2,1,0,0], Em:[0,2,2,0,0,0],
  A:[null,0,2,2,2,0], Am:[null,0,2,2,1,0]
};
export function barre(form, base) {
  if (!Number.isInteger(base) || base<0 || base>20) throw new RangeError('Base fret');
  return barreShapes[form].map(f=>f===null?null:f+base);
}

export function shapeAt(s,f,mode) {
  if (Object.hasOwn(barreShapes,mode)) return barre(mode,Math.min(f,20));
  const shape = Array(6).fill(null);
  shape[6-s]=f;
  if (mode==='single') return shape;

  // Prefer the ascending root, fifth and octave. At the edge of the neck
  // use an inversion with a short reach, always retaining the selected note.
  const root=tuning[s-1]+f;
  const candidates=intervals=>intervals.flatMap(interval=>tuning.map((pitch,i)=>({
    string:i+1, fret:root+interval-pitch, interval
  })).filter(n=>n.string!==s && n.fret>=0 && n.fret<=22));
  const fifths=candidates([7,-5,19,-17]);
  const octaves=mode==='power3'?candidates([12,-12]):[null];
  let best=Infinity;
  for (const fifth of fifths) for (const octave of octaves) {
    if (octave?.string===fifth.string) continue;
    const notes=octave?[fifth,octave]:[fifth];
    const reach=Math.max(...notes.map(n=>Math.abs(n.fret-f)));
    const cost=reach*2+notes.reduce((sum,n)=>sum+3*Math.abs(n.string-s)
      + (n.interval===7 || n.interval===12 ? 0 : 12),0);
    if (cost>=best) continue;
    best=cost;
    shape.fill(null);
    shape[6-s]=f;
    for(const n of notes) shape[6-n.string]=n.fret;
  }
  return shape;
}
