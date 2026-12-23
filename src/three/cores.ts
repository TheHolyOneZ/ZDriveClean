import * as THREE from "three";
import { rockColors, token, tokenRgb, type Rock } from "../lib/kinds";
import { FAMILY, ROCK_GLSL } from "./rock";

export interface CoreLayer { share: number; rock: Rock }
export interface CoreSpec { id: string; fill: number; layers: CoreLayer[] }

const HEIGHT = 5;
const MAX = 16;

interface CoreUniforms {
  [uniform: string]: THREE.IUniform;
  uEdge: { value: number[] };
  uTint: { value: THREE.Color[] };
  uFamily: { value: number[] };
  uCount: { value: number };
  uTop: { value: number };
  uSeed: { value: number };
  uDim: { value: number };
  uLift: { value: number };
}

const blend = (from: number, to: number, rate: number, dt: number) =>
  rate === Infinity ? to : from + (to - from) * (1 - Math.exp(-rate * dt));

function rockMaterial(uniforms: CoreUniforms, cap: boolean): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0 });
  material.customProgramCacheKey = () => `core-${cap}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRock;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRock = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vRock;
        uniform float uEdge[${MAX}];
        uniform vec3 uTint[${MAX}];
        uniform int uFamily[${MAX}];
        uniform int uCount;
        uniform float uTop;
        uniform float uSeed;
        uniform float uDim;
        uniform float uLift;
        vec3 rockAt;
        ${ROCK_GLSL}`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        {
          vec3 p = ${cap ? "vec3(vRock.x, uTop, vRock.z)" : "vec3(vRock.x, vRock.y * uTop, vRock.z)"};
          vec3 s = p + uSeed;
          float wave = (fbm(vec3(p.x * 1.1, p.y * 0.35, p.z * 1.1) + uSeed) - 0.47) * 0.42
                     + (vnoise(p * vec3(6.0, 1.5, 6.0) + uSeed) - 0.5) * 0.05;
          float at = ${cap ? "uTop - 0.001" : "clamp(p.y + wave * smoothstep(0.0, 0.4, p.y) * smoothstep(0.0, 0.4, uTop - p.y), 0.0, uTop - 0.001)"};
          int index = 0;
          float below = 0.0;
          for (int i = 0; i < ${MAX - 1}; i++) {
            if (i < uCount - 1 && at >= uEdge[i]) { index = i + 1; below = uEdge[i]; }
          }
          float above = uEdge[index];
          float seam = min(index == 0 ? 1.0 : at - below, index == uCount - 1 ? 1.0 : above - at);
          float grain = vnoise(s * 46.0);
          float mottle = fbm(s * vec3(2.4, 7.5, 2.4));
          float band = fbm(vec3(s.x * 0.5, s.y * 13.0, s.z * 0.5));
          float crack = 1.0 - smoothstep(0.0, 0.035, abs(fbm(s * vec3(1.6, 0.9, 1.6) + 4.0) - 0.5));
          vec3 rock = uTint[index];
          rock *= 0.72 + 0.34 * mottle + 0.3 * band;
          rock *= 0.9 + 0.2 * grain;
          vec2 flatp = ${cap ? "p.xz * 6.0" : "vec2(atan(p.z, p.x) * 6.366, p.y * 6.4)"};
          float ink = marking(uFamily[index], flatp) * smoothstep(0.02, 0.07, seam) * step(fwidth(flatp.x), 8.0);
          float dark = dot(uTint[index], vec3(0.3, 0.6, 0.1)) < 0.09 ? 1.0 : -1.0;
          rock = mix(rock, dark > 0.0 ? rock * 2.1 + 0.02 : rock * 0.42, ink * 0.62);
          rock *= 1.0 - 0.34 * crack * step(0.5, vnoise(s * 1.7));
          float joint = index == 0 && uCount == 1 ? 1.0 : smoothstep(0.0, 0.045, seam);
          rock *= mix(0.28, 1.0, joint);
          ${cap ? "float rings = stroke(length(p.xz) * 13.0, 0.04); rock *= 1.0 - 0.22 * rings; rock *= mix(1.0, 0.7, smoothstep(0.93, 1.0, length(p.xz)));" : ""}
          if (uLift >= 0.0) rock *= abs(float(index) - uLift) < 0.5 ? 1.25 : 0.5;
          float grey = dot(rock, vec3(0.3, 0.6, 0.1));
          diffuseColor.rgb = mix(rock, vec3(grey) * 0.55, uDim);
          rockAt = s;
        }`,
      )
      .replace(
        "#include <normal_fragment_maps>",
        "#include <normal_fragment_maps>\nnormal = bumped(-vViewPosition, normal, rockAt, 1.5);",
      );
  };
  return material;
}

class Core {
  readonly group = new THREE.Group();
  readonly turning = new THREE.Group();
  readonly uniforms: CoreUniforms;
  spec: CoreSpec;
  top = 0.02;
  slot = 0;
  private edges: number[] = new Array(MAX).fill(0);
  private body: THREE.Mesh;
  private cap: THREE.Mesh;
  private tube: THREE.Mesh;
  private rings: THREE.LineSegments;

  constructor(spec: CoreSpec, shared: Shared, seed: number) {
    this.spec = spec;
    this.uniforms = {
      uEdge: { value: new Array(MAX).fill(0) },
      uTint: { value: Array.from({ length: MAX }, () => new THREE.Color()) },
      uFamily: { value: new Array(MAX).fill(7) },
      uCount: { value: 1 },
      uTop: { value: 0.02 },
      uSeed: { value: seed * 13.7 },
      uDim: { value: 0 },
      uLift: { value: -1 },
    };
    this.body = new THREE.Mesh(shared.side, rockMaterial(this.uniforms, false));
    this.cap = new THREE.Mesh(shared.disc, rockMaterial(this.uniforms, true));
    this.body.castShadow = this.cap.castShadow = true;
    this.body.receiveShadow = this.cap.receiveShadow = true;
    this.tube = new THREE.Mesh(shared.tube, shared.glass);
    this.rings = new THREE.LineSegments(shared.ticks.clone(), shared.line);
    const foot = new THREE.Mesh(shared.foot, shared.steel);
    foot.position.y = -0.06;
    foot.receiveShadow = foot.castShadow = true;
    this.turning.add(this.body, this.cap);
    this.group.add(this.turning, this.tube, this.rings, foot);
    this.apply(spec, true);
  }

  apply(spec: CoreSpec, jump: boolean) {
    this.spec = spec;
    const colors = rockColors();
    const layers = spec.layers.length ? spec.layers.slice(0, MAX) : [{ share: 1, rock: "other" as Rock }];
    const total = layers.reduce((s, l) => s + l.share, 0) || 1;
    const before = this.uniforms.uCount.value;
    let run = 0;
    layers.forEach((l, i) => {
      run += l.share / total;
      this.edges[i] = run;
      this.uniforms.uTint.value[i].set(colors[l.rock]);
      this.uniforms.uFamily.value[i] = FAMILY[l.rock];
      if (i >= before) this.uniforms.uEdge.value[i] = this.top;
    });
    this.uniforms.uCount.value = layers.length;
    if (jump) this.uniforms.uEdge.value = this.edges.map((e) => e * this.top);
  }

  step(dt: number, still: boolean): boolean {
    const goal = Math.max(0.02, Math.min(1, this.spec.fill) * HEIGHT);
    const rate = still ? Infinity : 5;
    this.top = blend(this.top, goal, rate, dt);
    let moving = Math.abs(goal - this.top) > 0.002;
    const count = this.uniforms.uCount.value;
    for (let i = 0; i < count; i++) {
      const to = this.edges[i] * this.top;
      const now = blend(this.uniforms.uEdge.value[i], to, rate * 1.4, dt);
      this.uniforms.uEdge.value[i] = now;
      if (Math.abs(now - to) > 0.002) moving = true;
    }
    this.uniforms.uTop.value = this.top;
    this.body.scale.y = this.top;
    this.cap.position.y = this.top;
    const starts = this.rings.geometry.userData.starts as number[];
    const next = Math.min(9, Math.floor((this.top / HEIGHT) * 10 + 0.02));
    this.rings.geometry.setDrawRange(starts[next], Infinity);
    const gap = HEIGHT - this.top;
    this.tube.visible = gap > 0.03;
    this.tube.position.y = this.top;
    this.tube.scale.y = Math.max(0.001, gap);
    return moving;
  }

  middle(index: number): number {
    const low = index === 0 ? 0 : this.uniforms.uEdge.value[index - 1];
    return (low + this.uniforms.uEdge.value[index]) / 2;
  }

  free() {
    this.rings.geometry.dispose();
    (this.body.material as THREE.Material).dispose();
    (this.cap.material as THREE.Material).dispose();
  }
}

interface Shared {
  side: THREE.BufferGeometry;
  disc: THREE.BufferGeometry;
  tube: THREE.BufferGeometry;
  foot: THREE.BufferGeometry;
  ticks: THREE.BufferGeometry;
  glass: THREE.ShaderMaterial;
  line: THREE.LineBasicMaterial;
  steel: THREE.MeshStandardMaterial;
}

function roughen(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const at = geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < at.count; i++) {
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
    const a = Math.atan2(z, x);
    const r = 1 + 0.012 * Math.sin(a * 5 + y * 21) + 0.009 * Math.sin(a * 11 - y * 47) - 0.008 * Math.abs(Math.sin(y * 34 + a * 2));
    const flat = Math.hypot(x, z) || 1;
    at.setX(i, (x / flat) * r);
    at.setZ(i, (z / flat) * r);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function tickRings(): THREE.BufferGeometry {
  const points: number[] = [];
  const starts: number[] = [];
  for (let step = 1; step <= 10; step++) {
    const y = (step / 10) * HEIGHT;
    starts.push(points.length / 3);
    const arc = step === 10 ? Math.PI * 2 : step === 5 ? Math.PI * 0.5 : Math.PI * 0.22;
    const from = step === 10 ? 0 : Math.PI / 2 - arc / 2;
    const parts = Math.ceil(arc * 16);
    for (let i = 0; i < parts; i++) {
      for (const k of [i, i + 1]) {
        const a = from + (k / parts) * arc;
        points.push(Math.cos(a) * 1.05, y, Math.sin(a) * 1.05);
      }
    }
  }
  const geometry = new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  geometry.userData = { starts };
  return geometry;
}

const CHIPS = 70;

export class CoreScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(26, 1, 0.1, 80);
  private shared: Shared;
  private cores = new Map<string, Core>();
  private order: string[] = [];
  private focused = "";
  private lean = 0;
  private spin = 0;
  private spinGoal = 0;
  private frame = 0;
  private last = 0;
  private drilling = false;
  private collar = new THREE.Group();
  private chips: THREE.InstancedMesh;
  private flecks = Array.from({ length: CHIPS }, () => ({ at: new THREE.Vector3(0, -9, 0), go: new THREE.Vector3(), life: 0 }));
  private hemi = new THREE.HemisphereLight(0xe4eef2, 0x1b2326, 1);
  private key = new THREE.DirectionalLight(0xfff6ea, 3);
  private rim = new THREE.DirectionalLight(0xbfe0ee, 1.6);
  private shade = new THREE.ShadowMaterial({ opacity: 0.4 });
  private size = { w: 1, h: 1 };
  private watcher: ResizeObserver;
  private quiet: (() => void)[] = [];
  still = false;
  onFrame: (() => void) | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const glass = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uInk: { value: new THREE.Color() } },
      vertexShader: "varying vec3 vN; varying vec3 vV; void main(){ vec4 m = modelViewMatrix * vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-m.xyz); gl_Position = projectionMatrix*m; }",
      fragmentShader: "uniform vec3 uInk; varying vec3 vN; varying vec3 vV; void main(){ float e = 1. - abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(uInk, 0.035 + 0.3*pow(e, 3.2)); }",
    });
    this.shared = {
      side: roughen(new THREE.CylinderGeometry(1, 1, 1, 120, 70, true).translate(0, 0.5, 0)),
      disc: new THREE.CircleGeometry(1.002, 96).rotateX(-Math.PI / 2),
      tube: new THREE.CylinderGeometry(1.03, 1.03, 1, 72, 1, true).translate(0, 0.5, 0),
      foot: new THREE.CylinderGeometry(1.12, 1.12, 0.12, 72),
      ticks: tickRings(),
      glass,
      line: new THREE.LineBasicMaterial({ transparent: true, opacity: 0.55 }),
      steel: new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.2 }),
    };

    this.key.position.set(-6, 10, 8);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024);
    this.key.shadow.radius = 5;
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.03;
    Object.assign(this.key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -5, near: 1, far: 34 });
    this.rim.position.set(7, 5, -6);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(22, 48).rotateX(-Math.PI / 2), this.shade);
    floor.position.y = -0.12;
    floor.receiveShadow = true;
    this.scene.add(this.hemi, this.key, this.rim, floor);

    const metal = new THREE.MeshStandardMaterial({ color: 0xaab7bb, roughness: 0.38, metalness: 0.45 });
    const paint = new THREE.MeshStandardMaterial({ roughness: 0.6 });
    paint.name = "paint";
    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(1.17, 1.17, 0.5, 72, 1, true), metal);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(1.17, 0.045, 12, 72).rotateX(Math.PI / 2), metal);
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(1.178, 1.178, 0.09, 72, 1, true), paint);
    lip.position.y = 0.25;
    stripe.position.y = 0.1;
    this.collar.add(sleeve, lip, stripe);
    const tooth = new THREE.BoxGeometry(0.2, 0.14, 0.11);
    for (let i = 0; i < 14; i++) {
      const t = new THREE.Mesh(tooth, metal);
      const a = (i / 14) * Math.PI * 2;
      t.position.set(Math.cos(a) * 1.14, -0.3, Math.sin(a) * 1.14);
      t.rotation.y = -a + Math.PI / 2;
      this.collar.add(t);
    }
    this.collar.traverse((o) => (o.castShadow = true));
    this.collar.visible = false;
    this.chips = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(0.045), new THREE.MeshStandardMaterial({ roughness: 0.9 }), CHIPS);
    this.chips.frustumCulled = false;
    this.chips.visible = false;
    this.scene.add(this.collar, this.chips);

    this.watcher = new ResizeObserver(() => this.resize());
    this.watcher.observe(canvas.parentElement ?? canvas);
    this.listen();
    this.retint();
    this.resize();
  }

  private listen() {
    let from: { x: number; spin: number } | null = null;
    const on = <K extends keyof HTMLElementEventMap>(name: K, fn: (e: HTMLElementEventMap[K]) => void) => {
      this.canvas.addEventListener(name, fn);
      this.quiet.push(() => this.canvas.removeEventListener(name, fn));
    };
    on("pointerdown", (e) => {
      from = { x: e.clientX, spin: this.spinGoal };
      this.canvas.setPointerCapture(e.pointerId);
    });
    on("pointermove", (e) => {
      if (!from) return;
      this.spinGoal = from.spin + (e.clientX - from.x) * 0.011;
      this.wake();
    });
    on("pointerup", () => (from = null));
    on("pointercancel", () => (from = null));
  }

  retint() {
    this.shared.glass.uniforms.uInk.value.set(token("--text-2"));
    this.shared.line.color.set(token("--text-2"));
    this.shared.steel.color.set(tokenRgb("--measure")).multiplyScalar(0.5);
    this.collar.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m?.name === "paint") m.color.set(token("--flag"));
    });
    const bright = document.documentElement.dataset.theme === "light";
    this.hemi.intensity = bright ? 2.1 : 1.1;
    this.key.intensity = bright ? 2.7 : 3.1;
    this.shade.opacity = bright ? 0.2 : 0.42;
    for (const c of this.cores.values()) c.apply(c.spec, false);
    this.wake();
  }

  setCores(specs: CoreSpec[]) {
    const keep = new Set(specs.map((s) => s.id));
    for (const [id, core] of this.cores) {
      if (keep.has(id)) continue;
      this.scene.remove(core.group);
      core.free();
      this.cores.delete(id);
    }
    specs.forEach((spec, i) => {
      const had = this.cores.get(spec.id);
      if (had) had.apply(spec, false);
      else {
        const core = new Core(spec, this.shared, i + 1);
        this.cores.set(spec.id, core);
        this.scene.add(core.group);
      }
    });
    this.order = specs.map((s) => s.id);
    if (!keep.has(this.focused)) this.focused = this.order[0] ?? "";
    this.wake();
  }

  focus(id: string) {
    if (!this.cores.has(id) || id === this.focused) return;
    this.focused = id;
    if (!this.still) this.spinGoal += 0.9;
    this.wake();
  }

  highlight(index: number) {
    const core = this.cores.get(this.focused);
    if (core) core.uniforms.uLift.value = index;
    this.wake();
  }

  setDrilling(on: boolean) {
    this.drilling = on;
    this.collar.visible = on;
    this.chips.visible = on && !this.still;
    this.wake();
  }

  place(fraction: number, side: number): { x: number; y: number } {
    const v = new THREE.Vector3(side * 1.08, fraction * HEIGHT, 0.2).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h };
  }

  layerAt(index: number): number {
    return (this.cores.get(this.focused)?.middle(index) ?? 0) / HEIGHT;
  }

  private resize() {
    const box = (this.canvas.parentElement ?? this.canvas).getBoundingClientRect();
    if (box.width < 2 || box.height < 2) return;
    this.size = { w: box.width, h: box.height };
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(box.width, box.height, false);
    this.camera.aspect = box.width / box.height;
    const reach = Math.max(1, 0.62 / this.camera.aspect);
    this.camera.position.set(0, 5.3, 15.6 * reach);
    this.camera.lookAt(0, HEIGHT * 0.43, 0);
    this.camera.updateProjectionMatrix();
    this.draw();
  }

  private wake() {
    if (this.frame) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.frame = 0;
    const dt = Math.max(0, Math.min(0.1, (now - this.last) / 1000));
    this.last = now;
    let moving = false;
    const index = Math.max(0, this.order.indexOf(this.focused));
    const rate = this.still ? Infinity : 6;
    this.lean = blend(this.lean, index, rate, dt);
    if (Math.abs(this.lean - index) > 0.001) moving = true;
    if (this.drilling && !this.still) this.spinGoal += dt * 0.55;
    this.spin = blend(this.spin, this.spinGoal, this.still ? Infinity : 7, dt);
    if (Math.abs(this.spin - this.spinGoal) > 0.001) moving = true;

    this.order.forEach((id, i) => {
      const core = this.cores.get(id)!;
      const d = i - this.lean;
      const away = Math.min(1, Math.abs(d));
      core.group.position.set(d * 3.1 + Math.sign(d) * away * 1.5, 0, -Math.abs(d) * 3.6);
      core.uniforms.uDim.value = away * 0.8;
      core.turning.rotation.y = this.spin * (1 - away) + i * 1.3;
      if (core.step(dt, this.still)) moving = true;
    });

    const core = this.cores.get(this.focused);
    if (this.drilling && core) {
      this.collar.position.y = core.top + 0.1;
      this.collar.rotation.y = -this.spin * 5;
      if (!this.still) this.fling(core, dt);
    }
    this.draw();
    if (moving || (this.drilling && !this.still)) this.frame = requestAnimationFrame(this.tick);
  };

  private fling(core: Core, dt: number) {
    const m = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const tint = core.uniforms.uTint.value[core.uniforms.uCount.value - 1];
    this.flecks.forEach((f, i) => {
      f.life -= dt;
      if (f.life <= 0) {
        const a = Math.random() * Math.PI * 2;
        f.at.set(Math.cos(a) * 1.15, core.top - 0.15, Math.sin(a) * 1.15);
        f.go.set(Math.cos(a + 1.2) * (0.5 + Math.random()), 0.6 + Math.random() * 1.1, Math.sin(a + 1.2) * (0.5 + Math.random()));
        f.life = 0.5 + Math.random() * 1.3;
        this.chips.setColorAt(i, tint);
      }
      f.go.y -= 5.2 * dt;
      f.at.addScaledVector(f.go, dt);
      if (f.at.y < -0.14) f.at.y = -0.14;
      turn.setFromAxisAngle(one.clone().normalize(), f.life * 9 + i);
      this.chips.setMatrixAt(i, m.compose(f.at, turn, one));
    });
    this.chips.instanceMatrix.needsUpdate = true;
    if (this.chips.instanceColor) this.chips.instanceColor.needsUpdate = true;
  }

  private draw() {
    this.renderer.render(this.scene, this.camera);
    this.onFrame?.();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.watcher.disconnect();
    this.quiet.forEach((off) => off());
    this.cores.forEach((c) => c.free());
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      const m = mesh.material;
      if (Array.isArray(m)) m.forEach((x) => x.dispose());
      else m?.dispose();
    });
    this.renderer.dispose();
  }
}
