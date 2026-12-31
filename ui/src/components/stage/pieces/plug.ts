import * as THREE from 'three';
import { COLORS } from '../glsl';
import { BONE, clamp, GOLD, lerp, Lights, metal, RED, smooth, type Frame, type Piece } from '../kit';
import type { PlugData } from '../types';

/**
 * Connect: one agent's plug, its name on the grip, and the brain's socket. It
 * is in and lit while the agent is connected. While it is not, the plug hangs
 * in front of a dark socket. Pulled by the user, it hangs down from its cable. The
 * small plugs around the socket are the other agents connected right now.
 */

const lathe = (points: [number, number][], n = 96) => new THREE.LatheGeometry(points.flatMap(([r, x], i) => (i ? [new THREE.Vector2(r, x), new THREE.Vector2(r, x + 1e-4)] : [new THREE.Vector2(r, x)])), n).rotateZ(-Math.PI / 2);

/** A cable that carries light when something runs through it. */
function cable(path: THREE.Curve<THREE.Vector3>, radius: number): { mesh: THREE.Mesh; on: { value: number }; t: { value: number } } {
  const on = { value: 0 };
  const t = { value: 0 };
  const m = metal(0x20262c, 0.38, { metalness: 0.7 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uOn: on, uT: t });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vWire;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWire = uv;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${COLORS}\nvarying vec2 vWire; uniform float uOn; uniform float uT;`)
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `
        // Braided skin, and a slow train of light under it.
        float braid = sin(vWire.x * 420.0 + vWire.y * 50.0) * sin(vWire.x * 420.0 - vWire.y * 50.0);
        diffuseColor.rgb *= 0.75 + 0.45 * smoothstep(-0.2, 0.7, braid);
        float run = fract(vWire.x * 1.5 - uT * 0.22);
        float glow = exp(-(run - 0.5) * (run - 0.5) * 36.0);
        totalEmissiveRadiance += (RED * 0.12 + (RED * 1.5 + GOLD * 0.30) * glow) * uOn * (0.35 + 0.65 * smoothstep(0.7, -0.4, braid));
        `,
      );
  };
  return { mesh: new THREE.Mesh(new THREE.TubeGeometry(path, 120, radius, 20), m), on, t };
}

const SOCKET = 46;
/** How far out of the socket the plug hangs at reach 0. */
const TRAVEL = 64;
/** Reach of a plug the user pulled: further out, its nose down. */
const PULLED = -0.07;
const GRIP = { from: -37, to: -6, r: 24.4 };

/** The agent's name, engraved on the side of the grip. */
function engraving(): { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>; write(name: string): void } {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 640;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const long = GRIP.to - GRIP.from - 1;
  const g = new THREE.PlaneGeometry(long, (long * canvas.height) / canvas.width, 1, 32);
  const at = g.getAttribute('position');
  for (let i = 0; i < at.count; i++) {
    const a = at.getY(i) / GRIP.r + 0.3;
    at.setXYZ(i, at.getX(i) + (GRIP.from + GRIP.to) / 2, Math.sin(a) * (GRIP.r + 0.3), Math.cos(a) * (GRIP.r + 0.3));
  }
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
  const draw = (name: string) => {
    const c = canvas.getContext('2d')!;
    c.clearRect(0, 0, canvas.width, canvas.height);
    const words = name.split(' ');
    const lines = words.length > 1 ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')] : words;
    c.font = "700 100px 'Bricolage Grotesque', sans-serif";
    const wide = Math.max(...lines.map((l) => c.measureText(l).width));
    const size = Math.min(300 / (lines.length > 1 ? 1.15 : 1), (96 * canvas.width) / wide);
    c.font = `700 ${size}px 'Bricolage Grotesque', sans-serif`;
    c.fillStyle = '#e9eef1';
    c.textBaseline = 'middle';
    lines.forEach((l, i) => c.fillText(l, 22, canvas.height / 2 + (i - (lines.length - 1) / 2) * size * 0.96));
    map.needsUpdate = true;
  };
  return {
    mesh,
    write(name) {
      draw(name);
      // The first time the font may still be on its way.
      void document.fonts?.load("700 100px 'Bricolage Grotesque'").then(() => draw(name));
    },
  };
}

export default function plug(): Piece<PlugData> {
  const root = new THREE.Group();
  const steel = metal(0x8a939b, 0.2);
  const dark = metal(0x2c3238, 0.32);
  const red = metal(0xfa2f4c, 0.3, { emissive: 0x2a040b });
  // The end that carries the current. Dull while it carries none.
  const tip = [metal(0x8a939b, 0.2), metal(0xffb23e, 0.22), metal(0xfa2f4c, 0.3, { emissive: 0x2a040b })];
  const bright = tip.map((x) => x.color.clone());

  // ---- the socket, seen from the side the plug comes from
  const socket = new THREE.Group();
  socket.position.x = SOCKET;
  const house = new THREE.Mesh(lathe([[24, 0], [38, 0], [41, 2], [42, 5], [42, 15], [40, 18], [36, 19], [36, 32], [33, 36], [0, 38]]), dark);
  const bezel = new THREE.Mesh(lathe([[24.2, 12], [24.2, -1.5], [25.5, -3.4], [29, -3.4], [30.6, -1.6], [30.6, 0.4]]), steel);
  const well = new THREE.Mesh(lathe([[24.2, -1], [24.2, 26], [0, 26]]), new THREE.MeshStandardMaterial({ color: 0x0a0d11, metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide }));
  socket.add(house, bezel, well);
  const hot = new THREE.MeshBasicMaterial({ color: RED });
  const rings = [23.2, 17.5, 11.8].map((r, i) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.42, 10, 96).rotateY(Math.PI / 2), hot);
    ring.position.x = i ? 24.5 : 3;
    socket.add(ring);
    return ring;
  });
  void rings;
  const bolt = new THREE.CylinderGeometry(1.7, 1.7, 1.6, 6).rotateZ(Math.PI / 2);
  for (let i = 0; i < 8; i++) {
    const b = new THREE.Mesh(bolt, steel);
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    b.position.set(-0.3, Math.cos(a) * 35.3, Math.sin(a) * 35.3);
    socket.add(b);
  }
  root.add(socket);

  // ---- the plug: nose with contacts, collar, grip
  const head = new THREE.Group();
  const nose = new THREE.Mesh(lathe([[0, 0], [19, 0], [20.4, 1.4], [20.4, 20], [0, 20]]), tip[0]);
  const band = new THREE.Mesh(lathe([[20.6, 12.5], [21.1, 12.8], [21.1, 15.7], [20.6, 16]]), tip[1]);
  const collar = new THREE.Mesh(lathe([[20, -3], [27, -3], [28.4, -1.6], [28.4, 1.5], [27, 3], [20, 3]]), tip[2]);
  const grip = new THREE.Mesh(lathe([[0, -52], [9, -52], [13, -49], [23, -40], [24.4, -37], [24.4, -6], [23, -3], [0, -3]]), dark);
  head.add(nose, band, collar, grip);
  const name = engraving();
  // Ribs all around the grip, but for the side the name is on.
  const ribs = Array.from({ length: 34 }, (_, i) => (i / 34) * Math.PI * 2).filter((a) => Math.abs(Math.atan2(Math.cos(a), Math.sin(a)) - 0.3) > 0.44);
  const rib = new THREE.InstancedMesh(new THREE.BoxGeometry(GRIP.to - GRIP.from - 3, 1.5, 1.5), steel, ribs.length);
  const m = new THREE.Matrix4();
  ribs.forEach((a, i) => rib.setMatrixAt(i, m.makeRotationX(a).setPosition((GRIP.from + GRIP.to) / 2, Math.cos(a) * 24.5, Math.sin(a) * 24.5)));
  head.add(name.mesh);
  head.add(rib);
  const contact = new THREE.CylinderGeometry(1.7, 1.7, 5, 16).rotateZ(Math.PI / 2);
  for (let i = 0; i < 9; i++) {
    const a = (i / 8) * Math.PI * 2;
    const c = new THREE.Mesh(contact, tip[1]);
    c.position.set(21.4, i === 8 ? 0 : Math.cos(a) * 12, i === 8 ? 0 : Math.sin(a) * 12);
    head.add(c);
  }
  const tail = new THREE.CatmullRomCurve3([[-50, 0, 0], [-64, -1, 1], [-78, -12, 5], [-84, -34, 8], [-82, -64, 4], [-74, -110, -6]].map((p) => new THREE.Vector3(...(p as [number, number, number]))).reverse());
  const main = cable(tail, 6.4);
  const boot = new THREE.Mesh(lathe([[7, -66], [8.4, -65], [8.4, -62], [7.4, -61.4], [8.8, -60], [8.8, -57], [7.8, -56.4], [9.4, -55], [10, -50]]), dark);
  head.add(main.mesh, boot);
  root.add(head);

  // ---- other agents, in the small ports around the socket
  const small: { g: THREE.Group; wire: ReturnType<typeof cable>; end: THREE.Vector3 }[] = [];
  for (let i = 0; i < 6; i++) {
    const a = [2.45, 3.85, 3.15, 1.75, 4.6, 1.2][i];
    const g = new THREE.Group();
    const y = Math.cos(a) * 35;
    const z = Math.sin(a) * 35;
    const end = new THREE.Vector3(SOCKET - 2, y * 1.18, z * 1.18);
    const body = new THREE.Mesh(lathe([[0, -17], [2, -17], [4.6, -14], [4.6, 0], [0, 0]], 32), steel);
    body.position.copy(end);
    const collar2 = new THREE.Mesh(lathe([[4.6, -5], [5.6, -4.6], [5.6, -2.4], [4.6, -2]], 32), red);
    collar2.position.copy(end);
    const from = end.clone().add(new THREE.Vector3(-16, 0, 0));
    // Down and away: never across the page's text.
    const away = [[-26, -4, 0.1], [-54, -34, 0.5], [-62, -112, 1.0]].map(([x, dy, k]) => from.clone().add(new THREE.Vector3(x, dy, z * k)));
    const wire = cable(new THREE.CatmullRomCurve3([...away.reverse(), from]), 1.7);
    g.add(body, collar2, wire.mesh);
    g.visible = false;
    root.add(g);
    small.push({ g, wire, end });
  }

  const glow = new Lights(2);
  root.add(glow.points);
  let data: PlugData = { name: '', reach: 0, live: false, others: [] };
  let shown = '';
  let reach = -1;
  let on = 0;
  let t = 0;
  let spark = 9;
  const spot = new THREE.Vector3();
  return {
    root,
    half: { w: 92, h: 50 },
    rest: { yaw: 0.6, pitch: 0.2 },
    tip: [-0.5, 0.8],
    turn: 0.9,
    sway: 0.05,
    set(d) {
      if (d.live && !data.live) spark = 0;
      data = d;
      if (!shown) name.write((shown = d.name));
      small.forEach((s, i) => (s.g.visible = i < d.others.length));
    },
    step(f: Frame) {
      t += f.dt;
      spark += f.dt;
      // Another agent: this plug goes away, the other one comes.
      const swap = shown !== data.name;
      if (swap && (f.still || reach < -0.55)) name.write((shown = data.name));
      const to = shown === data.name ? data.reach : -0.8;
      reach = f.still ? to : smooth(reach, to, swap ? 5 : 2.6, f.dt);
      on = f.still ? Number(data.live) : smooth(on, data.live && !swap && reach > 0.94 ? 1 : 0, reach < 0.94 ? 9 : 2.4, f.dt);
      // The nose ends deep in the well when it is in.
      const out = lerp(TRAVEL, 0, clamp(reach, 0, 1)) + Math.max(0, -reach) * 150;
      const down = clamp(reach / PULLED, 0, 1);
      const float = f.still ? 0 : (1 - clamp(reach, 0, 1)) * Math.sin(t * 0.8) * 1.6;
      head.position.set(SOCKET - 2.4 - out - (1 - f.grow) ** 3 * 60, float - down * 12, 0);
      head.rotation.z = -0.34 * down;
      head.rotation.x = -(1 - clamp(reach, 0, 1)) * 0.16;
      name.mesh.material.color.copy(BONE).multiplyScalar(lerp(0.34, 1, on));
      const breathe = f.still ? 1 : 0.86 + 0.14 * Math.sin(t * 1.4);
      hot.color.copy(RED).multiplyScalar(lerp(0.1 * breathe, 1.7, on) * f.grow);
      tip.forEach((x, i) => {
        x.color.copy(bright[i]).multiplyScalar(lerp(0.3, 1, on));
        x.roughness = lerp(0.5, 0.24, on);
      });
      main.on.value = on;
      main.t.value = t;
      for (const s of small) {
        s.wire.on.value = 0.8 * f.grow;
        s.wire.t.value = t * 0.7;
      }
      const flash = f.still ? 0 : Math.exp(-spark * 2.2);
      glow.put(0, spot.set(SOCKET + 2, 0, 0), RED, 150, (0.015 + 0.325 * on + flash * 0.9) * f.grow);
      glow.put(1, spot.set(SOCKET - 6, 0, 0), GOLD, 90, flash * 0.8);
      glow.flush(f);
    },
    *spots() {
      yield ['state', spot.set(head.position.x - 34, head.position.y - 27, 16)];
      yield ['plug', spot.set(head.position.x - 18, head.position.y, 6), 24];
      yield ['plug', spot.set(SOCKET + 8, 0, 0), 22];
      for (const [i, o] of data.others.slice(0, small.length).entries()) yield [o.id, spot.copy(small[i].end), 7];
    },
  };
}
