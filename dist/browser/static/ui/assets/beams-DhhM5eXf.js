import{C as H,L as K,s as k,R as E,G as J,B as _,E as Q,a as C,I as tt,F as et,e as O,T as ot,c as I}from"./StageView-D87G-xHt.js";import{h as at}from"./index-DJ53_deP.js";import{G as st,k as z,K as b,M as N,i as R,l as $,h as A,a9 as nt,D as it,v as F}from"./UnrealBloomPass-JSu2ifsd.js";const c=-21,rt=3.6,j=12.5,lt=6,B=240,D=[0,1,-1,2,-2,3,-3,4],Z=[E,J,_,Q,C,tt,et,C],v=24;function dt(){const f=new st,V=new z(2,1).translate(0,.5,0),w=new b(new Float32Array(B*4),4),y=new b(new Float32Array(B*4),4),g={uTime:{value:0},uFar:{value:100},uGrow:{value:0}},T=(e,n,i)=>{const t=new nt;t.index=i.index,t.attributes={...i.attributes},t.setAttribute("aBase",w).setAttribute("aLook",y),t.instanceCount=0;const o=new N(t,new R({transparent:!0,depthWrite:!1,depthTest:!1,side:it,blending:$,uniforms:g,vertexShader:e,fragmentShader:n}));return o.frustumCulled=!1,f.add(o),o},P=`
    uniform float uFar;
    vec2 depth(float z) {
      float d = z / uFar;
      float soft = 1.0 + 2.6 * smoothstep(0.95, 0.45, d) + 0.5 * smoothstep(1.2, 3.0, d);
      float seen = smoothstep(0.30, 0.70, d) * exp(-max(d - 1.0, 0.0) * 0.62);
      return vec2(soft, seen);
    }
  `,W=T(`
      attribute vec4 aBase; // x, z, height, how far up it is
      attribute vec4 aLook; // colour, strength
      ${P}
      varying vec2 vAt; varying vec4 vLook; varying float vTall;
      void main() {
        vec3 foot = vec3(aBase.x, ${c.toFixed(1)}, aBase.y);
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
    `,V),X=T(`
      attribute vec4 aBase; attribute vec4 aLook;
      ${P}
      varying vec2 vAt; varying vec4 vLook;
      void main() {
        vAt = position.xz;
        vec4 p = modelViewMatrix * vec4(aBase.x + position.x * 5.5, ${(c+.05).toFixed(2)}, aBase.y + position.z * 5.5, 1.0);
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
    `,new z(2,2).rotateX(-Math.PI/2)),U=new N(new z(130,700,1,1).rotateX(-Math.PI/2).translate(0,c+.02,-330),new R({transparent:!0,depthWrite:!1,blending:$,uniforms:{...g,uLanes:{value:6}},vertexShader:"varying vec3 vP; varying float vZ; void main() { vP = position; vec4 p = modelViewMatrix * vec4(position, 1.0); vZ = -p.z; gl_Position = projectionMatrix * p; }",fragmentShader:`
        ${H}
        uniform float uFar; uniform float uGrow;
        varying vec3 vP; varying float vZ;
        void main() {
          float x = vP.x / ${j.toFixed(1)} + 0.5;
          float w = fwidth(x) * 1.2;
          float l = smoothstep(w, 0.0, abs(fract(x) - 0.5) < 0.5 ? min(fract(x), 1.0 - fract(x)) : 1.0);
          float d = vZ / uFar;
          gl_FragColor = vec4(STEEL * l * 0.05 * exp(-max(d - 0.8, 0.0) * 1.3) * smoothstep(0.35, 0.8, d) * smoothstep(3.6, 2.2, abs(x - 0.5)) * uGrow, 1.0);
        }
      `}));f.add(U);const p=new K(v*2,!1);f.add(p.points);let d=[],u=new Map,a=null,r=[],S=0;const s=new A,L=new A,q=new A,h=e=>D[e.lane%D.length]*j+Math.sin(e.i*.31)*2.2+(e.own-.5)*3,x=e=>lt-e.z*rt,Y=e=>c+e.tall*.62,G=(e,n)=>{const i=u.get(a?.at??""),t=Math.min(v,r.length),o=e/t*Math.PI*2+n*.22,l=3.2+t*.36;return s.set(h(i)+Math.cos(o)*l,Y(i)+3+Math.sin(o*2+e)*.7,x(i)+Math.sin(o)*l)};let M=0;return{root:f,half:{w:34,h:25},rest:{yaw:.14,pitch:.17},tip:[.04,.7],turn:.7,floor:c,sway:.05,intro:2.6,bloom:.5,set(e){a=e;const n=u;d=e.beams.slice(0,B).map((t,o)=>{const l=n.get(t.id),m=9+6.4*Math.sqrt(Math.max(1,t.size));return l?Object.assign(l,{i:o,lane:t.lane,tall:m}):{id:t.id,lane:t.lane,tall:m,i:o,z:n.size?o-1:o,up:0,hot:0,own:at(t.id)%1e3/1e3}}),u=new Map(d.map(t=>[t.id,t])),r.map(t=>t.id).join()===e.got.map(t=>t.id).join()||(r=e.got,S=M)},step(e){M=e.t,g.uTime.value=e.t,g.uGrow.value=e.grow,q.setFromMatrixPosition(e.camera.matrixWorld),g.uFar.value=e.camera.far-1200,d.forEach((t,o)=>{t.z=e.still?t.i:k(t.z,t.i,3,e.dt);const l=e.grow*2.6-.25-Math.min(1.2,t.i*.018)>0||e.still;t.up=e.still?1:k(t.up,l?1:0,2.6,e.dt),t.hot=e.still?+(a.at===t.id):k(t.hot,a.at===t.id?1:0,3,e.dt);const m=Z[t.lane%Z.length];w.setXYZW(o,h(t),x(t),t.tall*(1+t.hot*.25),t.up),y.setXYZW(o,m.r,m.g,m.b,(a.at?.62:.8)+t.hot*1.3)}),w.needsUpdate=y.needsUpdate=!0,W.geometry.instanceCount=d.length,X.geometry.instanceCount=d.length;const n=a?.at?u.get(a.at):void 0,i=n?Math.min(v,r.length):0;for(let t=0;t<v;t++){if(t>=i||!n){p.put(t,s.set(0,0,0),E,0,0),p.put(t+v,s,E,0,0);continue}const o=e.still?1:O((e.t-S-.5-t*.07)/1.2)*O(e.grow*2-1);G(t,e.t),s.x=F.lerp(h(n),s.x,o),s.z=F.lerp(x(n),s.z,o),s.y=F.lerp(c+4,s.y,o),p.put(t,s,ot[r[t].tone],5.2,.95*I(o*2,0,1)),p.put(t+v,s,_,1.5,.5*I(o*2,0,1))}p.flush(e)},*spots(){if(a?.at&&u.has(a.at))for(let e=0;e<Math.min(v,r.length);e++)yield[`m:${r[e].id}`,L.copy(G(e,M))];for(const e of d.slice(0,60))yield[e.id,L.set(h(e),c+3,x(e)),1]},focus(){const e=a?.at?u.get(a.at):void 0;return e?{at:L.set(h(e)*.8,0,x(e)).clone(),zoom:1}:null}}}export{dt as default};
