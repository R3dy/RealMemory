import{s as Z,r as x,l as J,j as S}from"./index-CvGWG7ic.js";import{P as Q,C as tt,U as et,R as it,F as st,a as at,S as ot,L as nt,b as rt,c as lt,A as ht,d as ct,N as ut,e as dt,f as ft,g as pt,G as mt,V as vt,h as F,W as gt,i as L,j as V,M as z,k as wt,l as X,D as xt,E as yt,m as bt,H as Mt,n as At,B as I,o as A,O as St,p as Ct,q as Tt,r as Et,s as _t,t as Rt,u as Pt,v as G}from"./UnrealBloomPass-Dkm0-mYW.js";const Ft=["episodic","semantic","procedural"];function Nt(g,t){const e=new Float32Array(g.length*3);for(const i of Ft){const s=g.map((c,p)=>({m:c,i:p})).filter(({m:c})=>Z(c.type)===i),a=t[i],o=a.length/3;if(!s.length||!o)continue;const n=new Map;for(const c of s)n.set(c.m.project??"",[...n.get(c.m.project??"")??[],c]);const u=[...n].sort(([c,p],[v,r])=>r.length-p.length||c.localeCompare(v)),l=Math.min(o,Math.max(s.length,24)),f=new Set(Array.from({length:l},(c,p)=>p));let d=0;for(const[,c]of u){c.sort((r,m)=>r.m.id.localeCompare(m.m.id));const p=Ot(a,f,d),v=[...f].sort((r,m)=>W(a,r,p)-W(a,m,p));c.forEach((r,m)=>{const T=v.length?v[m%v.length]:m%l,E=v.length?Math.floor(m/v.length):1+Math.floor(m/l);for(let C=0;C<3;C++)e[r.i*3+C]=a[T*3+C]+(E?Math.sin(E*2.4+C*2.1+m)*1.6:0);f.delete(T)}),d=p}}return e}function W(g,t,e){return(g[t*3]-g[e*3])**2+(g[t*3+1]-g[e*3+1])**2+(g[t*3+2]-g[e*3+2])**2}function Ot(g,t,e){let i=e,s=-1;for(const a of t){const o=W(g,a,e);o>s&&(s=o,i=a)}return i}class Gt extends Q{constructor(t,e,i=null,s=null,a=null){super(),this.scene=t,this.camera=e,this.overrideMaterial=i,this.clearColor=s,this.clearAlpha=a,this.clear=!0,this.clearDepth=!1,this.needsSwap=!1,this.isRenderPass=!0,this._oldClearColor=new tt}render(t,e,i){const s=t.autoClear;t.autoClear=!1;let a,o;this.overrideMaterial!==null&&(o=this.scene.overrideMaterial,this.scene.overrideMaterial=this.overrideMaterial),this.clearColor!==null&&(t.getClearColor(this._oldClearColor),t.setClearColor(this.clearColor,t.getClearAlpha())),this.clearAlpha!==null&&(a=t.getClearAlpha(),t.setClearAlpha(this.clearAlpha)),this.clearDepth==!0&&t.clearDepth(),t.setRenderTarget(this.renderToScreen?null:i),this.clear===!0&&t.clear(t.autoClearColor,t.autoClearDepth,t.autoClearStencil),t.render(this.scene,this.camera),this.clearColor!==null&&t.setClearColor(this._oldClearColor),this.clearAlpha!==null&&t.setClearAlpha(a),this.overrideMaterial!==null&&(this.scene.overrideMaterial=o),t.autoClear=s}}const B={name:"OutputShader",uniforms:{tDiffuse:{value:null},toneMappingExposure:{value:1}},vertexShader:`
		precision highp float;

		uniform mat4 modelViewMatrix;
		uniform mat4 projectionMatrix;

		attribute vec3 position;
		attribute vec2 uv;

		varying vec2 vUv;

		void main() {

			vUv = uv;
			gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );

		}`,fragmentShader:`

		precision highp float;

		uniform sampler2D tDiffuse;

		#include <tonemapping_pars_fragment>
		#include <colorspace_pars_fragment>

		varying vec2 vUv;

		void main() {

			gl_FragColor = texture2D( tDiffuse, vUv );

			// tone mapping

			#ifdef LINEAR_TONE_MAPPING

				gl_FragColor.rgb = LinearToneMapping( gl_FragColor.rgb );

			#elif defined( REINHARD_TONE_MAPPING )

				gl_FragColor.rgb = ReinhardToneMapping( gl_FragColor.rgb );

			#elif defined( CINEON_TONE_MAPPING )

				gl_FragColor.rgb = CineonToneMapping( gl_FragColor.rgb );

			#elif defined( ACES_FILMIC_TONE_MAPPING )

				gl_FragColor.rgb = ACESFilmicToneMapping( gl_FragColor.rgb );

			#elif defined( AGX_TONE_MAPPING )

				gl_FragColor.rgb = AgXToneMapping( gl_FragColor.rgb );

			#elif defined( NEUTRAL_TONE_MAPPING )

				gl_FragColor.rgb = NeutralToneMapping( gl_FragColor.rgb );

			#elif defined( CUSTOM_TONE_MAPPING )

				gl_FragColor.rgb = CustomToneMapping( gl_FragColor.rgb );

			#endif

			// color space

			#ifdef SRGB_TRANSFER

				gl_FragColor = sRGBTransferOETF( gl_FragColor );

			#endif

		}`};class kt extends Q{constructor(){super(),this.isOutputPass=!0,this.uniforms=et.clone(B.uniforms),this.material=new it({name:B.name,uniforms:this.uniforms,vertexShader:B.vertexShader,fragmentShader:B.fragmentShader}),this._fsQuad=new st(this.material),this._outputColorSpace=null,this._toneMapping=null}render(t,e,i){this.uniforms.tDiffuse.value=i.texture,this.uniforms.toneMappingExposure.value=t.toneMappingExposure,(this._outputColorSpace!==t.outputColorSpace||this._toneMapping!==t.toneMapping)&&(this._outputColorSpace=t.outputColorSpace,this._toneMapping=t.toneMapping,this.material.defines={},at.getTransfer(this._outputColorSpace)===ot&&(this.material.defines.SRGB_TRANSFER=""),this._toneMapping===nt?this.material.defines.LINEAR_TONE_MAPPING="":this._toneMapping===rt?this.material.defines.REINHARD_TONE_MAPPING="":this._toneMapping===lt?this.material.defines.CINEON_TONE_MAPPING="":this._toneMapping===ht?this.material.defines.ACES_FILMIC_TONE_MAPPING="":this._toneMapping===ct?this.material.defines.AGX_TONE_MAPPING="":this._toneMapping===ut?this.material.defines.NEUTRAL_TONE_MAPPING="":this._toneMapping===dt&&(this.material.defines.CUSTOM_TONE_MAPPING=""),this.material.needsUpdate=!0),this.renderToScreen===!0?(t.setRenderTarget(null),this._fsQuad.render(t)):(t.setRenderTarget(e),this.clear&&t.clear(t.autoClearColor,t.autoClearDepth,t.autoClearStencil),this._fsQuad.render(t))}dispose(){this.material.dispose(),this._fsQuad.dispose()}}const j=8,k=`
  #define STEEL vec3(0.610, 0.680, 0.716)
  #define BONE vec3(0.905, 0.888, 0.856)
  // Steel held against the night: cooler and deeper, for the glass.
  #define GLASS vec3(0.440, 0.560, 0.665)
  #define NIGHT vec3(0.034, 0.046, 0.058)
  #define RED vec3(0.955, 0.028, 0.072)
  #define EMBER vec3(0.407, 0.024, 0.053)
  // What happened, what is true, how to do things.
  #define ICE vec3(0.120, 0.470, 0.800)
  #define GOLD vec3(1.000, 0.440, 0.050)
`,K=`
  uniform vec4 uHot[${j}];
  float heatAt(vec3 p, float reach) {
    float h = 0.0;
    for (int i = 0; i < ${j}; i++) {
      vec3 d = p - uHot[i].xyz;
      h += uHot[i].w * exp(-dot(d, d) / (reach * reach));
    }
    return min(h, 1.6);
  }
`,Lt=`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`,Dt=`
  ${k}
  uniform vec2 uCentre;
  uniform float uAspect;
  uniform float uRadius;
  uniform float uGrow;
  varying vec2 vUv;
  float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    vec2 d = (vUv - uCentre) * vec2(uAspect, 1.0);
    float r = length(d) / uRadius;
    vec3 page = vec3(0.00212, 0.00273, 0.00367);
    vec3 halo = vec3(0.0042, 0.0066, 0.0095) * exp(-r * r * 2.4);
    vec2 w = d - vec2(0.42, -0.10) * uRadius;
    vec3 warm = RED * 0.0125 * exp(-dot(w, w) / (uRadius * uRadius * 0.30));
    float edge = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
    vec3 c = page + (halo + warm) * edge * uGrow;
    c += (grain(gl_FragCoord.xy) - 0.5) * 0.0011;
    gl_FragColor = vec4(c, 1.0);
  }
`,zt=`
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
`,It=`
  ${k}
  ${K}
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
    float edge = exp(-(level - front) * (level - front) * 676.0) * step(uGrow, 0.999);

    float open = smoothstep(0.85, 0.12, vDepth);
    vec3 key = normalize(vec3(-0.55, 0.70, 0.48));
    vec3 low = normalize(vec3(0.80, -0.30, 0.30));
    float lit = max(dot(n, key), 0.0);
    float gloss = pow(max(dot(reflect(-key, n), v), 0.0), 26.0);
    float under = pow(max(dot(n, low), 0.0), 2.0);

    // Dark glass between two lamps: cold from the upper left, red from the right
    // and behind. The crowns of the folds catch them, the grooves stay night.
    float cold = smoothstep(-0.35, 0.75, dot(n, normalize(vec3(-0.80, 0.55, 0.10))));
    float hot = smoothstep(0.05, 0.95, dot(n, normalize(vec3(0.86, -0.12, 0.05))));
    float crown = open * open;
    vec3 c = NIGHT * (0.04 + 0.95 * lit * lit) * crown;
    c += GLASS * (pow(rim, 1.5) * 0.95 + rim * 0.05) * cold * open;
    c += BONE * gloss * 0.24 * crown;
    c += RED * hot * (pow(rim, 1.2) * 1.15 + 0.030 * lit + 0.045 * crown * hot) * open;
    c += EMBER * under * under * 0.26 * open;
    float heat = heatAt(vPos, 15.0);
    c += RED * heat * (0.045 + 0.20 * lit * open + 0.62 * rim * open);
    float body = 0.70 + 0.24 * rim;
    c = c * made + (STEEL * 0.5 + BONE * 0.5) * edge * (0.3 + rim) * 0.8;
    gl_FragColor = vec4(c, body * made);
  }
`,Bt=`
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
    vSheen = pow(max(1.0 - along * along, 0.0), 3.0);
    vNear = clamp((modelViewMatrix * vec4(position, 1.0)).z - (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).z, -80.0, 80.0) / 160.0 + 0.5;
    gl_Position = projectionMatrix * mv;
  }
`,Ut=`
  ${k}
  ${K}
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
    float tip = exp(-(back - reach) * (back - reach) * 324.0) * step(uGrow, 0.999);
    float drift = uMotion * pow(0.5 + 0.5 * sin((vAlong * 1.6 + vSeed * 7.0) * 6.2831 - uTime * 0.7), 10.0);
    // Where they bundle up on the way to the stem they would burn out: thin them.
    float bundle = 1.0 - 0.82 * smoothstep(0.35, 0.95, vAlong);
    float base = (0.010 + 0.070 * vSheen) * (0.30 + 1.0 * vNear) * (0.6 + 0.8 * vSeed) * bundle;
    float heat = heatAt(vPos, 13.0);
    vec3 c = mix(GLASS, RED * 1.25, smoothstep(-20.0, 85.0, vPos.x) * 0.55) * base * (1.05 + drift * 1.0);
    c = mix(c, RED * (base * 4.5 + 0.02), clamp(heat, 0.0, 1.0) * 0.9);
    c = c * grown + BONE * tip * 0.5;
    gl_FragColor = vec4(c, 1.0);
  }
`,jt=`
  ${k}
  uniform float uTime;
  uniform float uMotion;
  uniform float uGrow;
  uniform float uPx;
  uniform float uView;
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
  attribute float aTone;
  varying float vBright;
  varying float vRed;
  varying vec3 vTone;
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
      float off = (distance(position, uWaveFrom) - age * 150.0) / 13.0;
      swept = exp(-off * off) * smoothstep(1.6, 1.0, age);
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
    vTone = aTone < 0.5 ? ICE : (aTone < 1.5 ? GOLD : BONE);
    vRing = picked > 0.5 ? since : (flash > 0.02 ? flashAge : -1.0);
    float size = (4.3 + 5.8 * aStrength) * uSize * (1.0 + 0.7 * spark + 0.5 * swept + 1.1 * picked + 1.5 * pop + 1.4 * flash);
    // Room for the glow around the core.
    gl_PointSize = clamp(size * 3.6 * uPx * (uView / -mv.z), 2.0, 160.0);
    gl_Position = projectionMatrix * mv;
  }
`,Vt=`
  ${k}
  varying float vBright;
  varying float vRed;
  varying vec3 vTone;
  varying float vRing;
  void main() {
    if (vBright < 0.004) discard;
    float d = length(gl_PointCoord * 2.0 - 1.0);
    if (d > 1.0) discard;
    float core = smoothstep(0.24, 0.10, d);
    float glow = exp(-d * d * 8.0) * 0.52 * (1.0 - d);
    float ring = 0.0;
    if (vRing >= 0.0) {
      float r = 0.25 + vRing * 0.85;
      ring = smoothstep(0.05, 0.0, abs(d - r)) * exp(-vRing * 2.2) * 0.8;
    }
    vec3 c = mix(vTone, RED, vRed);
    vec3 heart = mix(mix(vTone, BONE, 0.42) * 1.25, vec3(1.0, 0.52, 0.50), vRed);
    gl_FragColor = vec4((heart * core + c * glow + c * ring) * vBright, 1.0);
  }
`,Ht=`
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
`,Wt=`
  ${k}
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
`,N={yaw:.42,pitch:.16},Y=26,q={w:90,h:70},$t=44,Xt=20,Yt=2.6,O=(g,t,e,i)=>g+(t-g)*(1-Math.exp(-e*i));class qt{renderer;composer;bloom;scene=new ft;camera=new pt(Y,1,10,3e3);brain=new mt;shared={uTime:{value:0},uMotion:{value:1},uGrow:{value:0},uHot:{value:Array.from({length:j},()=>new vt(0,0,0,0))},uPx:{value:1},uView:{value:430}};lightMat;pathMat;backdrop;observers=[];anatomy=null;lights=[];index=new Map;places=new Float32Array(0);points=null;paths=null;fading=new Map;callouts=[];labelBoxes=[];reticle=null;yaw=N.yaw;pitch=N.pitch;toYaw=N.yaw;toPitch=N.pitch;spin=0;zoom=1;toZoom=1;target=new F;toTarget=new F;fit=420;toFit=420;toShift={x:0,y:0};shift={x:0,y:0};focused=null;insets={top:0,right:0,bottom:0,left:0};width=1;height=1;ratio=1;raf=0;last=0;born=0;visible=!0;still=!1;slow=0;past=!1;hot=[];recall={ids:[],at:0};drag=null;dragged=!1;host=null;events=null;constructor(){this.renderer=new gt({antialias:!1,alpha:!1,powerPreference:"high-performance"}),this.renderer.setClearColor(461068,1);const t=this.renderer.domElement;t.style.display="block",t.style.touchAction="pan-y",t.style.setProperty("-webkit-tap-highlight-color","transparent"),this.backdrop=new L({vertexShader:Lt,fragmentShader:Dt,depthTest:!1,depthWrite:!1,uniforms:{uCentre:{value:new V(.5,.5)},uAspect:{value:1},uRadius:{value:.6},uGrow:this.shared.uGrow}});const e=new z(new wt(2,2),this.backdrop);e.frustumCulled=!1,e.renderOrder=-10,this.scene.add(e,this.brain);const i={transparent:!0,depthWrite:!1,depthTest:!1,blending:X};this.lightMat=new L({...i,vertexShader:jt,fragmentShader:Vt,uniforms:{...this.shared,uUntil:{value:1e15},uBase:{value:0},uPicking:{value:0},uWave:{value:-1},uWaveFrom:{value:new F},uSize:{value:1}}}),this.pathMat=new L({...i,side:xt,vertexShader:Ht,fragmentShader:Wt,uniforms:{...this.shared,uStart:{value:0},uScreen:{value:new V(1,1)},uLoop:{value:1}}}),this.composer=new yt(this.renderer,new bt(1,1,{type:Mt,samples:4})),this.composer.addPass(new Gt(this.scene,this.camera)),this.bloom=new At(new V(256,256),.42,.6,.8),this.composer.addPass(this.bloom),this.composer.addPass(new kt),t.addEventListener("pointerdown",this.onDown),t.addEventListener("pointermove",this.onMove),t.addEventListener("pointerup",this.onUp),t.addEventListener("click",this.onClick),t.addEventListener("pointercancel",this.onCancel),t.addEventListener("wheel",this.onWheel,{passive:!1}),document.addEventListener("visibilitychange",this.wake)}attach(t,e){this.detach(),this.host=t,this.events=e,t.appendChild(this.renderer.domElement);const i=new ResizeObserver(()=>this.resize());i.observe(t);const s=new IntersectionObserver(([a])=>{this.visible=a.isIntersecting,this.wake()});s.observe(t),this.observers=[i,s],this.visible=!0,this.width=0,this.resize(),this.wake()}detach(t=this.host){!t||t!==this.host||(this.observers.forEach(e=>e.disconnect()),this.observers=[],this.renderer.domElement.remove(),this.host=null,this.events=null,this.drag=null,this.callouts=[],this.reticle=null,this.focused=null,this.setShown(null),this.setUntil(null),this.clearRecall(),this.wake())}get lost(){return this.renderer.getContext().isContextLost()}setAnatomy(t){this.anatomy=t;const e=new I;e.setAttribute("position",new A(t.vertices,3)),e.setAttribute("aDepth",new A(t.depth,1)),e.setIndex(new A(t.faces,1)),e.computeVertexNormals();const i=new z(e,new L({transparent:!0,blending:Tt,blendSrc:Ct,blendDst:St,vertexShader:zt,fragmentShader:It,uniforms:this.shared}));i.renderOrder=4;const s=new z(e,new Et({colorWrite:!1,polygonOffset:!0,polygonOffsetFactor:1,polygonOffsetUnits:1}));s.renderOrder=1,this.brain.add(s,i,this.buildFibres(t)),this.born=0}buildFibres(t){const e=t.fibrePoints,i=t.fibres.length/3/e,s=new Float32Array(i*e),a=new Float32Array(i*e),o=new Float32Array(i*e*3),n=new Uint32Array(i*(e-1)*2);let u=0;for(let d=0;d<i;d++)for(let c=0;c<e;c++){const p=d*e+c;s[p]=c/(e-1),a[p]=d*.618034%1;const v=Math.max(0,c-1)+d*e,r=Math.min(e-1,c+1)+d*e;for(let m=0;m<3;m++)o[p*3+m]=t.fibres[r*3+m]-t.fibres[v*3+m];c<e-1&&(n[u++]=p,n[u++]=p+1)}const l=new I;l.setAttribute("position",new A(t.fibres,3)),l.setAttribute("aAlong",new A(s,1)),l.setAttribute("aSeed",new A(a,1)),l.setAttribute("aDir",new A(o,3)),l.setIndex(new A(n,1));const f=new _t(l,new L({transparent:!0,depthWrite:!1,depthTest:!1,blending:X,vertexShader:Bt,fragmentShader:Ut,uniforms:this.shared}));return f.frustumCulled=!1,f.renderOrder=5,f}setLights(t,e){this.lights=t,this.places=e,this.fading.clear(),this.index=new Map(t.map((n,u)=>[n.id,u]));const i=t.length,s=i?Math.min(...t.map(n=>n.savedAt)):0;this.lightMat.uniforms.uBase.value=s;const a=new I,o=(n,u,l)=>a.setAttribute(n,new A(Float32Array.from({length:i*u},(f,d)=>l(d)),u));a.setAttribute("position",new A(e,3)),o("aStrength",1,n=>t[n].strength),o("aArchived",1,n=>Number(t[n].archived)),o("aTurn",1,n=>t[n].turn),o("aSaved",1,n=>(t[n].savedAt-s)/6e4),o("aDim",1,()=>0),o("aTone",1,n=>t[n].tone),o("aPicked",1,()=>0),o("aFlash",1,()=>-100),this.points&&(this.brain.remove(this.points),this.points.geometry.dispose()),this.points=new Rt(a,this.lightMat),this.points.frustumCulled=!1,this.points.renderOrder=7,this.brain.add(this.points),this.lightMat.uniforms.uSize.value=Math.min(1.25,Math.max(.62,Math.sqrt(420/Math.max(1,i)))),this.recall.ids.length&&this.lightRecall()}setShown(t){this.fade("aDim",e=>t&&!t.has(e.id)?1:0)}fade(t,e){this.points&&this.fading.set(t,Float32Array.from(this.lights,e))}stepFades(t){const e=this.still?1:1-Math.exp(-5*t);for(const[i,s]of this.fading){const a=this.points?.geometry.getAttribute(i);if(!a||a.count!==s.length){this.fading.delete(i);continue}let o=0;const n=a.array;for(let u=0;u<s.length;u++)n[u]+=(s[u]-n[u])*e,o=Math.max(o,Math.abs(s[u]-n[u]));o<.004&&(n.set(s),this.fading.delete(i)),a.needsUpdate=!0}}setUntil(t){this.lightMat.uniforms.uUntil.value=t===null?1e15:(t-this.lightMat.uniforms.uBase.value)/6e4,this.past=t!==null,this.paths&&(this.paths.visible=!this.past)}flash(t){const e=this.shared.uTime.value,i=new Map(t.map((s,a)=>[s,e+a*.09]));this.edit("aFlash",(s,a)=>i.get(s.id)??a),this.heat(t,e,e+3)}showRecall(t,e=!1){const i=this.shared.uTime.value,s=e||this.still?0:1.25;this.recall={ids:t,at:i+s},this.lightMat.uniforms.uWave.value=s?i:-1,this.lightMat.uniforms.uWaveFrom.value.fromArray(this.front(0));const a=this.lightRecall();return this.still?0:(s+a*.16+1.3)*1e3}lightRecall(){const{at:t}=this.recall,e=this.recall.ids.filter(a=>this.index.has(a)).slice(0,Xt),i=new Map(e.map((a,o)=>[a,o])),s=this.still?0:.16;return this.fill("aPicked",a=>i.has(a.id)?t+i.get(a.id)*s:0),this.lightMat.uniforms.uPicking.value=e.length?1:0,this.hot=[],this.heat(e,t,1/0),this.drawPaths(e.map((a,o)=>({from:this.placeOf(a),to:this.front(o+1)})),this.still?t-60:t+.35),e.length}clearRecall(){this.recall={ids:[],at:0},this.lightMat.uniforms.uWave.value=-1,this.lightRecall()}placeOf(t){const e=this.index.get(t)*3;return[this.places[e],this.places[e+1],this.places[e+2]]}heat(t,e,i){this.hot=[...this.hot.filter(s=>s.until>this.shared.uTime.value),...t.filter(s=>this.index.has(s)).map((s,a)=>({id:s,from:e+a*.16,until:i}))].slice(-j)}front(t){const e=this.anatomy?.anchors.working;if(!e?.length)return[-60,10,20];const i=t%(e.length/3)*3;return[e[i],e[i+1],e[i+2]]}drawPaths(t,e){if(this.paths&&(this.brain.remove(this.paths),this.paths.geometry.dispose(),this.paths=null),!t.length||!this.anatomy)return;const i=$t,s=t.length*i*2,a=new Float32Array(s*3),o=new Float32Array(s*3),n=new Float32Array(s),u=new Float32Array(s),l=new Float32Array(s),f=[];t.forEach((c,p)=>{const v=new F(...c.from),r=new F(...c.to),m=Math.min(1,v.distanceTo(r)/70)*(26+p%4*7),T=v.clone().multiplyScalar(.55).add(new F(6,m,0)),E=r.clone().multiplyScalar(.55).add(new F(8,m*.9,0)),C=new Pt(v,T,E,r).getPoints(i-1);C.forEach((_,R)=>{const P=R<i-1?C[R+1]:_.clone().multiplyScalar(2).sub(C[R-1]);for(const M of[0,1]){const h=(p*i+R)*2+M;_.toArray(a,h*3),P.toArray(o,h*3),n[h]=M*2-1,u[h]=R/(i-1),l[h]=p}if(R<i-1){const M=(p*i+R)*2;f.push(M,M+1,M+2,M+1,M+3,M+2)}})});const d=new I;d.setAttribute("position",new A(a,3)),d.setAttribute("aNext",new A(o,3)),d.setAttribute("aSide",new A(n,1)),d.setAttribute("aAlong",new A(u,1)),d.setAttribute("aLane",new A(l,1)),d.setIndex(f),this.pathMat.uniforms.uStart.value=e,this.paths=new z(d,this.pathMat),this.paths.frustumCulled=!1,this.paths.visible=!this.past,this.paths.renderOrder=6,this.brain.add(this.paths)}fill(t,e){this.edit(t,i=>e(i))}edit(t,e){const i=this.points?.geometry.getAttribute(t);i&&(this.lights.forEach((s,a)=>i.setX(a,e(s,i.getX(a)))),i.needsUpdate=!0)}lookAt(t,e=1.14){if(Math.hypot(t[0],t[2])>6){const a=-Math.atan2(t[0],Math.abs(t[2]));this.toYaw=this.nearest(N.yaw+G.clamp((a-N.yaw)*.62,-.55,.5))}this.toPitch=G.clamp(.1+t[1]*.004,-.3,.5);const s=this.width>900;this.toZoom=s?.95:e,this.toTarget.fromArray(t).multiplyScalar(s?.04:.3),this.spin=0}focus(t){this.focused=t;const e=t?this.index.get(t):void 0;if(e===void 0)return;const i=this.places;this.lookAt([i[e*3],i[e*3+1],i[e*3+2]],1.2)}unfocus(){this.focused&&this.rest()}get grown(){return this.shared.uGrow.value>=1}get built(){return!!this.anatomy}rest(){this.focused=null,this.toYaw=this.nearest(N.yaw),this.toPitch=N.pitch,this.toZoom=1,this.toTarget.set(0,0,0),this.spin=0}nearest(t){const e=Math.PI*2;return t+Math.round((this.yaw-t)/e)*e}setInsets(t){this.insets=t,this.frameUp()}setCallouts(t){this.callouts=t,this.measureLabels()}setReticle(t){this.reticle=t}setStill(t){this.still=t,this.shared.uMotion.value=t?0:1,this.pathMat.uniforms.uLoop.value=t?0:1,t&&(this.shared.uGrow.value=1)}resize(){if(!this.host)return;const t=Math.max(1,this.host.clientWidth),e=Math.max(1,this.host.clientHeight),i=Math.min(window.devicePixelRatio||1,2)*(1-this.slow*.2);t===this.width&&e===this.height&&i===this.ratio||(this.width=t,this.height=e,this.ratio=i,this.renderer.setPixelRatio(this.ratio),this.renderer.setSize(this.width,this.height),this.composer.setPixelRatio(this.ratio),this.composer.setSize(this.width,this.height),this.shared.uPx.value=this.ratio,this.shared.uView.value=430*(this.height/780),this.pathMat.uniforms.uScreen.value.set(this.width,this.height),this.camera.aspect=this.width/this.height,this.frameUp(),this.measureLabels(),this.draw())}frameUp(){const{top:t,right:e,bottom:i,left:s}=this.insets,a=Math.max(60,this.width-s-e),o=Math.max(60,this.height-t-i),n=Math.tan(G.degToRad(Y/2));this.toFit=Math.max(q.h*this.height/(o*n),q.w*this.width/(a*n*this.camera.aspect)),this.toShift={x:(e-s)/2,y:(i-t)/2},(!this.born||this.still)&&(this.shift={...this.toShift},this.fit=this.toFit),this.backdrop.uniforms.uCentre.value.set((s+a/2)/this.width,1-(t+o/2)/this.height),this.backdrop.uniforms.uAspect.value=this.camera.aspect,this.backdrop.uniforms.uRadius.value=Math.max(a*.62,o*.7)/this.height*1.05}measureLabels(){if(!this.host)return;const t=this.host.getBoundingClientRect();this.labelBoxes=this.callouts.map(({label:e})=>{const i=e.getBoundingClientRect();return{x:i.left-t.left,y:i.top-t.top,w:i.width,h:i.height}})}wake=()=>{const t=!!this.host&&this.visible&&document.visibilityState==="visible";t&&!this.raf?(this.last=0,this.raf=requestAnimationFrame(this.tick)):!t&&this.raf&&(cancelAnimationFrame(this.raf),this.raf=0)};late=0;tick=t=>{this.raf=requestAnimationFrame(this.tick);const e=this.last?(t-this.last)/1e3:1/60;this.last=t,this.pace(e);const i=Math.min(e,.05);this.shared.uTime.value+=i,this.step(i),this.draw()};pace(t){t>.25||this.slow>=3||(this.late=Math.max(0,this.late+(t>.024?1:-.5)),!(this.late<45)&&(this.late=0,this.slow++,this.resize()))}step(t){const e=this.shared.uTime.value;this.anatomy&&this.shared.uGrow.value<1&&(this.born||=e,this.shared.uGrow.value=this.still?1:Math.min(1,(e-this.born)/Yt)),this.drag||(this.toYaw+=this.spin*t,this.spin*=Math.exp(-2.4*t));const i=this.drag?18:3.1;this.yaw=O(this.yaw,this.toYaw,i,t),this.pitch=O(this.pitch,this.toPitch,i,t),this.zoom=O(this.zoom,this.toZoom,3.1,t),this.shift.x=O(this.shift.x,this.toShift.x,4,t),this.shift.y=O(this.shift.y,this.toShift.y,4,t),this.fit=O(this.fit,this.toFit,4,t),this.stepFades(t),this.target.lerp(this.toTarget,1-Math.exp(-3.1*t)),this.shared.uHot.value.forEach((s,a)=>{const o=this.hot[a],n=o?this.index.get(o.id):void 0;if(!o||n===void 0){s.w=O(s.w,0,4,t);return}s.set(this.places[n*3],this.places[n*3+1],this.places[n*3+2],O(s.w,!this.past&&e>=o.from&&e<o.until?1:0,3,t))})}draw(){const t=this.shared.uTime.value,e=this.still?0:1,i=this.still?0:(1-this.shared.uGrow.value)**3;this.brain.rotation.set(this.pitch+e*Math.sin(t*.21)*.035,this.yaw+e*Math.sin(t*.16)*.17-i*1.1,0),this.brain.updateMatrixWorld();const s=this.target.clone().applyMatrix4(this.brain.matrixWorld),a=this.fit/this.zoom*(1+i*.25);this.camera.position.set(s.x,s.y,s.z*.3+a),this.camera.near=Math.max(1,a-260),this.camera.far=a+260,this.camera.setViewOffset(this.width,this.height,this.shift.x,this.shift.y,this.width,this.height),this.camera.updateProjectionMatrix(),this.camera.updateMatrixWorld(),this.composer.render(),this.drawOverlay()}project(t,e,i){const s=new F(t,e,i).applyMatrix4(this.brain.matrixWorld),a=s.z;return s.project(this.camera),{x:(s.x+1)/2*this.width,y:(1-s.y)/2*this.height,z:a}}drawOverlay(){if(this.callouts.forEach((t,e)=>{const i=this.labelBoxes[e];if(!i?.w)return;const[s,a,o]=t.at,n=this.project(s,a,o),u=this.project(s,a,-o),l=n.z>=u.z?n:u,f=l.x>i.x+i.w/2,d=i.y+i.h<l.y,c=G.clamp(l.x,i.x+10,i.x+i.w-10),p=l.x>i.x&&l.x<i.x+i.w,v=p?{x:c,y:d?i.y+i.h:i.y}:{x:f?i.x+i.w:i.x,y:i.y+i.h/2},r=p?{x:c,y:l.y}:{x:l.x-(f?1:-1)*Math.min(Math.abs(l.x-v.x),Math.abs(l.y-v.y)),y:v.y},m=Math.hypot(l.x-r.x,l.y-r.y)||1,T=Math.max(0,1-5/m),E={x:r.x+(l.x-r.x)*T,y:r.y+(l.y-r.y)*T};t.line.setAttribute("points",`${v.x.toFixed(1)},${v.y.toFixed(1)} ${r.x.toFixed(1)},${r.y.toFixed(1)} ${E.x.toFixed(1)},${E.y.toFixed(1)}`),t.dot.setAttribute("cx",l.x.toFixed(1)),t.dot.setAttribute("cy",l.y.toFixed(1))}),this.reticle){const t=this.focused?this.index.get(this.focused):void 0;if(this.reticle.hidden=t===void 0,t!==void 0){const e=this.project(this.places[t*3],this.places[t*3+1],this.places[t*3+2]);this.reticle.style.transform=`translate(${e.x.toFixed(1)}px, ${e.y.toFixed(1)}px)`}}}onDown=t=>{t.isPrimary&&(this.drag={x:t.clientX,y:t.clientY,id:t.pointerId,moved:!1,t:t.timeStamp},this.spin=0)};onMove=t=>{const e=this.drag;if(!e){t.pointerType==="mouse"&&(this.renderer.domElement.style.cursor=this.pick(t)?"pointer":"grab");return}if(t.pointerId!==e.id)return;const i=t.clientX-e.x,s=t.clientY-e.y;if(!e.moved&&Math.hypot(i,s)<6)return;e.moved||(e.moved=!0,this.renderer.domElement.setPointerCapture(e.id),this.renderer.domElement.style.cursor="grabbing",this.toYaw=this.yaw,this.events?.onTurned());const a=3.4/Math.min(this.width,700);this.toYaw+=i*a,this.toPitch=G.clamp(this.toPitch+s*a*.7,-.9,1.1);const o=Math.max(1,t.timeStamp-e.t)/1e3;this.spin=G.clamp(i*a/o,-5,5),Object.assign(e,{x:t.clientX,y:t.clientY,t:t.timeStamp})};onUp=t=>{const e=this.drag;this.drag=null,this.dragged=!!e?.moved,this.renderer.domElement.style.cursor="grab",e?.moved&&t.timeStamp-e.t>80&&(this.spin=0)};onClick=t=>{this.dragged||this.events?.onPick(this.pick(t))};onCancel=()=>{this.drag=null};onWheel=t=>{const e=this.host?.closest("main");!t.ctrlKey&&e&&e.scrollHeight>e.clientHeight+4||(t.preventDefault(),this.toZoom=G.clamp(this.toZoom*Math.exp(-t.deltaY*.0012),.8,3.2),this.events?.onTurned())};pick(t){if(!this.host)return null;const e=this.host.getBoundingClientRect(),i=t.clientX-e.left,s=t.clientY-e.top,a=t.pointerType==="mouse"?11:24,o=this.lightMat.uniforms.uUntil.value,n=this.points?.geometry;if(!n)return null;let u=null,l=1/0;for(let f=0;f<this.lights.length;f++){if(n.getAttribute("aSaved").getX(f)>o||n.getAttribute("aDim").getX(f)>.5)continue;const d=this.project(this.places[f*3],this.places[f*3+1],this.places[f*3+2]),c=Math.hypot(d.x-i,d.y-s);if(c>a)continue;const p=c-d.z*.06-(n.getAttribute("aPicked").getX(f)>0?8:0);p<l&&(l=p,u=this.lights[f].id)}return u}dispose(){cancelAnimationFrame(this.raf),this.raf=0,this.detach(),document.removeEventListener("visibilitychange",this.wake),this.observers.forEach(t=>t.disconnect()),this.scene.traverse(t=>{const e=t;e.geometry?.dispose();for(const i of[e.material].flat())i?.dispose()}),this.bloom.dispose(),this.composer.dispose(),this.renderer.dispose(),this.renderer.domElement.remove()}}const Zt={episodic:0,semantic:1,procedural:2,working:0};let D=null,H=null;function Qt(){return D?.lost&&(D.dispose(),D=null),D??=new qt,D}const ee=x.forwardRef(function({memories:t,labels:e=Kt,shown:i=null,lookAt:s=null,focusId:a=null,until:o=null,insets:n,still:u,onPick:l,onTurned:f,onReady:d,onFailed:c},p){const v=x.useRef(null),r=x.useRef(null),m=x.useRef(new Map),T=x.useRef(new Map),E=x.useRef(new Map),C=x.useRef(null),[_,R]=x.useState(H),P=x.useRef({onPick:l,onTurned:f,onReady:d,onFailed:c});x.useEffect(()=>{P.current={onPick:l,onTurned:f,onReady:d,onFailed:c}},[l,f,d,c]),x.useEffect(()=>{if(!v.current)return;const h=v.current;let w;try{w=Qt(),w.attach(h,{onPick:b=>P.current.onPick?.(b),onTurned:()=>P.current.onTurned?.()})}catch{P.current.onFailed?.();return}r.current=w,w.setReticle(C.current);let y=!1;return J("./studio/brain.bin").then(b=>{(H!==b||!w.built)&&w.setAnatomy(b),H=b,!y&&(R(b),P.current.onReady?.(!w.grown))},()=>!y&&P.current.onFailed?.()),()=>{y=!0,r.current=null,w.detach(h)}},[]);const M=x.useMemo(()=>{const h=[...t].sort((y,b)=>y.createdAt.localeCompare(b.createdAt)||y.id.localeCompare(b.id)),w=new Map(h.map((y,b)=>[y.id,h.length>1?b/(h.length-1):0]));return t.map(y=>({id:y.id,strength:y.weight,archived:y.status==="archived",turn:w.get(y.id)??0,savedAt:Date.parse(y.createdAt)||0,tone:Zt[Z(y.type)]}))},[t]);return x.useEffect(()=>r.current?.setStill(u),[u]),x.useEffect(()=>{_&&r.current?.setLights(M,Nt(t,_.anchors))},[_,M,t]),x.useEffect(()=>r.current?.setShown(i),[i,_,M]),x.useEffect(()=>r.current?.setUntil(o),[o,_,M]),x.useEffect(()=>r.current?.setInsets(n),[n]),x.useEffect(()=>{s?r.current?.lookAt(s):r.current?.rest()},[s]),x.useEffect(()=>{a?r.current?.focus(a):r.current?.unfocus()},[a,_,M]),x.useEffect(()=>{r.current?.setCallouts(e.flatMap(({key:h,at:w})=>{const y=m.current.get(h),b=T.current.get(h),$=E.current.get(h);return w&&y&&b&&$?[{at:w,label:y,line:b,dot:$}]:[]}))},[e,n,_]),x.useImperativeHandle(p,()=>({rest:()=>r.current?.rest(),showRecall:(h,w)=>r.current?.showRecall(h,w)??0,clearRecall:()=>r.current?.clearRecall(),flash:h=>r.current?.flash(h)}),[]),S.jsxs(S.Fragment,{children:[S.jsx("div",{ref:v,className:"ov-canvas",role:"img","aria-label":"Your memories as lights inside a brain. Drag to turn it, pick a light to read the memory."}),e.length>0&&S.jsx("svg",{className:"ov-lines","aria-hidden":"true",children:e.map(({key:h,pressed:w,at:y})=>S.jsxs("g",{className:w?"on":"",style:y?void 0:{display:"none"},children:[S.jsx("polyline",{ref:b=>U(T.current,h,b)}),S.jsx("circle",{ref:b=>U(E.current,h,b),r:"5"})]},h))}),S.jsx("div",{ref:C,className:"ov-reticle","aria-hidden":"true",hidden:!0}),e.map(h=>h.onClick?S.jsxs("button",{ref:w=>U(m.current,h.key,w),type:"button",className:h.className,"aria-pressed":!!h.pressed,onClick:h.onClick,children:[S.jsx("span",{children:h.label}),S.jsx("small",{children:h.note})]},h.key):S.jsxs("div",{ref:w=>U(m.current,h.key,w),className:h.className,children:[S.jsx("span",{children:h.label}),S.jsx("small",{children:h.note})]},h.key))]})}),Kt=[];function U(g,t,e){e?g.set(t,e):g.delete(t)}export{ee as default};
