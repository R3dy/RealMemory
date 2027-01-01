import{C as ot,S as nt,L as mt,e as at,c as j,I as pt,B as ft,R as Q,a as Mt,G as st,E as gt,s as it}from"./StageView-BrBBvguu.js";import{G as W,i as rt,j as wt,D as xt,M as yt,_ as bt,Q as ct,$ as zt,a0 as Et,C as St,h as E,a1 as It,v as Tt,B as At,a2 as lt}from"./UnrealBloomPass-Dkm0-mYW.js";import"./index-DxBu2VD-.js";const h=15,y=7.2,Ft=46,N=Math.PI*2/Ft,r=104,z=Math.ceil(r/y*2)+4,Vt=.22,vt=4,Gt={believed:1,doubt:.74,hunch:.5};function Rt(X){const F=[],P=[],$=[],c=new E,V=new E,u=new E;for(let d=0;d<=560;d++){const p=(d/560-.5)*2*r,m=p*N+X;c.set(0,Math.sin(m),Math.cos(m)),V.set(1/(h*N),Math.cos(m),-Math.sin(m)).normalize(),u.crossVectors(V,c).normalize();for(let v=0;v<=20;v++){const M=Math.cos(v/20*Math.PI*2),n=Math.sin(v/20*Math.PI*2),a=2.7*Math.sign(M)*Math.abs(M)**.55,S=.62*Math.sign(n)*Math.abs(n)**.55;F.push(p+u.x*a+c.x*S,c.y*(h+S)+u.y*a,c.z*(h+S)+u.z*a);const g=Math.sign(M)*Math.abs(M)**1.45/2.7,f=Math.sign(n)*Math.abs(n)**1.45/.62,w=Math.hypot(g,f)||1;if(P.push((u.x*g+c.x*f)/w,(u.y*g+c.y*f)/w,(u.z*g+c.z*f)/w),d<560&&v<20){const i=d*21+v;$.push(i,i+20+1,i+1,i+1,i+20+1,i+20+2)}}}return new At().setAttribute("position",new lt(F,3)).setAttribute("normal",new lt(P,3)).setIndex($)}const Ct=`
  uniform vec2 uEnds;
  float seen(float x) {
    float a = smoothstep(${r.toFixed(1)}, ${(r*.42).toFixed(1)}, abs(x));
    return a * a * smoothstep(uEnds.x - 34.0, uEnds.x, x) * smoothstep(uEnds.y + 34.0, uEnds.y, x);
  }
`;function $t(){const X=new W,A=new W;A.rotation.z=.075;const b=new W;A.add(b),X.add(A);const F={value:new wt(-r,r)},P={value:0},$=new rt({side:xt,uniforms:{uEnds:F,uGrow:P},vertexShader:`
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
      ${ot}
      ${nt}
      ${Ct}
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
        float a = seen(vX) * smoothstep(0.0, 0.25, uGrow * 1.3 - abs(vX) / ${r.toFixed(1)});
        gl_FragColor = vec4(mix(PAGE, c, a), 1.0);
      }
    `});for(const e of[0,Math.PI]){const o=new yt(Rt(e),$);o.frustumCulled=!1,b.add(o)}const c=new bt(1,1,6,14);c.translate(0,.5,0);const V=new ct(new Float32Array(z*2*4),4);c.setAttribute("aTint",V);const u=new ct(new Float32Array(z*2*2),2);c.setAttribute("aSize",u);const d=new zt(c,new rt({uniforms:{uEnds:F},vertexShader:`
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
        ${ot}
        ${nt}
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
          float a = smoothstep(${r.toFixed(1)}, ${(r*.42).toFixed(1)}, abs(vX));
          gl_FragColor = vec4(mix(PAGE, c, a * a), 1.0);
        }
      `}),z*2);d.frustumCulled=!1,b.add(d);const p=new mt(z*3+1);b.add(p.points);let m=[],v=new Map,M=0,n=0,a=null,S=-1,g=0,f=0,w=0,i=null,L=!0;const G=new Et,Y=new It,ht=new E(0,1,0),D=new E,R=new E,ut=new E,I=new St,_=new E,H=()=>Math.min(vt,(M-1)/2),k=()=>Math.max(M-1-vt,(M-1)/2);return{root:X,half:{w:33,h:20},rest:{yaw:-.3,pitch:.1},tip:[-.6,.6],sway:.05,intro:2,bloom:.5,set(e){m=e.rungs.map((o,s)=>Object.assign(v.get(o.id)??{at:s,show:0,hot:0},o,{to:s})),v=new Map(m.map(o=>[o.id,o])),M=m.length,L&&(n=k(),a=null),e.at!==i&&(a=e.at?v.get(e.at)?.to??null:null),L&&a!==null&&(n=a+3),m.length&&(L=!1),i=e.at},slide(e){f-=e/y,a=null},step(e){P.value=at(e.grow);const o=i?v.get(i):void 0;if(o&&a!==null&&(a=o.to),f?(n+=f,g=j(f/Math.max(e.dt,.008),-40,40),f=0):a!==null?(n=e.still?a:it(n,a,3.2,e.dt),g=0,!o&&Math.abs(n-a)<.05&&(a=null)):(n+=g*e.dt,g*=Math.exp(-2.2*e.dt),!o&&!e.still&&(n+=S*Vt*e.dt*j(e.t-2,0,1))),n<=H()&&(S=1),n>=k()&&(S=-1),n=j(n,Math.min(H(),k()),Math.max(H(),k())),o){const t=(o.at-n)*y*N,l=Math.PI/2-t+Math.round((w+t-Math.PI/2)/(Math.PI*2))*Math.PI*2;w=e.still?l:it(w,l,3,e.dt)}else e.still||(w-=e.dt*.16);b.rotation.x=-w;const s=e.still?1:1-Math.exp(-4.5*e.dt);let x=0,T=1/0,B=-1/0;for(const t of m){t.at+=(t.to-t.at)*s,t.show+=(1-t.show)*s,t.hot+=((t.id===i?1:0)-t.hot)*s;const l=(t.at-n)*y;if(T=Math.min(T,l),B=Math.max(B,l),Math.abs(l)>r||x>=z)continue;const q=l*N,K=at(e.grow*2.2-.5-Math.abs(l)/r*.7)*t.show,O=j(t.support/6,0,1),Z={believed:.62+.38*O,doubt:.42,hunch:.26}[t.stage]*(o?.5+.5*t.hot:1),J=(h-.4)*Gt[t.stage]*K,dt=(t.lesson?.72:.95)+O*.55+t.hot*.45;for(const C of[1,-1]){const U=x*2+(C<0?1:0);I.copy(C>0?pt:ft),t.stage==="doubt"&&I.copy(Q),t.stage==="hunch"&&I.lerp(Mt,.45);const tt=t.stage==="doubt"?.16*C:0;D.set(tt,Math.sin(q)*C,Math.cos(q)*C).normalize(),R.copy(D).multiplyScalar(h-.4).setX(l+tt*h),Y.setFromUnitVectors(ht,D.negate()),G.compose(R,Y,ut.set(1,1,1)),u.setXY(U,dt*Math.min(1,K*1.4),Math.max(.001,J)),d.setMatrixAt(U,G),V.setXYZW(U,I.r,I.g,I.b,Z*(1+t.hot*.5));const et=Tt.smoothstep(r-Math.abs(l),0,r*.58)**2;p.put(U,R.addScaledVector(D,J),I,7+t.hot*5,Z*et*K*(t.stage==="believed"?.25:.75)),C>0&&p.put(z*2+x,R.set(l,0,0),t.stage==="believed"?st:gt,t.stage==="believed"?10+O*12+t.hot*8:0,et*K*(.55+.45*O)*(o?.45+.55*t.hot:1))}x++}d.count=x*2,d.instanceMatrix.needsUpdate=!0,V.needsUpdate=!0,u.needsUpdate=!0;for(let t=x;t<z;t++)for(const l of[t*2,t*2+1,z*2+t])p.put(l,R.set(0,0,0),Q,0,0);p.put(p.count-1,R.set(o?(o.at-n)*y:0,0,0),o?.stage==="doubt"?Q:st,60,o?o.hot*.22*e.grow:0),p.flush(e),F.value.set(Number.isFinite(T)?T-y:0,Number.isFinite(B)?B+y:0)},*spots(){b.updateMatrix(),A.updateMatrix(),G.multiplyMatrices(A.matrix,b.matrix);const e=i?v.get(i):void 0;if(e){const o=(e.at-n)*y,s=o*N;yield["when",_.set(o+1.6,Math.sin(s)*h*.86,Math.cos(s)*h*.86).applyMatrix4(G)],yield["then",_.set(o+1.6,-Math.sin(s)*h*.62,-Math.cos(s)*h*.62).applyMatrix4(G)]}for(const o of m){const s=(o.at-n)*y;if(Math.abs(s)>r*.8||o.show<.5)continue;const x=s*N;for(const T of[0,.5,-.5,1,-1])yield[o.id,_.set(s,Math.sin(x)*h*T,Math.cos(x)*h*T).applyMatrix4(G)]}}}}export{$t as default};
