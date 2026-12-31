import{C as c,N as S,b as d,c as y}from"./StageView-D87G-xHt.js";import{h as b,p as h}from"./index-DJ53_deP.js";import{B as M,o as f,t as P,i as l,l as B,C as p,h as s,M as g,z as x,a4 as k,D as A}from"./UnrealBloomPass-JSu2ifsd.js";const w={value:0},V=w,z=new x(1,64,44),C=new x(1,144,96);function q(n,e=!1){const o=b(n),a=h(n).map(u=>new p(u)),t=d(o),r=new s(-1,.3,.5),i=new l({uniforms:{uDark:{value:a[0]},uMid:{value:a[1]},uLight:{value:a[2]},uSeed:{value:new s(t()*40,t()*40,t()*40)},uBands:{value:o%5<2?1:0},uSun:{value:r},uTime:w,uMolten:{value:0},uPick:{value:0},uFine:{value:e?1:0}},vertexShader:`
      varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main() {
        vP = position;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,fragmentShader:`
      ${c}
      ${S}
      uniform vec3 uDark; uniform vec3 uMid; uniform vec3 uLight; uniform vec3 uSeed; uniform vec3 uSun;
      uniform float uBands; uniform float uTime; uniform float uMolten; uniform float uPick; uniform float uFine;
      varying vec3 vN; varying vec3 vV; varying vec3 vP;
      float land(vec3 p) {
        float w = fbm(p * 2.1 + uSeed);
        return fbm(p * 3.1 + uSeed.yzx + w * 1.3) + (uFine > 0.5 ? (fbm(p * 13.0 + uSeed) - 0.47) * 0.22 : 0.0);
      }
      void main() {
        vec3 n = normalize(vN);
        vec3 v = normalize(vV);
        vec3 s = normalize(uSun);
        float a;
        vec3 bump = vec3(0.0);
        if (uBands > 0.5) {
          vec3 q = vP + 0.10 * vec3(fbm(vP * 4.0 + uSeed) - 0.5);
          float turb = fbm(vec3(q.x * 1.5, q.y * 9.0, q.z * 1.5) + uSeed);
          a = 0.5 + 0.5 * sin(q.y * 13.0 + turb * 5.0 + uSeed.x);
          a = mix(a, turb, 0.35);
        } else {
          a = land(vP);
          float e = uFine > 0.5 ? 0.012 : 0.03;
          bump = vec3(land(vP + vec3(e, 0.0, 0.0)) - a, land(vP + vec3(0.0, e, 0.0)) - a, 0.0) / e;
          a = smoothstep(0.26, 0.66, a);
        }
        vec3 nb = normalize(n - bump * (uFine > 0.5 ? 0.10 : 0.16));
        vec3 c = mix(mix(uDark, uMid, smoothstep(0.0, 0.55, a)), uLight, smoothstep(0.62, 1.0, a) * 0.75);
        float day = smoothstep(-0.10, 0.75, dot(nb, s));
        float f = 1.0 - clamp(dot(n, v), 0.0, 1.0);
        vec3 o = c * day * 1.15;
        // A thin sky on the lit side, and the red lamp of the studio on the dark one.
        o += mix(uMid, uLight, 0.5) * pow(f, 3.0) * smoothstep(-0.35, 0.6, dot(n, s)) * 0.75;
        o += RED * pow(f, 2.6) * smoothstep(0.2, 1.0, n.x) * 0.55;
        o += uDark * 0.05;
        if (uMolten > 0.0) {
          float q = abs(fbm(vP * 3.4 + uSeed.zxy + uTime * 0.02) - 0.48);
          float lava = smoothstep(0.018 + uMolten * 0.055, 0.0, q);
          vec3 crust = vec3(0.012, 0.008, 0.008) + EMBER * 0.10 * day;
          o = mix(o, crust + mix(RED * 0.8, mix(FLAME, GOLD, 0.45), lava * lava) * lava * 1.35 + RED * pow(f, 2.0) * 0.4, clamp(uMolten * 1.6, 0.0, 1.0));
        }
        o += (uMid + 0.12) * uPick * (0.06 + pow(f, 2.0));
        gl_FragColor = vec4(o, 1.0);
      }
    `});return{mesh:new g(e?C:z,i),sun:r}}function L(n,e=1.45,o=2.25){const a=h(n),t=new g(new k(e,o,160,1),new l({transparent:!0,side:A,depthWrite:!1,uniforms:{uIn:{value:e},uOut:{value:o},uTone:{value:new p(a[2])},uSun:{value:new s(-1,.3,.5)},uShow:{value:1}},vertexShader:"varying vec3 vAt; varying vec3 vW; void main() { vAt = position; vW = mat3(modelViewMatrix) * position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",fragmentShader:`
        ${c}
        uniform float uIn; uniform float uOut; uniform vec3 uTone; uniform vec3 uSun; uniform float uShow;
        varying vec3 vAt; varying vec3 vW;
        float h(float x) { return fract(sin(x * 91.7) * 4375.5); }
        void main() {
          float k = (length(vAt.xy) - uIn) / (uOut - uIn);
          float i = k * 46.0;
          float band = mix(h(floor(i)), h(floor(i) + 1.0), smoothstep(0.0, 1.0, fract(i)));
          float gap = smoothstep(0.018, 0.035, abs(k - 0.62));
          float a = smoothstep(0.0, 0.05, k) * smoothstep(1.0, 0.90, k) * (0.22 + 0.70 * band) * gap;
          // The planet's shadow falls across it.
          vec3 s = normalize(uSun);
          vec3 w = vW / length(vAt.xy) * length(vAt.xy);
          float along = dot(w, s);
          float off = length(w - s * along) / max(length(vW) / length(vAt.xy), 1e-4);
          float shade = 1.0 - smoothstep(1.02, 0.92, off) * step(along, 0.0);
          gl_FragColor = vec4(mix(uTone, STEEL, 0.35) * (0.12 + 0.88 * shade), a * 0.85 * uShow);
        }
      `}));return t.rotation.x=-Math.PI/2,t.renderOrder=8,t}function O(){const e=d(77),o=new Float32Array(420*3),a=new Float32Array(420);for(let i=0;i<420;i++){const u=e()*2-1,v=e()*6.2832,m=Math.sqrt(1-u*u);o.set([Math.cos(v)*m*480,u*480,Math.sin(v)*m*480],i*3),a[i]=.08+e()**5*.6}const t=new M().setAttribute("position",new f(o,3)).setAttribute("aB",new f(a,1)),r=new P(t,new l({transparent:!0,depthWrite:!1,blending:B,uniforms:{uPx:{value:1}},vertexShader:"attribute float aB; varying float vB; uniform float uPx; void main() { vB = aB; gl_PointSize = (1.1 + aB * 1.6) * uPx; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",fragmentShader:"varying float vB; void main() { float d = length(gl_PointCoord * 2.0 - 1.0); gl_FragColor = vec4(vec3(0.62, 0.72, 0.80) * vB * smoothstep(1.0, 0.3, d), 1.0); }"}));return r.frustumCulled=!1,r}const T=(n,e)=>y(Math.cbrt(n/Math.max(1,e)),.16,1);export{q as a,L as b,V as c,T as p,O as s};
