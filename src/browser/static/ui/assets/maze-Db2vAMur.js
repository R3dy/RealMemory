import{C as U,S as J,N as ct,L as vt,e as R,R as Z,I as tt,B as ot,G as nt,l as j,c as et,b as ut}from"./StageView-JDpFWRmp.js";import{G as at,M as _,i as H,j as X,h as I,D as st,T as ht,a4 as ft,B as lt,a2 as q,l as mt}from"./UnrealBloomPass-Dkm0-mYW.js";import"./index-Dri5AYNG.js";const W=6.2,G=4.95,S=[8,16,16,32,32,32,32],D=W+G*S.length,B=3.7,P=.36,Q=Math.PI*2,it=8,k=V=>W+G*(V+.5);function dt(){const V=ut(41),p=(o,t)=>o*100+t,g=new Map,h=(o,t)=>Math.floor(t*S[o-1]/S[o]),l=o=>{const t=Math.floor(o/100),n=o%100,i=S[t],m=[p(t,(n+1)%i),p(t,(n+i-1)%i)];if(t>0&&m.push(p(t-1,h(t,n))),t<S.length-1)for(let d=0;d<S[t+1];d++)h(t+1,d)===n&&m.push(p(t+1,d));return m},r=p(0,5);g.set(r,-1);const z=[r];for(;z.length;){const o=z[z.length-1],t=l(o).filter(i=>!g.has(i));if(!t.length){z.pop();continue}const n=t[Math.floor(V()*t.length)];g.set(n,o),z.push(n)}const f=(o,t)=>g.get(o)===t||g.get(t)===o,c=[],s=[];S.forEach((o,t)=>{for(let n=0;n<o;n++){const i=n/o*Q,m=(n+1)/o*Q;(t===0?p(0,n)===r:f(p(t,n),p(t-1,h(t,n))))||c.push({r:W+G*t,a:i,b:m}),t===S.length-1&&n!==it&&c.push({r:D,a:i,b:m}),f(p(t,n),p(t,(n+1)%o))||s.push({a:m,r:W+G*t})}});const v=[];for(let o=p(S.length-1,it);o!==void 0&&o>=0;o=g.get(o))v.push(o);const u=o=>(o%100+.5)/S[Math.floor(o/100)]*Q,e=[[D+5,u(v[0])],[k(S.length-1),u(v[0])]];for(let o=1;o<v.length;o++){const t=Math.floor(v[o-1]/100),n=Math.floor(v[o]/100),i=e[e.length-1][1],m=d=>i+Math.atan2(Math.sin(d-i),Math.cos(d-i));n>t&&e.push([k(t),m(u(v[o]))]),n!==t&&e.push([k(n),e[e.length-1][1]]),n<=t&&e.push([k(n),m(u(v[o]))])}e.push([.1,e[e.length-1][1]]);const y=[];for(let o=1;o<e.length;o++){const[t,n]=e[o-1],[i,m]=e[o],d=Math.max(1,Math.ceil(Math.max(Math.abs(i-t),Math.abs(m-n)*t)/.4));for(let b=0;b<d;b++){const F=j(t,i,b/d),N=j(n,m,b/d);y.push(new X(Math.cos(N)*F,Math.sin(N)*F))}}const w=y.map((o,t)=>{const n=new X;let i=0;for(let m=-5;m<=5;m++){const d=y[t+m];d&&(n.add(d),i++)}return n.divideScalar(i)});return{arcs:c,spokes:s,path:w}}function pt(V,p){const g=[],h=[],l=[],r=[[-P,0,-1,0],[-P,B-.22,-1,0],[-P+.07,B-.06,-.7,.7],[-P+.22,B,0,1],[P-.22,B,0,1],[P-.07,B-.06,.7,.7],[P,B-.22,1,0],[P,0,1,0]],z=f=>{const c=g.length/3;f.forEach((s,v)=>{for(const[u,e,y,w]of r)g.push(s.x+s.nx*u,e,s.z+s.nz*u),h.push(s.nx*y,w,s.nz*y);if(v)for(let u=0;u<r.length-1;u++){const e=c+(v-1)*r.length+u;l.push(e,e+1,e+r.length,e+1,e+r.length+1,e+r.length)}});for(const[s,v]of[[f[0],-1],[f[f.length-1],1]]){const u=g.length/3;for(const[e,y]of r)g.push(s.x+s.nx*e,y,s.z+s.nz*e),h.push(-s.nz*v,0,s.nx*v);for(let e=1;e<r.length-1;e++)l.push(u,u+e,u+e+1)}};for(const{r:f,a:c,b:s}of V){const v=Math.max(2,Math.ceil((s-c)*f/.9)),u=P/f;z(Array.from({length:v+1},(e,y)=>{const w=j(c-u,s+u,y/v);return{x:Math.cos(w)*f,z:Math.sin(w)*f,nx:Math.cos(w),nz:Math.sin(w)}}))}for(const{a:f,r:c}of p)z([0,1].map(s=>({x:Math.cos(f)*(c+s*G),z:Math.sin(f)*(c+s*G),nx:-Math.sin(f),nz:Math.cos(f)})));return new lt().setAttribute("position",new q(g,3)).setAttribute("normal",new q(h,3)).setIndex(l)}const rt=`
  uniform vec3 uOff; uniform vec3 uOn; uniform vec2 uLive; uniform float uCore; uniform float uBorn;
  vec3 lamp(vec3 p, vec3 n, vec3 at, vec3 tint, float wide) {
    vec3 d = at - p;
    float l = length(d);
    return tint * (0.35 + 0.65 * clamp(dot(n, d / l), 0.0, 1.0)) / (1.0 + l * l / wide);
  }
  vec3 lamps(vec3 p, vec3 n) {
    return lamp(p, n, vec3(0.0, 3.5, 0.0), RED * 1.5 * uCore, 42.0)
      + lamp(p, n, uOff, ICE * 1.25 * uLive.x, 9.0)
      + lamp(p, n, uOn, GOLD * 1.7 * uLive.y, 12.0);
  }
`;function yt(){const V=new at,{arcs:p,spokes:g,path:h}=dt(),l={uOff:{value:new I},uOn:{value:new I},uLive:{value:new X},uCore:{value:1},uBorn:{value:0}},r=new at;r.position.y=-2,V.add(r);const z=new _(pt(p,g),new H({side:st,uniforms:l,vertexShader:`
        uniform float uBorn;
        varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vO;
        void main() {
          // It rises from the middle outward.
          float k = smoothstep(0.0, 0.3, uBorn * 1.3 - length(position.xz) / ${D.toFixed(1)});
          vP = vec3(position.x, position.y * k - 0.05 * (1.0 - k), position.z);
          vO = normal;
          vec4 mv = modelViewMatrix * vec4(vP, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,fragmentShader:`
        ${U}
        ${J}
        ${rt}
        varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vO;
        void main() {
          vec3 n = normalize(vN);
          vec3 v = normalize(vV);
          if (dot(n, v) < 0.0) n = -n;
          float f = 1.0 - clamp(dot(n, v), 0.0, 1.0);
          float top = smoothstep(0.5, 0.95, vO.y);
          vec3 c = NIGHT * 0.16 + min(studio(reflect(-v, n), 0.14), 1.3) * (0.20 + 0.6 * pow(f, 3.0)) * (0.35 + 0.65 * vP.y / ${B.toFixed(1)});
          c += lamps(vP, normalize(vO)) * mix(0.55, 0.30, top);
          // The edge on top glows, warmer toward the middle.
          float r = length(vP.xz) / ${D.toFixed(1)};
          c += top * mix(RED * 0.9, mix(STEEL * 0.17, EMBER * 0.8, smoothstep(-0.6, 1.0, vP.x / ${D.toFixed(1)})), smoothstep(0.08, 0.75, r));
          gl_FragColor = vec4(c, 1.0);
        }
      `}));z.frustumCulled=!1,r.add(z);const f=new _(new ht(D+1.6,D+1.6,1.6,160,1).translate(0,-.8,0),new H({uniforms:l,vertexShader:"varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vO; void main() { vP = position; vO = normal; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }",fragmentShader:`
        ${U}
        ${J}
        ${ct}
        ${rt}
        varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec3 vO;
        void main() {
          vec3 n = normalize(vN);
          vec3 v = normalize(vV);
          float f = 1.0 - clamp(dot(n, v), 0.0, 1.0);
          float side = step(abs(vO.y), 0.5);
          float worn = 0.7 + 0.6 * fbm(vP * 0.5);
          vec3 c = NIGHT * 0.10 * worn + min(studio(reflect(-v, n), 0.12), 1.2) * mix(0.012 * worn, 0.45, side) * (0.4 + pow(f, 2.0));
          c += lamps(vP, vO) * 0.26 * worn * (1.0 - side);
          c += side * RED * 0.5 * smoothstep(0.0, 1.0, n.x);
          gl_FragColor = vec4(c * smoothstep(0.0, 0.2, uBorn), 1.0);
        }
      `}));r.add(f);const c=[0];for(let a=1;a<h.length;a++)c.push(c[a-1]+h[a].distanceTo(h[a-1]));const s=c[c.length-1],v=(a,C,E,A)=>{const T=et(a,0,1)*s;let O=0,M=c.length-1;for(;M-O>1;){const K=O+M>>1;c[K]<=T?O=K:M=K}const L=(T-c[O])/Math.max(1e-6,c[M]-c[O]),x=h[M].x-h[O].x,$=h[M].y-h[O].y,Y=Math.hypot(x,$)||1;return A.set(j(h[O].x,h[M].x,L)-$/Y*C,E,j(h[O].y,h[M].y,L)+x/Y*C)},u=(a,C)=>{const A=[],T=[],O=[],M=new I;for(let x=0;x<=900;x++){for(const $ of[-1,1])v(x/900,a+$*.72,.07,M),A.push(M.x,M.y,M.z),T.push(x/900,$);x<900&&O.push(x*2,x*2+1,x*2+2,x*2+1,x*2+3,x*2+2)}const L=new _(new lt().setAttribute("position",new q(A,3)).setAttribute("aAt",new q(T,2)).setIndex(O),new H({transparent:!0,depthWrite:!1,side:st,blending:mt,uniforms:{uTint:{value:C},uTo:{value:0},uShow:{value:0}},vertexShader:"attribute vec2 aAt; varying vec2 vAt; void main() { vAt = aAt; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",fragmentShader:`
          uniform vec3 uTint; uniform float uTo; uniform float uShow;
          varying vec2 vAt;
          void main() {
            float d = uTo - vAt.x;
            if (d < 0.0) discard;
            float a = exp(-vAt.y * vAt.y * 5.0) - 0.007;
            float head = exp(-d * 16.0);
            gl_FragColor = vec4(mix(uTint, vec3(1.0), head * 0.35) * a * (0.62 + 1.3 * head) * uShow, 1.0);
          }
        `}));return L.frustumCulled=!1,L.renderOrder=6,r.add(L),L},e=u(-.95,tt),y=u(.95,nt),w=new _(new ft(2.1,0).scale(1,1.5,1),new H({uniforms:{uCore:l.uCore},vertexShader:"varying vec3 vV; varying vec3 vM; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vM = mv.xyz; vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }",fragmentShader:`
        ${U}
        ${J}
        uniform float uCore;
        varying vec3 vV; varying vec3 vM;
        void main() {
          vec3 n = normalize(cross(dFdx(vM), dFdy(vM)));
          vec3 v = normalize(vV);
          float f = clamp(dot(n, v), 0.0, 1.0);
          vec3 c = RED * (0.18 + 1.1 * f * f) * uCore + min(studio(reflect(-v, n), 0.04), 2.0) * 0.6;
          c += mix(RED, vec3(1.0), 0.6) * pow(f, 8.0) * 0.6 * uCore;
          gl_FragColor = vec4(c, 1.0);
        }
      `}));r.add(w);const o=new vt(6);r.add(o.points);let t={without:null,with:null},n=0,i=0;const m=new I,d=new I,b=new I,F=new I(0,4,0),N=(a,C,E)=>E.still?C:a+et((C-a)*1.6,-.3,.3)*E.dt;return{root:V,half:{w:45,h:33},rest:{yaw:.35,pitch:.88},tip:[.45,1.45],sway:.16,intro:2.4,set(a){t=a},step(a){const C=a.grow>.75||a.still;n=t.without===null?0:N(n,C?t.without:0,a),i=t.with===null?0:N(i,C?t.with:0,a);const E=t.without===null?0:R((a.grow-.7)/.3),A=t.with===null?0:R((a.grow-.7)/.3),T=a.still?1:.9+.1*Math.sin(a.t*1.4);l.uBorn.value=a.grow,l.uCore.value=R(a.grow*1.6)*T,l.uLive.value.set(E,A),v(n,-.95,1.3,l.uOff.value),v(i,.95,1.3,l.uOn.value),e.material.uniforms.uTo.value=n,y.material.uniforms.uTo.value=i,e.material.uniforms.uShow.value=E,y.material.uniforms.uShow.value=A,w.position.y=4.6+(a.still?0:Math.sin(a.t*.7)*.35),w.rotation.y=a.t*.35,w.scale.setScalar(Math.max(.001,R(a.grow*1.8-.3))),o.put(0,w.position,Z,34,.32*l.uCore.value),o.put(1,l.uOff.value,tt,11,1.3*E),o.put(2,l.uOff.value,ot,3.6,1.2*E),o.put(3,l.uOn.value,nt,14,1.4*A),o.put(4,l.uOn.value,ot,4.4,1.3*A),o.put(5,m.set(0,0,0),Z,0,0),o.flush(a),d.copy(l.uOff.value).add(r.position),b.copy(l.uOn.value).add(r.position)},*spots(){t.without===null&&t.with===null&&(yield["goal",F,9]),t.without!==null&&(yield["off",d]),t.with!==null&&(yield["on",b])}}}export{yt as default};
