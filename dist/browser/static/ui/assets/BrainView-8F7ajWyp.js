import{s as tt,r as st,a as x,l as at,j as R}from"./index-C3YfaFb9.js";import{P as et,C as ot,U as nt,R as rt,F as ht,a as lt,S as ct,L as ut,b as dt,c as ft,A as pt,d as mt,N as gt,e as vt,f as wt,g as xt,G as yt,V as Mt,h as O,W as bt,i as I,j,M as H,k as At,l as X,D as St,E as Rt,m as Tt,H as Ct,n as Et,B as L,o as A,p as _t,q as Ft,r as Pt,s as Nt,t as kt,u as Ot,v as C}from"./UnrealBloomPass-BjspMppc.js";const Lt=["episodic","semantic","procedural"];function Gt(m,t){const e=new Float32Array(m.length*3);for(const i of Lt){const s=m.map((c,f)=>({m:c,i:f})).filter(({m:c})=>tt(c.type)===i),a=t[i],o=a.length/3;if(!s.length||!o)continue;const n=new Map;for(const c of s)n.set(c.m.project??"",[...n.get(c.m.project??"")??[],c]);const h=[...n].sort(([c,f],[g,l])=>l.length-f.length||c.localeCompare(g)),r=Math.min(o,Math.max(s.length,24)),u=new Set(Array.from({length:r},(c,f)=>f));let v=0;for(const[,c]of h){c.sort((l,p)=>l.m.id.localeCompare(p.m.id));const f=Dt(a,u,v),g=[...u].sort((l,p)=>$(a,l,f)-$(a,p,f));c.forEach((l,p)=>{const T=g.length?g[p%g.length]:p%r,M=g.length?Math.floor(p/g.length):1+Math.floor(p/r);for(let S=0;S<3;S++)e[l.i*3+S]=a[T*3+S]+(M?Math.sin(M*2.4+S*2.1+p)*1.6:0);u.delete(T)}),v=f}}return e}function $(m,t,e){return(m[t*3]-m[e*3])**2+(m[t*3+1]-m[e*3+1])**2+(m[t*3+2]-m[e*3+2])**2}function Dt(m,t,e){let i=e,s=-1;for(const a of t){const o=$(m,a,e);o>s&&(s=o,i=a)}return i}class It extends et{constructor(t,e,i=null,s=null,a=null){super(),this.scene=t,this.camera=e,this.overrideMaterial=i,this.clearColor=s,this.clearAlpha=a,this.clear=!0,this.clearDepth=!1,this.needsSwap=!1,this.isRenderPass=!0,this._oldClearColor=new ot}render(t,e,i){const s=t.autoClear;t.autoClear=!1;let a,o;this.overrideMaterial!==null&&(o=this.scene.overrideMaterial,this.scene.overrideMaterial=this.overrideMaterial),this.clearColor!==null&&(t.getClearColor(this._oldClearColor),t.setClearColor(this.clearColor,t.getClearAlpha())),this.clearAlpha!==null&&(a=t.getClearAlpha(),t.setClearAlpha(this.clearAlpha)),this.clearDepth==!0&&t.clearDepth(),t.setRenderTarget(this.renderToScreen?null:i),this.clear===!0&&t.clear(t.autoClearColor,t.autoClearDepth,t.autoClearStencil),t.render(this.scene,this.camera),this.clearColor!==null&&t.setClearColor(this._oldClearColor),this.clearAlpha!==null&&t.setClearAlpha(a),this.overrideMaterial!==null&&(this.scene.overrideMaterial=o),t.autoClear=s}}const B={name:"OutputShader",uniforms:{tDiffuse:{value:null},toneMappingExposure:{value:1}},vertexShader:`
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

		}`};class Bt extends et{constructor(){super(),this.isOutputPass=!0,this.uniforms=nt.clone(B.uniforms),this.material=new rt({name:B.name,uniforms:this.uniforms,vertexShader:B.vertexShader,fragmentShader:B.fragmentShader}),this._fsQuad=new ht(this.material),this._outputColorSpace=null,this._toneMapping=null}render(t,e,i){this.uniforms.tDiffuse.value=i.texture,this.uniforms.toneMappingExposure.value=t.toneMappingExposure,(this._outputColorSpace!==t.outputColorSpace||this._toneMapping!==t.toneMapping)&&(this._outputColorSpace=t.outputColorSpace,this._toneMapping=t.toneMapping,this.material.defines={},lt.getTransfer(this._outputColorSpace)===ct&&(this.material.defines.SRGB_TRANSFER=""),this._toneMapping===ut?this.material.defines.LINEAR_TONE_MAPPING="":this._toneMapping===dt?this.material.defines.REINHARD_TONE_MAPPING="":this._toneMapping===ft?this.material.defines.CINEON_TONE_MAPPING="":this._toneMapping===pt?this.material.defines.ACES_FILMIC_TONE_MAPPING="":this._toneMapping===mt?this.material.defines.AGX_TONE_MAPPING="":this._toneMapping===gt?this.material.defines.NEUTRAL_TONE_MAPPING="":this._toneMapping===vt&&(this.material.defines.CUSTOM_TONE_MAPPING=""),this.material.needsUpdate=!0),this.renderToScreen===!0?(t.setRenderTarget(null),this._fsQuad.render(t)):(t.setRenderTarget(e),this.clear&&t.clear(t.autoClearColor,t.autoClearDepth,t.autoClearStencil),this._fsQuad.render(t))}dispose(){this.material.dispose(),this._fsQuad.dispose()}}const z=8,D=`
  #define STEEL vec3(0.610, 0.680, 0.716)
  #define BONE vec3(0.905, 0.888, 0.856)
  // A thread: steel in cold light. Where many cross they add up to white.
  #define THREAD vec3(0.430, 0.580, 0.770)
  #define RED vec3(0.955, 0.028, 0.072)
  // What happened. What is true is RED, how to do things is BONE.
  #define ICE vec3(0.070, 0.400, 1.000)
`,Ut=`
  uniform vec4 uHot[${z}];
  float heatAt(vec3 p, float reach) {
    float h = 0.0;
    for (int i = 0; i < ${z}; i++) {
      vec3 d = p - uHot[i].xyz;
      // Close to exp(-d2 / reach2), at a fraction of the cost.
      float q = max(0.0, 1.0 - dot(d, d) / (reach * reach * 6.0));
      h += uHot[i].w * q * q * q * q * q * q;
    }
    return min(h, 1.6);
  }
`,zt=`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`,jt=`
  ${D}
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
    vec3 halo = vec3(0.0010, 0.0026, 0.0052) * exp(-r * r * 2.4);
    float edge = smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
    vec3 c = page + halo * edge * uGrow;
    c += (grain(gl_FragCoord.xy) - 0.5) * 0.0011;
    gl_FragColor = vec4(c, 1.0);
  }
`,Ht=`
  ${D}
  ${Ut}
  uniform float uTime;
  uniform float uMotion;
  uniform float uGrow;
  uniform float uFine;
  uniform float uSeen;
  uniform float uRoadStart;
  uniform float uRoads;
  attribute float aAlong;
  attribute float aSeed;
  // How bright it is at all, and how this stretch of it shines. See threadLook().
  attribute vec2 aLook;
  attribute vec3 aDir;
  attribute vec2 aRoad;
  varying vec3 vColour;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec4 mid = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    float near = clamp((mv.z - mid.z) / 150.0 + 0.5, 0.0, 1.0);
    // Seen end-on a thread is a dot: without this it would burn out.
    float across = length(cross(normalize(normalMatrix * aDir), normalize(mv.xyz)));
    // They draw themselves from the stem upwards, each at its own pace.
    float level = (position.y + 105.0) / 175.0 + (aSeed - 0.5) * 0.24;
    float front = uGrow * 1.42 - 0.14;
    float grown = smoothstep(front, front - 0.07, level);
    float tip = exp(-(level - front) * (level - front) * 700.0) * step(uGrow, 0.999);
    float drift = uMotion * pow(0.5 + 0.5 * sin((aAlong * 1.6 + aSeed * 7.0) * 6.2831 - uTime * 0.6), 12.0);
    float lit = aLook.x * aLook.y * (0.08 + 0.92 * across * across) * (0.45 + 0.75 * near) * (1.0 + 0.55 * drift);
    // While one kind is shown its lights lead and the threads step back.
    vec3 c = THREAD * lit * (0.55 + 0.45 * uRoads);
    // Red runs along the threads a recall travelled, and around the memories it brought back.
    float since = uTime - uRoadStart - aRoad.y;
    float road = aRoad.x * smoothstep(0.0, 0.25, since);
    float heat = clamp(heatAt(position, 9.0) * 0.85 + road, 0.0, 1.0) * uRoads;
    c = mix(c, RED * lit * 3.2, heat);
    c = c * grown + STEEL * tip * aLook.x * 2.6;
    vColour = c * uFine * uSeen;
    gl_Position = projectionMatrix * mv;
  }
`,Wt=[.12,.074,.072,.07,.034],Y=(m,t,e)=>{const i=Math.min(1,Math.max(0,(e-m)/(t-m)));return i*i*(3-2*i)};function Vt(m,t,e,i,s,a){const o=m===2?Y(1,.35,e)*Y(0,.25,e):m===3?1.15-.85*e:1,n=.62+.8*(.5+.5*Math.sin(i*.1+2*Math.sin(s*.07))*Math.sin(s*.12+a*.09));return[Wt[m]*o,(.34+3.4*t**5)*n]}const $t=`
  varying vec3 vColour;
  void main() {
    gl_FragColor = vec4(vColour, 1.0);
  }
`,qt=`
  ${D}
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
  varying float vSpin;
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
      // The white ones sit so close together that they would flare up as one.
      swept = exp(-off * off) * smoothstep(1.6, 1.0, age) * (aTone > 1.5 ? 0.3 : 0.8);
    }
    float since = uTime - aPicked;
    float picked = aPicked > 0.0 && since > 0.0 && uUntil > 1.0e12 ? 1.0 : 0.0;
    float pop = picked * exp(-since * 2.6);
    float flashAge = uTime - aFlash;
    float flash = flashAge > 0.0 ? exp(-flashAge * 1.1) : 0.0;

    float breathe = 1.0 + uMotion * 0.10 * sin(uTime * 0.9 + aTurn * 90.0);
    float quiet = (1.0 - 0.86 * aDim) * (1.0 - 0.15 * uPicking * (1.0 - picked) * step(1.0e12, uUntil)) * mix(1.0, 0.25, aArchived);
    vRed = clamp(picked + flash, 0.0, 1.0);
    vBright = on * saved * (quiet * (0.75 + 1.25 * aStrength) * (0.30 + 0.90 * near) * breathe + spark * 1.4 + fresh * 1.1 + swept * 0.9 + picked * 0.25 * (1.0 - aDim) + pop * 1.6 + flash * 1.6);
    vBright = min(vBright, mix(vBright, 1.25 + pop + flash, vRed));
    vTone = aTone < 0.5 ? ICE : (aTone < 1.5 ? RED : BONE);
    vSpin = aTurn * 37.0;
    // Blue is the darkest of the three to the eye, white the brightest, and the white ones sit closest together.
    float even = aTone < 0.5 ? 1.95 : (aTone < 1.5 ? 1.05 : 0.62);
    vBright *= mix(even, 1.0, vRed);
    vRing = picked > 0.5 ? since : (flash > 0.02 ? flashAge : -1.0);
    float size = (aTone > 1.5 ? 0.82 : (aTone < 0.5 ? 1.22 : 1.0)) * (5.0 + 6.2 * aStrength) * uSize * (1.0 + 0.7 * spark + 0.5 * swept + 0.9 * picked + 1.3 * pop + 1.4 * flash);
    // Room for the glow around the core.
    gl_PointSize = clamp(size * 3.6 * uPx * (uView / -mv.z), 2.0, 160.0);
    gl_Position = projectionMatrix * mv;
  }
`,Xt=`
  ${D}
  varying float vBright;
  varying float vRed;
  varying vec3 vTone;
  varying float vRing;
  varying float vSpin;
  void main() {
    if (vBright < 0.004) discard;
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float d = length(p);
    if (d > 1.0) discard;
    float core = smoothstep(0.24 - 0.07 * vRed, 0.10 - 0.05 * vRed, d);
    float glow = exp(-d * d * 8.0) * 0.52 * (1.0 - d);
    // Fine rays, where threads meet in it.
    float a = atan(p.y, p.x) + vSpin;
    float rays = pow(0.5 + 0.5 * cos(a * 5.0), 18.0) + 0.7 * pow(0.5 + 0.5 * cos(a * 3.0 + 1.3), 26.0);
    glow += rays * exp(-d * 4.2) * (1.0 - d) * (0.45 + 0.55 * vRed);
    float ring = 0.0;
    if (vRing >= 0.0) {
      float r = 0.25 + vRing * 0.85;
      ring = smoothstep(0.05, 0.0, abs(d - r)) * exp(-vRing * 2.2) * 0.8;
    }
    vec3 c = mix(vTone, RED, vRed);
    // What a recall brought back burns white inside, so it never looks like a red light at rest.
    vec3 heart = mix(mix(vTone, BONE, vTone.b > vTone.r * 4.0 ? 0.16 : 0.38) * 1.3, vec3(1.35, 1.02, 1.02), vRed);
    gl_FragColor = vec4((heart * core + c * glow + c * ring) * vBright, 1.0);
  }
`,Yt=`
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
`,Zt=`
  ${D}
  uniform float uTime;
  uniform float uStart;
  uniform float uLoop;
  uniform float uRoads;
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
    gl_FragColor = vec4(c * ends * uRoads, 1.0);
  }
`,_={yaw:.24,pitch:.07},W=26,Z={w:103,h:77},Q=72,N=5,K=1e9,Qt=20,Kt=2.6,J=5,E=(m,t,e,i)=>m+(t-m)*(1-Math.exp(-e*i));class Jt{renderer;composer;bloom;scene=new wt;camera=new xt(W,1,10,3e3);brain=new yt;shared={uTime:{value:0},uMotion:{value:1},uGrow:{value:0},uHot:{value:Array.from({length:z},()=>new Mt(0,0,0,0))},uPx:{value:1},uView:{value:430},uFine:{value:1},uRoadStart:{value:0},uRoads:{value:1}};lightMat;pathMat;backdrop;observers=[];anatomy=null;lights=[];index=new Map;places=new Float32Array(0);points=null;paths=null;threads=null;fading=new Map;callouts=[];labelBoxes=[];reticle=null;yaw=_.yaw;pitch=_.pitch;toYaw=_.yaw;toPitch=_.pitch;spin=0;zoom=1;toZoom=1;target=new O;toTarget=new O;fit=420;toFit=420;toShift={x:0,y:0};shift={x:0,y:0};focused=null;insets={top:0,right:0,bottom:0,left:0};width=1;height=1;ratio=1;raf=0;last=0;born=0;visible=!0;still=!1;slow=0;past=!1;toRoads=1;hot=[];recall={ids:[],at:0};drag=null;dragged=!1;host=null;events=null;constructor(){this.renderer=new bt({antialias:!1,alpha:!1,powerPreference:"high-performance"}),this.renderer.setClearColor(461068,1);const t=this.renderer.domElement;t.style.display="block",t.style.touchAction="pan-y",t.style.setProperty("-webkit-tap-highlight-color","transparent"),this.backdrop=new I({vertexShader:zt,fragmentShader:jt,depthTest:!1,depthWrite:!1,uniforms:{uCentre:{value:new j(.5,.5)},uAspect:{value:1},uRadius:{value:.6},uGrow:this.shared.uGrow}});const e=new H(new At(2,2),this.backdrop);e.frustumCulled=!1,e.renderOrder=-10,this.scene.add(e,this.brain);const i={transparent:!0,depthWrite:!1,depthTest:!1,blending:X};this.lightMat=new I({...i,vertexShader:qt,fragmentShader:Xt,uniforms:{...this.shared,uUntil:{value:1e15},uBase:{value:0},uPicking:{value:0},uWave:{value:-1},uWaveFrom:{value:new O},uSize:{value:1}}}),this.pathMat=new I({...i,side:St,vertexShader:Yt,fragmentShader:Zt,uniforms:{...this.shared,uStart:{value:0},uScreen:{value:new j(1,1)},uLoop:{value:1}}}),this.composer=new Rt(this.renderer,new Tt(1,1,{type:Ct,samples:4})),this.composer.addPass(new It(this.scene,this.camera)),this.bloom=new Et(new j(256,256),.26,.28,.95),this.composer.addPass(this.bloom),this.composer.addPass(new Bt),t.addEventListener("pointerdown",this.onDown),t.addEventListener("pointermove",this.onMove),t.addEventListener("pointerup",this.onUp),t.addEventListener("click",this.onClick),t.addEventListener("pointercancel",this.onCancel),t.addEventListener("wheel",this.onWheel,{passive:!1}),document.addEventListener("visibilitychange",this.wake)}attach(t,e){this.detach(),this.host=t,this.events=e,t.appendChild(this.renderer.domElement);const i=new ResizeObserver(()=>this.resize());i.observe(t);const s=new IntersectionObserver(([a])=>{this.visible=a.isIntersecting,this.wake()});s.observe(t),this.observers=[i,s],this.visible=!0,this.width=0,this.resize(),this.wake()}detach(t=this.host){!t||t!==this.host||(this.observers.forEach(e=>e.disconnect()),this.observers=[],this.renderer.domElement.remove(),this.host=null,this.events=null,this.drag=null,this.callouts=[],this.reticle=null,this.focused=null,this.setShown(null),this.setUntil(null),this.clearRecall(),this.wake())}get lost(){return this.renderer.getContext().isContextLost()}setAnatomy(t){this.anatomy=t;const e=new L;e.setAttribute("position",new A(t.cover.points,3)),e.setIndex(new A(t.cover.faces,1));const i=new H(e,new _t({colorWrite:!1}));i.renderOrder=1,this.threads=this.threadLines(t);const s=new L;for(const[o,n]of Object.entries(this.threads.attributes))s.setAttribute(o,n);const a=[];for(let o=0;o<t.lines.length;o+=2)t.seed[t.lines[o]]>.5&&a.push(t.lines[o],t.lines[o+1]);s.setIndex(a),this.brain.add(i,this.drawThreads(this.threads,Ft,1),this.drawThreads(s,Pt,.085)),this.born=0}drawThreads(t,e,i){const s=new Nt(t,new I({transparent:!0,depthWrite:!1,depthFunc:e,blending:X,vertexShader:Ht,fragmentShader:$t,uniforms:{...this.shared,uSeen:{value:i}}}));return s.frustumCulled=!1,s.renderOrder=5,s}threadLines(t){const e=t.along.length,i=new Float32Array(e*3),s=new Float32Array(e*2);for(let o=0;o<e;o++){const n=t.along[o]>0?o-1:o,h=t.along[o]<1?o+1:o;for(let r=0;r<3;r++)i[o*3+r]=t.points[h*3+r]-t.points[n*3+r];s.set(Vt(t.kind[o],t.seed[o],t.along[o],t.points[o*3],t.points[o*3+1],t.points[o*3+2]),o*2)}const a=new L;return a.setAttribute("position",new A(t.points,3)),a.setAttribute("aAlong",new A(t.along,1)),a.setAttribute("aSeed",new A(t.seed,1)),a.setAttribute("aLook",new A(s,2)),a.setAttribute("aDir",new A(i,3)),a.setAttribute("aRoad",new A(new Float32Array(e*2),2)),a.setIndex(new A(t.lines,1)),a}lightRoads(t){const e=this.threads?.getAttribute("aRoad");if(!e||!this.threads)return;const i=e.array;if(i.fill(0),e.needsUpdate=!0,!t.length)return;const s=(h,r,u)=>(Math.floor(h/N)+100)*1e6+(Math.floor(r/N)+100)*1e3+Math.floor(u/N)+100,a=new Map,o=[-N,0,N];t.forEach((h,r)=>h.forEach((u,v)=>{const c={p:u,when:r*.16+v/(h.length-1)*.95};for(const f of o)for(const g of o)for(const l of o){const p=s(u.x+f,u.y+g,u.z+l),T=a.get(p);T?T.push(c):a.set(p,[c])}}));const n=this.threads.getAttribute("position").array;for(let h=0;h<i.length/2;h++){const[r,u,v]=[n[h*3],n[h*3+1],n[h*3+2]],c=a.get(s(r,u,v));if(!c)continue;let f=0;for(const{p:g,when:l}of c){const p=1-Math.hypot(g.x-r,g.y-u,g.z-v)/N;p<=f||(f=p,i[h*2+1]=l)}i[h*2]=Math.min(1,f*1.7)}}setLights(t,e){this.lights=t,this.places=e,this.fading.clear(),this.index=new Map(t.map((n,h)=>[n.id,h]));const i=t.length,s=i?Math.min(...t.map(n=>n.savedAt)):0;this.lightMat.uniforms.uBase.value=s;const a=new L,o=(n,h,r)=>a.setAttribute(n,new A(Float32Array.from({length:i*h},(u,v)=>r(v)),h));a.setAttribute("position",new A(e,3)),o("aStrength",1,n=>t[n].strength),o("aArchived",1,n=>Number(t[n].archived)),o("aTurn",1,n=>t[n].turn),o("aSaved",1,n=>(t[n].savedAt-s)/6e4),o("aDim",1,()=>0),o("aTone",1,n=>t[n].tone),o("aPicked",1,()=>0),o("aFlash",1,()=>-100),this.points&&(this.brain.remove(this.points),this.points.geometry.dispose()),this.points=new kt(a,this.lightMat),this.points.frustumCulled=!1,this.points.renderOrder=7,this.brain.add(this.points),this.lightMat.uniforms.uSize.value=Math.min(1.25,Math.max(.62,Math.sqrt(420/Math.max(1,i)))),this.recall.ids.length&&this.lightRecall()}setShown(t){this.fade("aDim",e=>t&&!t.has(e.id)?1:0),this.toRoads=t?.14:1}fade(t,e){this.points&&this.fading.set(t,Float32Array.from(this.lights,e))}stepFades(t){const e=this.still?1:1-Math.exp(-J*t);for(const[i,s]of this.fading){const a=this.points?.geometry.getAttribute(i);if(!a||a.count!==s.length){this.fading.delete(i);continue}let o=0;const n=a.array;for(let h=0;h<s.length;h++)n[h]+=(s[h]-n[h])*e,o=Math.max(o,Math.abs(s[h]-n[h]));o<.004&&(n.set(s),this.fading.delete(i)),a.needsUpdate=!0}}setUntil(t){this.lightMat.uniforms.uUntil.value=t===null?1e15:(t-this.lightMat.uniforms.uBase.value)/6e4,this.past=t!==null,this.paths&&(this.paths.visible=!this.past),this.shared.uRoadStart.value=this.past?K:this.pathMat.uniforms.uStart.value}flash(t){const e=this.shared.uTime.value,i=new Map(t.map((s,a)=>[s,e+a*.09]));this.edit("aFlash",(s,a)=>i.get(s.id)??a),this.heat(t,e,e+3)}showRecall(t,e=!1){const i=this.shared.uTime.value,s=e||this.still?0:1.25;this.recall={ids:t,at:i+s},this.lightMat.uniforms.uWave.value=s?i:-1,this.lightMat.uniforms.uWaveFrom.value.fromArray(this.front(0));const a=this.lightRecall();return this.still?0:(s+a*.16+1.3)*1e3}lightRecall(){const{at:t}=this.recall,e=this.recall.ids.filter(a=>this.index.has(a)).slice(0,Qt),i=new Map(e.map((a,o)=>[a,o])),s=this.still?0:.16;return this.fill("aPicked",a=>i.has(a.id)?t+i.get(a.id)*s:0),this.lightMat.uniforms.uPicking.value=e.length?1:0,this.hot=[],this.heat(e,t,1/0),this.drawPaths(e.map(a=>this.placeOf(a)),this.still?t-60:t+.35),e.length}clearRecall(){this.recall={ids:[],at:0},this.lightMat.uniforms.uWave.value=-1,this.lightRecall()}placeOf(t){const e=this.index.get(t)*3;return[this.places[e],this.places[e+1],this.places[e+2]]}heat(t,e,i){this.hot=[...this.hot.filter(s=>s.until>this.shared.uTime.value),...t.filter(s=>this.index.has(s)).map((s,a)=>({id:s,from:e+a*.16,until:i}))].slice(-z)}front(t){const e=this.anatomy?.anchors.working;if(!e?.length)return[-60,10,20];const i=t%(e.length/3)*3;return[e[i],e[i+1],e[i+2]]}drawPaths(t,e){this.paths&&(this.brain.remove(this.paths),this.paths.geometry.dispose(),this.paths=null);const i=this.anatomy?t.map(f=>this.wayToFront(f,this.anatomy)):[];if(this.lightRoads(i),!i.length)return;const s=Q,a=i.length*s*2,o=new Float32Array(a*3),n=new Float32Array(a*3),h=new Float32Array(a),r=new Float32Array(a),u=new Float32Array(a),v=[];i.forEach((f,g)=>{f.forEach((l,p)=>{const T=p<s-1?f[p+1]:l.clone().multiplyScalar(2).sub(f[p-1]);for(const M of[0,1]){const S=(g*s+p)*2+M;l.toArray(o,S*3),T.toArray(n,S*3),h[S]=M*2-1,r[S]=p/(s-1),u[S]=g}if(p<s-1){const M=(g*s+p)*2;v.push(M,M+1,M+2,M+1,M+3,M+2)}})});const c=new L;c.setAttribute("position",new A(o,3)),c.setAttribute("aNext",new A(n,3)),c.setAttribute("aSide",new A(h,1)),c.setAttribute("aAlong",new A(r,1)),c.setAttribute("aLane",new A(u,1)),c.setIndex(v),this.pathMat.uniforms.uStart.value=e,this.shared.uRoadStart.value=this.past?K:e,this.paths=new H(c,this.pathMat),this.paths.frustumCulled=!1,this.paths.visible=!this.past,this.paths.renderOrder=6,this.brain.add(this.paths)}wayToFront(t,e){let i=st(t,e.roads).map(s=>new O(...s));for(let s=0;s<3;s++)i=i.map((a,o)=>o&&o<i.length-1?a.clone().multiplyScalar(2).add(i[o-1]).add(i[o+1]).multiplyScalar(.25):a);return new Ot(i,!1,"centripetal").getSpacedPoints(Q-1)}fill(t,e){this.edit(t,i=>e(i))}edit(t,e){const i=this.points?.geometry.getAttribute(t);i&&(this.lights.forEach((s,a)=>i.setX(a,e(s,i.getX(a)))),i.needsUpdate=!0)}lookAt(t,e=1.14){if(Math.hypot(t[0],t[2])>6){const a=-Math.atan2(t[0],Math.abs(t[2]));this.toYaw=this.nearest(_.yaw+C.clamp((a-_.yaw)*.62,-.55,.5))}this.toPitch=C.clamp(.1+t[1]*.004,-.3,.5);const s=this.width>900;this.toZoom=s?.95:e,this.toTarget.fromArray(t).multiplyScalar(s?.04:.3),this.spin=0}focus(t){this.focused=t;const e=t?this.index.get(t):void 0;if(e===void 0)return;const i=this.places;this.lookAt([i[e*3],i[e*3+1],i[e*3+2]],1.2)}unfocus(){this.focused&&this.rest()}get grown(){return this.shared.uGrow.value>=1}get built(){return!!this.anatomy}rest(){this.focused=null,this.toYaw=this.nearest(_.yaw),this.toPitch=_.pitch,this.toZoom=1,this.toTarget.set(0,0,0),this.spin=0}nearest(t){const e=Math.PI*2;return t+Math.round((this.yaw-t)/e)*e}setInsets(t){this.insets=t,this.frameUp()}setCallouts(t){this.callouts=t,this.measureLabels()}setReticle(t){this.reticle=t}setStill(t){this.still=t,this.shared.uMotion.value=t?0:1,this.pathMat.uniforms.uLoop.value=t?0:1,t&&(this.shared.uGrow.value=1)}resize(){if(!this.host)return;const t=Math.max(1,this.host.clientWidth),e=Math.max(1,this.host.clientHeight),i=Math.min(window.devicePixelRatio||1,2)*(1-this.slow*.2);t===this.width&&e===this.height&&i===this.ratio||(this.width=t,this.height=e,this.ratio=i,this.renderer.setPixelRatio(this.ratio),this.renderer.setSize(this.width,this.height),this.composer.setPixelRatio(this.ratio),this.composer.setSize(this.width,this.height),this.shared.uPx.value=this.ratio,this.shared.uView.value=430*(this.height/780),this.pathMat.uniforms.uScreen.value.set(this.width,this.height),this.camera.aspect=this.width/this.height,this.frameUp(),this.measureLabels(),this.draw())}frameUp(){const{top:t,right:e,bottom:i,left:s}=this.insets,a=Math.max(60,this.width-s-e),o=Math.max(60,this.height-t-i),n=Math.tan(C.degToRad(W/2));this.toFit=Math.max(Z.h*this.height/(o*n),Z.w*this.width/(a*n*this.camera.aspect)),this.toShift={x:(e-s)/2,y:(i-t)/2},(!this.born||this.still)&&(this.shift={...this.toShift},this.fit=this.toFit),this.backdrop.uniforms.uCentre.value.set((s+a/2)/this.width,1-(t+o/2)/this.height),this.backdrop.uniforms.uAspect.value=this.camera.aspect,this.backdrop.uniforms.uRadius.value=Math.max(a*.62,o*.7)/this.height*1.05}measureLabels(){if(!this.host)return;const t=this.host.getBoundingClientRect();this.labelBoxes=this.callouts.map(({label:e})=>{const i=e.getBoundingClientRect();return{x:i.left-t.left,y:i.top-t.top,w:i.width,h:i.height}})}wake=()=>{const t=!!this.host&&this.visible&&document.visibilityState==="visible";t&&!this.raf?(this.last=0,this.raf=requestAnimationFrame(this.tick)):!t&&this.raf&&(cancelAnimationFrame(this.raf),this.raf=0)};late=0;tick=t=>{this.raf=requestAnimationFrame(this.tick);const e=this.last?(t-this.last)/1e3:1/60;this.last=t,this.pace(e);const i=Math.min(e,.05);this.shared.uTime.value+=i,this.step(i),this.draw()};pace(t){t>.25||this.slow>=3||(this.late=Math.max(0,this.late+(t>.024?1:-.5)),!(this.late<45)&&(this.late=0,this.slow++,this.resize()))}step(t){const e=this.shared.uTime.value;this.anatomy&&this.shared.uGrow.value<1&&(this.born||=e,this.shared.uGrow.value=this.still?1:Math.min(1,(e-this.born)/Kt)),this.drag||(this.toYaw+=this.spin*t,this.spin*=Math.exp(-2.4*t));const i=this.drag?18:3.1;this.yaw=E(this.yaw,this.toYaw,i,t),this.pitch=E(this.pitch,this.toPitch,i,t),this.zoom=E(this.zoom,this.toZoom,3.1,t),this.shift.x=E(this.shift.x,this.toShift.x,4,t),this.shift.y=E(this.shift.y,this.toShift.y,4,t),this.fit=E(this.fit,this.toFit,4,t),this.stepFades(t),this.shared.uRoads.value=this.still?this.toRoads:E(this.shared.uRoads.value,this.toRoads,J,t),this.target.lerp(this.toTarget,1-Math.exp(-3.1*t)),this.shared.uHot.value.forEach((s,a)=>{const o=this.hot[a],n=o?this.index.get(o.id):void 0;if(!o||n===void 0){s.w=E(s.w,0,4,t);return}s.set(this.places[n*3],this.places[n*3+1],this.places[n*3+2],E(s.w,!this.past&&e>=o.from&&e<o.until?1:0,3,t))})}draw(){const t=this.shared.uTime.value,e=this.still?0:1,i=this.still?0:(1-this.shared.uGrow.value)**3;this.brain.rotation.set(this.pitch+e*Math.sin(t*.21)*.035,this.yaw+e*Math.sin(t*.16)*.17-i*1.1,0),this.brain.updateMatrixWorld();const s=this.target.clone().applyMatrix4(this.brain.matrixWorld),a=this.fit/this.zoom*(1+i*.25);this.camera.position.set(s.x,s.y,s.z*.3+a);const o=this.height/(2*Math.tan(C.degToRad(W/2))*a);this.shared.uFine.value=C.clamp(o*this.ratio/3.6,.35,2.4),this.camera.near=Math.max(1,a-260),this.camera.far=a+260,this.camera.setViewOffset(this.width,this.height,this.shift.x,this.shift.y,this.width,this.height),this.camera.updateProjectionMatrix(),this.camera.updateMatrixWorld(),this.composer.render(),this.drawOverlay()}project(t,e,i){const s=new O(t,e,i).applyMatrix4(this.brain.matrixWorld),a=s.z;return s.project(this.camera),{x:(s.x+1)/2*this.width,y:(1-s.y)/2*this.height,z:a}}drawOverlay(){if(this.callouts.forEach((t,e)=>{const i=this.labelBoxes[e];if(!i?.w)return;const[s,a,o]=t.at,n=this.project(s,a,o),h=this.project(s,a,-o),r=n.z>=h.z?n:h,u=r.x>i.x+i.w/2,v=i.y+i.h<r.y,c=C.clamp(r.x,i.x+10,i.x+i.w-10),f=r.x>i.x&&r.x<i.x+i.w,g=f?{x:c,y:v?i.y+i.h:i.y}:{x:u?i.x+i.w:i.x,y:i.y+i.h/2},l=f?{x:c,y:r.y}:{x:r.x-(u?1:-1)*Math.min(Math.abs(r.x-g.x),Math.abs(r.y-g.y)),y:g.y},p=Math.hypot(r.x-l.x,r.y-l.y)||1,T=Math.max(0,1-5/p),M={x:l.x+(r.x-l.x)*T,y:l.y+(r.y-l.y)*T};t.line.setAttribute("points",`${g.x.toFixed(1)},${g.y.toFixed(1)} ${l.x.toFixed(1)},${l.y.toFixed(1)} ${M.x.toFixed(1)},${M.y.toFixed(1)}`),t.dot.setAttribute("cx",r.x.toFixed(1)),t.dot.setAttribute("cy",r.y.toFixed(1))}),this.reticle){const t=this.focused?this.index.get(this.focused):void 0;if(this.reticle.hidden=t===void 0,t!==void 0){const e=this.project(this.places[t*3],this.places[t*3+1],this.places[t*3+2]);this.reticle.style.transform=`translate(${e.x.toFixed(1)}px, ${e.y.toFixed(1)}px)`}}}onDown=t=>{t.isPrimary&&(this.drag={x:t.clientX,y:t.clientY,id:t.pointerId,moved:!1,t:t.timeStamp},this.spin=0)};onMove=t=>{const e=this.drag;if(!e){t.pointerType==="mouse"&&(this.renderer.domElement.style.cursor=this.pick(t)?"pointer":"grab");return}if(t.pointerId!==e.id)return;const i=t.clientX-e.x,s=t.clientY-e.y;if(!e.moved&&Math.hypot(i,s)<6)return;e.moved||(e.moved=!0,this.renderer.domElement.setPointerCapture(e.id),this.renderer.domElement.style.cursor="grabbing",this.toYaw=this.yaw,this.events?.onTurned());const a=3.4/Math.min(this.width,700);this.toYaw+=i*a,this.toPitch=C.clamp(this.toPitch+s*a*.7,-.9,1.1);const o=Math.max(1,t.timeStamp-e.t)/1e3;this.spin=C.clamp(i*a/o,-5,5),Object.assign(e,{x:t.clientX,y:t.clientY,t:t.timeStamp})};onUp=t=>{const e=this.drag;this.drag=null,this.dragged=!!e?.moved,this.renderer.domElement.style.cursor="grab",e?.moved&&t.timeStamp-e.t>80&&(this.spin=0)};onClick=t=>{this.dragged||this.events?.onPick(this.pick(t))};onCancel=()=>{this.drag=null};onWheel=t=>{const e=this.host?.closest("main");!t.ctrlKey&&e&&e.scrollHeight>e.clientHeight+4||(t.preventDefault(),this.toZoom=C.clamp(this.toZoom*Math.exp(-t.deltaY*.0012),.8,3.2),this.events?.onTurned())};pick(t){if(!this.host)return null;const e=this.host.getBoundingClientRect(),i=t.clientX-e.left,s=t.clientY-e.top,a=t.pointerType==="mouse"?11:24,o=this.lightMat.uniforms.uUntil.value,n=this.points?.geometry;if(!n)return null;let h=null,r=1/0;for(let u=0;u<this.lights.length;u++){if(n.getAttribute("aSaved").getX(u)>o||n.getAttribute("aDim").getX(u)>.5)continue;const v=this.project(this.places[u*3],this.places[u*3+1],this.places[u*3+2]),c=Math.hypot(v.x-i,v.y-s);if(c>a)continue;const f=c-v.z*.06-(n.getAttribute("aPicked").getX(u)>0?8:0);f<r&&(r=f,h=this.lights[u].id)}return h}dispose(){cancelAnimationFrame(this.raf),this.raf=0,this.detach(),document.removeEventListener("visibilitychange",this.wake),this.observers.forEach(t=>t.disconnect()),this.scene.traverse(t=>{const e=t;e.geometry?.dispose();for(const i of[e.material].flat())i?.dispose()}),this.bloom.dispose(),this.composer.dispose(),this.renderer.dispose(),this.renderer.domElement.remove()}}const te={episodic:0,semantic:1,procedural:2,working:0};let G=null,V=null;function ee(){return G?.lost&&(G.dispose(),G=null),G??=new Jt,G}const oe=x.forwardRef(function({memories:t,labels:e=ie,shown:i=null,lookAt:s=null,focusId:a=null,until:o=null,insets:n,still:h,onPick:r,onTurned:u,onReady:v,onFailed:c},f){const g=x.useRef(null),l=x.useRef(null),p=x.useRef(new Map),T=x.useRef(new Map),M=x.useRef(new Map),S=x.useRef(null),[F,it]=x.useState(V),P=x.useRef({onPick:r,onTurned:u,onReady:v,onFailed:c});x.useEffect(()=>{P.current={onPick:r,onTurned:u,onReady:v,onFailed:c}},[r,u,v,c]),x.useEffect(()=>{if(!g.current)return;const d=g.current;let w;try{w=ee(),w.attach(d,{onPick:b=>P.current.onPick?.(b),onTurned:()=>P.current.onTurned?.()})}catch{P.current.onFailed?.();return}l.current=w,w.setReticle(S.current);let y=!1;return at("./studio/brain.bin").then(b=>{(V!==b||!w.built)&&w.setAnatomy(b),V=b,!y&&(it(b),P.current.onReady?.(!w.grown))},()=>!y&&P.current.onFailed?.()),()=>{y=!0,l.current=null,w.detach(d)}},[]);const k=x.useMemo(()=>{const d=[...t].sort((y,b)=>y.createdAt.localeCompare(b.createdAt)||y.id.localeCompare(b.id)),w=new Map(d.map((y,b)=>[y.id,d.length>1?b/(d.length-1):0]));return t.map(y=>({id:y.id,strength:y.weight,archived:y.status==="archived",turn:w.get(y.id)??0,savedAt:Date.parse(y.createdAt)||0,tone:te[tt(y.type)]}))},[t]);return x.useEffect(()=>l.current?.setStill(h),[h]),x.useEffect(()=>{F&&l.current?.setLights(k,Gt(t,F.anchors))},[F,k,t]),x.useEffect(()=>l.current?.setShown(i),[i,F,k]),x.useEffect(()=>l.current?.setUntil(o),[o,F,k]),x.useEffect(()=>l.current?.setInsets(n),[n]),x.useEffect(()=>{s?l.current?.lookAt(s):l.current?.rest()},[s]),x.useEffect(()=>{a?l.current?.focus(a):l.current?.unfocus()},[a,F,k]),x.useEffect(()=>{l.current?.setCallouts(e.flatMap(({key:d,at:w})=>{const y=p.current.get(d),b=T.current.get(d),q=M.current.get(d);return w&&y&&b&&q?[{at:w,label:y,line:b,dot:q}]:[]}))},[e,n,F]),x.useImperativeHandle(f,()=>({rest:()=>l.current?.rest(),showRecall:(d,w)=>l.current?.showRecall(d,w)??0,clearRecall:()=>l.current?.clearRecall(),flash:d=>l.current?.flash(d)}),[]),R.jsxs(R.Fragment,{children:[R.jsx("div",{ref:g,className:"ov-canvas",role:"img","aria-label":"Your memories as lights inside a brain. Drag to turn it, pick a light to read the memory."}),e.length>0&&R.jsx("svg",{className:"ov-lines","aria-hidden":"true",children:e.map(({key:d,pressed:w,at:y})=>R.jsxs("g",{className:w?"on":"",style:y?void 0:{display:"none"},children:[R.jsx("polyline",{ref:b=>U(T.current,d,b)}),R.jsx("circle",{ref:b=>U(M.current,d,b),r:"5"})]},d))}),R.jsx("div",{ref:S,className:"ov-reticle","aria-hidden":"true",hidden:!0}),e.map(d=>d.onClick?R.jsxs("button",{ref:w=>U(p.current,d.key,w),type:"button",className:d.className,"aria-pressed":!!d.pressed,onClick:d.onClick,children:[R.jsx("span",{children:d.label}),R.jsx("small",{children:d.note})]},d.key):R.jsxs("div",{ref:w=>U(p.current,d.key,w),className:d.className,children:[R.jsx("span",{children:d.label}),R.jsx("small",{children:d.note})]},d.key))]})}),ie=[];function U(m,t,e){e?m.set(t,e):m.delete(t)}export{oe as default};
