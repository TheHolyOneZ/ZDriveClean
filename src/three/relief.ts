import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { token, tokenRgb, type Rock } from "../lib/kinds";
import { FAMILY, ROCK_GLSL } from "./rock";

export interface Block {
  x: number;
  y: number;
  w: number;
  h: number;
  level: number;
  rise: number;
  color: string;
  rock: Rock;
  flagged: boolean;
  label: string;
}

export interface Terrace { x: number; y: number; w: number; h: number; level: number }

const WIDE = 10;
const STEP = 0.07;

export class ReliefScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 80);
  private controls: OrbitControls;
  private blocks: Block[] = [];
  private mesh: THREE.InstancedMesh | null = null;
  private terraces: THREE.InstancedMesh | null = null;
  private outline: THREE.LineSegments;
  private hemi = new THREE.HemisphereLight(0xe8f1f4, 0x1b2326, 1.4);
  private key = new THREE.DirectionalLight(0xfff4e4, 3);
  private shade = new THREE.ShadowMaterial({ opacity: 0.35 });
  private stone: THREE.MeshStandardMaterial;
  private slab = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  private cube = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  private scale = 0.01;
  private deep = 6;
  private size = { w: 1, h: 1 };
  private grown = 0;
  private progress = 0;
  private inside = false;
  private again = false;
  private frame = 0;
  private last = 0;
  private picked = -1;
  private chosen: number[] = [];
  private ray = new THREE.Raycaster();
  private uniforms = { uGrow: { value: 0 } };
  still = false;
  onFrame: (() => void) | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.stone = new THREE.MeshStandardMaterial({ roughness: 0.9 });
    this.stone.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float aFamily; varying float vFamily; varying vec3 vAt; varying vec3 vCube; varying vec3 vSide; varying vec3 vSpan;")
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          vFamily = aFamily;
          vCube = position;
          vSide = normal;
          vAt = (instanceMatrix * vec4(position, 1.0)).xyz;
          vSpan = vec3(instanceMatrix[0][0], instanceMatrix[1][1], instanceMatrix[2][2]);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\nuniform float uGrow; varying float vFamily; varying vec3 vAt; varying vec3 vCube; varying vec3 vSide; varying vec3 vSpan; vec3 rockAt;\n${ROCK_GLSL}`)
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          {
            vec3 rock = diffuseColor.rgb;
            bool top = vSide.y > 0.5;
            vec2 flatp = top ? vAt.xz : (abs(vSide.x) > 0.5 ? vAt.zy : vAt.xy);
            float mottle = fbm(vAt * vec3(2.2, 9.0, 2.2));
            float grain = vnoise(vAt * 60.0);
            float band = top ? 0.5 : fbm(vec3(vAt.x * 0.6, vAt.y * 22.0, vAt.z * 0.6));
            rock *= 0.76 + 0.3 * mottle + 0.24 * band;
            rock *= 0.93 + 0.14 * grain;
            float ink = marking(int(vFamily + 0.5), flatp * 9.0);
            bool dark = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)) < 0.09;
            rock = mix(rock, dark ? rock * 2.0 + 0.015 : rock * 0.5, ink * (top ? 0.42 : 0.18));
            vec3 near = (0.5 - abs(vCube - vec3(0.0, 0.5, 0.0))) * vSpan;
            float rim = top ? min(near.x, near.z) : min(near.y, abs(vSide.x) > 0.5 ? near.z : near.x);
            rock *= mix(1.22, 1.0, smoothstep(0.0, 0.022, rim));
            if (!top) rock *= mix(0.52, 1.0, smoothstep(0.0, 0.5, vCube.y * vSpan.y + 0.08));
            diffuseColor.rgb = rock;
            rockAt = vAt;
          }`,
        )
        .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = bumped(-vViewPosition, normal, rockAt, 0.9);");
    };

    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.radius = 4;
    this.key.shadow.bias = -0.0005;
    this.key.shadow.normalBias = 0.02;
    Object.assign(this.key.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 30 });
    this.key.position.set(-6, 9, 3);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), this.shade);
    floor.position.y = -0.1;
    floor.receiveShadow = true;
    this.outline = new THREE.LineSegments(new THREE.EdgesGeometry(this.cube), new THREE.LineBasicMaterial({ depthTest: false, transparent: true }));
    this.outline.visible = false;
    this.outline.renderOrder = 5;
    this.scene.add(this.hemi, this.key, floor, this.outline);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.minPolarAngle = 0.02;
    this.controls.maxPolarAngle = 1.32;
    this.controls.zoomSpeed = 0.8;
    this.controls.addEventListener("change", () => this.wake());
    this.retint();
  }

  retint() {
    const bright = document.documentElement.dataset.theme === "light";
    this.hemi.intensity = bright ? 2.2 : 1.3;
    this.key.intensity = bright ? 2.6 : 3;
    this.shade.opacity = bright ? 0.18 : 0.4;
    this.slab.color.set(tokenRgb("--measure")).multiplyScalar(bright ? 1 : 0.62);
    (this.outline.material as THREE.LineBasicMaterial).color.set(token("--text-1"));
    this.wake();
  }

  resize(w: number, h: number) {
    if (w < 2 || h < 2) return;
    this.size = { w, h };
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setData(blocks: Block[], terraces: Terrace[], w: number, h: number, replay: boolean) {
    this.resize(w, h);
    this.scale = WIDE / w;
    this.deep = h * this.scale;
    for (const old of [this.mesh, this.terraces]) {
      if (!old) continue;
      this.scene.remove(old);
      old.dispose();
    }
    this.blocks = blocks;
    const cube = this.cube.clone();
    cube.setAttribute("aFamily", new THREE.InstancedBufferAttribute(Float32Array.from(blocks, (b) => FAMILY[b.rock]), 1));
    this.mesh?.geometry.dispose();
    this.mesh = new THREE.InstancedMesh(cube, this.stone, Math.max(1, blocks.length));
    this.mesh.count = blocks.length;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    const flag = new THREE.Color(token("--flag"));
    const tint = new THREE.Color();
    blocks.forEach((b, i) => this.mesh!.setColorAt(i, b.flagged ? flag : tint.set(b.color)));
    this.terraces = new THREE.InstancedMesh(this.cube, this.slab, Math.max(1, terraces.length));
    this.terraces.count = terraces.length;
    this.terraces.receiveShadow = this.terraces.castShadow = true;
    this.terraces.frustumCulled = false;
    const m = new THREE.Matrix4();
    terraces.forEach((t, i) => {
      const [x, z, sx, sz] = this.spot(t);
      m.makeScale(sx, STEP, sz).setPosition(x, (t.level - 1) * STEP, z);
      this.terraces!.setMatrixAt(i, m);
    });
    this.scene.add(this.mesh, this.terraces);
    this.picked = -1;
    this.chosen = [];
    this.outline.visible = false;
    if (replay) {
      this.progress = this.grown = this.still ? 1 : 0;
      this.frameView(this.grown);
    }
    this.shape();
    this.wake();
  }

  private spot(b: { x: number; y: number; w: number; h: number }): [number, number, number, number] {
    const s = this.scale;
    return [(b.x + b.w / 2) * s - WIDE / 2, (b.y + b.h / 2) * s - this.deep / 2, Math.max(0.004, b.w * s), Math.max(0.004, b.h * s)];
  }

  private heightOf(b: Block): number {
    return 0.03 + b.rise * 1.7 * this.grown;
  }

  private shape() {
    if (!this.mesh) return;
    const m = new THREE.Matrix4();
    this.blocks.forEach((b, i) => {
      const [x, z, sx, sz] = this.spot(b);
      m.makeScale(sx, this.heightOf(b), sz).setPosition(x, b.level * STEP, z);
      this.mesh!.setMatrixAt(i, m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.boundingSphere = null;
    this.uniforms.uGrow.value = this.grown;
    if (this.picked >= 0) this.pick(this.picked);
  }

  private frameView(t: number) {
    const half = Math.tan((this.camera.fov / 2) * (Math.PI / 180));
    const fit = Math.max(this.deep / 2 / half, WIDE / 2 / half / this.camera.aspect);
    const polar = 0.02 + t * 0.82;
    const turn = t * -0.42;
    const away = fit * (1.03 + t * 0.36);
    this.controls.target.set(t * -0.15, 0.1 * t, t * 0.5);
    this.camera.position.set(
      Math.sin(polar) * Math.sin(turn) * away - t * 0.15,
      Math.cos(polar) * away,
      Math.sin(polar) * Math.cos(turn) * away + t * 0.5,
    );
    this.controls.minDistance = fit * 0.25;
    this.controls.maxDistance = fit * 1.8;
    this.controls.update();
  }

  hit(x: number, y: number): number {
    if (!this.mesh) return -1;
    const at = new THREE.Vector2((x / this.size.w) * 2 - 1, 1 - (y / this.size.h) * 2);
    this.ray.setFromCamera(at, this.camera);
    return this.ray.intersectObject(this.mesh)[0]?.instanceId ?? -1;
  }

  pick(index: number) {
    this.picked = index;
    const b = this.blocks[index];
    this.outline.visible = Boolean(b);
    if (b) {
      const [x, z, sx, sz] = this.spot(b);
      this.outline.position.set(x, b.level * STEP, z);
      this.outline.scale.set(sx, this.heightOf(b) + 0.004, sz);
    }
    this.wake();
  }

  choose(list: number[]) {
    if (!this.mesh) return;
    const tint = new THREE.Color();
    const own = (i: number) => tint.set(this.blocks[i].flagged ? token("--flag") : this.blocks[i].color);
    for (const i of this.chosen) if (this.blocks[i]) this.mesh.setColorAt(i, own(i));
    this.chosen = list;
    const lift = new THREE.Color(token("--text-1"));
    for (const i of list) this.mesh.setColorAt(i, own(i).lerp(lift, 0.82));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.wake();
  }

  labels(limit: number): { index: number; x: number; y: number; room: number }[] {
    if (this.grown < 0.98) return [];
    const out: { index: number; x: number; y: number; room: number }[] = [];
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const px = (v: THREE.Vector3) => [((v.x + 1) / 2) * this.size.w, ((1 - v.y) / 2) * this.size.h];
    const ranked = this.blocks.map((block, index) => ({ block, index })).sort((p, q) => q.block.w * q.block.h - p.block.w * p.block.h).slice(0, limit);
    for (const { block, index } of ranked) {
      const [x, z, sx] = this.spot(block);
      const top = block.level * STEP + this.heightOf(block);
      const [cx, cy] = px(c.set(x, top, z).project(this.camera));
      if (c.z > 1) continue;
      const [lx] = px(a.set(x - sx / 2, top, z).project(this.camera));
      const [rx] = px(b.set(x + sx / 2, top, z).project(this.camera));
      out.push({ index, x: cx, y: cy, room: Math.abs(rx - lx) - 10 });
    }
    return out;
  }

  where(index: number): { x: number; y: number } {
    const b = this.blocks[index];
    if (!b) return { x: 0, y: 0 };
    const [x, z] = this.spot(b);
    const v = new THREE.Vector3(x, b.level * STEP + this.heightOf(b), z).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h };
  }

  private wake() {
    if (this.inside) {
      this.again = true;
      return;
    }
    if (this.frame) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.frame = 0;
    this.inside = true;
    this.again = false;
    const dt = Math.max(0, Math.min(0.2, (now - this.last) / 1000));
    this.last = now;
    if (this.progress < 1) {
      this.progress = Math.min(1, this.progress + dt / 0.9);
      this.grown = 1 - (1 - this.progress) ** 3;
      this.frameView(this.grown);
      this.shape();
      this.again = this.progress < 1;
    } else {
      this.controls.update();
    }
    this.renderer.render(this.scene, this.camera);
    this.onFrame?.();
    this.inside = false;
    if (this.again) this.frame = requestAnimationFrame(this.tick);
  };

  dispose() {
    cancelAnimationFrame(this.frame);
    this.controls.dispose();
    this.mesh?.geometry.dispose();
    this.mesh?.dispose();
    this.terraces?.dispose();
    this.cube.dispose();
    this.stone.dispose();
    this.slab.dispose();
    this.renderer.dispose();
  }
}
