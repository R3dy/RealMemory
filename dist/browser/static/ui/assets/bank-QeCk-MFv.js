import{C as at,S as ht,m as ot,R as V,L as gt,G as C,a as pt,T as nt,e as wt,c as it,s as yt}from"./StageView-Dmpc45cr.js";import{B as j}from"./index-CvGWG7ic.js";import{G as H,J as At,K as xt,Q as st,M as $,i as rt,T as lt,r as Mt,C as ct,s as Tt,B as bt,o as kt,X as St,l as Ft,Y as X,h as zt,Z as Gt,j as Y}from"./UnrealBloomPass-Dkm0-mYW.js";const d=12,ut=11,w=d+ut,z=30,G=1.5,Lt=.86,vt=14,I=36;function Ot(){const T=new H,L=new H;T.add(L);const f={uGrow:{value:0},uHigh:{value:10},uThick:{value:.4},uFar:{value:200},uTime:{value:0}},Z=new At(1,1,1).translate(.5,0,0),y=new xt;y.index=Z.index,y.attributes={...Z.attributes};const P=new st(new Float32Array(j*4),4),_=new st(new Float32Array(j*4),4);y.setAttribute("aAt",P).setAttribute("aTint",_),y.instanceCount=0;const K=new $(y,new rt({uniforms:f,vertexShader:`
        attribute vec4 aAt; // angle, height, how far out, open
        attribute vec4 aTint; // colour, light
        uniform float uGrow; uniform float uHigh; uniform float uThick;
        varying vec3 vN; varying vec3 vV; varying vec4 vTint; varying vec3 vAt; varying vec3 vFace; varying float vOpen; varying float vDeep; varying float vSeed;
        void main() {
          float s = sin(aAt.x), c = cos(aAt.x);
          vec3 dir = vec3(s, 0.0, c), side = vec3(c, 0.0, -s);
          // They come out of the core one after the other.
          float built = smoothstep(0.0, 0.35, uGrow * 1.35 - fract(aAt.x / 6.2832) * 0.75 - 0.2);
          float r = ${d.toFixed(1)} + aAt.z + position.x * ${ut.toFixed(1)} - (1.0 - built) * 7.0;
          vec3 p = dir * r + side * position.z * uThick * (1.0 + aAt.w * 0.9) + vec3(0.0, aAt.y + position.y * uHigh, 0.0);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          vN = normalize(normalMatrix * (dir * normal.x + side * normal.z + vec3(0.0, normal.y, 0.0)));
          vV = normalize(-mv.xyz);
          vTint = vec4(aTint.rgb, aTint.a * built);
          vAt = vec3(position.x, position.y, position.z);
          vFace = normal;
          vOpen = aAt.w;
          vDeep = -mv.z;
          vSeed = aAt.x * 57.3 + aAt.y;
          gl_Position = projectionMatrix * mv;
        }
      `,fragmentShader:`
        ${at}
        ${ht}
        uniform float uFar;
        varying vec3 vN; varying vec3 vV; varying vec4 vTint; varying vec3 vAt; varying vec3 vFace; varying float vOpen; varying float vDeep; varying float vSeed;
        float rnd(float x) { return fract(sin(x * 12.9898) * 43758.5453); }
        void main() {
          vec3 n = normalize(vN), v = normalize(vV);
          float f = 1.0 - clamp(dot(n, v), 0.0, 1.0);
          float k = vAt.x;
          vec3 lamps = min(studio(reflect(-v, n), 0.03), 1.6);
          vec3 c = NIGHT * 0.25 + lamps * vec3(0.55, 1.0, 1.0) * (0.03 + 0.42 * pow(f, 3.0));
          // Light goes in at the core and comes out at the edge, the way it does in acrylic.
          float edge = step(0.5, vFace.x);
          float rim = max(smoothstep(0.455, 0.5, abs(vAt.y)), smoothstep(0.965, 1.0, k));
          c += vTint.rgb * vTint.a * (pow(k, 4.0) * 0.40 + rim * 0.62 * k * k);
          c += RED * pow(1.0 - k, 4.0) * 0.22;
          // Lines of writing on the glass. They are read on the open one.
          float row = (0.5 - vAt.y) * 9.0;
          float line = step(0.30, fract(row)) * step(fract(row), 0.62) * step(0.8, row) * step(row, 7.9);
          float ends = step(0.13, k) * step(k, 0.52 + 0.36 * rnd(floor(row) + floor(vSeed)));
          c += mix(vTint.rgb, vec3(1.0), 0.55) * line * ends * abs(vFace.z) * (0.03 + 0.42 * vOpen) * vTint.a;
          c = mix(c, vTint.rgb * vTint.a * 1.7 + vec3(1.0) * vTint.a * 0.10 + lamps * 0.2, edge);
          // The far side of the drum sinks into the dark.
          float near = smoothstep(uFar + 22.0, uFar - 20.0, vDeep);
          gl_FragColor = vec4(mix(PAGE, c, 0.16 + 0.84 * near), 1.0);
        }
      `}));K.frustumCulled=!1,L.add(K);const D=ot(8226446,.24),W=ot(2501682,.34),J=new $(new lt(d-2.6,d-2.6,z+4,64,1,!0),new rt({uniforms:f,vertexShader:"varying vec3 vN; varying vec3 vV; varying vec2 vU; void main() { vU = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }",fragmentShader:`
        ${at}
        uniform float uGrow; uniform float uTime;
        varying vec3 vN; varying vec3 vV; varying vec2 vU;
        void main() {
          float f = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
          float band = 0.65 + 0.35 * sin(vU.y * 26.0 - uTime * 0.7);
          float rib = smoothstep(0.12, 0.3, abs(fract(vU.x * 24.0) - 0.5));
          gl_FragColor = vec4((RED * (0.22 + 0.9 * f * f) * band + FLAME * 0.35 * pow(f, 6.0)) * mix(0.25, 1.0, rib) * uGrow, 1.0);
        }
      `}));T.add(J);const A=(t,o,n)=>new Gt([[t,0],[o-.5,0],[o,.5],[o,n-.5],[o-.5,n],[t,n],[t,0]].flatMap(([a,i],l)=>l?[new Y(a,i),new Y(a,i+1e-4)]:[new Y(a,i)]),128),dt=new Mt({color:new ct(V).multiplyScalar(.9)}),U=new H;T.add(U);const mt=(t,o)=>{for(const i of U.children)i.geometry.dispose();U.clear();const n=(i,l,h)=>{const c=new $(i,l);c.position.y=h,U.add(c)},a=(t*o+(t-1)*G)/2;n(A(4,w+1.6,2),W,-a-2.6),n(A(w+.4,w+2.4,.9),D,-a-1.6),n(A(5.5,d+1.6,1.8),W,a+.8),n(A(d+.4,d+2.3,.8),D,a+1),n(new lt(5.6,5.6,.6,48),dt,a+2.2),n(A(5.2,6.4,1.2),D,a+2);for(let i=1;i<t;i++)n(A(d-1,d+3.4,.7),D,-a+i*(o+G)-G/2-.35);return J.scale.y=(a*2+3)/(z+4),a},v=new gt(27);T.add(v.points);const b=new Tt(new bt().setAttribute("position",new kt(new Float32Array(vt*I*6),3)),new St({color:C,transparent:!0,opacity:0,depthWrite:!1,blending:Ft}));b.frustumCulled=!1,L.add(b);let k=[],x=new Map,u=null,Q=new Set,R=z/2,q="",r=0,M=null,E=0,S=0;const F=new zt,O=new ct,ft=t=>r+Math.atan2(Math.sin(t-r),Math.cos(t-r)),N=(t,o=0)=>F.set(Math.sin(t.a)*(w+t.out+o),t.y,Math.cos(t.a)*(w+t.out+o));return{root:T,half:{w:35,h:23},rest:{yaw:0,pitch:.36},tip:[.02,1.1],floor:-z/2-4,sway:.05,intro:2.2,bloom:.5,set(t){const o=t.plates.slice(-j),n=o.length,a=n<=90?1:n<=260?2:n<=620?3:n<=1e3?4:5,i=Math.max(1,Math.ceil(n/a)),l=a===1?22:(z-(a-1)*G)/a,h=`${a}`;h!==q&&(R=mt(a,l),q=h),f.uHigh.value=l,f.uThick.value=it(Math.PI*2*d/i*.55,.14,1.5);const c=x;if(k=o.map((e,s)=>{const m={a:s%i/i*Math.PI*2,y:-R+l/2+Math.floor(s/i)*(l+G),tone:e.tone,strength:e.strength,archived:e.archived},g=c.get(e.id);return g?Object.assign(g,m):{id:e.id,out:0,lit:0,hot:0,link:0,...m}}),x=new Map(k.map(e=>[e.id,e])),t.at&&(t.at!==u?.at||!c.size)){const e=x.get(t.at);e&&(M=Lt-e.a),e&&!u?.at&&(r=M-1.2)}Q=new Set(t.linked),u=t,y.instanceCount=k.length},slide(t){S+=t/w,M=null},step(t){f.uTime.value=t.still?0:t.t,f.uGrow.value=t.grow,f.uFar.value=t.camera.position.z,S?(r+=S,E=it(S/Math.max(t.dt,.008),-5,5),S=0):M!==null?(r=t.still?M:yt(r,ft(M),3,t.dt),E=0):(r+=E*t.dt,E*=Math.exp(-1.6*t.dt)),L.rotation.y=r;const o=t.still?1:1-Math.exp(-6*t.dt),n=u?.lit??null;k.forEach((e,s)=>{const m=!n||n.has(e.id),g=e.id===u.at?1:0,p=Q.has(e.id)?1:0;e.hot+=(g-e.hot)*o,e.link+=(p-e.link)*o,e.out+=((g?11:p?4.5:e.archived&&!n?-4:n&&m?4:n?-1.5:0)-e.out)*o,e.lit+=((m?e.archived?.1:.22+.78*e.strength:.05)-e.lit)*o,P.setXYZW(s,e.a,e.y,e.out,e.hot),O.copy(e.archived?pt:nt[e.tone]).lerp(C,e.link*.7),_.setXYZW(s,O.r,O.g,O.b,e.lit+e.hot*.7+e.link*.4)}),P.needsUpdate=_.needsUpdate=!0,v.put(0,F.set(0,R+1,0),V,0,0),v.put(1,F.set(0,0,0),V,92,.16*t.grow);const a=u?.at?x.get(u.at):void 0,i=e=>e.applyAxisAngle(X.DEFAULT_UP,r);a?v.put(2,i(N(a,.4)),nt[a.tone],30,.16*a.hot*t.grow):v.put(2,F.set(0,0,0),V,0,0);const l=b.geometry.attributes.position;let h=0,c=3;if(a)for(const e of u.linked.slice(0,vt)){const s=x.get(e);if(!s||s===a)continue;const m=Math.atan2(Math.sin(s.a-a.a),Math.cos(s.a-a.a)),g=2.5+Math.abs(m)*2.4;for(let p=0;p<I;p++)for(const B of[p/I,(p+1)/I]){const tt=a.a+m*B,et=w+a.out+(s.out-a.out)*B+Math.sin(B*Math.PI)*g;l.setXYZ(h++,Math.sin(tt)*et,a.y+(s.y-a.y)*B,Math.cos(tt)*et)}c<v.count&&v.put(c++,i(N(s,.3)),C,9,.7*s.link*t.grow)}for(;c<v.count;c++)v.put(c,F.set(0,0,0),C,0,0);b.material.opacity=(a?.hot??0)*.7*wt(t.grow),b.geometry.setDrawRange(0,h),l.needsUpdate=!0,v.flush(t)},*spots(){const t=u?.at?x.get(u.at):void 0;t&&(yield[t.id,N(t,1).applyAxisAngle(X.DEFAULT_UP,r),2]);for(const o of k)o===t||Math.cos(o.a+r)<.05||(yield[o.id,N(o).applyAxisAngle(X.DEFAULT_UP,r),.4])}}}export{Ot as default};
