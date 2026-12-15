// SIM 'EM ALL · 2026-12-14 20:20 JST · Codex (GPT-6)
'use strict';
window.instrumentScene = function instrumentScene(canvas,models,rig,song) {
  const {I,mul,rotate,scale,transform,transpose,zUp}=HandRig;
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,preserveDrawingBuffer:false});
  if (!gl) throw Error('WebGL 2 が使用できません。');
  const program=gl.createProgram();
  function shader(type,source) {
    const s=gl.createShader(type);
    gl.shaderSource(s,'#version 300 es\n'+source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program,s);
  }
  shader(gl.VERTEX_SHADER,`
    layout(location=0) in vec3 vertex;
    layout(location=1) in vec3 normal;
    layout(location=2) in vec3 color;
    layout(location=3) in float finish;
    layout(location=4) in vec4 joints;
    layout(location=5) in vec4 weights;
    uniform mat4 projection,world,skin[16],light;
    uniform bool hand,depth;
    out vec3 pos,N,tint,lit;
    out float material,wrist;
    void main(){
      mat4 m=world;
      if(hand) {
        ivec4 j=ivec4(joints);
        mat4 bones=weights.x*skin[j.x]+weights.y*skin[j.y]+weights.z*skin[j.z]+weights.w*skin[j.w];
        m=world*bones;
      }
      vec4 p=m*vec4(vertex,1.);
      pos=p.xyz;N=mat3(m)*normal;
      material=finish;tint=color;
      wrist=-vertex.z*1000.;
      vec4 shadow=light*p;
      lit=shadow.xyz*.5+.5;
      gl_Position=depth?shadow:projection*p;
    }`);
  shader(gl.FRAGMENT_SHADER,`
    precision highp float;
    precision highp sampler2DShadow;
    uniform bool depth;
    uniform vec3 eye;
    uniform sampler2DShadow shadows;
    uniform vec2 texel;
    in vec3 pos,N,tint,lit;
    in float material,wrist;
    out vec4 frag;
    float sat(float x){return clamp(x,0.,1.);}
    float band(float x,float width){return 1.-smoothstep(0.,width,abs(x));}
    float shade(float nl){
      float bias=(.46+1.8*(1.-sat(nl)))/700.;
      vec3 p=vec3(lit.xy,lit.z-bias);
      float l=0.;
      for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)
        l+=texture(shadows,vec3(p.xy+vec2(x,y)*texel*1.3,p.z));
      return l/9.;
    }
    vec3 studio(vec3 r){
      vec3 b=vec3(.15,.18,.23)+vec3(.41,.42,.44)*sat(r.y+.2);
      b+=vec3(1.,.96,.88)*band(r.y+.25*r.x-.62,.20);
      b+=vec3(.56,.69,.96)*band(r.x+.22*r.y-.63,.08);
      b+=vec3(.85,.87,.88)*band(r.x+.35*r.z+.8,.19);
      b*=1.-.78*band(r.y+.08,.2);
      return b;
    }
    void main(){
      if(depth){frag=vec4(1.);return;}
      vec3 n=normalize(N),v=eye;
      vec3 sun=normalize(vec3(-.32,.68,1.));
      vec3 r=reflect(-v,n);
      float nl=dot(n,sun),a=shade(nl);
      float edge=pow(1.-sat(dot(n,v)),3.);
      float key=pow(sat(.44+.56*nl),1.55);
      float fill=sat(dot(n,normalize(vec3(.70,-.3,.2))));
      float rim=sat(dot(n,normalize(vec3(.10,.73,-.43))));
      float spec=sat(dot(n,normalize(sun+v)));
      vec3 ivory=vec3(1.,.955,.9);
      vec3 c=tint;
      if(material>3.5&&material<4.5) {
        // Satin casts with a contrasting cuff at the open end of the forearm.
        float cuff=1.-smoothstep(-27.5,-26.5,wrist);
        vec3 skin=mix(vec3(.74,.51,.38),vec3(.985,.89,.77),key);
        c=skin*(.51+.51*key+fill*.095)*(.67+.33*a);
        c+=.12*pow(spec,23.)*a+vec3(.11,.18,.23)*edge+.15*rim;
        vec3 sleeve=vec3(.13,.16,.19)*(.58+.55*key)+.11*edge;
        sleeve+=.025*sin(wrist*3.)+.055*band(wrist+30.,1.9);
        sleeve+=tint*band(wrist+38.,1.65);
        c=mix(c,sleeve,cuff);
      } else if(material>4.5) {
        c=tint*(.65+.36*key)*(.65+.35*a)+.15*edge+.38*pow(spec,64.)*a;
      } else if(material>.5 && material<1.5) {
        c*=studio(r)*(.52+.48*a)+.22*edge+.13*key;
        c+=vec3(.35)*pow(spec,55.)*a;
      } else {
        float grain=sin(pos.y*2.3+.7*sin(pos.x*.054)+.35*sin(pos.x*.137+pos.y*.9));
        if(material>2.5) c*=.93+.07*grain+.09*sin(pos.y*1.12+pos.x*.012);
        c*=.49+.55*key+.12*fill;
        c*=.49+.51*a;
        c+=.10*edge+.11*rim+.11*pow(spec,32.)*a;
        if(material>1.5&&material<2.5){
          float stripe=band(r.y+r.x*.27+.36,.17);
        c+=.039*studio(r)+(.052*stripe+.14*edge)*a;
          c+=.017*sin(.061*pos.x+.048*pos.y+grain*.10)*c;
          c+=.21*pow(spec,124.)*a;
          c*=vec3(.91,.85,.87);
        }
      }
      frag=vec4(c,1.);
    }`);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const u=Object.fromEntries(['world','projection','light','hand','depth','skin[0]','eye','texel','shadows']
      .map(n=>[n,gl.getUniformLocation(program,n)]));
  const matrix=(key,m)=>gl.uniformMatrix4fv(u[key],false,transpose(m));
  gl.enable(gl.DEPTH_TEST);
  const shadow=gl.createFramebuffer(),texture=gl.createTexture();
  const sw=1792,sh=896;
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texStorage2D(gl.TEXTURE_2D,1,gl.DEPTH_COMPONENT24,sw,sh);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_FUNC,gl.LEQUAL);
  for(const k of [gl.TEXTURE_MAG_FILTER,gl.TEXTURE_MIN_FILTER]) gl.texParameteri(gl.TEXTURE_2D,k,gl.LINEAR);
  for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER,shadow);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,texture,0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) throw Error('シャドウ描画に失敗しました。');
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  gl.uniform1i(u.shadows,0);
  gl.uniform2f(u.texel,1/sw,1/sh);

  const unit=v=>v.map(n=>n/Math.hypot(...v));
  const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x];
  function camera({center,eye,up=[0,1,0],roll=0,yaw=0,tilt=0,width,height,zoom=1},w,h,range=1300) {
    const z=unit(eye),x=unit(cross(up,z)),y=cross(z,x);
    const basis=[...x,0,...y,0,...z,0,0,0,0,1];
    const view=mul(rotate(2,roll),mul(rotate(0,tilt),mul(rotate(1,yaw),basis)));
    transform(view,center).forEach((v,i)=>view[4*i+3]=-v);
    const px=zoom*Math.min(w/width,h/height);
    return {projection:mul(scale(2*px/w,2*px/h,-2/range),view),eye:view.slice(8,11),px};
  }
  const light=camera({center:[280,0,0],eye:[-.32,.68,1],width:1140,height:570},sw,sh,700);
  matrix('light',light.projection);
  function mesh(parts,changing=false) {
    const vao=gl.createVertexArray(),buffers=[];
    gl.bindVertexArray(vao);
    function bind(data,i,n) {
      if(!data) return;
      const b=gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER,b);
      gl.bufferData(gl.ARRAY_BUFFER,data instanceof Float32Array?data:Float32Array.from(data),changing?gl.DYNAMIC_DRAW:gl.STATIC_DRAW);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i,n,gl.FLOAT,false,0,0);
      buffers[i]=b;
    }
    bind(parts.positions||parts.position,0,3);bind(parts.normals||parts.normal,1,3);
    bind(parts.colors,2,3);bind(parts.finish,3,1);
    bind(parts.joints,4,4);bind(parts.weights,5,4);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,Uint32Array.from(parts.indices),gl.STATIC_DRAW);
    return {vao,buffers,count:parts.indices.length};
  }
  const instrument=mesh(buildInstrument());
  const hands=[mesh(models.R.parts[0]),mesh(models.L.parts[0])];
  const blade=models.pick.parts.map(p=>mesh(p));

  // Thin cylinders along the simulated, laterally and vertically moving spans.
  const sides=8, segments=99;
  const pos=new Float32Array(6*(segments+1)*sides*3);
  const norm=new Float32Array(pos.length),color=new Float32Array(pos.length),indices=[];
  for(let s=0;s<6;s++) for(let i=0;i<=segments;i++) for(let j=0;j<sides;j++){
    const a=((segments+1)*s+i)*sides+j,b=a-j+(j+1)%sides;
    const t=2*Math.PI*j/sides;
    norm[a*3+1]=Math.cos(t);norm[a*3+2]=Math.sin(t);
    if(i<segments) indices.push(a,b,a+sides,b,b+sides,a+sides);
  }
  const strings=mesh({positions:pos,normals:norm,colors:color,indices},true);
  const stations=[0,...song.stations,song.scale];
  const samples=Array.from({length:segments+1},(_,i)=>{
    const j=Math.min(32,Math.floor(i/3)),f=i/3-j;
    return [j,f,stations[j]+f*(stations[j+1]-stations[j])];
  });
  function spans(frame,gain,px) {
    let n=0;
    for(let s=0;s<6;s++){
      const st=frame.state[s],fx=GuitarMotion.fretX(Math.max(st.fret,0));
      const radius=Math.max([.584,.457,.33,.203,.14,.114][s],.58/px);
      const flash=Math.max(0,1-(frame.t-st.t)/.119);
      const base=st.pull?[.39,1,.87]:[1,.48,.12];
      const a=flash*(st.lift?0:1);
      const tint=[.88,.87,.81].map((x,j)=>x+a*(base[j]-x));
      function component(j,axis){
        return j<1||j>32 ? 0 : frame.motion[64*s+axis*32+j-1]*gain;
      }
      for(const [j,u,x] of samples) {
        const h=component(j,0)*(1-u)+component(j+1,0)*u;
        const v=component(j,1)*(1-u)+component(j+1,1)*u;
        const y=GuitarMotion.lane(6-s,x)-h;
        const z=-v-(st.fret>0?1.55*Math.min(x/fx,(song.scale-x)/(song.scale-fx)):0);
        for(let b=0;b<sides;b++){
          pos[n]=x;pos[n+1]=y+radius*norm[n+1];pos[n+2]=z+radius*norm[n+2];
          color[n]=tint[0];color[n+1]=tint[1];color[n+2]=tint[2];n+=3;
        }
      }
    }
    for(const [i,data] of [[0,pos],[2,color]]){
      gl.bindBuffer(gl.ARRAY_BUFFER,strings.buffers[i]);
      gl.bufferSubData(gl.ARRAY_BUFFER,0,data);
    }
  }
  function draw(part,world,props,skin) {
    gl.bindVertexArray(part.vao);
    gl.uniform1i(u.hand,!!skin);
    matrix('world',world);
    if(skin) gl.uniformMatrix4fv(u['skin[0]'],false,skin);
    if(props){
      gl.vertexAttrib3f(2,...props[0]);
      gl.vertexAttrib1f(3,props[1]);
    }
    gl.drawElements(gl.TRIANGLES,part.count,gl.UNSIGNED_INT,0);
  }
  function frame(state,params) {
    const w=canvas.width,h=canvas.height;
    const cam=camera(params,w,h);
    matrix('projection',cam.projection);
    gl.uniform3fv(u.eye,cam.eye);
    spans(state,params.magnify||1,cam.px);
    const pose=(model,q,left)=>HandRig.pose(model,rig,q,left).matrices.flatMap(transpose);
    const right=!params.hideHands && pose(models.R,state.right.angles,false);
    const left=!params.hideHands && pose(models.L,state.left.angles,true);
    const pick=state.right && mul(state.right.pick,zUp);
    for(const depth of [true,false]) {
      gl.uniform1i(u.depth,depth);
      if(depth) {gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(2.05,2);}
      else gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.bindTexture(gl.TEXTURE_2D,depth?null:texture);
      gl.bindFramebuffer(gl.FRAMEBUFFER,depth?shadow:null);
      gl.viewport(0,0,depth?sw:w,depth?sh:h);
      gl.clear(gl.DEPTH_BUFFER_BIT|gl.COLOR_BUFFER_BIT);
      draw(instrument,I);
      if (!depth) {
        gl.vertexAttrib1f(3,5);
        draw(strings,I);
      }
      if(!params.hideHands) {
        draw(hands[0],state.right.world,[[1,.33,.1],4],right);
        draw(hands[1],state.left.world,[[.3,.87,.79],4],left);
      }
      if (pick) {
        draw(blade[0],pick,[[1,.245,.052],5]);
        draw(blade[1],pick,[[1,.62,.13],5]);
      }
    }
    return cam;
  }
  return {frame};
};
