import{C as B,N as Q,L,b as O,c as w,s as Y,e as P,T as Z,B as tt}from"./StageView-JDpFWRmp.js";import{s as et,a as ot,b as at,c as nt}from"./planet-look-DJrJxQsj.js";import{G as W,M as j,z as rt,i as H,C as st,l as N,y as it,t as lt,B as ut,o as R,a6 as mt,D as ct,h as y,v as dt}from"./UnrealBloomPass-Dkm0-mYW.js";import"./index-Dri5AYNG.js";const I=29,k=9e3,G=new y(-.86,.44,.16).normalize();function wt(){const h=new W,u=new W;h.add(u);const _=et();h.add(_);const z=new j(new rt(1.17,96,64),new H({side:it,transparent:!0,depthWrite:!1,blending:N,uniforms:{uTone:{value:new st},uShow:{value:1},uSun:{value:G}},vertexShader:"varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }",fragmentShader:`
        ${B}
        uniform vec3 uTone; uniform float uShow; uniform vec3 uSun;
        varying vec3 vN; varying vec3 vV;
        void main() {
          vec3 n = normalize(vN);
          float f = clamp(-dot(n, normalize(vV)), 0.0, 1.0);
          float a = pow(f, 3.4) * 4.6;
          float day = smoothstep(-0.35, 0.9, dot(n, uSun));
          float red = smoothstep(0.25, 1.0, n.x);
          gl_FragColor = vec4((mix(uTone, vec3(1.0), 0.25) * day * 0.85 + RED * red * 0.42) * a * uShow, 1.0);
        }
      `}));u.add(z);const v=O(12),$=new Float32Array(k*4),q=new Float32Array(k*2);for(let t=0;t<k;t++)$.set([1.12+v()**1.4*1.55,v()*6.2832,(v()+v()-1)*.5,v()],t*4),q.set([v(),v()],t*2);const m=new lt(new ut().setAttribute("position",new R(new Float32Array(k*3),3)).setAttribute("aD",new R($,4)).setAttribute("aH",new R(q,2)),new H({transparent:!0,depthWrite:!1,blending:N,uniforms:{uTime:{value:0},uFormed:{value:1},uPx:{value:1},uGrow:{value:0}},vertexShader:`
        ${B}
        attribute vec4 aD; attribute vec2 aH;
        uniform float uTime; uniform float uFormed; uniform float uPx; uniform float uGrow;
        varying vec3 vC;
        void main() {
          // Each grain falls in at its own moment; the closest ones first.
          float due = clamp((aD.x - 1.12) / 1.55 * 0.62 + aD.w * 0.30 + 0.04, 0.0, 1.0);
          float in01 = smoothstep(due - 0.10, due + 0.04, uFormed);
          float r = mix(aD.x, 0.96, in01) + (1.0 - uGrow) * (0.8 + aH.x);
          float a = aD.y + uTime * 0.24 / pow(r, 1.5) + in01 * 2.2;
          float band = 0.55 + 0.45 * sin(r * 23.0 + aH.y * 1.6);
          vec3 p = vec3(cos(a) * r, aD.z * 0.14 * (0.3 + r * 0.35), sin(a) * r);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float hot = smoothstep(1.9, 1.05, r);
          vC = mix(mix(EMBER * 1.3, STEEL, step(0.72, aH.x) * 0.7), mix(FLAME, GOLD, aH.y), hot) * (0.75 + 1.5 * hot) * band * (1.0 - in01) * uGrow;
          gl_PointSize = (0.9 + aH.x * aH.x * aH.x * 3.0) * uPx;
          gl_Position = projectionMatrix * mv;
        }
      `,fragmentShader:"varying vec3 vC; void main() { float d = length(gl_PointCoord * 2.0 - 1.0); if (d > 1.0) discard; gl_FragColor = vec4(vC * smoothstep(1.0, 0.2, d), 1.0); }"}));m.frustumCulled=!1,m.rotation.set(.12,0,-.16),u.add(m);const S=new j(new mt(.7,2.75,128,1).rotateX(-Math.PI/2),new H({transparent:!0,depthWrite:!1,side:ct,blending:N,uniforms:{uTime:{value:0},uShow:{value:0}},vertexShader:"varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",fragmentShader:`
        ${B}
        ${Q}
        uniform float uTime; uniform float uShow;
        varying vec3 vP;
        void main() {
          float r = length(vP.xz);
          // Turn back each ring by how far it has gone, so the inner ones run ahead.
          float a = uTime * 0.24 / pow(r, 1.5) + r * 2.4;
          vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * vP.xz;
          float n = fbm(vec3(q * 2.4, r * 7.0)) * fbm(vec3(q * 6.0, r * 16.0 + 3.0)) * 3.4;
          float k = smoothstep(2.7, 0.95, r);
          vec3 c = mix(EMBER * 0.5, mix(RED, GOLD, smoothstep(1.5, 0.9, r)), k) * n * k * k * 1.25;
          gl_FragColor = vec4(c * uShow, 1.0);
        }
      `}));S.rotation.copy(m.rotation),u.add(S);let o=null,r=null,p=null,T=[];const E=new L(8);h.add(E.points);let x=null,F="",V=null,n=-1,A=1;function U(t){o&&u.remove(o.mesh),o?.mesh.material.dispose(),r&&u.remove(r),r?.geometry.dispose(),r?.material.dispose(),o=ot(t.id,!0),o.sun.copy(G),o.mesh.rotation.z=.24,u.add(o.mesh),r=t.ringed?at(t.id,1.42,2.02):null,r&&(r.rotation.set(-Math.PI/2+.16,.24,0),r.material.uniforms.uSun.value=G,u.add(r)),A=t.ringed?.8:1,z.material.uniforms.uTone.value.copy(o.mesh.material.uniforms.uMid.value)}function X(t){p&&o.mesh.remove(p.points);const c=[...t.lights].sort((a,i)=>a.tone-i.tone||i.strength-a.strength),d=O(F.length*131+7),s=[],f=Math.max(1,Math.round(Math.sqrt(c.length)*1.5));for(let a=0;a<f;a++){const i=.86-1.72*(a+.5)/f,e=a*2.39996+d()*.5,l=Math.sqrt(1-i*i);s.push(new y(Math.cos(e)*l,i,Math.sin(e)*l))}const g=new y;T=c.map((a,i)=>{const e=s[i%f],l=Math.floor(i/f),D=l*2.39996+i%f,C=.03+Math.sqrt(l)*.055*(.8+d()*.5);g.set(-e.z,0,e.x).normalize();const K=g.clone().cross(e);return{n:e.clone().addScaledVector(g,Math.cos(D)*C).addScaledVector(K,Math.sin(D)*C).normalize(),id:a.id,tone:a.tone,strength:a.strength,late:d()}}),p=new L(T.length),o.mesh.add(p.points)}const M=new y,b=new y,J=new y;return{root:h,half:{w:46,h:35},rest:{yaw:0,pitch:.2},tip:[-.7,.9],intro:2,set(t){x=t;const c=`${t.id}|${t.ringed}`;c!==F&&(F=c,V=null,n=-1,U(t));const d=t.lights.map(s=>`${s.id}${s.tone}`).join();d!==V&&(V=d,X(t))},step(t){if(!x||!o||!p)return;nt.value=t.t;const c=w(x.formed,0,1);n=n<0||t.still?c:Y(n,c,1.6,t.dt);const d=w((n-.06)/.94,0,1),s=I*A*(.34+.66*P(d))*(.86+.14*P(t.grow));u.scale.setScalar(1),o.mesh.scale.setScalar(s),o.mesh.rotation.y=t.t*.045+.6;const f=o.mesh.material.uniforms;f.uMolten.value=w((1-n)*1.5,0,1),z.scale.setScalar(s),z.material.uniforms.uShow.value=t.grow*(.35+.65*n),r&&(r.scale.setScalar(s),r.material.uniforms.uShow.value=P(t.grow*1.4-.4)*w(n*3-2,0,1)),m.visible=n<.995,m.scale.setScalar(I*A*(.62+.38*n)),S.visible=m.visible,S.scale.copy(m.scale);const g=S.material.uniforms;g.uTime.value=t.t*3,g.uShow.value=P(t.grow)*(1-n)**.8;const a=m.material.uniforms;a.uTime.value=t.t*3,a.uFormed.value=n,a.uGrow.value=P(t.grow),a.uPx.value=t.px,_.material.uniforms.uPx.value=t.px,h.updateWorldMatrix(!0,!0);const i=w(n*2.5-1.5,0,1);T.forEach((e,l)=>{M.copy(e.n).transformDirection(o.mesh.matrixWorld);const D=1-dt.smoothstep(M.dot(G),-.12,.5),C=w(t.grow*2.6-.8-e.late,0,1);p.put(l,b.copy(e.n).multiplyScalar(1.012),Z[e.tone],1.7+e.strength*2.3,(.16+.95*D)*(.45+.55*e.strength)*C*i)}),p.flush(t);for(let e=0;e<E.count;e++){const l=t.t*.32+e*6.2832/Math.max(1,Math.min(8,x.moons));b.set(Math.cos(l)*s*1.3,Math.sin(l)*s*.42,Math.sin(l)*s*1.3),E.put(e,b,tt,7.5,e<x.moons?t.grow:0)}E.flush(t)},*spots(){if(!(!o||n<.9))for(const t of T)M.copy(t.n).applyEuler(o.mesh.rotation),b.copy(M).applyEuler(h.parent?.rotation??h.rotation),b.z>.12&&(yield[t.id,J.copy(M).multiplyScalar(o.mesh.scale.x)])}}}export{wt as default};
