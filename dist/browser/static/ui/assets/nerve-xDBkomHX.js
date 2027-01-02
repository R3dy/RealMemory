import{C as tt,S as ct,N as lt,L as pt,s as et,e as wt,a as gt,G as ut,R as H,I as yt,b as vt,c as xt}from"./StageView-CrKgIz_h.js";import{G as Mt,i as ot,M as O,z as mt,a2 as U,B as ht,o as at,l as bt,D as zt,h as v,u as St,a3 as At,C as kt}from"./UnrealBloomPass-Dkm0-mYW.js";import"./index-BuHB0eK9.js";const dt=[[-26,15,4,12,.2],[-33,-4,6,11,.16],[-15,-20,8,10,.13],[-3,24,-4,11,.15],[21,19,6,12,.18],[34,5,2,9,.1],[-8,4,-26,11,.08]],Vt=300,W=60,q=520,M=20,Ft=7.2;function Tt(){const m=vt(77),h=[];for(const[t,o,e,a,n]of dt){const i=Math.round(Vt*n);for(let c=0;c<i;c++){const u=1-2*(c+.5)/i,w=c*2.39996,g=Math.sqrt(1-u*u),d=.5+.5*Math.cbrt(m());h.push(new v(t+Math.cos(w)*g*a*d*1.25,o+u*a*d*.85,e+Math.sin(w)*g*a*d))}}const r=[],z=(t,o)=>(r.push({p:t,up:o,d:o<0?0:r[o].d+t.distanceTo(r[o].p),kids:[],pull:new v,n:0,r:0}),o>=0&&r[o].kids.push(r.length-1),r.length-1);z(new v,-1);for(const[t,o,e]of dt){let a=0;const n=new v(t,o,e).normalize();for(let i=1;i<=7;i++)a=z(n.clone().multiplyScalar(i*1.8).add(new v((m()-.5)*.7,(m()-.5)*.7,(m()-.5)*.7)),a)}const y=1.55,S=h.map(()=>({i:-1,d:1/0})),L=h.map(()=>!1),P=t=>{for(let o=0;o<h.length;o++)if(!L[o]){for(let e=Math.max(1,t);e<r.length;e++){const a=r[e].p.distanceToSquared(h[o]);a<S[o].d&&(S[o]={i:e,d:a})}S[o].d<3&&(L[o]=!0)}};P(0);const $=new v;for(let t=0;t<48&&r.length<2200;t++){const o=r.length;for(const e of r)e.n=0;h.forEach((e,a)=>{if(L[a])return;const n=r[S[a].i];n.n||n.pull.set(0,0,0),n.pull.add($.copy(e).sub(n.p).normalize()),n.n++});for(let e=1;e<o;e++){const a=r[e];if(!a.n)continue;const n=$.copy(a.p).sub(r[a.up].p).normalize(),i=a.pull.normalize().addScaledVector(n,.8);i.x+=(m()-.5)*.55,i.y+=(m()-.5)*.55,i.z+=(m()-.5)*.55,z(a.p.clone().addScaledVector(i.normalize(),y),e)}if(r.length===o)break;P(o)}const R=2.1;for(let t=r.length-1;t>=0;t--){const o=r[t];o.r=o.kids.length?o.kids.reduce((e,a)=>e+r[a].r**R,0)**(1/R):.13}const X=Math.max(...r.slice(1).map(t=>t.r));r.forEach(t=>{t.r=.16+(t.r/X)**.9*1.25+3.4*Math.exp(-Math.max(0,t.d-3)/3.1)});const f=[],b=[],A=[],C=[],E=(t,o)=>{if(t.length<2)return;const e=new v(.3,.2,1),a=new v,n=new v,i=f.length/3;t.forEach((c,u)=>{a.copy(t[Math.min(t.length-1,u+1)].p).sub(t[Math.max(0,u-1)].p).normalize(),e.addScaledVector(a,-e.dot(a)).normalize(),n.crossVectors(a,e);const w=u===0?Math.min(c.r,t[1].r*1.2):u===t.length-1?.02:c.r;for(let g=0;g<=o;g++){const d=g/o*Math.PI*2,I=e.x*Math.cos(d)+n.x*Math.sin(d),_=e.y*Math.cos(d)+n.y*Math.sin(d),T=e.z*Math.cos(d)+n.z*Math.sin(d);if(f.push(c.p.x+I*w,c.p.y+_*w,c.p.z+T*w),b.push(I,_,T),A.push(c.d,c.r),u<t.length-1&&g<o){const x=i+u*(o+1)+g;C.push(x,x+1,x+o+1,x+1,x+o+2,x+o+1)}}})},k=r[0].kids.map(t=>[t,[0]]);for(;k.length;){const[t,o]=k.pop(),e=[...o,t];let a=t;for(;r[a].kids.length;){const n=[...r[a].kids].sort((i,c)=>r[c].r-r[i].r);for(const i of n.slice(1))k.push([i,[a]]);a=n[0],e.push(a)}E(e.map(n=>r[n]),r[e[1]].r>1?14:7)}const D=new At([[0,0,0],[5,-5,1],[12,-12,3],[22,-19,2],[35,-23,-3],[52,-26,-12]].map(t=>new v(...t))),B=t=>{const o=(t-.2)*9;return o<0?0:Math.sqrt(Math.max(0,1-(2*(o%1)-1)**8))};E(Array.from({length:161},(t,o)=>({p:D.getPoint(o/160),r:.75+.95*B(o/160)+3*Math.exp(-o/9),d:o*.42})),14);const p=r.filter(t=>!t.kids.length&&t.d>14).map(t=>({at:t.p,out:t.p.clone().sub(r[t.up].p).normalize().lerp(t.p.clone().normalize(),.5).normalize()})),N=[],V=t=>1+xt(t.at.z/40,-.45,.4);let F=p.reduce((t,o)=>V(o)*o.at.length()>V(t)*t.at.length()?o:t,p[0]);const s=new Map(p.map(t=>[t,1/0]));for(;F&&N.length<Math.min(W,p.length);){N.push(F),s.delete(F);let t=-1;const o=F;for(const[e,a]of s){const n=Math.min(a,Math.hypot(e.at.x-o.at.x,e.at.y-o.at.y,(e.at.z-o.at.z)*.4));s.set(e,n),n*V(e)>t&&(t=n*V(e),F=e)}if(t<0)break}return{flesh:new ht().setAttribute("position",new U(f,3)).setAttribute("normal",new U(b,3)).setAttribute("aFar",new U(A,2)).setIndex(C),seats:N,tall:Math.max(...r.map(t=>t.d))}}function Ct(){const m=new Mt,h=Tt(),r={value:0},z={value:0},y={value:1},S=new ot({uniforms:{uBorn:z,uTall:{value:h.tall},uAwake:y,uTime:r},vertexShader:`
      ${lt}
      attribute vec2 aFar;
      varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec2 vFar;
      void main() {
        vP = position; vFar = aFar;
        // Flesh is never quite round.
        float lump = fbm(position * 0.45) - 0.45;
        vec3 p = position + normal * lump * min(aFar.y, 2.6) * 0.55;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,fragmentShader:`
      ${tt}
      ${ct}
      ${lt}
      uniform float uBorn; uniform float uTall; uniform float uAwake; uniform float uTime;
      varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec2 vFar;
      void main() {
        if (vFar.x > uBorn * uTall * 1.05) discard;
        vec3 v = normalize(vV);
        float e = 0.35;
        float h = fbm(vP * 0.8);
        vec3 bump = vec3(fbm(vP * 0.8 + vec3(e, 0.0, 0.0)) - h, fbm(vP * 0.8 + vec3(0.0, e, 0.0)) - h, 0.0);
        vec3 n = normalize(normalize(vN) - bump * 1.5);
        float f = 1.0 - clamp(dot(n, v), 0.0, 1.0);
        // Wet, half clear flesh with a warm light that comes from the middle of the cell.
        vec3 c = mix(vec3(0.020, 0.016, 0.020), vec3(0.075, 0.018, 0.026), h);
        float heart = exp(-vFar.x / 9.0);
        float wave = exp(-pow(fract(vFar.x / 70.0 - uTime * 0.045) * 70.0 - 35.0, 2.0) / 26.0);
        c += RED * uAwake * (0.95 * heart * (0.35 + 0.65 * (1.0 - f)) + 0.05 + 0.20 * wave * smoothstep(0.2, 1.2, vFar.y));
        c += FLAME * uAwake * 0.55 * heart * heart * pow(1.0 - f, 4.0);
        c += vec3(0.40, 0.62, 0.80) * 0.42 * pow(clamp(dot(n, normalize(vec3(-0.8, 0.45, 0.35))), 0.0, 1.0), 2.2) * (0.35 + 0.65 * f);
        c += RED * 0.75 * pow(f, 2.2) * smoothstep(-0.1, 0.9, n.x) * mix(0.25, 1.0, uAwake);
        c += min(studio(reflect(-v, n), 0.12), 1.4) * (0.05 + 0.30 * pow(f, 3.0));
        gl_FragColor = vec4(c, 1.0);
      }
    `}),L=new O(h.flesh,S);L.frustumCulled=!1;const P=new mt(Ft,64,48).scale(1.12,.94,.98),$=P.attributes.position.count;P.setAttribute("aFar",new U(Array.from({length:$*2},(s,l)=>l%2?4:1.5),2)),m.add(L,new O(P,S));const R=new mt(1,32,24),X=()=>new ot({uniforms:{uTint:{value:new kt},uHeat:{value:0}},vertexShader:"varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }",fragmentShader:`
        ${tt}
        ${ct}
        uniform vec3 uTint; uniform float uHeat;
        varying vec3 vN; varying vec3 vV;
        void main() {
          vec3 n = normalize(vN), v = normalize(vV);
          float f = clamp(dot(n, v), 0.0, 1.0);
          vec3 c = mix(uTint * vec3(1.0, 0.55, 0.45), uTint, f) * (0.05 + uHeat * (0.14 + 0.9 * f * f));
          c += mix(uTint, vec3(1.0), 0.35) * pow(f, 7.0) * uHeat * 0.35;
          c += min(studio(reflect(-v, n), 0.03), 1.6) * (0.05 + 0.55 * pow(1.0 - f, 3.0));
          gl_FragColor = vec4(c, 1.0);
        }
      `});let f=[];const b=new pt(W+1);m.add(b.points);const A=new ht,C=new at(new Float32Array(q*M*2*3),3),E=new at(new Float32Array(q*M*2*3),3),k=new at(new Float32Array(q*M*2*4),4);A.setAttribute("position",C).setAttribute("aAlong",E).setAttribute("aLook",k);const D=[];for(let s=0;s<q;s++)for(let l=0;l<M-1;l++){const t=(s*M+l)*2;D.push(t,t+1,t+2,t+1,t+3,t+2)}A.setIndex(D);const B=new O(A,new ot({transparent:!0,depthWrite:!1,side:zt,blending:bt,uniforms:{uTime:r,uBorn:z,uAwake:y,uAt:{value:-1},uPick:{value:0}},vertexShader:`
        attribute vec3 aAlong;
        attribute vec4 aLook; // which side, how far in, rhythm, which knot
        varying vec4 vLook;
        void main() {
          vLook = aLook;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vec3 t = normalize((modelViewMatrix * vec4(aAlong, 0.0)).xyz);
          mv.xyz += normalize(cross(t, normalize(mv.xyz))) * aLook.x * (0.05 + 0.13 * aLook.y);
          gl_Position = projectionMatrix * mv;
        }
      `,fragmentShader:`
        ${tt}
        uniform float uTime; uniform float uBorn; uniform float uAwake; uniform float uAt; uniform float uPick;
        varying vec4 vLook;
        void main() {
          float u = vLook.y;
          float mine = step(abs(vLook.w - uAt), 0.5);
          float run = fract(uTime * 0.09 + vLook.z);
          float pulse = exp(-pow((u - run * 1.25) * 11.0, 2.0));
          float soft = 1.0 - abs(vLook.x);
          float a = smoothstep(0.0, 0.7, u) * (0.13 + 0.12 * u) + pulse * 0.75 * smoothstep(0.02, 0.4, u);
          a *= mix(1.0, mix(0.22, 2.6, mine), uPick);
          gl_FragColor = vec4(mix(ICE, vec3(0.75, 0.9, 1.0), pulse * 0.5) * a * soft * smoothstep(0.62, 0.95, uBorn) * uAwake, 1.0);
        }
      `}));B.frustumCulled=!1,m.add(B);let p=null,N="";const V=new v;function F(s){for(const a of f)m.remove(a.mesh),a.mesh.material.dispose();const l=Math.max(1,...s.knots.map(a=>a.times)),t=Math.max(1,s.knots.reduce((a,n)=>a+(n.quiet?0:n.sessions),0)),o=vt(9);let e=0;f=[...s.knots].sort((a,n)=>Number(a.quiet)-Number(n.quiet)||n.times-a.times).slice(0,h.seats.length).map((a,n)=>{const i=h.seats[n],c=.95+2.1*Math.sqrt(a.times/l),u=i.at.clone().addScaledVector(i.out,a.quiet?c+2.6:c*.7),w=new O(R,X());w.position.copy(u),m.add(w);const g=e,d=a.quiet?0:Math.min(q-e,t>q?Math.max(1,Math.floor(a.sessions/t*q)):a.sessions),I=new v(.2,1,.3).cross(i.out).normalize(),_=i.out.clone().cross(I);for(let T=0;T<d;T++,e++){const x=T*2.39996+n,nt=.25+.75*Math.sqrt((T+.5)/d),j=I.clone().multiplyScalar(Math.cos(x)*nt).addScaledVector(_,Math.sin(x)*nt),st=u.clone().addScaledVector(i.out,15+o()*12).addScaledVector(j,12+o()*5),Y=u.clone().addScaledVector(i.out,c*.5).addScaledVector(j,c*.75),rt=new St(st,st.clone().lerp(Y,.4).addScaledVector(j,2+o()*3),Y.clone().addScaledVector(i.out,7).addScaledVector(j,1),Y),ft=o();for(let G=0;G<M;G++){const Z=G/(M-1),J=rt.getPoint(Z),K=rt.getTangent(Z);for(const it of[0,1]){const Q=(e*M+G)*2+it;C.setXYZ(Q,J.x,J.y,J.z),E.setXYZ(Q,K.x,K.y,K.z),k.setXYZW(Q,it*2-1,Z,ft,n)}}}return{id:a.id,r:c,quiet:a.quiet,seat:i,at:u,mesh:w,hot:0,from:g,to:e}}),A.setDrawRange(0,e*(M-1)*6),C.needsUpdate=E.needsUpdate=k.needsUpdate=!0}return{root:m,half:{w:50,h:34},rest:{yaw:.05,pitch:.08},tip:[-.7,.7],sway:.12,intro:3,bloom:.55,set(s){p=s;const l=s.knots.map(t=>`${t.id}:${t.times}:${t.sessions}:${t.quiet}`).join();l!==N&&(N=l,F(s))},step(s){if(!p)return;r.value=s.still?4.2:s.t,z.value=.03+.97*s.grow,y.value=s.still?Number(p.awake):et(y.value,p.awake?1:0,2,s.dt);const l=B.material.uniforms,t=f.findIndex(e=>e.id===p.at);t>=0&&(l.uAt.value=t),l.uPick.value=s.still?+(t>=0):et(l.uPick.value,t>=0?1:0,6,s.dt),f.forEach((e,a)=>{const n=a===t;e.hot=s.still?Number(n):et(e.hot,n?1:0,6,s.dt);const i=wt(s.grow*3.2-2-a*.618%1*.3);e.mesh.scale.setScalar(Math.max(.001,e.r*i*(1+e.hot*.3)));const c=e.mesh.material.uniforms;c.uTint.value.copy(e.quiet?gt:ut).lerp(H,e.hot),c.uHeat.value=(e.quiet?.05:.85)*(.15+.85*y.value)+e.hot*.6,b.put(a,e.mesh.position,e.hot>.5?H:e.quiet?yt:ut,e.r*(8+e.hot*8),(e.quiet?e.hot*.6:.26+e.hot*.5)*i*(.1+.9*y.value))});for(let e=f.length;e<W;e++)b.put(e,V.set(0,0,0),H,0,0);const o=s.still?.9:.85+.15*Math.sin(s.t*1.1);b.put(W,V.set(0,0,2),H,62,.34*o*y.value*s.grow),b.flush(s)},*spots(){for(const s of f)yield[s.id,s.at,s.r]}}}export{Ct as default};
