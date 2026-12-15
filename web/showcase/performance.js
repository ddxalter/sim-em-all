// SIM 'EM ALL · 2026-12-14 20:18 JST · Codex (GPT-6)
// Coordinates in mm: bridge to nut, treble to bass, out from the body.
'use strict';
window.GuitarMotion = (() => {
  const {mul,transform,rotate,scale,transpose}=HandRig;
  const clamp=(x,min=0,max=1)=>Math.min(max,Math.max(min,x));
  const mix=(a,b,x)=>a+(b-a)*x;
  const ease=x=>clamp(x)**2*(3-2*clamp(x));
  const rad=Math.PI/180;
  const lane=(s,x)=>(s-3.5)*(53.1-17.6*x/628.65)/5-.5*(1-x/628.65);
  const fretX=n=>628.65*Math.pow(2,-n/12);
  const profiles={
    mute: {run:7, climb:5, sweep:11, roll:5, spread:0},
    chord:{run:18,climb:17,sweep:30,roll:18,spread:1},
    single:{run:5,climb:10,sweep:8,roll:8,spread:.48}
  };
  const profile=s=>s.palm?profiles.mute:s.picks.length===1?profiles.single:profiles.chord;

  // Evaluate the live modal displacement fields at the mesh stations (metres → mm).
  function sample(song,values,strings) {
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

  // Keep exact touch and slip times. Between them use a short traversal
  // along the edge, then let the moving tip clear the other strings.
  function waypoints(track) {
    const keys=[];
    const add=(t,x,y,z,twist,spread)=>keys.push([t,x,y,z,twist,spread]);
    let prev;
    for (const s of track.strokes) {
      const p=profile(s),dir=s.down?-1:1;
      const start=lane(s.picks[0].string,s.x),end=lane(s.picks.at(-1).string,s.x);
      const gap=s.t-(prev?.end||0);
      const before=Math.min(.066,gap*.34),after=Math.min(.076,gap*.35);
      if (prev) {
        const a=profile(prev),last=lane(prev.picks.at(-1).string,prev.x);
        add(prev.end+after,prev.x-1,last+(prev.down?-1:1)*a.sweep,a.climb,
            (prev.down?1:-1)*a.roll,a.spread);
      }
      add(s.t-before,s.x+1,start-dir*p.run,p.climb*.83,dir*p.roll,p.spread);
      for (const c of s.picks) {
        const y=lane(c.string,s.x);
        add(c.touch,s.x,y-dir*1.35,.15,dir*p.roll*.44,p.spread);
        add(c.slip,s.x,y+dir*1.1,-c.depth,-dir*p.roll*.34,p.spread);
      }
      prev=s;
    }
    const x=prev.x,t=prev.end;
    add(t+.090,x-4,-63,26,21,1);
    add(t+.39,x-6,-39,41,12,.9);
    add(t+.62,96,19,9,1,.2);
    add(t+.78,93,18,7,1,.1);
    return keys;
  }

  function interpolator(keys) {
    // Shape-preserving cubic Hermite tangents prevent the return arc
    // from cutting through a string at a direction change.
    const tangents=keys.map((p,i)=>p.map((x,j)=>{
      if (!i || i===keys.length-1) return 0;
      const a=keys[i-1],b=keys[i+1];
      const u=(x-a[j])/(p[0]-a[0]),v=(b[j]-x)/(b[0]-p[0]);
      return u*v>0?2*u*v/(u+v):0;
    }));
    return t=>{
      if (t<=keys[0][0]) return keys[0];
      let i=1;
      while(i<keys.length && t>keys[i][0]) i++;
      if (i===keys.length) return keys.at(-1);
      const a=keys[i-1],b=keys[i],d=b[0]-a[0],f=(t-a[0])/d;
      return a.map((x,j)=>mix(x,b[j],ease(f))+d*f*(1-f)*((1-f)*tangents[i-1][j]-f*tangents[i][j]));
    };
  }
  function pressure(track,t,stopOnly=false) {
    let v=0;
    for(const p of track.palm) if (!stopOnly || p.stop)
      v=Math.max(v,Math.min(ease((t-p.t+.078)/.078),ease((p.end+.066-t)/.066)));
    return v;
  }
  function picking(rig) {
    const inverse=transpose(rig.pickMatrix.flat());
    inverse[12]=inverse[13]=inverse[14]=0;
    const tip=transform(rig.pickMatrix.flat(),rig.pickTip);
    const alignment=mul([-1,0,0,0,0,0,1,0,0,1,0,0,0,0,0,1],inverse);
    return function hand(path,track,t) {
      const m=pressure(track,t),stop=pressure(track,t,true);
      const [,x,y,z,r,s]=path(t);
      // As the hand pivots at the bridge, increasing tip clearance lowers
      // the heel relative to the tip. Unmuted strokes lift the whole hand.
      const rx=-13+9*m+.29*r;
      const ry=mix(-11,-25.3,m)-.47*m*z-.65*stop;
      const rz=mix(-39,-22,m)+clamp(y-22,-50,25)*mix(.16,.42,m);
      const motion=mul(rotate(2,rz*rad),mul(rotate(1,ry*rad),rotate(0,rx*rad)));
      const world=mul(mul(motion,alignment),scale(1000,1000,1000));
      const delta=transform(world,tip);
      world[3]=x-delta[0];world[7]=y-delta[1];world[11]=z-delta[2];
      const angles=rig.grip.map(row=>row.slice());
      for (let j=0;j<3;j++) {
        const i=3+j*3;
        angles[i][0]=[12,8,3][j]-s*1.5-r*.11;
        angles[i][2]=[1,1,3][j]+s*(j-1)*2.2;
        angles[i+1][0]=[28,25,18][j]-s*7-r*.19;
        angles[i+2][0]=[20,20,18][j]-s*7;
      }
      return {world,angles,pick:mul(world,rig.pickMatrix.flat()),tip:[x,y,z]};
    };
  }

  function events(track) {
    // Use per-string touch times. A muted carry after a chord is still
    // a real contact. A pull-off has no corresponding picking stroke.
    const changes=Array.from({length:6},()=>[]);
    for (const s of track.strokes) for (const p of s.picks)
      changes[6-p.string].push({t:p.touch,fret:s.frets[6-p.string],pick:p,down:s.down});
    for (const p of track.pulls) changes[6-p.string].push({...p,pull:true});
    for (const p of track.lifts) for(const n of p.strings)
      changes[6-n].push({t:p.t,fret:-1,lift:true});
    return changes.map(row=>row.sort((a,b)=>a.t-b.t));
  }

  function prepare(song,rig) {
    const hand=picking(rig);
    const paths=song.tracks.map(tr=>interpolator(waypoints(tr)));
    const changes=song.tracks.map(events);
    function frame(t,side=0) {
      const track=song.tracks[side];
      const state=changes[side].map(row=>row.findLast(e=>e.t<=t)||{t:-10,fret:-1});
      const stroke=track.strokes.findLast(s=>s.t<=t);
      const pull=track.pulls.findLast(p=>p.t<=t);
      const lift=track.lifts.findLast(p=>p.t<=t);
      const mute=track.palm.find(p=>p.t<=t && t<p.end);
      let technique='ready',dir=0;
      if(stroke) {
        if(lift?.t>stroke.t) technique='stopped';
        else if(pull?.t>stroke.t) technique='pullOff';
        else {
          technique=stroke.palm?'palm':stroke.picks.length>1?'chord':'note';
          dir=stroke.down?-1:1;
        }
      }
      return {t,side,state,stroke,mute,technique,dir,
              right:hand(paths[side],track,t),left:fretHand(track,t)};
    }
    return {frame,changes};
  }
  return {lane,fretX,sample,prepare,waypoints,profiles};
})();
