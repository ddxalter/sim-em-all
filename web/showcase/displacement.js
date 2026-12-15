// 2026-12-15 JST · Codex (GPT-6)
// Evaluate the live modal displacement fields at the mesh stations (metres → mm).
export function sample(song,values,strings) {
  values.fill(0);
  for (const {s,L,beta,qh,qv} of strings) {
    const base=64*(6-s);
    for (const [j,mm] of song.stations.entries()) {
      const x=mm*.001;
      if (x>=L) break;
      let h=0,v=0;
      for (let i=0;i<beta.length;i++) {
        const shape=Math.sin(beta[i]*x);
        h+=shape*qh[i];
        v+=shape*qv[i];
      }
      values[base+j]=1000*h;
      values[base+32+j]=1000*v;
    }
  }
}
