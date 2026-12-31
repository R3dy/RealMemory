import{C as ct,S as lt,L as zt,G as ht,e as vt,c as K,a as St,T as Tt,R as nt,s as ut}from"./StageView-D87G-xHt.js";import{G as ot,i as dt,j as Et,D as At,M as It,J as kt,K as mt,Q as Ft,s as Vt,B as Mt,o as Gt,T as Pt,l as Rt,X as Xt,C as Nt,h as z,v as ft,Y as Ct,Z as pt}from"./UnrealBloomPass-JSu2ifsd.js";import"./index-DJ53_deP.js";const S=15,b=3.3,Dt=46,P=Math.PI*2/Dt,i=104,U=Math.ceil(i/b*2)+4,$t=.55,wt=9;function Bt(j){const I=[],R=[],L=[],r=new z,k=new z,l=new z;for(let h=0;h<=560;h++){const m=(h/560-.5)*2*i,T=m*P+j;r.set(0,Math.sin(T),Math.cos(T)),k.set(1/(S*P),Math.cos(T),-Math.sin(T)).normalize(),l.crossVectors(k,r).normalize();for(let f=0;f<=20;f++){const p=Math.cos(f/20*Math.PI*2),v=Math.sin(f/20*Math.PI*2),M=2.7*Math.sign(p)*Math.abs(p)**.55,x=.62*Math.sign(v)*Math.abs(v)**.55;I.push(m+l.x*M+r.x*x,r.y*(S+x)+l.y*M,r.z*(S+x)+l.z*M);const a=Math.sign(p)*Math.abs(p)**1.45/2.7,s=Math.sign(v)*Math.abs(v)**1.45/.62,y=Math.hypot(a,s)||1;if(R.push((l.x*a+r.x*s)/y,(l.y*a+r.y*s)/y,(l.z*a+r.z*s)/y),h<560&&f<20){const u=h*21+f;L.push(u,u+20+1,u+1,u+1,u+20+1,u+20+2)}}}return new Mt().setAttribute("position",new pt(I,3)).setAttribute("normal",new pt(R,3)).setIndex(L)}const Kt=`
  uniform vec2 uEnds;
  float seen(float x) {
    float a = smoothstep(${i.toFixed(1)}, ${(i*.42).toFixed(1)}, abs(x));
    return a * a * smoothstep(uEnds.x - 34.0, uEnds.x, x) * smoothstep(uEnds.y + 34.0, uEnds.y, x);
  }
`;function Ot(){const j=new ot,A=new ot;A.rotation.z=.075;const w=new ot;A.add(w),j.add(A);const I={value:new Et(-i,i)},R={value:0},L=new dt({side:At,uniforms:{uEnds:I,uGrow:R},vertexShader:`
      varying vec3 vN; varying vec3 vV; varying float vX; varying vec3 vR;
      void main() {
        vX = position.x;
        vR = vec3(0.0, normalize(position.yz));
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,fragmentShader:`
      ${ct}
      ${lt}
      ${Kt}
      uniform float uGrow;
      varying vec3 vN; varying vec3 vV; varying float vX; varying vec3 vR;
      void main() {
        vec3 n = normalize(vN);
        vec3 v = normalize(vV);
        float f = 1.0 - clamp(abs(dot(n, v)), 0.0, 1.0);
        vec3 m = min(studio(reflect(-v, n), 0.16), vec3(1.5));
        vec3 c = NIGHT * 0.12 + m * (0.17 + 0.60 * pow(f, 3.0));
        c += RED * pow(f, 2.4) * smoothstep(-0.5, 0.9, n.x) * 0.95;
        c += RED * 0.035 * (0.4 + 0.6 * f);
        float a = seen(vX) * smoothstep(0.0, 0.25, uGrow * 1.3 - abs(vX) / ${i.toFixed(1)});
        gl_FragColor = vec4(mix(PAGE, c, a), 1.0);
      }
    `});for(const e of[0,Math.PI]){const o=new It(Bt(e),L);o.frustumCulled=!1,w.add(o)}const r=new kt(1,1,6,14);r.translate(0,.5,0);const k=new mt(new Float32Array(U*2*4),4);r.setAttribute("aTint",k);const l=new mt(new Float32Array(U*2*2),2);r.setAttribute("aSize",l);const h=new Ft(r,new dt({uniforms:{uEnds:I},vertexShader:`
        attribute vec4 aTint;
        attribute vec2 aSize;
        varying vec3 vN; varying vec3 vV; varying vec4 vTint; varying float vX; varying float vK;
        void main() {
          vTint = aTint;
          vK = clamp(position.y, 0.0, 1.0);
          // The round ends keep their shape, however long the rod is.
          vec3 at = vec3(position.x * aSize.x, vK * aSize.y + (position.y - vK) * aSize.x, position.z * aSize.x);
          vec4 p = instanceMatrix * vec4(at, 1.0);
          vX = p.x;
          vec4 mv = modelViewMatrix * p;
          vN = normalize(normalMatrix * (mat3(instanceMatrix) * normal));
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,fragmentShader:`
        ${ct}
        ${lt}
        uniform vec2 uEnds;
        varying vec3 vN; varying vec3 vV; varying vec4 vTint; varying float vX; varying float vK;
        void main() {
          vec3 n = normalize(vN);
          vec3 v = normalize(vV);
          float f = clamp(dot(n, v), 0.0, 1.0);
          // Coloured glass with a light that gets stronger toward the tip.
          vec3 m = min(studio(reflect(-v, n), 0.05), 1.6) * (0.04 + 0.7 * pow(1.0 - f, 4.0));
          float k = vK * vK;
          float core = f * f * f;
          vec3 c = vTint.rgb * (0.07 + (0.16 + 1.25 * k) * vTint.a) * (0.25 + 0.75 * f);
          c += mix(vTint.rgb, vec3(1.0), 0.45) * core * k * k * vTint.a * 1.15;
          c += m;
          float a = smoothstep(${i.toFixed(1)}, ${(i*.42).toFixed(1)}, abs(vX));
          gl_FragColor = vec4(mix(PAGE, c, a * a), 1.0);
        }
      `}),U*2);h.frustumCulled=!1,w.add(h);const m=new zt(U*2+1);w.add(m.points);const T=16,f=40,p=new Vt(new Mt().setAttribute("position",new Gt(new Float32Array(T*f*6),3)),new Pt({color:ht,transparent:!0,opacity:0,depthWrite:!1,blending:Rt}));p.frustumCulled=!1,w.add(p);let v=[],M=new Map,x=0,a=0,s=null,y=-1,u=0,X=0,N=0,F=null,Q=[],at=null,O=!0;const Y=new Xt,st=new Ct,gt=new z(0,1,0),_=new z,C=new z,xt=new z,D=new Nt,yt=new z,J=()=>Math.min(wt,(x-1)/2),H=()=>Math.max(x-1-wt,(x-1)/2);return{root:j,half:{w:41,h:21},rest:{yaw:-.3,pitch:.1},tip:[-.6,.6],sway:.05,intro:2,bloom:.5,set(e){const o=e.rungs.map((n,V)=>M.get(n.id)??{...n,at:V,to:V,show:0,want:1,hot:0,link:0});e.rungs.forEach((n,V)=>Object.assign(o[V],{tone:n.tone,strength:n.strength,archived:n.archived})),v=o,M=new Map(v.map(n=>[n.id,n]));let d=0;for(const n of v)n.want=!e.lit||e.lit.has(n.id)?1:0,n.to=n.want?d++:d-.5,O&&(n.at=n.to);x=d,(O||e.lit!==at)&&(s=H(),y=-1,O&&(a=s)),e.at!==F&&e.at&&(s=M.get(e.at)?.to??s),e.at!==F&&!e.at&&(s=null),v.length&&(O=!1),at=e.lit,F=e.at,Q=e.linked},slide(e){X-=e/b,s=null},step(e){R.value=vt(e.grow);const o=F?M.get(F):void 0;if(o&&s!==null&&(s=o.to),X?(a+=X,u=K(X/Math.max(e.dt,.008),-40,40),X=0):s!==null?(a=e.still?s:ut(a,s,3.2,e.dt),u=0,!o&&Math.abs(a-s)<.05&&(s=null)):(a+=u*e.dt,u*=Math.exp(-2.2*e.dt),!o&&!e.still&&(a+=y*$t*e.dt*K(e.t-2,0,1))),a<=J()&&(y=1),a>=H()&&(y=-1),a=K(a,Math.min(J(),H()),Math.max(J(),H())),o){const t=(o.at-a)*b*P,c=Math.PI/2-t+Math.round((N+t-Math.PI/2)/Math.PI)*Math.PI;N=e.still?c:ut(N,c,3,e.dt)}else e.still||(N-=e.dt*.16);w.rotation.x=-N;const d=e.still?1:1-Math.exp(-4.5*e.dt);let n=0;const V=new Set(Q);let W=1/0,Z=-1/0;for(const t of v){t.at+=(t.to-t.at)*d,t.show+=(t.want-t.show)*d,t.hot+=((t.id===F?1:0)-t.hot)*d,t.link+=((V.has(t.id)?1:0)-t.link)*d;const c=(t.at-a)*b;if(t.want&&(W=Math.min(W,c),Z=Math.max(Z,c)),Math.abs(c)>i||t.show<.01||n>=U)continue;const G=c*P,$=vt(e.grow*2.2-.5-Math.abs(c)/i*.7),tt=o?1-.62*(1-Math.max(t.hot,t.link)):1,E=t.archived?.1:(.35+.65*t.strength)*tt,et=(S-1.6)*K(t.archived?.18:.16+.84*t.strength,0,1),B=ft.lerp(et,S-.4,t.hot)*t.show*$,q=(.62+.28*t.strength)*t.show*(1+t.hot*.9);D.copy(t.archived?St:Tt[t.tone]).lerp(ht,t.link*.8).lerp(nt,t.hot);for(const g of[1,-1]){_.set(0,Math.sin(G)*g,Math.cos(G)*g),C.copy(_).multiplyScalar(S-.4).setX(c),st.setFromUnitVectors(gt,_.negate()),Y.compose(C,st,xt.set(1,1,1)),l.setXY(n*2+(g<0?1:0),q,Math.max(.001,B)),h.setMatrixAt(n*2+(g<0?1:0),Y),k.setXYZW(n*2+(g<0?1:0),D.r,D.g,D.b,E*(1+t.hot*1.4));const bt=ft.smoothstep(i-Math.abs(c),0,i*.58)**2;m.put(n*2+(g<0?1:0),C.addScaledVector(_,B),D,5+t.strength*6+t.hot*8,E*bt*t.show*$*.8)}n++}h.count=n*2,h.instanceMatrix.needsUpdate=!0,k.needsUpdate=!0,l.needsUpdate=!0;for(let t=n*2;t<m.count;t++)m.put(t,C.set(0,0,0),nt,0,0);o&&m.put(m.count-1,C.set((o.at-a)*b,0,0),nt,34,o.hot*.9),m.flush(e),I.value.set(Number.isFinite(W)?W:0,Number.isFinite(Z)?Z:0);const it=p.geometry.attributes.position;let rt=0;if(o){const t=(o.at-a)*b;for(const c of Q.slice(0,T)){const G=M.get(c);if(!G||G.show<.5)continue;const $=K((G.at-a)*b,-i*1.2,i*1.2),tt=4+Math.min(12,Math.abs($-t)*.18);for(let E=0;E<f;E++)for(const et of[E,E+1]){const B=et/f,q=Math.sin(B*Math.PI)*tt,g=t*P;it.setXYZ(rt++,t+($-t)*B,Math.sin(g)*q,Math.cos(g)*q)}}p.material.opacity=o.hot*.75}p.geometry.setDrawRange(0,rt),it.needsUpdate=!0},*spots(){w.updateMatrix(),A.updateMatrix(),Y.multiplyMatrices(A.matrix,w.matrix);for(const e of v){const o=(e.at-a)*b;if(Math.abs(o)>i*.8||e.show<.5)continue;const d=o*P;for(const n of[0,.5,-.5,1,-1])yield[e.id,yt.set(o,Math.sin(d)*S*n,Math.cos(d)*S*n).applyMatrix4(Y)]}}}}export{Ot as default};
