const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./helix-z12mHG6d.js","./UnrealBloomPass-JSu2ifsd.js","./index-DJ53_deP.js","./index-BekW_AOH.css","./tree-WagUBCNA.js","./crystals-ChSDiIP9.js","./maze-J5JDzwSJ.js","./planets-tGR_twge.js","./planet-look-uIZlfALU.js","./world-uwESHTX5.js","./plug-Bwlhskn8.js","./gyro-C22YNrJs.js","./beams-DhhM5eXf.js","./hourglass-qOaXr-5d.js"])))=>i.map(i=>d[i]);
import{r as u,j as _,_ as v}from"./index-DJ53_deP.js";import{C as p,w as B,i as b,O as G,p as j,q as N,x as W,B as Y,l as $,t as X,v as S,o as q,f as z,G as H,g as Z,h as Q,W as J,j as F,M as k,k as V,E as K,m as tt,H as et,n as it,y as st,z as rt,I as ot,P as I,F as at}from"./UnrealBloomPass-JSu2ifsd.js";const C=`
  #define STEEL vec3(0.610, 0.680, 0.716)
  #define BONE vec3(0.905, 0.888, 0.856)
  #define GLASS vec3(0.440, 0.560, 0.665)
  #define NIGHT vec3(0.034, 0.046, 0.058)
  #define RED vec3(0.955, 0.028, 0.072)
  #define EMBER vec3(0.407, 0.024, 0.053)
  #define FLAME vec3(1.000, 0.150, 0.035)
  #define ICE vec3(0.120, 0.470, 0.800)
  #define GOLD vec3(1.000, 0.440, 0.050)
  #define PAGE vec3(0.00212, 0.00273, 0.00367)
`,U=`
  float lampAt(vec3 d, vec3 at, vec2 size, float soft) {
    vec3 n = normalize(at);
    float f = dot(d, n);
    if (f <= 0.02) return 0.0;
    vec3 r = normalize(cross(vec3(0.0, 1.0, 0.001), n));
    vec3 u = cross(n, r);
    vec2 p = abs(vec2(dot(d, r), dot(d, u))) / f;
    vec2 q = smoothstep(size + soft, max(size - soft, 0.0), p);
    return q.x * q.y;
  }
  vec3 studio(vec3 d, float soft) {
    vec3 c = mix(vec3(0.0022, 0.0030, 0.0042), vec3(0.012, 0.017, 0.024), smoothstep(-0.5, 1.0, d.y));
    c += vec3(0.74, 0.90, 1.00) * 2.3 * lampAt(d, vec3(-0.95, 0.42, 0.34), vec2(0.26, 0.80), 0.05 + soft);
    c += RED * 3.6 * lampAt(d, vec3(0.98, 0.06, -0.06), vec2(0.42, 1.05), 0.10 + soft);
    c += vec3(1.00, 0.95, 0.90) * 2.7 * lampAt(d, vec3(0.12, 1.0, 0.30), vec2(0.60, 0.10), 0.05 + soft);
    c += RED * 0.55 * lampAt(d, vec3(-0.4, -0.5, -0.9), vec2(0.8, 0.35), 0.4 + soft);
    return c;
  }
`,bt=`
  float hash1(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash1(i), hash1(i + vec3(1, 0, 0)), f.x), mix(hash1(i + vec3(0, 1, 0)), hash1(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash1(i + vec3(0, 0, 1)), hash1(i + vec3(1, 0, 1)), f.x), mix(hash1(i + vec3(0, 1, 1)), hash1(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + vec3(11.3, 4.7, 8.1); a *= 0.5; }
    return s;
  }
`,nt=`
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vP;
  varying vec2 vUv2;
  void main() {
    vP = position;
    vUv2 = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`,Et=new p(16396108),_t=new p(11217729),Mt=new p(16738869),ht=new p(16757310),ct=new p(6141670),lt=new p(16052974),St=new p(13490140),Pt=[ct,ht,lt],M=(n,t,e,i)=>n+(t-n)*(1-Math.exp(-e*i)),A=S.clamp,zt=n=>1-(1-A(n,0,1))**3,Rt=S.lerp;function Ct(n){let t=n>>>0;return()=>{t=t+1831565813|0;let e=Math.imul(t^t>>>15,1|t);return e=e+Math.imul(e^e>>>7,61|e)^e,((e^e>>>14)>>>0)/4294967296}}function At(n,t=.3,e={}){return new W({color:n,metalness:1,roughness:t,...e})}function Lt(n=new p(.44,.56,.66),t=.5,e=B,i=1){return new b({side:e,transparent:!0,depthWrite:!1,blending:N,blendSrc:j,blendDst:G,uniforms:{uTint:{value:n},uEdge:{value:t},uLamps:{value:i}},vertexShader:nt,fragmentShader:`
      ${C}
      ${U}
      uniform vec3 uTint;
      uniform float uEdge;
      uniform float uLamps;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 v = normalize(vV);
        float f = 1.0 - clamp(dot(n, v), 0.0, 1.0);
        float fres = pow(f, 4.0);
        vec3 lamps = min(studio(reflect(-v, n), 0.01), 1.6);
        vec3 c = lamps * (0.035 + 0.40 * fres) * uLamps;
        c += uTint * pow(f, 3.2) * uEdge * 0.42;
        c += RED * pow(f, 3.6) * smoothstep(0.1, 0.95, n.x) * uEdge * 0.75;
        gl_FragColor = vec4(c, clamp(pow(f, 2.6) * 0.55, 0.015, 0.6));
      }
    `})}const dt={vertexShader:`
    uniform float uPx;
    uniform float uView;
    attribute vec3 aColor;
    attribute float aSize;
    attribute float aBright;
    varying vec3 vColor;
    varying float vBright;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vColor = aColor;
      vBright = aBright;
      gl_PointSize = aBright < 0.004 ? 0.0 : clamp(aSize * uPx * uView / -mv.z, 1.5, 220.0);
      gl_Position = projectionMatrix * mv;
    }
  `,fragmentShader:`
    varying vec3 vColor;
    varying float vBright;
    void main() {
      float d = length(gl_PointCoord * 2.0 - 1.0);
      if (d > 1.0 || vBright < 0.004) discard;
      float core = smoothstep(0.26, 0.08, d);
      float glow = exp(-d * d * 7.0) * 0.42 * (1.0 - d);
      gl_FragColor = vec4((mix(vColor, vec3(1.0), 0.45) * core * 1.2 + vColor * glow) * vBright, 1.0);
    }
  `};class kt{count;points;at;color;size;bright;mat;constructor(t,e=!0){this.count=t;const i=new Y,s=r=>new q(new Float32Array(Math.max(1,t)*r),r);this.at=s(3),this.color=s(3),this.size=s(1),this.bright=s(1),i.setAttribute("position",this.at).setAttribute("aColor",this.color).setAttribute("aSize",this.size).setAttribute("aBright",this.bright),i.setDrawRange(0,t),this.mat=new b({...dt,transparent:!0,depthWrite:!1,depthTest:e,blending:$,uniforms:{uPx:{value:1},uView:{value:400}}}),this.points=new X(i,this.mat),this.points.frustumCulled=!1,this.points.renderOrder=20}put(t,e,i,s,r){this.at.setXYZ(t,e.x,e.y,e.z),this.color.setXYZ(t,i.r,i.g,i.b),this.size.setX(t,s),this.bright.setX(t,r)}flush(t,e=!0){const i=Math.tan(S.degToRad(t.camera.fov/2));this.mat.uniforms.uPx.value=t.px,this.mat.uniforms.uView.value=t.height/(2*i),e&&(this.at.needsUpdate=!0),this.color.needsUpdate=!0,this.size.needsUpdate=!0,this.bright.needsUpdate=!0}}function Dt(n){n.traverse(t=>{const e=t;e.geometry?.dispose();for(const i of[e.material].flat())i?.dispose()})}const D=27,T=600;class mt extends I{draw;constructor(t){super(),this.draw=t,this.needsSwap=!1}render(t,e,i){t.setRenderTarget(i),t.clear(),this.draw(t)}}class ut extends I{mat=new b({depthTest:!1,depthWrite:!1,uniforms:{tDiffuse:{value:null}},vertexShader:"varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",fragmentShader:`
      uniform sampler2D tDiffuse;
      varying vec2 vUv;
      float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        vec3 c = max(texture2D(tDiffuse, vUv).rgb, 0.0);
        c += max(max(c.r, max(c.g, c.b)) - 1.0, 0.0) * 0.10;
        c = min(c, 0.7) + 0.3 * (1.0 - exp(-max(c - 0.7, 0.0) / 0.3));
        c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
        gl_FragColor = vec4(c + (grain(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
      }
    `});quad=new at(this.mat);render(t,e,i){this.mat.uniforms.tDiffuse.value=i.texture,t.setRenderTarget(this.renderToScreen?null:e),this.quad.render(t)}}class vt{renderer;composer;bloom;back=new z;scene=new z;ground=new z;rig=new H;deck;camera=new Z(D,1,10,3e3);backdrop;observers=[];host=null;events=null;piece=null;tags=[];yaw=0;pitch=0;toYaw=0;toPitch=0;fling=0;wander=0;zoom=1;aim=new Q;fit=400;toFit=400;shift={x:0,y:0};toShift={x:0,y:0};insets={top:0,right:0,bottom:0,left:0};width=0;height=0;ratio=1;raf=0;last=0;t=0;grow=0;visible=!0;still=!1;slow=0;late=0;fresh=!0;hovered=null;drag=null;dragged=!1;constructor(){this.renderer=new J({antialias:!1,alpha:!1,powerPreference:"high-performance"}),this.renderer.setClearColor(461068,1),this.renderer.autoClear=!1;const t=this.renderer.domElement;t.style.display="block",t.style.touchAction="pan-y",t.style.setProperty("-webkit-tap-highlight-color","transparent");const e=this.studioLight();this.scene.environment=e,this.scene.add(this.rig),this.backdrop=new b({depthTest:!1,depthWrite:!1,uniforms:{uCentre:{value:new F(.5,.5)},uAspect:{value:1},uRadius:{value:.6},uGrow:{value:0}},vertexShader:"varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",fragmentShader:`
        ${C}
        uniform vec2 uCentre;
        uniform float uAspect;
        uniform float uRadius;
        uniform float uGrow;
        varying vec2 vUv;
        void main() {
          vec2 d = (vUv - uCentre) * vec2(uAspect, 1.0) / uRadius;
          float edge = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.84, vUv.y);
          vec2 l = d - vec2(-0.45, 0.25), r = d - vec2(0.50, -0.05);
          vec3 c = vec3(0.0022, 0.0046, 0.0076) * exp(-dot(l, l) * 2.2) + RED * 0.0115 * exp(-dot(r, r) * 2.8);
          gl_FragColor = vec4(PAGE + c * edge * uGrow, 1.0);
        }
      `});const i=new k(new V(2,2),this.backdrop);i.frustumCulled=!1,this.back.add(i),this.deck=new k(new V(T*2,T*2).rotateX(-Math.PI/2),new b({transparent:!0,depthWrite:!1,uniforms:{uReach:{value:160}},vertexShader:"varying vec3 vAt; void main() { vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",fragmentShader:`
          ${C}
          uniform float uReach;
          varying vec3 vAt;
          void main() {
            float r = length(vAt.xz) / uReach;
            float a = smoothstep(2.2, 1.1, r);
            vec3 c = PAGE + (GLASS * 0.006 + RED * 0.007 * smoothstep(-0.4, 1.0, vAt.x / uReach)) * exp(-r * r * 2.2);
            gl_FragColor = vec4(c, a * mix(0.74, 0.97, smoothstep(0.1, 1.2, r)));
          }
        `})),this.ground.add(this.deck),this.composer=new K(this.renderer,new tt(1,1,{type:et,samples:4})),this.composer.addPass(new mt(s=>this.paint(s))),this.bloom=new it(new F(256,256),.42,.6,.8),this.composer.addPass(this.bloom),this.composer.addPass(new ut),t.addEventListener("pointerdown",this.onDown),t.addEventListener("pointermove",this.onMove),t.addEventListener("pointerup",this.onUp),t.addEventListener("click",this.onClick),t.addEventListener("pointercancel",this.onCancel),t.addEventListener("pointerleave",this.onLeave),document.addEventListener("visibilitychange",this.wake)}studioLight(){const t=new z,e=new b({side:st,vertexShader:"varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",fragmentShader:`${C}${U} varying vec3 vD; void main() { gl_FragColor = vec4(studio(normalize(vD), 0.03) * 1.6, 1.0); }`}),i=new k(new rt(10,48,32),e);t.add(i);const s=new ot(this.renderer),r=s.fromScene(t,0,.1,100).texture;return s.dispose(),i.geometry.dispose(),e.dispose(),r}get lost(){return this.renderer.getContext().isContextLost()}attach(t,e,i){this.detach(),this.host=t,this.events=i,this.piece=e,this.rig.clear(),this.rig.add(e.root),t.appendChild(this.renderer.domElement),this.yaw=this.toYaw=e.rest.yaw,this.pitch=this.toPitch=e.rest.pitch,this.wander=this.fling=0,this.zoom=1,this.aim.set(0,0,0),this.t=0,this.grow=this.still?1:0,this.fresh=!0,this.bloom.strength=e.bloom??.42,this.deck.visible=e.floor!==void 0,this.deck.material.uniforms.uReach.value=Math.max(e.half.w,e.half.h)*1.1;const s=new ResizeObserver(()=>this.resize());s.observe(t);const r=new IntersectionObserver(([a])=>{this.visible=a.isIntersecting,this.wake()});r.observe(t),this.observers=[s,r],this.visible=!0,this.width=0,this.resize(),this.wake()}detach(t=this.host){!t||t!==this.host||(this.observers.forEach(e=>e.disconnect()),this.observers=[],this.renderer.domElement.remove(),this.rig.clear(),this.host=null,this.events=null,this.piece=null,this.tags=[],this.drag=null,this.hovered=null,this.wake())}setInsets(t){this.insets=t,this.frameUp()}setTags(t){this.tags=t}setStill(t){this.still=t,t&&(this.grow=1),this.wake(),this.redraw()}redraw(){this.still&&this.host&&this.width&&(this.step(0),this.draw())}resize(){if(!this.host)return;const t=Math.max(1,this.host.clientWidth),e=Math.max(1,this.host.clientHeight),i=Math.min(window.devicePixelRatio||1,2)*(1-this.slow*.2);t===this.width&&e===this.height&&i===this.ratio||(this.width=t,this.height=e,this.ratio=i,this.renderer.setPixelRatio(i),this.renderer.setSize(t,e),this.composer.setPixelRatio(i),this.composer.setSize(t,e),this.camera.aspect=t/e,this.frameUp(),this.step(0),this.draw())}frameUp(){if(!this.piece||!this.width)return;const{top:t,right:e,bottom:i,left:s}=this.insets,r=Math.max(60,this.width-s-e),a=Math.max(60,this.height-t-i),o=Math.tan(S.degToRad(D/2)),h=this.piece.half;this.toFit=Math.max(h.h*this.height/(a*o),h.w*this.width/(r*o*this.camera.aspect)),this.toShift={x:(e-s)/2,y:(i-t)/2},(this.fresh||this.still)&&(this.shift={...this.toShift},this.fit=this.toFit),this.backdrop.uniforms.uCentre.value.set((s+r/2)/this.width,1-(t+a/2)/this.height),this.backdrop.uniforms.uAspect.value=this.camera.aspect,this.backdrop.uniforms.uRadius.value=Math.max(r*.6,a*.75)/this.height*1.05}wake=()=>{const t=!!this.host&&this.visible&&!this.still&&document.visibilityState==="visible";t&&!this.raf?(this.last=0,this.raf=requestAnimationFrame(this.tick)):!t&&this.raf&&(cancelAnimationFrame(this.raf),this.raf=0)};tick=t=>{this.raf=requestAnimationFrame(this.tick);const e=this.last?(t-this.last)/1e3:1/60;this.last=t,this.pace(e),this.step(Math.min(e,.05)),this.draw()};pace(t){t>.25||this.slow>=3||this.t<1||(this.late=Math.max(0,this.late+(t>.024?1:-.5)),!(this.late<45)&&(this.late=0,this.slow++,this.resize()))}step(t){const e=this.piece;if(!e)return;this.fresh=this.t<.3,this.t+=t,this.grow=this.still?1:Math.min(1,this.t/(e.intro??1.8)),this.drag||(this.toYaw+=this.fling*t,this.fling*=Math.exp(-2.4*t),e.spin&&!this.still&&(this.toYaw+=e.spin*t)),e.turn!==void 0&&(this.toYaw=A(this.toYaw,e.rest.yaw-e.turn,e.rest.yaw+e.turn));const i=this.drag?18:3.4;this.yaw=M(this.yaw,this.toYaw,i,t),this.pitch=M(this.pitch,this.toPitch,i,t);const s=this.still?1:1-Math.exp(-2.6*t),r=e.focus?.()??null;this.zoom+=((r?.zoom??1)-this.zoom)*s,r?this.aim.lerp(r.at,s):this.aim.multiplyScalar(1-s),this.shift.x=M(this.shift.x,this.toShift.x,4,t),this.shift.y=M(this.shift.y,this.toShift.y,4,t),this.fit=M(this.fit,this.toFit,4,t),this.wander=this.still?0:Math.sin(this.t*.17)*(e.sway??0),this.backdrop.uniforms.uGrow.value=this.grow;const a=(1-this.grow)**3;this.rig.rotation.set(this.pitch+this.wander*.2,this.yaw+this.wander-a*.5,0),this.rig.position.set(0,0,0),this.rig.updateMatrixWorld();const o=this.aim.clone().applyMatrix4(this.rig.matrixWorld),h=this.fit/this.zoom*(1+a*.12);this.camera.position.set(o.x,o.y,o.z+h),this.camera.near=Math.max(2,h*.12),this.camera.far=h+T*2,this.camera.setViewOffset(this.width,this.height,this.shift.x,this.shift.y,this.width,this.height),this.camera.updateProjectionMatrix(),this.camera.updateMatrixWorld();const l={t:this.t,dt:t,grow:this.grow,still:this.still,px:this.ratio,height:this.height,camera:this.camera};e.step(l)}paint(t){const e=this.piece?.floor;if(t.render(this.back,this.camera),t.clearDepth(),e!==void 0){const i=this.piece.root;i.scale.y=-1,i.position.y=2*e,t.render(this.scene,this.camera),i.scale.y=1,i.position.y=0,t.clearDepth(),this.deck.position.y=e,this.ground.rotation.copy(this.rig.rotation),t.render(this.ground,this.camera)}t.render(this.scene,this.camera)}draw(){if(!this.width||(this.composer.render(),!this.tags.length||!this.piece?.spots))return;const t=new Map(this.tags.map(s=>[s.id,s.el])),e=new Map;for(const[s,r,a=0]of this.piece.spots()){const o=t.get(s);if(!o)continue;t.delete(s);const h=this.project(r),l=a*h.scale*.72,f=o.offsetWidth,m=o.offsetHeight,d=h.x+l+f+22>this.width?-l-f-28:l;o.style.visibility=this.grow>.85?"":"hidden";const E=a&&h.z<0?-l-m-22:l;o.style.transform=`translate(${(h.x+d).toFixed(1)}px, ${(h.y+E).toFixed(1)}px)`,e.set(o,{x:h.x+d,y:h.y+E,w:f,h:m})}for(const s of t.values())s.style.visibility="hidden";const i=[];for(const{el:s}of[...this.tags].sort((r,a)=>Number(a.el.classList.contains("is-over"))-Number(r.el.classList.contains("is-over")))){const r=e.get(s);if(!r)continue;const a=i.some(o=>r.x<o.x+o.w+4&&o.x<r.x+r.w+4&&r.y<o.y+o.h+4&&o.y<r.y+r.h+4);s.classList.toggle("is-under",a),a||i.push(r)}}project(t){const e=t.clone().applyMatrix4(this.rig.matrixWorld),i=e.z,s=this.height/(2*Math.tan(S.degToRad(D/2))*Math.max(1,this.camera.position.z-i));return e.project(this.camera),{x:(e.x+1)/2*this.width,y:(1-e.y)/2*this.height,z:i,scale:s}}onDown=t=>{t.isPrimary&&(this.drag={x:t.clientX,y:t.clientY,id:t.pointerId,moved:!1,t:t.timeStamp},this.fling=0)};onMove=t=>{const e=this.drag;if(!e){t.pointerType==="mouse"&&this.hover(this.pick(t));return}if(t.pointerId!==e.id||!this.piece)return;const i=t.clientX-e.x,s=t.clientY-e.y;if(!e.moved&&Math.hypot(i,s)<6)return;e.moved||(e.moved=!0,this.renderer.domElement.setPointerCapture(e.id),this.renderer.domElement.style.cursor="grabbing");const r=3.4/Math.min(this.width,700),a=Math.max(1,t.timeStamp-e.t)/1e3;this.piece.slide?this.piece.slide(i*this.fit/this.height):(this.toYaw+=i*r,this.fling=A(i*r/a,-4,4)),this.toPitch=A(this.toPitch+s*r*.6,...this.piece.tip),Object.assign(e,{x:t.clientX,y:t.clientY,t:t.timeStamp}),this.redraw()};onUp=t=>{const e=this.drag;this.drag=null,this.dragged=!!e?.moved,this.renderer.domElement.style.cursor="grab",e?.moved&&t.timeStamp-e.t>80&&(this.fling=0)};onClick=t=>{this.dragged||this.events?.onPick(this.pick(t))};onCancel=()=>{this.drag=null};onLeave=()=>this.hover(null);hover(t){this.renderer.domElement.style.cursor=t?"pointer":"grab",t!==this.hovered&&(this.hovered=t,this.events?.onHover(t))}pick(t){if(!this.host||!this.piece?.spots)return null;const e=this.host.getBoundingClientRect(),i=t.pointerType==="mouse"?26:40;let s=null,r=1/0;for(const[a,o,h=0]of this.piece.spots()){const l=this.project(o),f=Math.max(0,Math.hypot(l.x-(t.clientX-e.left),l.y-(t.clientY-e.top))-h*l.scale);if(f>i)continue;const m=f-l.z*.05;m<r&&(r=m,s=a)}return s}}const ft={helix:()=>v(()=>import("./helix-z12mHG6d.js"),__vite__mapDeps([0,1,2,3]),import.meta.url),tree:()=>v(()=>import("./tree-WagUBCNA.js"),__vite__mapDeps([4,1,2,3]),import.meta.url),crystals:()=>v(()=>import("./crystals-ChSDiIP9.js"),__vite__mapDeps([5,1,2,3]),import.meta.url),maze:()=>v(()=>import("./maze-J5JDzwSJ.js"),__vite__mapDeps([6,1,2,3]),import.meta.url),planets:()=>v(()=>import("./planets-tGR_twge.js"),__vite__mapDeps([7,8,2,3,1]),import.meta.url),world:()=>v(()=>import("./world-uwESHTX5.js"),__vite__mapDeps([9,8,2,3,1]),import.meta.url),plug:()=>v(()=>import("./plug-Bwlhskn8.js"),__vite__mapDeps([10,1,2,3]),import.meta.url),gyro:()=>v(()=>import("./gyro-C22YNrJs.js"),__vite__mapDeps([11,1,2,3]),import.meta.url),beams:()=>v(()=>import("./beams-DhhM5eXf.js"),__vite__mapDeps([12,2,3,1]),import.meta.url),hourglass:()=>v(()=>import("./hourglass-qOaXr-5d.js"),__vite__mapDeps([13,1,2,3]),import.meta.url)};let R=null;const O=new Map;function pt(){return R?.lost&&(R=null,O.clear()),R??=new vt,R}function gt({piece:n,data:t,label:e,tags:i=wt,insets:s,still:r,onPick:a,onHover:o,onReady:h,onFailed:l}){const f=u.useRef(null),m=u.useRef(new Map),[d,E]=u.useState(null),g=u.useRef({data:t,onPick:a,onHover:o,onReady:h,onFailed:l});return u.useEffect(()=>{g.current={data:t,onPick:a,onHover:o,onReady:h,onFailed:l}},[t,a,o,h,l]),u.useEffect(()=>{const c=f.current;if(!c)return;let x=!1,w=null;return ft[n]().then(P=>{if(!x)try{w=pt();const y=O.get(n)??P.default();O.set(n,y),y.set(g.current.data),w.attach(c,y,{onPick:L=>g.current.onPick?.(L),onHover:L=>g.current.onHover?.(L)}),E({stage:w,piece:y}),g.current.onReady?.()}catch(y){console.warn("The picture on this page could not be drawn.",y),g.current.onFailed?.()}},()=>!x&&g.current.onFailed?.()),()=>{x=!0,w?.detach(c),E(null)}},[n]),u.useEffect(()=>d?.stage.setStill(r),[d,r]),u.useEffect(()=>d?.stage.setInsets(s),[d,s]),u.useEffect(()=>{d&&(d.piece.set(t),d.stage.redraw())},[d,t]),u.useEffect(()=>{d?.stage.setTags(i.flatMap(({id:c})=>m.current.has(c)?[{id:c,el:m.current.get(c)}]:[])),d?.stage.redraw()},[d,i]),_.jsxs(_.Fragment,{children:[_.jsx("div",{ref:f,className:"st-canvas",role:"img","aria-label":e}),i.map(c=>{const x=P=>{P?m.current.set(c.id,P):m.current.delete(c.id)},w=`st-tag${c.className?` ${c.className}`:""}`;return c.onClick?_.jsx("button",{type:"button",ref:x,className:w,style:{visibility:"hidden"},onClick:c.onClick,children:c.node},c.id):_.jsx("div",{ref:x,className:w,style:{visibility:"hidden"},children:c.node},c.id)})]})}const wt=[],Tt=Object.freeze(Object.defineProperty({__proto__:null,default:gt},Symbol.toStringTag,{value:"Module"}));export{lt as B,C,_t as E,Mt as F,ht as G,ct as I,kt as L,bt as N,Et as R,U as S,Pt as T,St as a,Ct as b,A as c,nt as d,zt as e,Dt as f,Lt as g,Tt as h,Rt as l,At as m,M as s};
