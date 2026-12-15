// SIM 'EM ALL · 2026-12-14 20:16 JST · Codex (GPT-6)
// Original single-cut electric. The viewer supplies the vibrating spans.
// Millimetres, +X to nut, +Y to bass, +Z out of the guitar.
window.buildInstrument = function buildInstrument() {
  'use strict';
  const positions=[], normals=[], colors=[], finish=[], indices=[];
  const matte=0, metal=1, lacquer=2, wood=3;
  const PI=Math.PI, {sin,cos,hypot}=Math;
  const length=628.65;
  const lane=(n,x)=>(n-3.5)*(53.1-17.6*x/length)/5-.5*(1-x/length);
  const fret=n=>length*2**(-n/12);
  const cream=[.975,.885,.695], bone=[1,.95,.82], ink=[.055,.05,.06];
  const iron=[.23,.219,.24], steel=[.68,.705,.735], chrome=[.87,.89,.92];
  const brass=[.93,.69,.38], ebony=[.093,.081,.082], wine=[.31,.041,.071];
  const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*t);
  const tint=(c,s)=>c.map(v=>Math.min(1,v*s));
  const unit=v=>v.map(x=>x/hypot(...v));
  const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
  const up=[0,0,1];
  let origin=[0,0,0], basis=[[1,0,0],[0,1,0],up];
  function transform([x,y,z],offset=[0,0,0]) {
    return [0,1,2].map(i=>offset[i]+x*basis[0][i]+y*basis[1][i]+z*basis[2][i]);
  }
  function frame(location,axis,angle,draw) {
    const previous=origin, axes=basis;
    const z=unit(axis), u=unit(cross(Math.abs(z[1])<.95?[0,1,0]:up,z)),v=cross(z,u);
    const x=u.map((a,i)=>a*cos(angle)+v[i]*sin(angle));
    origin=transform(location,origin);
    basis=[x,cross(z,x),z].map(a=>transform(a));
    draw();
    origin=previous;
    basis=axes;
  }
  function vertex(p,n,c,f) {
    positions.push(...transform(p,origin));
    normals.push(...transform(n));
    colors.push(...c);
    return finish.push(f)-1;
  }
  function quad(a,b,c,d) {
    indices.push(a,b,c,a,c,d);
  }
  function stitch(a,b,loop=true) {
    for(let j=0;j<a.length-(loop?0:1);j++) {
      const k=(j+1)%a.length;
      quad(a[j],a[k],b[k],b[j]);
    }
  }
  function angles(count) {
    return Array.from({length:count},(_,i)=>i*2*PI/count);
  }
  // Contours are counterclockwise [x, y, outward unit normal x, y].
  function outline(start,sections) {
    const points=[];
    let [x,y]=start;
    for(const [a,b,c,d,h,k,count] of sections) {
      for(let i=0;i<count;i++) {
        const t=i/count,s=1-t;
        const normal=unit([s*s*(b-y)+2*s*t*(d-b)+t*t*(k-d),
                           s*s*(x-a)+2*s*t*(a-c)+t*t*(c-h)]);
        points.push([s**3*x+3*s*s*t*a+3*s*t*t*c+t**3*h,
                     s**3*y+3*s*s*t*b+3*s*t*t*d+t**3*k,...normal]);
      }
      x=h;y=k;
    }
    return points;
  }
  const inset=(path,r)=>path.map(([x,y,u,v])=>[x-r*u,y-r*v,u,v]);
  // Each level is [height, perpendicular inset, normal elevation, colour, finish].
  function shell(path,levels,capped=true) {
    let prev;
    for(const [z,r,a,c,f] of levels) {
      const ring=path.map(([x,y,u,v])=>
        vertex([x-r*u,y-r*v,z],[u*cos(a),v*cos(a),sin(a)],c,f));
      if(prev) stitch(prev,ring);
      prev=ring;
    }
    if(capped) for(const direction of [-1,1]) {
      const [z,r,,c,f]=direction===1?levels.at(-1):levels[0];
      const p=inset(path,r), n=[0,0,direction];
      const center=vertex([p.reduce((s,q)=>s+q[0],0)/p.length,
                           p.reduce((s,q)=>s+q[1],0)/p.length,z],n,c,f);
      const ring=p.map(([x,y])=>vertex([x,y,z],n,c,f));
      if(direction<0) ring.reverse();
      ring.forEach((v,i)=>indices.push(center,v,ring[(i+1)%ring.length]));
    }
  }
  function turned(x,y,profile,count=20,cap=true) {
    const path=angles(count).map(t=>[x,y,cos(t),sin(t)]);
    shell(path,profile.map(([radius,z,a,c,f])=>[z,-radius,a,c,f]),cap);
  }
  function disk(x,y,z,r,height,c,f=metal,b=.12,n=20) {
    b=Math.min(b,r*.36,height*.38);
    const levels=b>0?[[r-b,z,-1,c,f],[r,z+b,0,c,f],
      [r,z+height-b,0,c,f],[r-b,z+height,1.2,c,f]]:
      [[r,z,0,c,f],[r,z+height,0,c,f]];
    turned(x,y,levels,n);
  }
  function box(x,y,z,w,h,d,r,c,f=matte,b=0,n=3) {
    const path=[];
    r=Math.min(r,.499*w,.499*h);
    b=Math.min(b,r*.9,d*.4);
    for(let i=0;i<4;i++) {
      const cx=x+(i===0||i===3?1:-1)*(w/2-r),cy=y+(i<2?1:-1)*(h/2-r);
      for(let k=0;k<=n;k++) {
        const a=(i+k/n)*PI/2;
        path.push([cx+r*cos(a),cy+r*sin(a),cos(a),sin(a)]);
      }
    }
    const levels=b>0?[[z,b,-1,c,f],[z+b,0,0,c,f],[z+d-b,0,0,c,f],[z+d,b,1.25,c,f]]:
      [[z,0,0,c,f],[z+d,0,0,c,f]];
    shell(path,levels);
  }
  function rod(a,b,r,c,f=metal,n=10) {
    const axis=b.map((v,i)=>v-a[i]);
    frame(a,axis,0,()=>disk(0,0,0,r,hypot(...axis),c,f,0,n));
  }
  function screw(x,y,z,r,t=0) {
    disk(x,y,z-.28,r,.54,chrome,metal,.18,14);
    frame([x,y,z+.255],up,t,()=>box(0,0,0,1.84*r,.245*r,.032,.07,ink,matte,0,1));
  }

  // Fill even a deeply concave top in short strips. Successive intersections
  // at a given X bound the guitar surface, including the isolated cutaway horn.
  function plate(path,front,subdivisions,surface) {
    const edges=path.map(([x,y],i)=>{
      const [a,b]=path[(i+1)%path.length];
      return {lo:Math.min(x,a),hi:Math.max(x,a),at:t=>y+(t-x)*(b-y)/(a-x)};
    });
    const xs=[...new Set(path.map(p=>p[0]))].sort((a,b)=>a-b);
    for(let i=1;i<xs.length;i++) {
      const l=xs[i-1],r=xs[i],m=.5*(l+r);
      if(r-l<1e-7) continue;
      const hits=edges.filter(e=>m>e.lo&&m<e.hi).sort((a,b)=>a.at(m)-b.at(m));
      for(let k=0;k<hits.length;k+=2) {
        function row(x) {
          const a=hits[k].at(x),b=hits[k+1].at(x);
          if(b-a<1e-7) return Array(subdivisions+1).fill(surface(x,a));
          return Array.from({length:subdivisions+1},(_,j)=>surface(x,a+(b-a)*j/subdivisions));
        }
        const a=row(front?l:r),b=row(front?r:l);
        for(let j=0;j<subdivisions;j++) {
          if(b[j]!==b[j+1]) indices.push(a[j],b[j],b[j+1]);
          if(a[j]!==a[j+1]) indices.push(a[j],b[j+1],a[j+1]);
        }
      }
    }
  }

  const shape=outline([-199,6],[
    [-199,-94,-146,-166,-64,-166,29],
    [5,-166,42,-110,87,-110,22],
    [136,-110,159,-137,196,-130,16],
    [217,-126,238,-107,233,-94,10],
    [229,-83.6,213,-87,200,-87,7],
    [174,-87,156,-77,156,-58,11],
    [156,-36,181,-28,205,-28,10],
    [220,-28,235,-24,235,2,6],
    [235,76,201,124,155,124,22],
    [128,124,117,110,85,110,10],
    [36,110,10,164,-61,164,22],
    [-146,164,-199,104,-199,6,30]
  ]);
  const bodyEdge=inset(shape,2.42);
  const edgeSegments=bodyEdge.map(([x,y],i)=>{
    const [xx,yy]=bodyEdge[(i+1)%bodyEdge.length];
    const dx=xx-x,dy=yy-y;
    return [x,y,dx,dy,1/(dx*dx+dy*dy),hypot(dx,dy)];
  });
  function carve(x,y) {
    let d2=Infinity,u=0,v=0,weight=0,gx=0,gy=0;
    for(const [a,b,dx,dy,inv,len] of edgeSegments) {
      const t=Math.min(1,Math.max(0,((x-a)*dx+(y-b)*dy)*inv));
      const h=x-a-t*dx,k=y-b-t*dy;
      if(h*h+k*k<d2) {d2=h*h+k*k;u=h;v=k;}
      // The perimeter integral of r^-8 is (5π/16) d^-7 for a straight
      // edge. Its inverse stays smooth on the centreline of the cutaway.
      const rx=x-a-dx*.5,ry=y-b-dy*.5,w=1/(rx*rx+ry*ry+.001);
      const dw=len*w*w*w*w;
      weight+=dw;
      gx+=rx*dw*w;
      gy+=ry*dw*w;
    }
    const near=Math.sqrt(d2),soft=(5*PI/16/weight)**(1/7);
    const p=Math.min(1,near/12),s=p*p*(3-2*p);
    const d=near+s*(soft-near),t=Math.min(1,d/74);
    const slope=3.6*6*t*(1-t)/74;
    const a=(1-s+(soft-near)*p*(1-p)*.5)/Math.max(near,.0001);
    const b=s*8/7*soft/weight;
    const normal=unit([-slope*(a*u+b*gx),-slope*(a*v+b*gy),1]);
    return {z:-15.6+3.6*t*t*(3-2*t),normal,d};
  }
  const rim=[.205,.018,.047];
  shell(shape,[
    [-59,4,-PI/2,wine,lacquer],[-58.4,1.9,-1.03,wine,lacquer],
    [-57,.53,-.52,wine,lacquer],[-55,0,0,wine,lacquer],
    [-21.2,0,0,rim,lacquer],[-20.95,0,0,ink,lacquer],
    [-20.85,0,0,cream,lacquer],[-16.65,0,0,cream,lacquer],
    [-15.91,.31,.79,cream,lacquer],[-15.6,1.05,1.57,cream,lacquer],
    [-15.6,1.59,1.57,cream,lacquer],[-15.6,1.66,1.57,ink,lacquer],
    [-15.6,1.96,1.57,ink,lacquer],[-15.6,2.01,1.57,cream,lacquer],
    [-15.6,2.35,1.57,cream,lacquer],[-15.6,2.42,1.57,rim,lacquer]
  ],false);
  plate(inset(shape,4),false,1,(x,y)=>vertex([x,y,-59],[0,0,-1],wine,wood));
  plate(bodyEdge,true,33,(x,y)=>{
    const {z,normal,d}=carve(x,y);
    const t=Math.min(1,d/68);
    const dye=mix(rim,[.82,.09,.124],t*(2-t));
    const heart=mix(dye,[.955,.205,.142],Math.min(1,d/162)**2);
    return vertex([x,y,z],normal,heart,lacquer);
  });

  function rearPanel(x,y,r) {
    frame([x,y,-58.9],[0,0,-1],0,()=>{
      disk(0,0,0,r,.6,ebony,matte,.15,32);
      for(const t of angles(3)) screw((r-4)*cos(t),(r-4)*sin(t),.74,1.65,2*t+.1);
    });
  }
  rearPanel(-67,-88,43);
  rearPanel(137,76,23);
  for(const [loc,axis] of [[[-198,6,-36],[-1,0,0]],[[226,53,-36],[.95,.35,0]]]) {
    frame(loc,axis,0,()=>turned(0,0,[
      [6,-2,0,ink,matte],[6,2,0,ink,matte],[5,2.4,.8,steel,metal],
      [2.9,4,.25,steel,metal],[2.9,7,-.3,chrome,metal],
      [6.7,10,-.75,chrome,metal],[6.3,11.5,1,chrome,metal]
    ],16));
  }

  // Neck and bound fingerboard. The frets are separate domed metal strips.
  const halfWidth=x=>21.4+(length-x)*.014;
  const board=-3.15,join=172.2;
  function neckSection(x,depth) {
    const w=halfWidth(x);
    const samples=[];
    const add=(y,z,ny,nz,c,f)=>samples.push(vertex([x,y,z],unit([0,ny,nz]),c,f));
    for(let i=0;i<=22;i++) {
      const t=PI*i/22;
      add(-w*cos(t),-8.4-depth*sin(t),-cos(t)/w,-sin(t)/depth,wine,wood);
    }
    for(const s of [1,-1]) {
      if(s===1) {
        add(w,-8.24,1,0,ink,matte);
        add(w,-8.12,1,0,cream,lacquer);
        add(w,board-.44,1,0,cream,lacquer);
        add(w-.38,board,.18,.98,cream,lacquer);
        add(w-1.18,board,0,1,cream,lacquer);
        for(let i=0;i<=12;i++) {
          const y=(w-1.21)*(1-i/6);
          add(y,board,0,1,tint([.198,.114,.085],1+.105*sin(i*13.74)),wood);
        }
      } else {
        add(-w+1.18,board,0,1,cream,lacquer);
        add(-w+.38,board,-.18,.98,cream,lacquer);
        add(-w,board-.44,-1,0,cream,lacquer);
        add(-w,-8.12,-1,0,cream,lacquer);
        add(-w,-8.24,-1,0,ink,matte);
      }
    }
    return samples;
  }
  const stations=[join,232,239,249,267,286,440,length,633.2];
  let previous;
  for(const x of stations) {
    const depth=17.6+(length-x)*.009+(x<267?Math.min(15,(267-x)*.45):0);
    const section=neckSection(x,depth);
    if(previous) stitch(previous,section);
    if(x===join||x===633.2) {
      const side=x===join?-1:1;
      const rim=section.map(i=>vertex(positions.slice(i*3,i*3+3),[side,0,0],
                                     colors.slice(i*3,i*3+3),wood));
      if(side<0) rim.reverse();
      const center=vertex([x,0,-10],[side,0,0],wine,wood);
      rim.forEach((i,j)=>indices.push(center,i,rim[(j+1)%rim.length]));
    }
    previous=section;
  }
  for(let i=1;i<=22;i++) {
    const x=fret(i), w=halfWidth(x)-.47;
    let prev;
    for(const [y,b,ny] of [[-w,.16,-.99],[-w+1,1,-.15],[w-1,1,.15],[w,.16,.99]]) {
      const strip=[];
      for(let j=0;j<=8;j++) {
        const a=-PI/2+j*PI/8;
        strip.push(vertex([x+1.2*sin(a),y,board+1.15*b*cos(a)],
                          unit([sin(a)*b,ny,cos(a)*b]),chrome,metal));
      }
      if(prev) stitch(prev,strip,false);
      prev=strip;
    }
    if([3,5,7,9,12,15,17,19,21].includes(i)) {
      const mid=(fret(i-1)+x)/2;
      const double=i===12;
      for(const y of double?[-9.8,9.8]:[0]) {
        disk(mid,y,board-.12,3.85,.15,ink,matte,0,20);
        disk(mid,y,board-.06,3.46,.113,bone,lacquer,0,20);
      }
      for(const dx of double?[-3.4,3.4]:[0]) for(const sign of [-1,1]) {
        const y=sign*halfWidth(mid+dx);
        rod([mid+dx,y-sign*.25,-5.85],[mid+dx,y+sign*.08,-5.85],1,ink,matte,10);
      }
    }
  }
  box(630.93,0,board-.25,4.72,42.63,2.99,.38,cream,matte,.2);
  const slots=[-21.25,...[1,2,3,4,5,6].map(n=>lane(n,length)),21.25];
  for(let i=1;i<slots.length;i++) {
    box(630.93,(slots[i]+slots[i-1])/2,-.61,4.65,slots[i]-slots[i-1]-1.27,
        .87,.34,bone,matte,.26,2);
  }

  // A tilted 3 + 3 head with a stepped veneer and staggered tuning machines.
  const slope=13*PI/180;
  frame([632.85,0,-3.8],[sin(slope),0,cos(slope)],0,()=>{
    const head=outline([0,-21.34],[
      [19,-21.34,24,-36,40,-36,8],
      [73,-36,104,-34,128,-31,6],
      [144,-29,150,-18,153,-5,6],
      [155,4,148,7,143,17,4],
      [138,27,138,30,130,31,4],
      [112,33.25,65,36,40,36,6],
      [24,36,19,21.34,0,21.34,8],
      [-6,21.34,-6,-21.34,0,-21.34,5]
    ]);
    shell(head,[
      [-16,1.3,-1.57,wine,wood],[-15,.1,-.42,wine,wood],
      [-2,.1,0,wine,wood],[-1.94,.1,0,cream,lacquer],
      [-.58,.1,.12,cream,lacquer],[0,.68,1.44,cream,lacquer],
      [0,1.2,1.57,cream,lacquer],[0,1.28,1.57,ink,lacquer]
    ],false);
    plate(inset(head,1.28),true,1,(x,y)=>vertex([x,y,0],up,ink,lacquer));
    plate(inset(head,1.3),false,1,(x,y)=>vertex([x,y,-16],[0,0,-1],wine,wood));
    // Distinctive inlaid slivers, with no lettering or external textures.
    for(let i=-1;i<=1;i++) {
      const cx=119+i*6, r=i===0?16:10;
      const p=[[cx-1.9,-1],[cx+2,-r],[cx+1.9,1],[cx-2,r]];
      const ids=p.map(([x,y])=>vertex([x,y,.045],up,i===0?bone:cream,lacquer));
      quad(...ids);
    }
    box(24,0,.01,37,12,.9,5,iron,matte,.31);
    box(24,0,.69,35.6,10.7,.43,4.65,ink,lacquer,.12);
    for(const x of [10,38]) screw(x,0,1.16,1.48,x);
    for(const side of [-1,1]) for(let i=0;i<3;i++) {
      const x=40+33*i, y=side*(23-1.45*i);
      const n=side===1?6-i:i+1;
      const h=5+.52*i;
      disk(x,y,0,7.46,.85,steel,metal,.28,18);
      disk(x,y,.72,6.47,2.35,chrome,metal,.26,6);
      disk(x,y,3,4.2,.43,iron,metal,.1,14);
      disk(x,y,3.2,2.85,h+1.24,steel,metal,.32,16);
      disk(x,y,h+4.44,1.2,.06,ink,matte,0,12);
      const r=[0,.145,.17,.2,.35,.47,.61][n];
      const atNut=[.15*cos(slope)-3.7*sin(slope),lane(n,length),.15*sin(slope)+3.7*cos(slope)];
      // Strings wind on the inward tangent to clear adjacent posts.
      const start=[x,y-side*(2.85+r),h];
      rod(atNut,start,r,n>3?steel:chrome);
      turned(x,y,[[2.83,h-r,-1,steel,metal],[2.9+1.75*r,h,0,chrome,metal],
                  [2.83,h+r,1,steel,metal]],14,false);
      disk(x,y,-22,9,6.4,steel,metal,.9,16);
      disk(x,y,-22.71,6.8,1.03,iron,metal,.18,14);
      rod([x,y,-19],[x,side*(47-i),-19],2.34,chrome,metal);
      frame([x,side*(51-i),-19],[0,0,1],0,()=>{
        box(0,0,-3,19,12,6,3.26,cream,lacquer,2,4);
        rod([0,side*5,0],[0,side*6.64,0],2.1,chrome);
      });
    }
  });

  // Rounded soapbars. Slightly staggered pole-piece slots catch the light.
  for(const x of [39,154]) {
    const z=x===39?-3.19:-5.12;
    const spacing=x===39?10:9.54;
    box(x,0,-13,34.25,87,z+10.75,4.46,ink,matte,.84,6);
    box(x,0,z-3,33.8,86.3,3,4.14,[.104,.099,.112],lacquer,1.13,6);
    for(let j=0;j<6;j++) {
      const y=(j-2.5)*spacing;
      disk(x,y,z-.18,3.37,.28,ink,matte,0,18);
      disk(x,y,z+.08,2.81,.63,steel,metal,.11,18);
      screw(x,y,z+.76,2.69,j*1.22+x);
    }
    for(const side of [-1,1]) {
      const y=spacing*side;
      disk(x-2.35,y,z-.12,2.23,.22,ink,matte,0,14);
      screw(x-2.35,y,z+.06,1.72,y+x);
    }
  }

  // Separate bridge, individual saddles and a cast stop bar.
  for(const x of [0,-47]) {
    const y0=x===0?35:39;
    for(const s of [-1,1]) {
      const y=s*y0-.5;
      disk(x,y,-13,6.5,2.7,iron,metal,.32);
      disk(x,y,-10.55,6.17,2.95,steel,metal,.26);
      disk(x,y,-8,3.12,5,iron);
    }
    if(x===0) {
      box(0,-.5,-8.2,12.3,80,3.2,4.7,chrome,metal,.78,5);
      box(0,-.5,-5.6,10.8,61,.93,1.2,ink,matte,.31);
    } else {
      box(-47,-.5,-8.8,16,88,6.6,5.85,steel,metal,2.57,6);
      box(-48.6,-.5,-2.75,6.17,66,1.21,2.45,chrome,metal,.59,6);
    }
    for(const s of [-1,1]) {
      const y=s*y0-.5;
      disk(x,y,-5.3,4.85,3.57,chrome,metal,.61);
      screw(x,y,-1.7,4.33,x+.44*s);
    }
  }
  for(let n=1;n<=6;n++) {
    const y=lane(n,0);
    const r=[0,.145,.17,.2,.35,.47,.61][n];
    box(0,y,-4.87,7.91,8.71,2.55,.67,steel,metal,.43,2);
    box(0,y,-2.84,4,7.68,2.69,.85,chrome,metal,.78,3);
    rod([-5.54,y,-3.94],[6.12,y,-3.94],.95,steel);
    frame([5.98,y,-3.94],[1,0,0],0,()=>screw(0,0,0,1.37,n));
    frame([-39.13,y,-5.56],[1,0,0],0,()=>disk(0,0,0,1.97,.23,ink,matte,0,14));
    frame([-54.88,y,-5.56],[-1,0,0],0,()=>{
      disk(0,0,0,2.23,.24,iron,metal,0,12);
      disk(0,0,.19,1.63,.82,brass,metal,.27,12);
    });
    rod([-39,y,-5.56],[0,y,0],r,n>3?steel:chrome);
    rod([length,lane(n,length),0],[633,lane(n,length),-.1],r,chrome);
  }

  // Selector and two skirted knobs, all seated on the carved top.
  const selector=carve(137,76);
  frame([137,76,selector.z],selector.normal,0,()=>{
    disk(0,0,-.78,13.4,1.34,ink,matte,.23,32);
    disk(0,0,.48,12.43,.24,cream,matte,.07,32);
    disk(0,0,.64,7.76,1.77,steel,metal,.33,18);
    disk(0,0,2,6.72,2.45,chrome,metal,.3,6);
    frame([0,0,3.88],[.35,-.57,1],0,()=>{
      disk(0,0,0,1.73,9.6,chrome);
      turned(0,0,[[2.54,6,0,cream,matte],[3.62,14,0,bone,lacquer],
                  [3.17,15.2,1,bone,lacquer],[1.93,15.69,1.47,bone,lacquer]],16);
    });
  });
  for(const [x,y,a] of [[-39,-86,.93],[-93,-113,2.6]]) {
    const top=carve(x,y);
    frame([x,y,top.z-.32],top.normal,a,()=>{
      disk(0,0,-.49,11.6,1.54,iron,metal);
      turned(0,0,[
        [12.8,.65,0,ink,matte],[13.02,1.73,.16,ebony,lacquer],
        [12.51,2.8,1.21,ebony,lacquer],[9.9,3.65,.91,ebony,lacquer],
        [9.13,4.89,.21,ink,matte],[8.85,10.42,.19,ebony,lacquer],
        [8.42,11.21,1.34,ebony,lacquer]
      ],36);
      for(let i=0;i<21;i++) {
        const angle=-2.56+i*.256;
        frame([0,0,3.52],up,angle,()=>{
          const major=i%2===0;
          box(major?11:11.45,0,-.17,major?2.31:1.28,major?.51:.27,.23,.07,
              major?cream:steel,matte,0,1);
        });
      }
      disk(0,0,11.12,7.24,.27,brass,metal,.1,26);
      disk(0,0,11.32,6.08,.15,ink,lacquer,0,26);
      box(5.63,0,11.43,5.2,1,.17,.24,bone,matte,0,1);
    });
  }

  return {positions,normals,colors,finish,indices};
};
