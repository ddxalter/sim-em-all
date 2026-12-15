// SIM ’EM ALL · 2026-12-15 JST · Codex (GPT-6)

// The orthographic camera maps world coordinates to normalized device space.
// Invert its first two rows at the resting string plane. Work in millimetres
// so drag thresholds remain independent of viewport size and device pixel ratio.
export function hitTest(projection, rect, clientX, clientY, motion, frets) {
  const p=projection;
  const det=p[0]*p[5]-p[1]*p[4];
  if (Math.abs(det)<1e-10 || !rect.width || !rect.height) return null;
  const u=2*(clientX-rect.left)/rect.width-1-p[3];
  const v=1-2*(clientY-rect.top)/rect.height-p[7];
  const scale=motion.fretX(0);
  let best=null;
  for(let s=1;s<=6;s++) {
    const fret=frets[s];
    const end=motion.fretX(fret||0);
    let x,y,z=0;
    // Account for the held string's deflection, but not its transient vibration.
    for(let i=0;i<2;i++) {
      x=((u-p[2]*z)*p[5]-(v-p[6]*z)*p[1])/det;
      y=((v-p[6]*z)*p[0]-(u-p[2]*z)*p[4])/det;
      if (!fret) break;
      z=-1.55*Math.max(0,Math.min(x/end,(scale-x)/(scale-end)));
    }
    const spacing=motion.lane(2,x)-motion.lane(1,x);
    const distance=Math.abs(y-motion.lane(s,x))/spacing;
    if (best && distance>=best.distance) continue;
    let f=0;
    if(x<scale-3) {
      f=1;
      while(f<=22 && x<motion.fretX(f)) f++;
    }
    best={s,x,distance,fret:f>22?null:f,inside:x>=-3 && x<=scale+14 && distance<=.56};
  }
  return best;
}

export function crossedStrings(from,to) {
  const strings=[];
  const step=Math.sign(to-from);
  for(let s=from;s!==to;) strings.push(s+=step);
  return strings;
}
