import{s as B,e as $,l as F,c as H,T as U,L as j,R as _,G as Q,C as Y,S as K,N as X,b as q,f as Z}from"./StageView-D87G-xHt.js";import{G as J,h as l,C as T,X as W,Q as tt,Y as R,K as et,M as ot,B as nt,Z as x,i as at}from"./UnrealBloomPass-JSu2ifsd.js";import"./index-DJ53_deP.js";function D(u,a=6){const w=q(u),y=[],i=[],k=w()*6;for(let n=0;n<a;n++){const t=k+(n+(w()-.5)*.34)/a*Math.PI*2,e=.135*(.86+w()*.3);y.push(new l(Math.cos(t)*e*.8,0,Math.sin(t)*e*.8)),i.push(new l(Math.cos(t)*e,.68+w()*.12,Math.sin(t)*e))}const N=new l((w()-.5)*.09,1,(w()-.5)*.09),A=[],m=[],E=(...n)=>n.forEach(([t,e])=>(A.push(t.x,t.y,t.z),m.push(...e)));for(let n=0;n<a;n++){const t=(n+1)%a;E([y[n],[0,0]],[i[n],[0,1]],[i[t],[1,1]]),E([y[n],[0,0]],[i[t],[1,1]],[y[t],[1,0]]),E([i[n],[0,0]],[N,[.5,1]],[i[t],[1,0]])}const S=new nt;return S.setAttribute("position",new x(A,3)),S.setAttribute("uv",new x(m,2)),S.computeVertexNormals(),S}const V={value:0};function I(u=!1){return new at({defines:u?{SHARD:1}:{},uniforms:{uTint:{value:new T},uGlow:{value:1},uCrack:{value:0},uSize:{value:50},uPick:{value:0},uTime:V,uClear:{value:0}},vertexShader:`
      varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec2 vE; varying float vFace;
      #ifdef USE_INSTANCING
      varying vec3 vTint;
      attribute vec3 aTint;
      #endif
      void main() {
        vE = uv;
        vFace = fract(sin(dot(normal, vec3(12.9898, 78.233, 37.719))) * 43.7585);
        vP = position;
        vec4 p = vec4(position, 1.0);
        vec3 n = normal;
        #ifdef USE_INSTANCING
        p = instanceMatrix * p;
        n = mat3(instanceMatrix) * n;
        vTint = aTint;
        #endif
        vec4 mv = modelViewMatrix * p;
        vN = normalize(normalMatrix * n);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,fragmentShader:`
      ${Y}
      ${K}
      ${X}
      uniform vec3 uTint;
      uniform float uGlow;
      uniform float uCrack;
      uniform float uSize;
      uniform float uPick;
      uniform float uClear;
      uniform float uTime;
      varying vec3 vN; varying vec3 vV; varying vec3 vP; varying vec2 vE; varying float vFace;
      #ifdef SHARD
      varying vec3 vTint;
      #endif
      void main() {
        vec3 tint = uTint;
        #ifdef SHARD
        tint = vTint;
        #endif
        vec3 n = normalize(vN);
        vec3 v = normalize(vV);
        float f = 1.0 - clamp(dot(n, v), 0.0, 1.0);
        float up = clamp(vP.y, 0.0, 1.0);
        // The lamps on the face, and the lamps bent through the stone.
        vec3 lamps = min(studio(reflect(-v, n), 0.02), 2.2) * (0.10 + 0.75 * pow(f, 4.0));
        vec3 bent = refract(-v, n, 0.62);
        vec3 deep = min(studio(normalize(bent + vec3(0.25, -0.1, 0.0) * sin(vP.y * 7.0)), 0.16), 1.4);
        vec3 far = min(studio(normalize(bent * vec3(-1.0, 1.0, 1.0)), 0.22), 1.4);
        float veil = fbm(vP * vec3(26.0, 9.0, 26.0) * (uSize / 50.0) + 3.0);
        // Every face lets another amount through, so the stone looks cut and not poured.
        float cut = 0.30 + 1.15 * vFace * vFace;
        vec3 c = tint * (deep * 0.52 + far * 0.34) * (0.25 + 1.0 * veil) * cut;
        // Light that comes up from the root.
        c += tint * uGlow * (pow(1.0 - up, 2.8) * 1.35 + 0.035) * (0.35 + 1.0 * veil) * (0.55 + 0.6 * vFace);
        c += tint * pow(f, 2.6) * 0.34 * (0.4 + 0.6 * up);
        #ifdef SHARD
        c += lamps * tint * 0.55;
        #else
        c += lamps * mix(vec3(1.0), tint + 0.35, 0.35) * 1.15;
        #endif
        // Rims.
        vec2 w = fwidth(vE) * 1.3;
        float rim = 1.0 - min(smoothstep(0.0, w.x, min(vE.x, 1.0 - vE.x)), smoothstep(0.0, w.y, 1.0 - vE.y));
        #ifdef SHARD
        c += tint * 0.30 * rim * up;
        #else
        c += (tint * 0.85 + BONE * 0.12) * rim * (0.25 + 0.75 * up);
        #endif
        if (uCrack > 0.0) {
          float q = abs(fbm(vP * vec3(15.0, 5.5, 15.0) + 7.0) - 0.48);
          float crack = smoothstep(0.020, 0.004, q);
          c *= 1.0 - 0.55 * uCrack;
          c = mix(c, vec3(0.0015), smoothstep(0.055, 0.0, q) * 0.8 * uCrack);
          c += FLAME * crack * uCrack * (0.55 + 0.25 * sin(uTime * 0.9)) * smoothstep(0.95, 0.2, up);
        }
        c += (tint + 0.2) * uPick * (0.10 + 0.5 * pow(f, 2.0));
        c = mix(c, c * (0.75 + 0.5 * f), uClear);
        gl_FragColor = vec4(c, 1.0);
      }
    `})}const st={believed:{color:new T(16719679),tall:82,glow:1.3,crack:0},lesson:{color:new T(16753183),tall:46,glow:.95,crack:0},doubt:{color:new T(10825791),tall:52,glow:.35,crack:1},hunch:{color:new T(10474738),tall:34,glow:.35,crack:0}},C=-40,it=240;function ut(){const u=new J;let a=null;const w=D(11,5),y=I(!0);y.uniforms.uSize.value=8,y.uniforms.uGlow.value=.34;let i=[],k=null,N=null,A="",m=null;function E(t){a&&(u.remove(a),a.geometry.dispose(),a.dispose(),a=null);const e=Math.min(1600,Math.max(it,t.ground.length)),h=w.clone(),r=new Float32Array(e*3),o=new T,s=q(e+5),M=new W,b=new R;a=new tt(h,y,e),a.frustumCulled=!1;const G=[...t.ground].sort((c,v)=>v.strength-c.strength).slice(0,e),d=60;for(let c=0;c<e;c++){const v=G[c]??{strength:.3,tone:null},f=Math.sqrt((c+.5)/e),p=c*2.39996,g=(s()-.5)*5,P=new l(Math.cos(p)*(f*d+g),C-.5,Math.sin(p)*(f*d+g)*.86),z=F(4,17,v.strength)*(1.5-1.05*f)*(.45+s()**2*1.25)*H(Math.sqrt(500/e),.6,1.5),L=new l(Math.cos(p)*f*.95+(s()-.5)*.5,1,Math.sin(p)*f*.95+(s()-.5)*.5).normalize();b.setFromUnitVectors(new l(0,1,0),L).multiply(new R().setFromAxisAngle(new l(0,1,0),s()*6));const O=Math.max(z,4)*(1.6+s()*1.3);a.setMatrixAt(c,M.compose(P,b,new l(O,z,O))),v.tone===null?o.setRGB(.055,.06,.07):o.copy(U[v.tone]).multiplyScalar(F(.1,1.15,v.strength**1.4)*(1.15-.6*f)),o.toArray(r,c*3)}h.setAttribute("aTint",new et(r,3)),u.add(a)}function S(t){for(const o of i)u.remove(o.mesh),o.mesh.geometry.dispose(),o.mesh.material.dispose();m&&(u.remove(m.points),Z(m.points));const e=o=>o.stage==="believed"?Number(o.lesson):o.stage==="doubt"?2:3,h=[...t.rules].sort((o,s)=>e(o)-e(s)||s.support-o.support||o.id.localeCompare(s.id)).slice(0,60),r={believed:0,doubt:0,hunch:0};i=h.map((o,s)=>{const M=st[o.stage==="believed"&&o.lesson?"lesson":o.stage];let b=0;for(const z of o.id)b=b*31+z.charCodeAt(0)|0;const G=q(b),d=r[o.stage]++,c=M.tall*(.86+Math.min(1,o.support/12)*.26)*(o.stage==="believed"?Math.max(.55,1-d*.06):.9+G()*.2),v=s===0?0:o.stage==="believed"?s*2.39996+.7:o.stage==="doubt"?2.2+d*2.39996:.95+d*2.39996,f=s===0?0:o.stage==="believed"?12+5.4*Math.sqrt(d):o.stage==="doubt"?30+4*Math.sqrt(d):40+4*Math.sqrt(d),p=I();p.uniforms.uTint.value=M.color,p.uniforms.uGlow.value=M.glow,p.uniforms.uCrack.value=M.crack,p.uniforms.uSize.value=c,p.uniforms.uClear.value=o.stage==="hunch"?1:0;const g=new ot(D(b),p);g.position.set(Math.cos(v)*f,C-1.5,Math.sin(v)*f*.8),g.quaternion.setFromUnitVectors(new l(0,1,0),new l(Math.cos(v)*f*.017+(s===0?.05:0),1,Math.sin(v)*f*.017).normalize()),u.add(g);const P=new l(0,c*.62,0).applyQuaternion(g.quaternion).add(g.position);return{id:o.id,mesh:g,tall:c,tip:P,pick:0,delay:s/h.length*.34,glow:M.glow}}),m=new j(i.length+1),u.add(m.points)}const n=new l;return{root:u,half:{w:62,h:49},rest:{yaw:.3,pitch:.2},tip:[.03,.85],spin:.05,floor:C,intro:2.2,set(t){k=t;const e=t.ground.map(r=>r.id).join();e!==N&&(N=e,E(t));const h=t.rules.map(r=>`${r.id}${r.stage}${r.support}`).join();h!==A&&(A=h,S(t))},step(t){V.value=t.t,i.forEach((e,h)=>{e.pick=t.still?+(k?.at===e.id):B(e.pick,k?.at===e.id?1:0,5,t.dt);const r=e.mesh.material.uniforms;r.uPick.value=e.pick;const o=$((t.grow*1.55-.3-e.delay)/.9);e.mesh.scale.set(e.tall*F(.6,1,o),Math.max(.001,e.tall*o),e.tall*F(.6,1,o)),m?.put(h,n.copy(e.mesh.position).setY(C+5),_,60,e.glow>1?.3*o:0)}),a&&a.scale.set(1,1,1),m?.put(i.length,n.set(0,C+3,0),Q,150,.05*t.grow),m?.flush(t)},*spots(){for(const t of i)yield[t.id,t.tip]},focus(){const t=i.find(e=>e.id===k?.at);return t?{at:n.copy(t.mesh.position).setY(C+t.tall*.5).multiplyScalar(.55),zoom:1.22}:null}}}export{ut as default};
