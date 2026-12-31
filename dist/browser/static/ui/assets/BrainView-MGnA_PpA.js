import{s as J,r as x,j as T}from"./index-DqEN_lpd.js";import{S as tt,P as et,G as it,V as st,a as F,W as at,b as G,c as V,M as U,d as ot,A as Y,D as nt,E as rt,e as ht,H as lt,R as ct,U as ut,O as dt,B as N,f as S,g as ft,h as pt,C as vt,i as mt,L as gt,j as wt,k as yt,l as L}from"./OutputPass-Q9pUAY2q.js";const X={y:-18,z:6};function I(d,t,e,i,s){d[t]=-(i-X.y),d[t+1]=s-X.z,d[t+2]=-e}function j(d,t,e){const i=new Float32Array(3);return I(i,0,d,t,e),[i[0],i[1],i[2]]}function xt(d){const t=new DataView(d);if(d.byteLength<8||t.getUint32(0,!1)!==1380794929)throw new Error("Not a brain file");const e=t.getUint32(4,!0),i=JSON.parse(new TextDecoder().decode(new Uint8Array(d,8,e))),s=8+e,a=r=>{const y=i.arrays[r];if(!y)throw new Error(`The brain file has no ${r}`);const b=s+y.offset;return y.type==="i2"?new Int16Array(d,b,y.count):y.type==="i4"?new Int32Array(d,b,y.count):new Uint8Array(d,b,y.count)},n=r=>{const y=new Float32Array(r.length);for(let b=0;b<r.length;b+=3)I(y,b,r[b]*i.scale,r[b+1]*i.scale,r[b+2]*i.scale);return y},o=a("vertices"),m=o.length/3,h=new Float32Array(m*3);let v=0,f=0,u=0;for(let r=0;r<m;r++)v=v+o[r]<<16>>16,f=f+o[m+r]<<16>>16,u=u+o[2*m+r]<<16>>16,I(h,r*3,v*i.scale,f*i.scale,u*i.scale);const p=a("faces"),g=new Uint32Array(p.length);for(let r=0,y=0;r<p.length;r++)g[r]=y+=p[r];const c=Object.keys(i.arrays).filter(r=>r.startsWith("fibres.")).map(r=>n(a(r))),w=new Float32Array(c.reduce((r,y)=>r+y.length,0));let R=0;for(const r of c)w.set(r,R),R+=r.length;return{vertices:h,faces:g,depth:Float32Array.from(a("depth"),r=>r/255),fibres:w,fibrePoints:i.fibrePoints,anchors:{episodic:n(a("anchors.episodic")),semantic:n(a("anchors.semantic")),procedural:n(a("anchors.procedural")),working:n(a("anchors.working"))}}}let W=null;function bt(d){return W??=(async()=>{const t=await fetch(d);if(!t.ok||!t.body)throw new Error(`Could not load the brain (${t.status})`);return xt(await new Response(t.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer())})().catch(t=>{throw W=null,t}),W}const At=["episodic","semantic","procedural"];function Mt(d,t){const e=new Float32Array(d.length*3);for(const i of At){const s=d.map((u,p)=>({m:u,i:p})).filter(({m:u})=>J(u.type)===i),a=t[i],n=a.length/3;if(!s.length||!n)continue;const o=new Map;for(const u of s)o.set(u.m.project??"",[...o.get(u.m.project??"")??[],u]);const m=[...o].sort(([u,p],[g,c])=>c.length-p.length||u.localeCompare(g)),h=Math.min(n,Math.max(s.length,24)),v=new Set(Array.from({length:h},(u,p)=>p));let f=0;for(const[,u]of m){u.sort((c,w)=>c.m.id.localeCompare(w.m.id));const p=St(a,v,f),g=[...v].sort((c,w)=>$(a,c,p)-$(a,w,p));u.forEach((c,w)=>{const R=g.length?g[w%g.length]:w%h,r=g.length?Math.floor(w/g.length):1+Math.floor(w/h);for(let y=0;y<3;y++)e[c.i*3+y]=a[R*3+y]+(r?Math.sin(r*2.4+y*2.1+w)*1.6:0);v.delete(R)}),f=p}}return e}function $(d,t,e){return(d[t*3]-d[e*3])**2+(d[t*3+1]-d[e*3+1])**2+(d[t*3+2]-d[e*3+2])**2}function St(d,t,e){let i=e,s=-1;for(const a of t){const n=$(d,a,e);n>s&&(s=n,i=a)}return i}const _=8,O=`
  #define STEEL vec3(0.610, 0.680, 0.716)
  #define BONE vec3(0.905, 0.888, 0.856)
  // Steel held against the night: cooler and deeper, for the glass.
  #define GLASS vec3(0.440, 0.560, 0.665)
  #define NIGHT vec3(0.034, 0.046, 0.058)
  #define RED vec3(0.955, 0.028, 0.072)
  #define EMBER vec3(0.407, 0.024, 0.053)
`,Q=`
  uniform vec4 uHot[${_}];
  float heatAt(vec3 p, float reach) {
    float h = 0.0;
    for (int i = 0; i < ${_}; i++) {
      vec3 d = p - uHot[i].xyz;
      h += uHot[i].w * exp(-dot(d, d) / (reach * reach));
    }
    return min(h, 1.6);
  }
`,Rt=`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`,Et=`
  ${O}
  uniform vec2 uCentre;
  uniform float uAspect;
  uniform float uRadius;
  uniform float uGrow;
  varying vec2 vUv;
  float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    vec2 d = (vUv - uCentre) * vec2(uAspect, 1.0);
    float r = length(d) / uRadius;
    vec3 page = vec3(0.00335, 0.00478, 0.00700);
    vec3 halo = vec3(0.0075, 0.0112, 0.0155) * exp(-r * r * 2.0);
    vec3 warm = EMBER * 0.022 * exp(-dot(d - vec2(0.02, -0.02), d - vec2(0.02, -0.02)) / (uRadius * uRadius * 0.16));
    float edge = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
    vec3 c = page + (halo + warm) * edge * uGrow;
    c += (grain(gl_FragCoord.xy) - 0.5) * 0.0011;
    gl_FragColor = vec4(c, 1.0);
  }
`,Pt=`
  attribute float aDepth;
  varying float vDepth;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vPos;
  void main() {
    vDepth = aDepth;
    vPos = position;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`,Tt=`
  ${O}
  ${Q}
  uniform float uGrow;
  varying float vDepth;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vPos;
  void main() {
    vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
    vec3 v = normalize(vView);
    float facing = clamp(dot(n, v), 0.0, 1.0);
    float rim = pow(1.0 - facing, 2.6);
    // The surface forms from the stem upwards behind a bright edge.
    float level = (vPos.y + 80.0) / 160.0;
    float front = uGrow * 1.35 - 0.1;
    float made = smoothstep(front, front - 0.10, level);
    float edge = exp(-pow((level - front) * 26.0, 2.0)) * step(uGrow, 0.999);

    float open = smoothstep(0.85, 0.12, vDepth);
    vec3 key = normalize(vec3(-0.55, 0.70, 0.48));
    vec3 low = normalize(vec3(0.80, -0.30, 0.30));
    float lit = max(dot(n, key), 0.0);
    float gloss = pow(max(dot(reflect(-key, n), v), 0.0), 26.0);
    float under = pow(max(dot(n, low), 0.0), 2.0);

    // Dark glass: the folds read by light on their crowns, the grooves stay night.
    vec3 c = NIGHT * (0.10 + 1.25 * lit * lit * open);
    c += GLASS * (pow(rim, 1.25) * 0.62 + rim * 0.10) * open;
    c += BONE * gloss * 0.17 * open;
    c += EMBER * under * under * 0.20 * open;
    float heat = heatAt(vPos, 15.0);
    c += RED * heat * (0.045 + 0.20 * lit * open + 0.62 * rim * open);
    float body = 0.62 + 0.3 * rim;
    c = c * made + (STEEL * 0.5 + BONE * 0.5) * edge * (0.3 + rim) * 0.8;
    gl_FragColor = vec4(c, body * made);
  }
`,Ft=`
  uniform float uTime;
  uniform float uMotion;
  attribute float aAlong;
  attribute float aSeed;
  attribute vec3 aDir;
  varying float vAlong;
  varying float vSeed;
  varying float vSheen;
  varying float vNear;
  varying vec3 vPos;
  void main() {
    vAlong = aAlong;
    vSeed = aSeed;
    vPos = position;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 d = normalize(normalMatrix * aDir);
    // Threads shine where they run across the light, like silk.
    float along = dot(d, normalize(vec3(-0.45, 0.75, 0.55)));
    vSheen = pow(1.0 - along * along, 3.0);
    vNear = clamp((modelViewMatrix * vec4(position, 1.0)).z - (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).z, -80.0, 80.0) / 160.0 + 0.5;
    gl_Position = projectionMatrix * mv;
  }
`,kt=`
  ${O}
  ${Q}
  uniform float uTime;
  uniform float uMotion;
  uniform float uGrow;
  varying float vAlong;
  varying float vSeed;
  varying float vSheen;
  varying float vNear;
  varying vec3 vPos;
  void main() {
    // Grow from the stem and the middle out to the folds.
    float reach = uGrow * 1.7 - vSeed * 0.5;
    float back = 1.0 - vAlong;
    float grown = smoothstep(reach, reach - 0.08, back);
    float tip = exp(-pow((back - reach) * 18.0, 2.0)) * step(uGrow, 0.999);
    float drift = uMotion * pow(0.5 + 0.5 * sin((vAlong * 1.6 + vSeed * 7.0) * 6.2831 - uTime * 0.7), 10.0);
    // Where they bundle up on the way to the stem they would burn out: thin them.
    float bundle = 1.0 - 0.82 * smoothstep(0.35, 0.95, vAlong);
    float base = (0.010 + 0.070 * vSheen) * (0.30 + 1.0 * vNear) * (0.6 + 0.8 * vSeed) * bundle;
    float heat = heatAt(vPos, 13.0);
    vec3 c = GLASS * base * (1.25 + drift * 1.1);
    c = mix(c, RED * (base * 4.5 + 0.02), clamp(heat, 0.0, 1.0) * 0.9);
    c = c * grown + BONE * tip * 0.5;
    gl_FragColor = vec4(c, 1.0);
  }
`,zt=`
  uniform float uTime;
  uniform float uMotion;
  uniform float uGrow;
  uniform float uPx;
  uniform float uUntil;
  uniform float uPicking;
  uniform float uWave;
  uniform vec3 uWaveFrom;
  uniform float uSize;
  attribute float aStrength;
  attribute float aArchived;
  attribute float aTurn;
  attribute float aSaved;
  attribute float aDim;
  attribute float aPicked;
  attribute float aFlash;
  varying float vBright;
  varying float vRed;
  varying float vCool;
  varying float vRing;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec4 mid = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float near = clamp((mv.z - mid.z) / 160.0 + 0.5, 0.0, 1.0);

    // Arrival: they switch on in the order they were saved.
    float turn = (uGrow - 0.32) / 0.68 - aTurn * 0.86;
    float on = smoothstep(0.0, 0.03, turn);
    float spark = exp(-max(turn, 0.0) * 16.0) * on * step(uGrow, 0.999);
    float saved = step(aSaved, uUntil);
    float fresh = saved * exp(-max(uUntil - aSaved, 0.0) / 90.0) * step(uUntil, 1.0e12);

    // A recall searches outwards from the front of the brain.
    float swept = 0.0;
    if (uWave > 0.0) {
      float age = uTime - uWave;
      swept = exp(-pow((distance(position, uWaveFrom) - age * 150.0) / 13.0, 2.0)) * smoothstep(1.6, 1.0, age);
    }
    float since = uTime - aPicked;
    float picked = aPicked > 0.0 && since > 0.0 && uUntil > 1.0e12 ? 1.0 : 0.0;
    float pop = picked * exp(-since * 2.6);
    float flashAge = uTime - aFlash;
    float flash = flashAge > 0.0 ? exp(-flashAge * 1.1) : 0.0;

    float breathe = 1.0 + uMotion * 0.10 * sin(uTime * 0.9 + aTurn * 90.0);
    float quiet = (1.0 - 0.86 * aDim) * (1.0 - 0.30 * uPicking * (1.0 - picked) * step(1.0e12, uUntil)) * mix(1.0, 0.25, aArchived);
    vRed = clamp(picked + flash, 0.0, 1.0);
    vBright = on * saved * (quiet * (0.55 + 1.25 * aStrength) * (0.45 + 0.75 * near) * breathe + spark * 1.4 + fresh * 1.1 + swept * 0.9 + picked * 0.9 + pop * 2.0 + flash * 2.0);
    vCool = 1.0 - aStrength;
    vRing = picked > 0.5 ? since : (flash > 0.02 ? flashAge : -1.0);
    float size = (3.8 + 5.4 * aStrength) * uSize * (1.0 + 0.7 * spark + 0.5 * swept + 1.1 * picked + 1.5 * pop + 1.4 * flash);
    // Room for the glow around the core.
    gl_PointSize = clamp(size * 3.6 * uPx * (430.0 / -mv.z), 2.0, 160.0);
    gl_Position = projectionMatrix * mv;
  }
`,Ct=`
  ${O}
  varying float vBright;
  varying float vRed;
  varying float vCool;
  varying float vRing;
  void main() {
    if (vBright < 0.004) discard;
    float d = length(gl_PointCoord * 2.0 - 1.0);
    if (d > 1.0) discard;
    float core = smoothstep(0.24, 0.10, d);
    float glow = exp(-d * d * 9.0) * 0.34 * (1.0 - d);
    float ring = 0.0;
    if (vRing >= 0.0) {
      float r = 0.25 + vRing * 0.85;
      ring = smoothstep(0.05, 0.0, abs(d - r)) * exp(-vRing * 2.2) * 0.8;
    }
    vec3 tint = mix(BONE, STEEL * 0.8, vCool);
    vec3 c = mix(tint, RED, vRed);
    vec3 heart = mix(tint * 1.15, vec3(1.0, 0.52, 0.50), vRed);
    gl_FragColor = vec4((heart * core + c * glow + c * ring) * vBright, 1.0);
  }
`,Lt=`
  uniform vec2 uScreen;
  attribute vec3 aNext;
  attribute float aSide;
  attribute float aAlong;
  attribute float aLane;
  varying float vAlong;
  varying float vSide;
  varying float vLane;
  void main() {
    vAlong = aAlong;
    vSide = aSide;
    vLane = aLane;
    vec4 a = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    vec4 b = projectionMatrix * modelViewMatrix * vec4(aNext, 1.0);
    vec2 d = (b.xy / b.w - a.xy / a.w) * uScreen;
    vec2 across = normalize(vec2(-d.y, d.x) + 1e-5);
    a.xy += across * aSide * 5.0 / uScreen * a.w;
    gl_Position = a;
  }
`,Bt=`
  ${O}
  uniform float uTime;
  uniform float uStart;
  uniform float uLoop;
  varying float vAlong;
  varying float vSide;
  varying float vLane;
  void main() {
    float t = uTime - uStart - vLane * 0.16;
    if (t < 0.0) discard;
    float head = uLoop > 0.5 ? t / 0.95 : 2.0;
    float drawn = smoothstep(head, head - 0.03, vAlong);
    // Then a pulse now and again, while the recall is on screen.
    float again = uLoop > 0.5 ? fract((t - 1.6) / 4.2) * 2.4 : 3.0;
    float lead = t > 1.6 ? again : head;
    float tail = vAlong < lead ? exp(-(lead - vAlong) * 7.0) : exp(-(vAlong - lead) * 60.0);
    float beam = exp(-vSide * vSide * 26.0);
    float halo = exp(-vSide * vSide * 4.0) * 0.22;
    float ends = smoothstep(0.0, 0.05, vAlong);
    vec3 c = RED * (beam * 0.34 + halo * 0.25) * drawn;
    c += (RED + vec3(0.35, 0.22, 0.20) * beam) * (beam + halo) * tail * 1.5 * drawn;
    gl_FragColor = vec4(c * ends, 1.0);
  }
`,k={yaw:.42,pitch:.16},Z=26,q={w:90,h:70},Gt=44,Ot=20,Dt=2.6,B=(d,t,e,i)=>d+(t-d)*(1-Math.exp(-e*i));class Ut{renderer;composer;bloom;scene=new tt;camera=new et(Z,1,10,3e3);brain=new it;shared={uTime:{value:0},uMotion:{value:1},uGrow:{value:0},uHot:{value:Array.from({length:_},()=>new st(0,0,0,0))},uPx:{value:1}};lightMat;pathMat;backdrop;observers=[];anatomy=null;lights=[];index=new Map;places=new Float32Array(0);points=null;paths=null;callouts=[];labelBoxes=[];reticle=null;yaw=k.yaw;pitch=k.pitch;toYaw=k.yaw;toPitch=k.pitch;spin=0;zoom=1;toZoom=1;target=new F;toTarget=new F;fit=420;toShift={x:0,y:0};shift={x:0,y:0};focused=null;insets={top:0,right:0,bottom:0,left:0};width=1;height=1;ratio=1;raf=0;last=0;born=0;visible=!0;still=!1;slow=0;past=!1;hot=[];recall={ids:[],at:0};drag=null;host;events;constructor(t,e){this.host=t,this.events=e,this.renderer=new at({antialias:!1,alpha:!1,powerPreference:"high-performance"}),this.renderer.setClearColor(724756,1);const i=this.renderer.domElement;i.style.display="block",i.style.touchAction="pan-y",t.appendChild(i),this.backdrop=new G({vertexShader:Rt,fragmentShader:Et,depthTest:!1,depthWrite:!1,uniforms:{uCentre:{value:new V(.5,.5)},uAspect:{value:1},uRadius:{value:.6},uGrow:this.shared.uGrow}});const s=new U(new ot(2,2),this.backdrop);s.frustumCulled=!1,s.renderOrder=-10,this.scene.add(s,this.brain);const a={transparent:!0,depthWrite:!1,depthTest:!1,blending:Y};this.lightMat=new G({...a,vertexShader:zt,fragmentShader:Ct,uniforms:{...this.shared,uUntil:{value:1e15},uBase:{value:0},uPicking:{value:0},uWave:{value:-1},uWaveFrom:{value:new F},uSize:{value:1}}}),this.pathMat=new G({...a,side:nt,vertexShader:Lt,fragmentShader:Bt,uniforms:{...this.shared,uStart:{value:0},uScreen:{value:new V(1,1)},uLoop:{value:1}}}),this.composer=new rt(this.renderer,new ht(1,1,{type:lt,samples:4})),this.composer.addPass(new ct(this.scene,this.camera)),this.bloom=new ut(new V(256,256),.42,.6,.8),this.composer.addPass(this.bloom),this.composer.addPass(new dt),i.addEventListener("pointerdown",this.onDown),i.addEventListener("pointermove",this.onMove),i.addEventListener("pointerup",this.onUp),i.addEventListener("pointercancel",this.onCancel),i.addEventListener("wheel",this.onWheel,{passive:!1}),document.addEventListener("visibilitychange",this.wake);const n=new ResizeObserver(()=>this.resize());n.observe(t);const o=new IntersectionObserver(([m])=>{this.visible=m.isIntersecting,this.wake()});o.observe(t),this.observers.push(n,o),this.resize(),this.wake()}setAnatomy(t){this.anatomy=t;const e=new N;e.setAttribute("position",new S(t.vertices,3)),e.setAttribute("aDepth",new S(t.depth,1)),e.setIndex(new S(t.faces,1)),e.computeVertexNormals();const i=new U(e,new G({transparent:!0,blending:vt,blendSrc:pt,blendDst:ft,vertexShader:Pt,fragmentShader:Tt,uniforms:this.shared}));i.renderOrder=4;const s=new U(e,new mt({colorWrite:!1,polygonOffset:!0,polygonOffsetFactor:1,polygonOffsetUnits:1}));s.renderOrder=1,this.brain.add(s,i,this.buildFibres(t)),this.born=0}buildFibres(t){const e=t.fibrePoints,i=t.fibres.length/3/e,s=new Float32Array(i*e),a=new Float32Array(i*e),n=new Float32Array(i*e*3),o=new Uint32Array(i*(e-1)*2);let m=0;for(let f=0;f<i;f++)for(let u=0;u<e;u++){const p=f*e+u;s[p]=u/(e-1),a[p]=f*.618034%1;const g=Math.max(0,u-1)+f*e,c=Math.min(e-1,u+1)+f*e;for(let w=0;w<3;w++)n[p*3+w]=t.fibres[c*3+w]-t.fibres[g*3+w];u<e-1&&(o[m++]=p,o[m++]=p+1)}const h=new N;h.setAttribute("position",new S(t.fibres,3)),h.setAttribute("aAlong",new S(s,1)),h.setAttribute("aSeed",new S(a,1)),h.setAttribute("aDir",new S(n,3)),h.setIndex(new S(o,1));const v=new gt(h,new G({transparent:!0,depthWrite:!1,depthTest:!1,blending:Y,vertexShader:Ft,fragmentShader:kt,uniforms:this.shared}));return v.frustumCulled=!1,v.renderOrder=5,v}setLights(t,e){this.lights=t,this.places=e,this.index=new Map(t.map((o,m)=>[o.id,m]));const i=t.length,s=i?Math.min(...t.map(o=>o.savedAt)):0;this.lightMat.uniforms.uBase.value=s;const a=new N,n=(o,m,h)=>a.setAttribute(o,new S(Float32Array.from({length:i*m},(v,f)=>h(f)),m));a.setAttribute("position",new S(e,3)),n("aStrength",1,o=>t[o].strength),n("aArchived",1,o=>Number(t[o].archived)),n("aTurn",1,o=>t[o].turn),n("aSaved",1,o=>(t[o].savedAt-s)/6e4),n("aDim",1,()=>0),n("aPicked",1,()=>0),n("aFlash",1,()=>-100),this.points&&(this.brain.remove(this.points),this.points.geometry.dispose()),this.points=new wt(a,this.lightMat),this.points.frustumCulled=!1,this.points.renderOrder=7,this.brain.add(this.points),this.lightMat.uniforms.uSize.value=Math.min(1.25,Math.max(.62,Math.sqrt(420/Math.max(1,i)))),this.recall.ids.length&&this.lightRecall()}setShown(t){this.fill("aDim",e=>t&&!t.has(e.id)?1:0)}setUntil(t){this.lightMat.uniforms.uUntil.value=t===null?1e15:(t-this.lightMat.uniforms.uBase.value)/6e4,this.past=t!==null,this.paths&&(this.paths.visible=!this.past)}flash(t){const e=this.shared.uTime.value,i=new Map(t.map((s,a)=>[s,e+a*.09]));this.edit("aFlash",(s,a)=>i.get(s.id)??a),this.heat(t,e,e+3)}showRecall(t,e=!1){const i=this.shared.uTime.value,s=e||this.still?0:1.25;this.recall={ids:t,at:i+s},this.lightMat.uniforms.uWave.value=s?i:-1,this.lightMat.uniforms.uWaveFrom.value.fromArray(this.front(0));const a=this.lightRecall();return this.still?0:(s+a*.16+1.3)*1e3}lightRecall(){const{at:t}=this.recall,e=this.recall.ids.filter(s=>this.index.has(s)).slice(0,Ot),i=new Map(e.map((s,a)=>[s,a]));return this.fill("aPicked",s=>i.has(s.id)?t+i.get(s.id)*.16:0),this.lightMat.uniforms.uPicking.value=e.length?1:0,this.hot=[],this.heat(e,t,1/0),this.drawPaths(e,t+.35),e.length}clearRecall(){this.recall={ids:[],at:0},this.lightMat.uniforms.uWave.value=-1,this.lightRecall()}heat(t,e,i){this.hot=[...this.hot.filter(s=>s.until>this.shared.uTime.value),...t.filter(s=>this.index.has(s)).map((s,a)=>({id:s,from:e+a*.16,until:i}))].slice(-_)}front(t){const e=this.anatomy?.anchors.working;if(!e?.length)return[-60,10,20];const i=t%(e.length/3)*3;return[e[i],e[i+1],e[i+2]]}drawPaths(t,e){if(this.paths&&(this.brain.remove(this.paths),this.paths.geometry.dispose(),this.paths=null),!t.length||!this.anatomy)return;const i=Gt,s=t.length*i*2,a=new Float32Array(s*3),n=new Float32Array(s*3),o=new Float32Array(s),m=new Float32Array(s),h=new Float32Array(s),v=[];t.forEach((u,p)=>{const g=this.index.get(u)*3,c=new F(this.places[g],this.places[g+1],this.places[g+2]),w=new F().fromArray(this.front(p+1)),R=26+p%4*7,r=c.clone().multiplyScalar(.55).add(new F(6,R,0)),y=w.clone().multiplyScalar(.55).add(new F(8,R*.9,0)),b=new yt(c,r,y,w).getPoints(i-1);b.forEach((D,E)=>{const z=E<i-1?b[E+1]:D.clone().multiplyScalar(2).sub(b[E-1]);for(const P of[0,1]){const l=(p*i+E)*2+P;D.toArray(a,l*3),z.toArray(n,l*3),o[l]=P*2-1,m[l]=E/(i-1),h[l]=p}if(E<i-1){const P=(p*i+E)*2;v.push(P,P+1,P+2,P+1,P+3,P+2)}})});const f=new N;f.setAttribute("position",new S(a,3)),f.setAttribute("aNext",new S(n,3)),f.setAttribute("aSide",new S(o,1)),f.setAttribute("aAlong",new S(m,1)),f.setAttribute("aLane",new S(h,1)),f.setIndex(v),this.pathMat.uniforms.uStart.value=e,this.paths=new U(f,this.pathMat),this.paths.frustumCulled=!1,this.paths.visible=!this.past,this.paths.renderOrder=6,this.brain.add(this.paths)}fill(t,e){this.edit(t,i=>e(i))}edit(t,e){const i=this.points?.geometry.getAttribute(t);i&&(this.lights.forEach((s,a)=>i.setX(a,e(s,i.getX(a)))),i.needsUpdate=!0)}lookAt(t,e=1.14){if(Math.hypot(t[0],t[2])>6){const a=-Math.atan2(t[0],Math.abs(t[2]));this.toYaw=this.nearest(k.yaw+L.clamp((a-k.yaw)*.62,-.55,.5))}this.toPitch=L.clamp(.1+t[1]*.004,-.3,.5);const s=this.width>900;this.toZoom=s?.95:e,this.toTarget.fromArray(t).multiplyScalar(s?.04:.3),this.spin=0}focus(t){this.focused=t;const e=t?this.index.get(t):void 0;if(e===void 0)return;const i=this.places;this.lookAt([i[e*3],i[e*3+1],i[e*3+2]],1.2)}rest(){this.focused=null,this.toYaw=this.nearest(k.yaw),this.toPitch=k.pitch,this.toZoom=1,this.toTarget.set(0,0,0),this.spin=0}nearest(t){const e=Math.PI*2;return t+Math.round((this.yaw-t)/e)*e}setInsets(t){this.insets=t,this.frameUp()}setCallouts(t){this.callouts=t,this.measureLabels()}setReticle(t){this.reticle=t}setStill(t){this.still=t,this.shared.uMotion.value=t?0:1,this.pathMat.uniforms.uLoop.value=t?0:1,t&&(this.shared.uGrow.value=1)}resize(){this.width=Math.max(1,this.host.clientWidth),this.height=Math.max(1,this.host.clientHeight),this.ratio=Math.min(window.devicePixelRatio||1,2)*(1-this.slow*.2),this.renderer.setPixelRatio(this.ratio),this.renderer.setSize(this.width,this.height),this.composer.setPixelRatio(this.ratio),this.composer.setSize(this.width,this.height),this.shared.uPx.value=this.ratio,this.pathMat.uniforms.uScreen.value.set(this.width,this.height),this.camera.aspect=this.width/this.height,this.frameUp(),this.measureLabels(),this.raf||this.draw()}frameUp(){const{top:t,right:e,bottom:i,left:s}=this.insets,a=Math.max(60,this.width-s-e),n=Math.max(60,this.height-t-i),o=Math.tan(L.degToRad(Z/2));this.fit=Math.max(q.h*this.height/(n*o),q.w*this.width/(a*o*this.camera.aspect)),this.toShift={x:(e-s)/2,y:(i-t)/2},this.born||(this.shift={...this.toShift}),this.backdrop.uniforms.uCentre.value.set((s+a/2)/this.width,1-(t+n/2)/this.height),this.backdrop.uniforms.uAspect.value=this.camera.aspect,this.backdrop.uniforms.uRadius.value=Math.max(a*.62,n*.7)/this.height*1.05}measureLabels(){const t=this.host.getBoundingClientRect();this.labelBoxes=this.callouts.map(({label:e})=>{const i=e.getBoundingClientRect();return{x:i.left-t.left,y:i.top-t.top,w:i.width,h:i.height}})}wake=()=>{const t=this.visible&&document.visibilityState==="visible";t&&!this.raf?(this.last=0,this.raf=requestAnimationFrame(this.tick)):!t&&this.raf&&(cancelAnimationFrame(this.raf),this.raf=0)};late=0;tick=t=>{this.raf=requestAnimationFrame(this.tick);const e=this.last?(t-this.last)/1e3:1/60;this.last=t,this.pace(e);const i=Math.min(e,.05);this.shared.uTime.value+=i,this.step(i),this.draw()};pace(t){t>.25||this.slow>=3||(this.late=Math.max(0,this.late+(t>.024?1:-.5)),!(this.late<45)&&(this.late=0,this.slow++,this.resize()))}step(t){const e=this.shared.uTime.value;this.anatomy&&this.shared.uGrow.value<1&&(this.born||=e,this.shared.uGrow.value=this.still?1:Math.min(1,(e-this.born)/Dt)),this.drag||(this.toYaw+=this.spin*t,this.spin*=Math.exp(-2.4*t));const i=this.drag?18:3.1;this.yaw=B(this.yaw,this.toYaw,i,t),this.pitch=B(this.pitch,this.toPitch,i,t),this.zoom=B(this.zoom,this.toZoom,3.1,t),this.shift.x=B(this.shift.x,this.toShift.x,4,t),this.shift.y=B(this.shift.y,this.toShift.y,4,t),this.target.lerp(this.toTarget,1-Math.exp(-3.1*t)),this.shared.uHot.value.forEach((s,a)=>{const n=this.hot[a],o=n?this.index.get(n.id):void 0;if(!n||o===void 0){s.w=B(s.w,0,4,t);return}s.set(this.places[o*3],this.places[o*3+1],this.places[o*3+2],B(s.w,!this.past&&e>=n.from&&e<n.until?1:0,3,t))})}draw(){const t=this.shared.uTime.value,e=this.still?0:1,i=this.still?0:(1-this.shared.uGrow.value)**3;this.brain.rotation.set(this.pitch+e*Math.sin(t*.21)*.035,this.yaw+e*Math.sin(t*.16)*.17-i*1.1,0),this.brain.updateMatrixWorld();const s=this.target.clone().applyMatrix4(this.brain.matrixWorld),a=this.fit/this.zoom*(1+i*.25);this.camera.position.set(s.x,s.y,s.z*.3+a),this.camera.near=Math.max(1,a-260),this.camera.far=a+260,this.camera.setViewOffset(this.width,this.height,this.shift.x,this.shift.y,this.width,this.height),this.camera.updateProjectionMatrix(),this.camera.updateMatrixWorld(),this.composer.render(),this.drawOverlay()}project(t,e,i){const s=new F(t,e,i).applyMatrix4(this.brain.matrixWorld),a=s.z;return s.project(this.camera),{x:(s.x+1)/2*this.width,y:(1-s.y)/2*this.height,z:a}}drawOverlay(){if(this.callouts.forEach((t,e)=>{const i=this.labelBoxes[e];if(!i?.w)return;const[s,a,n]=t.at,o=this.project(s,a,n),m=this.project(s,a,-n),h=o.z>=m.z?o:m,v=h.x>i.x+i.w/2,f=i.y+i.h<h.y,u=L.clamp(h.x,i.x+10,i.x+i.w-10),p=h.x>i.x&&h.x<i.x+i.w,g=p?{x:u,y:f?i.y+i.h:i.y}:{x:v?i.x+i.w:i.x,y:i.y+i.h/2},c=p?{x:u,y:h.y}:{x:h.x-(v?1:-1)*Math.min(Math.abs(h.x-g.x),Math.abs(h.y-g.y)),y:g.y},w=Math.hypot(h.x-c.x,h.y-c.y)||1,R=Math.max(0,1-5/w),r={x:c.x+(h.x-c.x)*R,y:c.y+(h.y-c.y)*R};t.line.setAttribute("points",`${g.x.toFixed(1)},${g.y.toFixed(1)} ${c.x.toFixed(1)},${c.y.toFixed(1)} ${r.x.toFixed(1)},${r.y.toFixed(1)}`),t.dot.setAttribute("cx",h.x.toFixed(1)),t.dot.setAttribute("cy",h.y.toFixed(1))}),this.reticle){const t=this.focused?this.index.get(this.focused):void 0;if(this.reticle.hidden=t===void 0,t!==void 0){const e=this.project(this.places[t*3],this.places[t*3+1],this.places[t*3+2]);this.reticle.style.transform=`translate(${e.x.toFixed(1)}px, ${e.y.toFixed(1)}px)`}}}onDown=t=>{t.isPrimary&&(this.drag={x:t.clientX,y:t.clientY,id:t.pointerId,moved:!1,t:t.timeStamp},this.spin=0)};onMove=t=>{const e=this.drag;if(!e){t.pointerType==="mouse"&&(this.renderer.domElement.style.cursor=this.pick(t)?"pointer":"grab");return}if(t.pointerId!==e.id)return;const i=t.clientX-e.x,s=t.clientY-e.y;if(!e.moved&&Math.hypot(i,s)<6)return;e.moved||(e.moved=!0,this.renderer.domElement.setPointerCapture(e.id),this.renderer.domElement.style.cursor="grabbing",this.toYaw=this.yaw,this.events.onTurned());const a=3.4/Math.min(this.width,700);this.toYaw+=i*a,this.toPitch=L.clamp(this.toPitch+s*a*.7,-.9,1.1);const n=Math.max(1,t.timeStamp-e.t)/1e3;this.spin=L.clamp(i*a/n,-5,5),Object.assign(e,{x:t.clientX,y:t.clientY,t:t.timeStamp})};onUp=t=>{const e=this.drag;if(this.drag=null,this.renderer.domElement.style.cursor="grab",!e||e.moved){e&&t.timeStamp-e.t>80&&(this.spin=0);return}this.events.onPick(this.pick(t))};onCancel=()=>{this.drag=null};onWheel=t=>{const e=this.host.closest("main");!t.ctrlKey&&e&&e.scrollHeight>e.clientHeight+4||(t.preventDefault(),this.toZoom=L.clamp(this.toZoom*Math.exp(-t.deltaY*.0012),.8,3.2),this.events.onTurned())};pick(t){const e=this.host.getBoundingClientRect(),i=t.clientX-e.left,s=t.clientY-e.top,a=t.pointerType==="mouse"?11:24,n=this.lightMat.uniforms.uUntil.value,o=this.points?.geometry;if(!o)return null;let m=null,h=1/0;for(let v=0;v<this.lights.length;v++){if(o.getAttribute("aSaved").getX(v)>n||o.getAttribute("aDim").getX(v)>.5)continue;const f=this.project(this.places[v*3],this.places[v*3+1],this.places[v*3+2]),u=Math.hypot(f.x-i,f.y-s);if(u>a)continue;const p=u-f.z*.06-(o.getAttribute("aPicked").getX(v)>0?8:0);p<h&&(h=p,m=this.lights[v].id)}return m}dispose(){cancelAnimationFrame(this.raf),this.raf=0,this.visible=!1,document.removeEventListener("visibilitychange",this.wake),this.observers.forEach(t=>t.disconnect()),this.scene.traverse(t=>{const e=t;e.geometry?.dispose();for(const i of[e.material].flat())i?.dispose()}),this.bloom.dispose(),this.composer.dispose(),this.renderer.dispose(),this.renderer.domElement.remove()}}const K={episodic:j(-27,-24,-13),semantic:j(-50,-48,32),procedural:j(-30,-66,-40),working:j(-24,50,16)},_t=x.forwardRef(function({memories:t,regions:e,region:i,focusId:s,until:a,insets:n,still:o,onRegion:m,onPick:h,onTurned:v,onReady:f,onFailed:u},p){const g=x.useRef(null),c=x.useRef(null),w=x.useRef(new Map),R=x.useRef(new Map),r=x.useRef(new Map),y=x.useRef(null),[b,D]=x.useState(null),E=x.useRef({onPick:h,onTurned:v,onReady:f,onFailed:u});x.useEffect(()=>{E.current={onPick:h,onTurned:v,onReady:f,onFailed:u}},[h,v,f,u]),x.useEffect(()=>{if(!g.current)return;let l;try{l=new Ut(g.current,{onPick:A=>E.current.onPick(A),onTurned:()=>E.current.onTurned()})}catch{E.current.onFailed();return}c.current=l,l.setReticle(y.current);let M=!1;return bt("./studio/brain.bin").then(A=>{M||(l.setAnatomy(A),D(A),E.current.onReady())},()=>!M&&E.current.onFailed()),()=>{M=!0,c.current=null,l.dispose()}},[]);const z=x.useMemo(()=>{const l=[...t].sort((A,C)=>A.createdAt.localeCompare(C.createdAt)||A.id.localeCompare(C.id)),M=new Map(l.map((A,C)=>[A.id,l.length>1?C/(l.length-1):0]));return t.map(A=>({id:A.id,strength:A.weight,archived:A.status==="archived",turn:M.get(A.id)??0,savedAt:Date.parse(A.createdAt)||0}))},[t]),P=x.useMemo(()=>!i||i==="working"?null:new Set(t.filter(l=>J(l.type)===i).map(l=>l.id)),[t,i]);return x.useEffect(()=>c.current?.setStill(o),[o]),x.useEffect(()=>{b&&c.current?.setLights(z,Mt(t,b.anchors))},[b,z,t]),x.useEffect(()=>c.current?.setShown(P),[P,b,z]),x.useEffect(()=>c.current?.setUntil(a),[a,b,z]),x.useEffect(()=>c.current?.setInsets(n),[n]),x.useEffect(()=>{i?i!=="working"&&c.current?.lookAt(K[i]):c.current?.rest()},[i]),x.useEffect(()=>c.current?.focus(s),[s,b,z]),x.useEffect(()=>{c.current?.setCallouts(e.flatMap(({key:l})=>{const M=w.current.get(l),A=R.current.get(l),C=r.current.get(l);return M&&A&&C?[{at:K[l],label:M,line:A,dot:C}]:[]}))},[e,n]),x.useImperativeHandle(p,()=>({rest:()=>c.current?.rest(),showRecall:(l,M)=>c.current?.showRecall(l,M)??0,clearRecall:()=>c.current?.clearRecall(),flash:l=>c.current?.flash(l)}),[]),T.jsxs(T.Fragment,{children:[T.jsx("div",{ref:g,className:"ov-canvas",role:"img","aria-label":"Your memories as lights inside a brain. Drag to turn it, pick a light to read the memory."}),T.jsx("svg",{className:"ov-lines","aria-hidden":"true",children:e.map(({key:l})=>T.jsxs("g",{className:i===l?"on":"",children:[T.jsx("polyline",{ref:M=>H(R.current,l,M)}),T.jsx("circle",{ref:M=>H(r.current,l,M),r:"5"})]},l))}),T.jsx("div",{ref:y,className:"ov-reticle","aria-hidden":"true",hidden:!0}),e.map(l=>T.jsxs("button",{ref:M=>H(w.current,l.key,M),type:"button",className:`ov-region ov-region-${l.key}`,"aria-pressed":i===l.key,onClick:()=>m(l.key),children:[T.jsx("span",{children:l.label}),T.jsx("small",{children:l.note})]},l.key))]})});function H(d,t,e){e?d.set(t,e):d.delete(t)}export{_t as default};
