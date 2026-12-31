import{m as L,R as _,C as N,N as $,d as Q,L as W,s as V,F as X}from"./StageView-D87G-xHt.js";import{G as R,r as O,a1 as Y,z as q,M as x,Q as Z,a6 as J,X as K,Y as U,h as S,i as B,k as j,l as ee,D as te,j as T,a7 as ae}from"./UnrealBloomPass-JSu2ifsd.js";import"./index-DJ53_deP.js";function ne(t,s,M){const n=Math.min(s-t,M)*.22,o=M/2,y=[[t,-o+n],[t+n,-o],[s-n,-o],[s,-o+n],[s,o-n],[s-n,o],[t+n,o],[t,o-n],[t,-o+n]],A=y.flatMap(([p,v],w)=>w===0||w===y.length-1?[new T(p,v)]:[new T(p,v),new T(p,v+1e-4)]);return new ae(A,128)}const oe=14;function ce(){const t=new R,s=L(11121338,.34,{envMapIntensity:1.7}),M=L(7305344,.38,{envMapIntensity:1.5}),n=L(16396108,.36,{emissive:3802640,envMapIntensity:1.3}),o=new O({color:13620954}),y=new O({color:_.clone().multiplyScalar(1.2)}),A=[{inner:58,outer:64,deep:9,mat:s,axis:"z",speed:.11,start:.5,marks:96},{inner:45,outer:50.5,deep:8,mat:n,axis:"x",speed:-.17,start:.95,marks:0},{inner:33.5,outer:38.5,deep:7,mat:M,axis:"z",speed:.24,start:-.6,marks:60},{inner:23.5,outer:27.5,deep:6,mat:s,axis:"x",speed:-.33,start:.8,marks:0}],p=new Y(1.25,1.25,1,20).rotateZ(Math.PI/2),v=new q(2.3,24,16),w=[];let F=t;A.forEach((e,f)=>{const a=new R;F.add(a);const g=new x(ne(e.inner,e.outer,e.deep),e.mat);if(g.rotation.x=Math.PI/2,a.add(g),e.marks){const c=new Z(new J(.34,1,.3),o,e.marks),l=new K,u=new U;for(let r=0;r<e.marks;r++){const m=r/e.marks*Math.PI*2,C=r%8===0?3:r%4===0?2.1:1.2,D=e.outer-.9-C/2;u.setFromAxisAngle(new S(0,0,1),m-Math.PI/2),l.compose(new S(Math.cos(m)*D,Math.sin(m)*D,e.deep/2+.05),u,new S(1,C,1)),c.setMatrixAt(r,l)}a.add(c)}const i=A[f+1];if(i){const c=e.inner-i.outer;for(const l of[1,-1]){const u=new R,r=new x(p,s);r.scale.x=c+3;const m=new x(v,f===0?y:s);m.position.x=c/2+.4,m.scale.setScalar(f===0?.62:.9),u.add(r,m),u.position.set(i.axis==="x"?l*(i.outer+c/2):0,i.axis==="x"?0:l*(i.outer+c/2),0),u.rotation.z=i.axis==="x"?l>0?0:Math.PI:l*Math.PI/2,a.add(u)}}w.push({g:a,axis:e.axis,speed:e.speed,at:e.start}),F=a});const d={value:1},I={value:0},H={value:0},z=new x(new q(oe,72,48),new B({uniforms:{uHeat:d,uPulse:I,uTime:H},vertexShader:Q,fragmentShader:`
        ${N}
        ${$}
        uniform float uHeat;
        uniform float uPulse;
        uniform float uTime;
        varying vec3 vN;
        varying vec3 vV;
        varying vec3 vP;
        void main() {
          float f = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
          vec3 q = vP * 0.15;
          float swirl = fbm(q + vec3(0.0, uTime * 0.10, uTime * 0.05));
          float n = fbm(q * 1.7 + swirl * 2.4 - vec3(uTime * 0.07));
          float veins = smoothstep(0.52, 0.36, abs(n - 0.48) * 6.0);
          vec3 c = mix(RED * 0.42, FLAME * 1.35, smoothstep(0.38, 0.72, n));
          c = mix(c, GOLD * 1.7, veins * veins * 0.6);
          c *= 0.55 + 0.75 * f + uPulse * 0.75;
          c += FLAME * pow(1.0 - f, 3.0) * 0.9;
          vec3 cold = NIGHT * 0.5 * f + EMBER * veins * 0.05 + GLASS * pow(1.0 - f, 4.0) * 0.12;
          gl_FragColor = vec4(mix(cold, c, uHeat), 1.0);
        }
      `}));t.add(z);const E=new x(new j(150,150),new B({transparent:!0,depthWrite:!1,side:te,blending:ee,uniforms:{uAge:{value:9},uHeat:d},vertexShader:"varying vec2 vAt; void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",fragmentShader:`${N} uniform float uAge; uniform float uHeat; varying vec2 vAt; void main() { float r = length(vAt); float w = 14.0 + uAge * 34.0; float k = exp(-(r - w) * (r - w) / 2.25) + 0.25 * smoothstep(14.0, 0.0, w - r) * step(r, w); gl_FragColor = vec4(RED * k * exp(-uAge * 2.1) * 0.55 * uHeat * step(14.0, r), 1.0); }`}));E.rotation.x=-Math.PI/2,t.add(E);const k=new W(1);t.add(k.points);let P=!0,b=-1,h=9,G=0;return{root:t,half:{w:67,h:67},rest:{yaw:-.42,pitch:.24},tip:[-.6,.9],sway:.22,intro:2,set(e){P=e.running,b!==-1&&e.beat!==b&&e.running&&(h=0),b=e.beat},step(e){h+=e.dt,G=V(G,P?1:0,.9,e.dt),d.value=e.still?Number(P):V(d.value,P?1:0,1.3,e.dt),I.value=Math.exp(-h*2.6)*Math.min(1,h*12),H.value+=e.dt*(.25+.75*d.value),E.material.uniforms.uAge.value=h;const f=(1-e.grow)**2*2.4;w.forEach((a,g)=>{a.at+=a.speed*G*e.dt,a.g.rotation[a.axis]=a.at+(g?f*(g%2?1:-1):0)}),z.scale.setScalar((.25+.75*Math.min(1,e.grow*1.6))*(1+I.value*.035)),k.put(0,new S,X,125,(.33+.3*I.value)*d.value*e.grow),k.flush(e)}}}export{ce as default};
