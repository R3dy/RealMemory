import{C as U,S as K,N as st,L as at,c as Y,s as Q,e as it,G as _,R as W,E as rt,b as j}from"./StageView-D87G-xHt.js";import{G as ct,M as J,i as G,K as lt,Q as mt,D as vt,z as ut,s as ft,B as et,o as ht,T as pt,X as dt,h as y,Y as tt,C as wt,v as yt,_ as gt,Z as O,$ as Mt,a0 as zt}from"./UnrealBloomPass-JSu2ifsd.js";import"./index-DJ53_deP.js";const M=-34,F=760,ot=new wt(7229752),nt=[[3,21,-1,20,7.5,15,.27],[-23,9,3,15,5.5,11,.19],[27,7,-3,15,5.5,11,.19],[9,5,13,12,4.2,8,.11],[-9,13,-13,14,5,8,.1],[-34,-4,1,8.5,3.4,7,.07],[37,-5.5,3,8,3.2,6.5,.07]],kt=[[-3,M-.4,0],[-3.4,M+3,.2],[-1.2,M+7.5,1],[3.6,M+12,1.4],[6.2,M+16.5,.6],[4.8,M+21,-.6],[.8,M+25.5,-1],[-1.4,M+30,-.4]];function bt(){const d=j(20),f=[];nt.forEach(([o,e,n,t,r,l,i])=>{const c=Math.round(F*i);for(let a=0;a<c;a++){const v=1-2*(a+.5)/c,h=a*2.39996+d()*.4,m=Math.sqrt(1-v*v),u=.55+.45*Math.sqrt(d()),g=new y(Math.cos(h)*m,v,Math.sin(h)*m),w=new y(o+g.x*t*u,e+(g.y>0?g.y:g.y*.45)*r*u,n+g.z*l*u);f.push({p:w,out:g,shade:Y(.35+.65*(g.y*.6+.4)*u+(d()-.5)*.25,.08,1)})}});const s=[],z=(o,e)=>(s.push({p:o,up:e,d:e<0?0:s[e].d+o.distanceTo(s[e].p),kids:[],pull:new y,n:0,r:0}),e>=0&&s[e].kids.push(s.length-1),s.length-1),p=new gt(kt.map(o=>new y(...o)));let k=-1;const b=26;for(let o=0;o<=b;o++)k=z(p.getPoint(o/b),k);const N=1.7,S=f.map(()=>({i:-1,d:1/0})),V=f.map(()=>!1),$=o=>{for(let e=0;e<f.length;e++)if(!V[e]){for(let n=o;n<s.length;n++){if(n<b*.62)continue;const t=s[n].p.distanceToSquared(f[e].p);t<S[e].d&&(S[e]={i:n,d:t})}S[e].d<3.4&&(V[e]=!0)}};$(0);const A=new y;for(let o=0;o<60&&s.length<2600;o++){const e=s.length;for(const n of s)n.n=0;f.forEach((n,t)=>{if(V[t])return;const r=s[S[t].i];r.n||r.pull.set(0,0,0),r.pull.add(A.copy(n.p).sub(r.p).normalize()),r.n++});for(let n=0;n<e;n++){const t=s[n];if(!t.n)continue;const r=t.up>=0?A.copy(t.p).sub(s[t.up].p).normalize():A.set(0,1,0),l=t.pull.normalize().addScaledVector(r,.45);l.x+=(d()-.5)*.4,l.y+=(d()-.5)*.4+.04,l.z+=(d()-.5)*.4,z(t.p.clone().addScaledVector(l.normalize(),N),n)}if(s.length===e)break;$(e)}const x=2.35;for(let o=s.length-1;o>=0;o--){const e=s[o];e.r=e.kids.length?e.kids.reduce((n,t)=>n+s[t].r**x,0)**(1/x):.13}const P=s[b].r;s.forEach((o,e)=>{e<=b?o.r=1.9+1.5*(1-e/b)**1.4+1.9*Math.max(0,1-e/5)**2:o.r=.05+(o.r/P)**1.12*1.9});const E=[],L=[],q=[],B=[],R=o=>{if(o.length<2)return;const e=s[o[1]].r,n=e>1?16:e>.35?8:5,t=new y(0,0,1),r=new y,l=new y,i=E.length/3;o.forEach((c,a)=>{const v=s[c];r.copy(s[o[Math.min(o.length-1,a+1)]].p).sub(s[o[Math.max(0,a-1)]].p).normalize(),t.addScaledVector(r,-t.dot(r)).normalize(),l.crossVectors(r,t);const h=a===0?Math.min(v.r,e*1.25):v.r;for(let m=0;m<=n;m++){const u=m/n*Math.PI*2,g=Math.cos(u),w=Math.sin(u),I=e>1?1+.07*Math.sin(u*5+a*.35)+.05*Math.sin(u*9-a*.6)+(c<6?.5*(1-c/6)**2*Math.sin(u*5+.8):0):1,H=t.x*g+l.x*w,X=t.y*g+l.y*w,Z=t.z*g+l.z*w;if(E.push(v.p.x+H*h*I,v.p.y+X*h*I,v.p.z+Z*h*I),L.push(H,X,Z),q.push(v.d,v.r),a<o.length-1&&m<n){const T=i+a*(n+1)+m;B.push(T,T+1,T+n+1,T+1,T+n+2,T+n+1)}}})},C=[[0,[]]];for(;C.length;){const[o,e]=C.pop(),n=[...e,o];let t=o;for(;s[t].kids.length;){const r=[...s[t].kids].sort((l,i)=>s[i].r-s[l].r);for(const l of r.slice(1))C.push([l,[t]]);t=r[0],n.push(t)}R(n)}return{wood:new et().setAttribute("position",new O(E,3)).setAttribute("normal",new O(L,3)).setAttribute("aFar",new O(q,2)).setIndex(B),places:f,tall:Math.max(...s.map(o=>o.d))}}function St(){const d=[[.03,.45],[.36,.36],[.3,.55],[.8,.8],[.67,.93],[1,1.28],[.68,1.24],[.62,1.42],[.33,1.22],[.42,1.72],[.23,1.64]],f=new Mt;f.moveTo(.03,0);for(const[p,k]of d)f.lineTo(p,k);f.lineTo(0,2.08);for(const[p,k]of[...d].reverse())f.lineTo(-p,k);f.lineTo(-.03,0);const s=new zt(f),z=s.attributes.position;for(let p=0;p<z.count;p++){const k=z.getX(p),b=z.getY(p);z.setZ(p,-.34*Math.abs(k)-.12*(b-1)**2)}return s.computeVertexNormals(),s.deleteAttribute("uv"),s}function Pt(){const d=new ct,f=bt(),s={value:0},z={value:0},p={value:1},k=new J(f.wood,new G({uniforms:{uBorn:z,uTall:{value:f.tall},uAwake:p},vertexShader:`
        attribute vec2 aFar; // along the wood, how thick
        varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec2 vFar;
        void main() {
          vP = position; vFar = aFar;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = normalize(normalMatrix * normal);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,fragmentShader:`
        ${U}
        ${K}
        ${st}
        uniform float uBorn; uniform float uTall; uniform float uAwake;
        varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec2 vFar;
        void main() {
          if (vFar.x > uBorn * uTall * 1.02 || vP.y < ${M.toFixed(1)}) discard;
          vec3 n = normalize(vN);
          vec3 v = normalize(vV);
          float wide = smoothstep(0.25, 1.8, vFar.y);
          vec3 q = vec3(vP.x * 2.2, vP.y * 0.55, vP.z * 2.2);
          float bark = mix(0.5, smoothstep(0.25, 0.7, fbm(q + fbm(vP * 0.7) * 1.4)), wide);
          float e = fbm(q + vec3(0.25, 0.0, 0.0) + fbm(vP * 0.7) * 1.4) - fbm(q - vec3(0.25, 0.0, 0.0) + fbm(vP * 0.7) * 1.4);
          n = normalize(n + vec3(-e * 2.4, 0.0, e * 1.2) * wide);
          float f = 1.0 - clamp(dot(n, v), 0.0, 1.0);
          vec3 c = vec3(0.020, 0.015, 0.014) * (0.6 + 0.6 * bark);
          c += vec3(0.30, 0.38, 0.44) * 0.32 * pow(clamp(dot(n, normalize(vec3(-0.85, 0.35, 0.45))), 0.0, 1.0), 1.4) * (0.5 + 0.5 * bark);
          c += RED * 0.62 * pow(clamp(dot(n, normalize(vec3(0.95, 0.05, 0.1))), 0.0, 1.0), 1.5) * mix(0.25, 1.0, uAwake);
          c += min(studio(reflect(-v, n), 0.3), 1.0) * 0.10 * pow(f, 2.0);
          c *= mix(0.30, 1.0, wide) * (0.35 + 0.65 * bark);
          gl_FragColor = vec4(c, 1.0);
        }
      `}));k.frustumCulled=!1,d.add(k);const b=St(),N=new lt(new Float32Array(F*2*4),4);b.setAttribute("aLook",N);const S=new mt(b,new G({side:vt,uniforms:{uTime:s,uBorn:z,uAwake:p},vertexShader:`
        attribute vec4 aLook; // colour, shade, when it opens, rhythm
        uniform float uTime; uniform float uBorn;
        varying vec3 vN; varying vec4 vLook; varying vec3 vP;
        void main() {
          vLook = aLook; vP = position;
          float open = smoothstep(aLook.z, aLook.z + 0.16, uBorn);
          vec3 p = position * open;
          float gust = 0.55 + 0.45 * sin(uTime * 0.31 + instanceMatrix[3].x * 0.05);
          float s = (sin(uTime * (0.9 + aLook.w) + aLook.w * 40.0) * 0.16 + sin(uTime * 2.3 + aLook.w * 90.0) * 0.045) * gust;
          p.z += p.y * s; p.x += p.y * s * 0.4;
          vec4 q = instanceMatrix * vec4(p, 1.0);
          q.x += sin(uTime * 0.5 + q.y * 0.08) * 0.25 * gust;
          vN = normalize(normalMatrix * (mat3(instanceMatrix) * normalize(normal + vec3(0.0, 0.0, -s))));
          gl_Position = projectionMatrix * modelViewMatrix * q;
        }
      `,fragmentShader:`
        ${U}
        uniform float uAwake;
        varying vec3 vN; varying vec4 vLook; varying vec3 vP;
        void main() {
          vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
          vec3 c = mix(EMBER * 0.85, RED, smoothstep(0.05, 0.6, vLook.x));
          c = mix(c, FLAME, smoothstep(0.72, 0.98, vLook.x) * 0.85);
          float vein = smoothstep(0.05, 0.0, abs(vP.x)) + 0.6 * smoothstep(0.05, 0.0, abs(abs(vP.x) - (vP.y - 0.45) * 0.75));
          float cold = clamp(dot(n, normalize(vec3(-0.7, 0.6, 0.45))) * 0.7 + 0.3, 0.0, 1.0);
          float through = clamp(dot(-n, normalize(vec3(0.6, 0.55, -0.4))), 0.0, 1.0);
          vec3 o = c * (0.07 + 1.0 * cold * vLook.y + 1.15 * through * (0.25 + 0.75 * vLook.y));
          o += vec3(0.8, 0.9, 1.0) * pow(cold, 7.0) * 0.12 * vLook.y;
          o *= 1.0 - 0.30 * clamp(vein, 0.0, 1.0);
          float g = dot(o, vec3(0.3, 0.6, 0.1));
          o = mix(vec3(g) * vec3(0.9, 1.0, 1.1) * 0.75, o, uAwake);
          gl_FragColor = vec4(o, 1.0);
        }
      `}),F*2);S.frustumCulled=!1,d.add(S);const V=new ut(1,32,24),$=(o,e)=>new G({uniforms:{uTint:{value:o},uHeat:{value:e},uAwake:p},vertexShader:"varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }",fragmentShader:`
        ${U}
        ${K}
        uniform vec3 uTint; uniform float uHeat; uniform float uAwake;
        varying vec3 vN; varying vec3 vV;
        void main() {
          vec3 n = normalize(vN);
          vec3 v = normalize(vV);
          float f = clamp(dot(n, v), 0.0, 1.0);
          vec3 deep = uTint * vec3(1.0, 0.55, 0.45);
          vec3 c = mix(deep, uTint, f) * (0.06 + uHeat * (0.16 + 0.95 * f * f)) * mix(0.35, 1.0, uAwake);
          c += mix(uTint, vec3(1.0), 0.35) * pow(f, 7.0) * uHeat * 0.35 * uAwake;
          c += min(studio(reflect(-v, n), 0.03), 1.6) * (0.05 + 0.55 * pow(1.0 - f, 3.0));
          gl_FragColor = vec4(c, 1.0);
        }
      `});let A=[];const x=new at(80);d.add(x.points);const P=new ft(new et().setAttribute("position",new ht(new Float32Array(480),3)),new pt({color:7023138}));P.frustumCulled=!1,d.add(P);const E=f.places.map((o,e)=>e).sort((o,e)=>o*.61803%1-e*.61803%1);let L=null,q=-1,B="";function R(o){q=o;const e=Math.min(o,F*2),n=Y(50/Math.sqrt(Math.max(1,e)),1.3,3.4),t=j(8),r=new dt,l=new tt,i=new tt,c=new y,a=new y,v=new y,h=new y(0,0,1);for(let m=0;m<e;m++){const u=f.places[E[m%F]],g=m>=F,w=[t(),t(),t(),t(),t(),t()];v.copy(u.out).multiplyScalar(.8).add(c.set((w[0]-.5)*1.1,.5+(w[1]-.5)*.7,(w[2]-.5)*1.1+.35)).normalize(),l.setFromUnitVectors(h,v).multiply(i.setFromAxisAngle(h,Math.PI+(w[3]-.5)*2.6)),c.copy(u.p),g&&c.add(a.set(w[4]-.5,w[5]-.5,w[0]-.5).multiplyScalar(4)),r.compose(c,l,a.setScalar(n*(.78+w[4]*.44))),S.setMatrixAt(m,r),N.setXYZW(m,w[5],u.shade,.42+.4*Y((c.y-M)/62,0,1)+w[3]*.02,w[1])}S.count=e,S.instanceMatrix.needsUpdate=!0,N.needsUpdate=!0}function C(o){for(const i of A)d.remove(i.mesh),i.mesh.material.dispose();const e=Math.max(1,...o.fruits.map(i=>i.size),...o.fallen.map(i=>i.size)),n=i=>1.15+1.75*Math.sqrt(i/e),t=(i,c,a,v,h,m)=>{const u=new J(V,$((h?ot:_).clone(),h?.05:1));return u.position.copy(a),d.add(u),{id:i,r:c,at:a,from:v,mesh:u,down:h,hot:0,rhythm:m*.618%1}},r=j(5),l=[0,1,2,3,0,5,6,1,2,0,3,1,2,4];A=o.fruits.slice(0,60).map((i,c)=>{const a=nt[l[c%l.length]],v=.35+c*.618%1*(Math.PI-.7)+(r()-.5)*.3,h=.5+.42*(c*.382%1),m=new y(a[0]+Math.cos(v)*a[3]*h,a[1]-a[4]*.32,a[2]+Math.sin(v)*a[5]*h),u=n(i.size);return t(i.id,u,m.clone().setY(m.y-2.2-u-r()*2.4),m,!1,c)}),o.fallen.slice(0,20).forEach((i,c)=>{const a=n(i.size)*.9,v=.5+c*2.39996,h=13+c*.618%1*20,m=new y(Math.cos(v)*h*1.15,M+a,Math.abs(Math.sin(v))*h*.7+4);A.push(t(i.id,a,m,m,!0,c))})}const D=new y;return{root:d,half:{w:45,h:34},rest:{yaw:0,pitch:.09},tip:[.02,.5],floor:M,sway:.09,intro:3,set(o){L=o,o.leaves!==q&&R(o.leaves);const e=`${o.fruits.map(n=>`${n.id}${n.size}`).join()}|${o.fallen.map(n=>`${n.id}${n.size}`).join()}`;e!==B&&(B=e,C(o))},step(o){if(!L)return;s.value=o.still?3:o.t,z.value=.02+.98*o.grow,p.value=o.still?Number(L.awake):Q(p.value,L.awake?1:0,2,o.dt);const e=P.geometry.attributes.position;let n=0;A.forEach((t,r)=>{const l=L.at===t.id;t.hot=o.still?Number(l):Q(t.hot,l?1:0,6,o.dt);const i=it(o.grow*3.2-2-t.rhythm*.3),c=t.down||o.still?0:Math.sin(o.t*.8+t.rhythm*9)*.07;t.mesh.position.set(t.at.x+c*(t.from.y-t.at.y),t.at.y,t.at.z),t.mesh.scale.setScalar(Math.max(.001,t.r*i*(1+t.hot*.35)));const a=t.mesh.material.uniforms;a.uTint.value.copy(t.down?ot:_).lerp(W,t.hot),a.uHeat.value=yt.lerp(t.down?.02:.8,1.5,t.hot),x.put(r,D.copy(t.mesh.position),t.hot>.5?W:_,t.r*(9+t.hot*9),(t.down?t.hot*.8:.2+t.hot*.6)*i*(.2+.8*p.value)),!t.down&&i>0&&(e.setXYZ(n++,t.from.x,t.from.y,t.from.z),e.setXYZ(n++,t.mesh.position.x,t.mesh.position.y+t.r*i*.9,t.mesh.position.z))});for(let t=A.length;t<x.count;t++)x.put(t,D.set(0,0,0),rt,0,0);x.flush(o),P.geometry.setDrawRange(0,n),e.needsUpdate=!0},*spots(){for(const o of A)yield[o.id,o.mesh.position,o.r]}}}export{Pt as default};
