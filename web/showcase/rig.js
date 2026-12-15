// SIM 'EM ALL · 2026-12-14 13:34 JST · Codex (GPT-6)
// Row-major matrices multiplying column vectors, meters, +Z up in the viewer.
const HandRig = (() => {
  'use strict';
  const I = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
  const transpose = m => I.map((_,i)=>m[(i%4)*4+(i>>2)]);
  const mul = (a,b) => I.map((_,i)=>{
    const j=i&12, k=i&3;
    return a[j]*b[k]+a[j+1]*b[4+k]+a[j+2]*b[8+k]+a[j+3]*b[12+k];
  });
  const transform = (m,[x,y,z]) => [0,4,8].map(i=>m[i]*x+m[i+1]*y+m[i+2]*z+m[i+3]);
  const scale = (x,y,z) => [x,0,0,0, 0,y,0,0, 0,0,z,0, 0,0,0,1];
  function rotate(axis,angle) {
    const a=(axis+1)%3,b=(axis+2)%3, m=I.slice();
    m[a*5]=m[b*5]=Math.cos(angle);
    m[a*4+b]=-(m[b*4+a]=Math.sin(angle));
    return m;
  }
  const zUp=rotate(0,Math.PI/2);
  function rest({rotation:[x,y,z,w]=[0,0,0,1],translation:[i,j,k]=[0,0,0],scale:s=[1,1,1]}) {
    return mul([
      1-2*(y*y+z*z), 2*(x*y-w*z), 2*(x*z+w*y), i,
      2*(x*y+w*z), 1-2*(x*x+z*z), 2*(y*z-w*x), j,
      2*(x*z-w*y), 2*(y*z+w*x), 1-2*(x*x+y*y), k,
      0,0,0,1
    ],scale(...s));
  }

  // Reader for these three embedded, tightly packed GLBs. No URL resolution.
  function read(bytes) {
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length);
    const u32=i=>view.getUint32(i,true);
    if (u32(0)!==0x46546c67 || u32(4)!==2 || u32(8)!==bytes.length ||
        u32(16)!==0x4e4f534a || u32(24+u32(12))!==0x004e4942)
      throw Error('GLB の形式を確認してください。');
    const data=JSON.parse(new TextDecoder().decode(bytes.subarray(20,20+u32(12))));
    function get(i) {
      const a=data.accessors[i], b=data.bufferViews[a.bufferView];
      const Type={5121:Uint8Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array}[a.componentType];
      const size={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}[a.type];
      if (!Type || !size || b.byteStride || a.sparse || b.buffer!==0)
        throw Error('モデルの頂点形式が変わりました。');
      return new Type(bytes.buffer,bytes.byteOffset+28+u32(12)+(b.byteOffset||0)+(a.byteOffset||0),a.count*size);
    }
    const parts=data.meshes[0].primitives.map(({indices,attributes:a,material})=>({
      indices:get(indices), position:get(a.POSITION), normal:get(a.NORMAL),
      joints:a.JOINTS_0==null?null:get(a.JOINTS_0),
      weights:a.WEIGHTS_0==null?null:get(a.WEIGHTS_0),
      color:data.materials[material].pbrMetallicRoughness.baseColorFactor.slice(0,3)
    }));
    const skin=data.skins?.[0];
    if (!skin) return {parts,data};
    const inverse=get(skin.inverseBindMatrices);
    const binds=skin.joints.map((_,i)=>transpose(inverse.subarray(16*i,16*i+16)));
    return {parts,data,binds,base:data.nodes.map(rest)};
  }

  function pose(model,rig,angles,left=false) {
    const {data,base,binds}=model, nodes=[],bones={};
    function visit(index,parent) {
      const node=data.nodes[index], name=node.name;
      let m=mul(parent,base[index]);
      const i=rig.order.indexOf(name);
      if (i!==-1) {
        let local=I;
        for (const axis of rig.eulerOrder[name]) {
          const k='XYZ'.indexOf(axis), [lo,hi]=rig.limits[name][axis]||[0,0];
          const degrees=Math.max(lo,Math.min(hi,angles[i][k]));
          local=mul(rotate(k,degrees*Math.PI/180*(left?rig.leftSigns[k]:1)),local);
        }
        m=mul(m,local);
      }
      nodes[index]=m;
      if (rig.lengths[name]) bones[name]={
        head:transform(m,[0,0,0]),tail:transform(m,[0,rig.lengths[name],0])
      };
      for (const child of node.children||[]) visit(child,m);
    }
    for (const root of data.scenes[data.scene].nodes) visit(root,zUp);
    const matrices=data.skins[0].joints.map((node,i)=>mul(nodes[node],binds[i]));
    return {bones,matrices};
  }

  // A single reflection would turn the mesh inside out. Reflect the symmetric
  // pick in its local X as well to keep a proper rotation on the left.
  function grip(rig,left=false) {
    const m=rig.pickMatrix.flat(), mirror=scale(-1,1,1);
    return left?mul(mul(mirror,m),mirror):m;
  }
  return {read,pose,grip,I,transpose,mul,scale,transform,rotate,zUp};
})();
if (typeof module!=='undefined') module.exports=HandRig;
