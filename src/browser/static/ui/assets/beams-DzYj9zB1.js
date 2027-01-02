import{C as K,L as Q,s as y,R as S,G as tt,B as X,E as et,a as $,I as ot,F as at,e as N,T as st,c as R}from"./StageView-CTf1Ot2F.js";import{h as nt}from"./index-DX0lxv9v.js";import{G as it,k as A,X as j,M as D,i as Z,l as _,h as F,T as rt,D as lt,v as B}from"./UnrealBloomPass-BjspMppc.js";const r=-21,ct=3.6,E=10.4,V=6,T=240,P=[0,1,-1,2,-2,3,-3,4].map(d=>d-.5),W=[S,tt,X,et,$,ot,at,$],v=24;function ut(){const d=new it,b=new A(2,1).translate(0,.5,0),L=new j(new Float32Array(T*4),4),M=new j(new Float32Array(T*4),4),g={uTime:{value:0},uFar:{value:100},uGrow:{value:0}},G=(t,n,i)=>{const e=new rt;e.index=i.index,e.attributes={...i.attributes},e.setAttribute("aBase",L).setAttribute("aLook",M),e.instanceCount=0;const o=new D(e,new Z({transparent:!0,depthWrite:!1,depthTest:!1,side:lt,blending:_,uniforms:g,vertexShader:t,fragmentShader:n}));return o.frustumCulled=!1,d.add(o),o},C=`
    uniform float uFar;
    vec2 depth(float z) {
      float d = z / uFar;
      float soft = 1.0 + 2.6 * smoothstep(0.95, 0.45, d) + 0.5 * smoothstep(1.2, 3.0, d);
      float seen = smoothstep(0.30, 0.70, d) * exp(-max(d - 1.0, 0.0) * 0.62);
      return vec2(soft, seen);
    }
  `,U=G(`
      attribute vec4 aBase; // x, z, height, how far up it is
      attribute vec4 aLook; // colour, strength
      ${C}
      varying vec2 vAt; varying vec4 vLook; varying float vTall;
      void main() {
        vec3 foot = vec3(aBase.x, ${r.toFixed(1)}, aBase.y);
        vec4 a = modelViewMatrix * vec4(foot, 1.0);
        vec3 up = (modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
        vec2 k = depth(-a.z);
        vec3 p = a.xyz + up * position.y * aBase.z * aBase.w;
        vec3 side = normalize(cross(up, p));
        p += side * position.x * 1.9 * k.x;
        vAt = vec2(position.x, position.y);
        vTall = aBase.z * aBase.w;
        vLook = vec4(aLook.rgb, aLook.a * k.y / k.x);
        gl_Position = projectionMatrix * vec4(p, 1.0);
      }
    `,`
      uniform float uTime;
      varying vec2 vAt; varying vec4 vLook; varying float vTall;
      void main() {
        float x = abs(vAt.x);
        float core = exp(-x * x * 160.0);
        float glow = exp(-x * x * 13.0) * 0.30 + exp(-x * 5.0) * 0.10;
        float y = clamp(vAt.y, 0.0, 1.0);
        float fade = pow(1.0 - y, 1.25) * smoothstep(0.0, 0.015, y);
        float drift = 0.88 + 0.12 * sin(y * vTall * 0.55 - uTime * 0.9 + vLook.a * 9.0);
        vec3 c = vLook.rgb * (glow + core * 0.9) + mix(vLook.rgb, vec3(1.0), 0.7) * core * (0.25 + 0.75 * (1.0 - y));
        gl_FragColor = vec4(c * fade * drift * vLook.a * smoothstep(1.0, 0.7, x), 1.0);
      }
    `,b),q=G(`
      attribute vec4 aBase; attribute vec4 aLook;
      ${C}
      varying vec2 vAt; varying vec4 vLook;
      void main() {
        vAt = position.xz;
        vec4 p = modelViewMatrix * vec4(aBase.x + position.x * 5.5, ${(r+.05).toFixed(2)}, aBase.y + position.z * 5.5, 1.0);
        vec2 k = depth(-p.z);
        vLook = vec4(aLook.rgb, aLook.a * k.y * aBase.w);
        gl_Position = projectionMatrix * p;
      }
    `,`
      varying vec2 vAt; varying vec4 vLook;
      void main() {
        float d = length(vAt);
        float a = exp(-d * d * 5.5) * 0.30 + exp(-d * d * 90.0) * 1.1;
        float ring = smoothstep(0.05, 0.0, abs(d - 0.24)) * 0.20;
        gl_FragColor = vec4((vLook.rgb * (a + ring) + vec3(exp(-d * d * 260.0))) * vLook.a * smoothstep(1.0, 0.6, d), 1.0);
      }
    `,new A(2,2).rotateX(-Math.PI/2)),Y=new D(new A(130,700,1,1).rotateX(-Math.PI/2).translate(0,r+.02,-330),new Z({transparent:!0,depthWrite:!1,blending:_,uniforms:{...g,uLanes:{value:6}},vertexShader:"varying vec3 vP; varying float vZ; void main() { vP = position; vec4 p = modelViewMatrix * vec4(position, 1.0); vZ = -p.z; gl_Position = projectionMatrix * p; }",fragmentShader:`
        ${K}
        uniform float uFar; uniform float uGrow;
        varying vec3 vP; varying float vZ;
        void main() {
          float x = vP.x / ${E.toFixed(1)};
          float w = fwidth(x) * 1.2;
          float l = smoothstep(w, 0.0, abs(fract(x) - 0.5) < 0.5 ? min(fract(x), 1.0 - fract(x)) : 1.0);
          float d = vZ / uFar;
          gl_FragColor = vec4(STEEL * l * 0.05 * exp(-max(d - 0.8, 0.0) * 1.3) * smoothstep(0.35, 0.8, d) * smoothstep(4.2, 2.8, abs(x)) * uGrow, 1.0);
        }
      `}));d.add(Y);const p=new Q(v*2,!1);d.add(p.points);let u=[],m=new Map,a=null,l=[],O=0;const s=new F,w=new F,H=new F,h=t=>P[t.lane%P.length]*E+Math.sin(t.i*.31)*2.2+(t.own-.5)*3,x=t=>V-t.z*ct,J=t=>r+t.tall*.62,I=(t,n)=>{const i=m.get(a?.at??""),e=Math.min(v,l.length),o=t/e*Math.PI*2+n*.22,c=3.2+e*.36;return s.set(h(i)+Math.cos(o)*c,J(i)+3+Math.sin(o*2+t)*.7,x(i)+Math.sin(o)*c)};let k=0;return{root:d,half:{w:34,h:25},rest:{yaw:.14,pitch:.17},tip:[.04,.7],turn:.7,floor:r,sway:.05,intro:2.6,bloom:.5,set(t){a=t;const n=m;u=t.beams.slice(0,T).map((e,o)=>{const c=n.get(e.id),f=9+6.4*Math.sqrt(Math.max(1,e.size));return c?Object.assign(c,{i:o,lane:e.lane,tall:f}):{id:e.id,lane:e.lane,tall:f,i:o,z:n.size?o-1:o,up:0,hot:0,lit:1,own:nt(e.id)%1e3/1e3}}),m=new Map(u.map(e=>[e.id,e])),l.map(e=>e.id).join()===t.got.map(e=>e.id).join()||(l=t.got,O=k)},step(t){k=t.t,g.uTime.value=t.t,g.uGrow.value=t.grow,H.setFromMatrixPosition(t.camera.matrixWorld),g.uFar.value=t.camera.far-1200,u.forEach((e,o)=>{e.z=t.still?e.i:y(e.z,e.i,3,t.dt);const c=t.grow*2.6-.25-Math.min(1.2,e.i*.018)>0||t.still;e.up=t.still?1:y(e.up,c?1:0,2.6,t.dt),e.hot=t.still?+(a.at===e.id):y(e.hot,a.at===e.id?1:0,3,t.dt);const f=a.only==null||a.only===e.lane?1:.1;e.lit=t.still?f:y(e.lit,f,4,t.dt);const z=W[e.lane%W.length];L.setXYZW(o,h(e),x(e),e.tall*(1+e.hot*.25),e.up),M.setXYZW(o,z.r,z.g,z.b,((a.at?.62:.8)+e.hot*1.3)*e.lit)}),L.needsUpdate=M.needsUpdate=!0,U.geometry.instanceCount=u.length,q.geometry.instanceCount=u.length;const n=a?.at?m.get(a.at):void 0,i=n?Math.min(v,l.length):0;for(let e=0;e<v;e++){if(e>=i||!n){p.put(e,s.set(0,0,0),S,0,0),p.put(e+v,s,S,0,0);continue}const o=t.still?1:N((t.t-O-.5-e*.07)/1.2)*N(t.grow*2-1);I(e,t.t),s.x=B.lerp(h(n),s.x,o),s.z=B.lerp(x(n),s.z,o),s.y=B.lerp(r+4,s.y,o),p.put(e,s,st[l[e].tone],5.2,.95*R(o*2,0,1)),p.put(e+v,s,X,1.5,.5*R(o*2,0,1))}p.flush(t)},*spots(){for(let t=0;t<6;t++)yield[`lane:${t}`,w.set(P[t]*E,r-1.5,V+1),-99];if(a?.at&&m.has(a.at))for(let t=0;t<Math.min(v,l.length);t++)yield[`m:${l[t].id}`,w.copy(I(t,k))];for(const t of u.slice(0,60))yield[t.id,w.set(h(t),r+3,x(t)),1]},focus(){const t=a?.at?m.get(a.at):void 0;return t?{at:w.set(h(t)*.3,0,x(t)).clone(),zoom:1}:null}}}export{ut as default};
