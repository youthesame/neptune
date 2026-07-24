import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { getElement } from "../core/elements";
import { effectiveAtomColor } from "../core/colors";
import {
  getCrystallographicView,
  type CrystallographicAxis,
} from "../core/camera";
import type {
  AtomColorOverrides,
  ComponentColorOverrides,
  ContactResult,
  CrystalStructure,
  DisplayStructure,
} from "../core/model";
import type { DisplayPreset, Measurement } from "../app/store";
interface Options {
  onPick: (id: number | undefined, shift: boolean) => void;
  onHover: (id: number | undefined) => void;
}
export class SceneController {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private perspective = new THREE.PerspectiveCamera(40, 1, 0.05, 5000);
  private orthographic = new THREE.OrthographicCamera(
    -10,
    10,
    10,
    -10,
    0.05,
    5000,
  );
  private camera: THREE.Camera = this.perspective;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private structureGroup = new THREE.Group();
  private overlayGroup = new THREE.Group();
  private atomPickMaps = new Map<THREE.InstancedMesh, number[]>();
  private display?: DisplayStructure;
  private resizeObserver: ResizeObserver;
  private frame = 0;
  constructor(
    private container: HTMLElement,
    private options: Options,
  ) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
      alpha: true,
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x071014, 1);
    container.appendChild(this.renderer.domElement);
    this.scene.add(
      this.structureGroup,
      this.overlayGroup,
      new THREE.HemisphereLight(0xddeeff, 0x172128, 2.2),
    );
    const key = new THREE.DirectionalLight(0xffffff, 2.5);
    key.position.set(5, 8, 10);
    this.scene.add(key);
    this.perspective.position.set(8, 8, 12);
    this.orthographic.position.copy(this.perspective.position);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.addEventListener("change", () => this.render());
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.renderer.domElement.addEventListener("pointerup", this.pick);
    this.renderer.domElement.addEventListener("pointermove", this.hover);
    this.resize();
  }
  private pick = (e: PointerEvent) => {
    const id = this.raycast(e);
    this.options.onPick(id, e.shiftKey);
  };
  private hover = (e: PointerEvent) => this.options.onHover(this.raycast(e));
  private raycast(e: PointerEvent): number | undefined {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((e.clientX - r.left) / r.width) * 2 - 1,
      -(((e.clientY - r.top) / r.height) * 2 - 1),
    );
    this.raycaster.setFromCamera(
      this.pointer,
      this.camera as THREE.PerspectiveCamera,
    );
    for (const hit of this.raycaster.intersectObjects(
      [...this.atomPickMaps.keys()],
      false,
    )) {
      if (hit.instanceId !== undefined)
        return this.atomPickMaps.get(hit.object as THREE.InstancedMesh)?.[
          hit.instanceId
        ];
    }
    return undefined;
  }
  setProjection(type: "perspective" | "orthographic") {
    const old = this.camera;
    this.camera = type === "perspective" ? this.perspective : this.orthographic;
    this.camera.position.copy(old.position);
    this.camera.quaternion.copy(old.quaternion);
    this.controls.object = this.camera;
    this.controls.update();
    this.resize();
  }
  update(
    structure: CrystalStructure | undefined,
    display: DisplayStructure | undefined,
    preset: DisplayPreset,
    showHydrogen: boolean,
    showCell: boolean,
    showAxes: boolean,
    showLabels: boolean,
    selected: readonly string[],
    contacts: readonly ContactResult[],
    showContacts: boolean,
    measurements: readonly Measurement[],
    atomColorOverrides: AtomColorOverrides,
    componentColorOverrides: ComponentColorOverrides,
  ) {
    this.disposeGroup(this.structureGroup);
    this.disposeGroup(this.overlayGroup);
    this.structureGroup = new THREE.Group();
    this.overlayGroup = new THREE.Group();
    this.scene.add(this.structureGroup, this.overlayGroup);
    this.atomPickMaps.clear();
    this.display = display;
    if (!display) return this.render();
    const visible = display.atoms.filter(
      (a) => showHydrogen || !["H", "D"].includes(a.element),
    );
    const groups = new Map<string, typeof visible>();
    visible.forEach((a) =>
      groups.set(a.element, [...(groups.get(a.element) ?? []), a]),
    );
    const geometry = new THREE.SphereGeometry(1, 24, 16);
    for (const [element, atoms] of groups) {
      const el = getElement(element);
      const material = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.46,
        metalness: el.metal ? 0.12 : 0,
      });
      const mesh = new THREE.InstancedMesh(geometry, material, atoms.length);
      const ids: number[] = [];
      const dummy = new THREE.Object3D();
      const radius =
        preset === "space-filling"
          ? el.vdw
          : preset === "stick"
            ? 0.18
            : preset === "wireframe"
              ? 0.12
              : el.ball;
      atoms.forEach((a, i) => {
        dummy.position.fromArray(a.cartesian);
        dummy.scale.setScalar(radius);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        mesh.setColorAt(
          i,
          new THREE.Color(
            effectiveAtomColor(a, atomColorOverrides, componentColorOverrides),
          ),
        );
        ids.push(a.instanceId);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.atomPickMaps.set(mesh, ids);
      this.structureGroup.add(mesh);
    }
    const offsetPoint = (
      point: readonly [number, number, number],
      offset: readonly [number, number, number] = [0, 0, 0],
    ): readonly [number, number, number] => {
      if (!display.cell) return point;
      const matrix = display.cell.fractionalToCartesian;
      return [
        point[0] +
          matrix[0] * offset[0] +
          matrix[1] * offset[1] +
          matrix[2] * offset[2],
        point[1] +
          matrix[3] * offset[0] +
          matrix[4] * offset[1] +
          matrix[5] * offset[2],
        point[2] +
          matrix[6] * offset[0] +
          matrix[7] * offset[1] +
          matrix[8] * offset[2],
      ];
    };
    if (!["space-filling", "atom-only"].includes(preset)) {
      const segments: [readonly number[], readonly number[]][] = [];
      for (const bond of display.bonds) {
        const atomA = display.atoms[bond.atomAInstanceId];
        const atomB = display.atoms[bond.atomBInstanceId];
        if (
          !showHydrogen &&
          [atomA.element, atomB.element].some((element) =>
            ["H", "D"].includes(element),
          )
        )
          continue;
        segments.push([
          offsetPoint(atomA.cartesian, bond.cellOffsetA),
          offsetPoint(atomB.cartesian, bond.cellOffsetB),
        ]);
      }
      if (segments.length)
        this.structureGroup.add(
          preset === "wireframe"
            ? this.makeLineSegments(segments, 0x879ba5)
            : this.makeInstancedCylinders(
                segments,
                preset === "stick" ? 0.16 : 0.1,
                0xa8b1b6,
              ),
        );
    }
    if (showCell && structure?.cell) this.addCell(structure, display);
    if (showAxes && structure?.cell) this.addAxes(structure);
    if (showLabels)
      for (const atom of visible.slice(0, 250))
        this.overlayGroup.add(this.makeLabel(atom.label, atom.cartesian));
    const selectedSet = new Set(selected);
    for (const atom of display.atoms) {
      if (!selectedSet.has(atom.stableId)) continue;
      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(getElement(atom.element).ball * 1.45, 20, 12),
        new THREE.MeshBasicMaterial({
          color: 0x55e0ce,
          wireframe: true,
          depthTest: false,
        }),
      );
      halo.position.fromArray(atom.cartesian);
      this.overlayGroup.add(halo);
    }
    if (showContacts)
      for (const c of contacts.slice(0, 100)) {
        const a = display.atoms[c.atomAInstanceId],
          b = display.atoms[c.atomBInstanceId];
        if (a && b)
          this.overlayGroup.add(
            this.makeDashed(
              a.cartesian,
              offsetPoint(b.cartesian, c.latticeShift),
              0xf1b75b,
            ),
          );
      }
    const atomsByStableId = new Map(
      display.atoms.map((atom) => [atom.stableId, atom]),
    );
    for (const m of measurements) {
      const ids = m.atomIds
        .map((id) => atomsByStableId.get(id))
        .filter(Boolean);
      for (let i = 1; i < ids.length; i++)
        this.overlayGroup.add(
          this.makeLine(ids[i - 1]!.cartesian, ids[i]!.cartesian, 0x62d8cc),
        );
    }
    this.render();
  }
  private addCell(structure: CrystalStructure, display: DisplayStructure) {
    const cell = structure.cell!;
    const p = display.packing;
    const ranges =
      display.packing.scope === "packing"
        ? [p.a, p.b, p.c]
        : [
            { min: 0, max: 0 },
            { min: 0, max: 0 },
            { min: 0, max: 0 },
          ];
    const corners: THREE.Vector3[] = [];
    for (const x of [ranges[0].min, ranges[0].max + 1])
      for (const y of [ranges[1].min, ranges[1].max + 1])
        for (const z of [ranges[2].min, ranges[2].max + 1])
          corners.push(
            new THREE.Vector3().fromArray([
              cell.fractionalToCartesian[0] * x +
                cell.fractionalToCartesian[1] * y +
                cell.fractionalToCartesian[2] * z,
              cell.fractionalToCartesian[3] * x +
                cell.fractionalToCartesian[4] * y +
                cell.fractionalToCartesian[5] * z,
              cell.fractionalToCartesian[6] * x +
                cell.fractionalToCartesian[7] * y +
                cell.fractionalToCartesian[8] * z,
            ]),
          );
    const edges = [
      [0, 1],
      [0, 2],
      [0, 4],
      [1, 3],
      [1, 5],
      [2, 3],
      [2, 6],
      [3, 7],
      [4, 5],
      [4, 6],
      [5, 7],
      [6, 7],
    ];
    edges.forEach(([a, b]) =>
      this.structureGroup.add(
        this.makeLine(corners[a].toArray(), corners[b].toArray(), 0x75d6cc),
      ),
    );
  }
  private addAxes(structure: CrystalStructure) {
    const m = structure.cell!.fractionalToCartesian;
    (
      [
        [m[0], m[3], m[6], 0xef6767],
        [m[1], m[4], m[7], 0x78ce78],
        [m[2], m[5], m[8], 0x6b9dea],
      ] as const
    ).forEach(([x, y, z, color]) =>
      this.structureGroup.add(
        new THREE.ArrowHelper(
          new THREE.Vector3(x, y, z).normalize(),
          new THREE.Vector3(),
          Math.min(3, Math.hypot(x, y, z)),
          color,
          0.25,
          0.12,
        ),
      ),
    );
  }
  private makeInstancedCylinders(
    segments: readonly (readonly [readonly number[], readonly number[]])[],
    radius: number,
    color: number,
  ) {
    const mesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(radius, radius, 1, 10),
      new THREE.MeshStandardMaterial({ color, roughness: 0.55 }),
      segments.length,
    );
    const up = new THREE.Vector3(0, 1, 0);
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const midpoint = new THREE.Vector3();
    const direction = new THREE.Vector3();
    const scaleVector = new THREE.Vector3(1, 1, 1);
    segments.forEach(([a, b], index) => {
      const start = new THREE.Vector3().fromArray(a);
      const end = new THREE.Vector3().fromArray(b);
      direction.subVectors(end, start);
      midpoint.addVectors(start, end).multiplyScalar(0.5);
      const length = direction.length();
      if (length > 1e-12)
        quaternion.setFromUnitVectors(up, direction.clone().normalize());
      else quaternion.identity();
      scaleVector.set(1, length, 1);
      matrix.compose(midpoint, quaternion, scaleVector);
      mesh.setMatrixAt(index, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    return mesh;
  }
  private makeLineSegments(
    segments: readonly (readonly [readonly number[], readonly number[]])[],
    color: number,
  ) {
    const positions = new Float32Array(segments.length * 6);
    segments.forEach(([a, b], index) => {
      positions.set(a, index * 6);
      positions.set(b, index * 6 + 3);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return new THREE.LineSegments(
      geometry,
      new THREE.LineBasicMaterial({ color }),
    );
  }
  private makeLabel(text: string, position: readonly number[]) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 64;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "rgba(7,16,20,.82)";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = "#55727a";
    context.strokeRect(1, 1, canvas.width - 2, canvas.height - 2);
    context.fillStyle = "#edf7f7";
    context.font = "30px system-ui";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(text, 128, 32);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: texture, depthTest: false }),
    );
    sprite.position.fromArray(position);
    sprite.position.y += 0.55;
    sprite.scale.set(1.6, 0.4, 1);
    return sprite;
  }
  private makeLine(a: readonly number[], b: readonly number[], color: number) {
    return new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3().fromArray(a),
        new THREE.Vector3().fromArray(b),
      ]),
      new THREE.LineBasicMaterial({ color }),
    );
  }
  private makeDashed(
    a: readonly number[],
    b: readonly number[],
    color: number,
  ) {
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3().fromArray(a),
        new THREE.Vector3().fromArray(b),
      ]),
      new THREE.LineDashedMaterial({ color, dashSize: 0.18, gapSize: 0.12 }),
    );
    line.computeLineDistances();
    return line;
  }
  private fitWithBasis(forward: THREE.Vector3, up: THREE.Vector3) {
    if (!this.display?.atoms.length) return;
    forward.normalize();
    up.addScaledVector(forward, -up.dot(forward)).normalize();
    const right = new THREE.Vector3().crossVectors(forward, up).normalize();
    const box = new THREE.Box3();
    this.display.atoms.forEach((atom) =>
      box.expandByPoint(new THREE.Vector3().fromArray(atom.cartesian)),
    );
    const center = box.getCenter(new THREE.Vector3());
    const corners: THREE.Vector3[] = [];
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z])
          corners.push(new THREE.Vector3(x, y, z).sub(center));
    const halfWidth = Math.max(
      1,
      ...corners.map((corner) => Math.abs(corner.dot(right)) * 1.08),
    );
    const halfHeight = Math.max(
      1,
      ...corners.map((corner) => Math.abs(corner.dot(up)) * 1.08),
    );
    const halfDepth = Math.max(
      1,
      ...corners.map((corner) => Math.abs(corner.dot(forward)) * 1.08),
    );
    const aspect = Math.max(
      0.01,
      this.container.clientWidth / this.container.clientHeight,
    );
    const verticalFov = THREE.MathUtils.degToRad(this.perspective.fov);
    const distance =
      Math.max(
        halfHeight / Math.tan(verticalFov / 2),
        halfWidth / (Math.tan(verticalFov / 2) * aspect),
      ) + halfDepth;
    this.camera.up.copy(up);
    this.camera.position.copy(center).addScaledVector(forward, -distance);
    this.controls.target.copy(center);
    this.perspective.near = Math.max(0.01, distance - halfDepth * 1.5);
    this.perspective.far = Math.max(
      this.perspective.near + 1,
      distance + halfDepth * 2,
    );
    const orthoHeight = Math.max(halfHeight, halfWidth / aspect);
    this.orthographic.top = orthoHeight;
    this.orthographic.bottom = -orthoHeight;
    this.orthographic.left = -orthoHeight * aspect;
    this.orthographic.right = orthoHeight * aspect;
    this.orthographic.near = Math.max(0.01, distance - halfDepth * 1.5);
    this.orthographic.far = Math.max(
      this.orthographic.near + 1,
      distance + halfDepth * 2,
    );
    this.perspective.updateProjectionMatrix();
    this.orthographic.updateProjectionMatrix();
    this.camera.lookAt(center);
    this.controls.update();
    this.render();
  }
  fit() {
    const forward = this.controls.target.clone().sub(this.camera.position);
    if (forward.lengthSq() < 1e-12) forward.set(-1, -1, -1);
    this.fitWithBasis(forward, this.camera.up.clone());
  }
  orientAndFit(axis: CrystallographicAxis) {
    if (!this.display?.cell) return;
    const view = getCrystallographicView(this.display.cell, axis);
    this.fitWithBasis(
      new THREE.Vector3().fromArray(view.forward),
      new THREE.Vector3().fromArray(view.up),
    );
  }
  center(stableId: string) {
    const atom = this.display?.atoms.find((item) => item.stableId === stableId);
    if (atom) {
      this.controls.target.fromArray(atom.cartesian);
      this.controls.update();
      this.render();
    }
  }
  project(
    atomId: number,
  ): { x: number; y: number; visible: boolean } | undefined {
    const atom = this.display?.atoms[atomId];
    if (!atom) return;
    const p = new THREE.Vector3()
      .fromArray(atom.cartesian)
      .project(this.camera);
    return {
      x: ((p.x + 1) * this.container.clientWidth) / 2,
      y: ((1 - p.y) * this.container.clientHeight) / 2,
      visible: p.z >= -1 && p.z <= 1,
    };
  }
  reset() {
    this.camera.position.set(8, 8, 12);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
    this.render();
  }
  private resize() {
    const w = Math.max(1, this.container.clientWidth),
      h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.perspective.aspect = w / h;
    this.perspective.updateProjectionMatrix();
    const span = (this.orthographic.top - this.orthographic.bottom) / 2;
    this.orthographic.left = (-span * w) / h;
    this.orthographic.right = (span * w) / h;
    this.orthographic.updateProjectionMatrix();
    this.render();
  }
  render() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() =>
      this.renderer.render(this.scene, this.camera),
    );
  }
  screenshot(width: number, height: number, transparent = false): string {
    const size = new THREE.Vector2();
    this.renderer.getSize(size);
    const clear = this.renderer.getClearAlpha();
    this.renderer.setClearAlpha(transparent ? 0 : 1);
    this.renderer.setSize(width, height, false);
    this.resizeCamera(width / height);
    this.renderer.render(this.scene, this.camera);
    const url = this.renderer.domElement.toDataURL("image/png");
    this.renderer.setClearAlpha(clear);
    this.renderer.setSize(size.x, size.y, false);
    this.resizeCamera(size.x / size.y);
    this.render();
    return url;
  }
  private resizeCamera(aspect: number) {
    this.perspective.aspect = aspect;
    this.perspective.updateProjectionMatrix();
  }
  private disposeGroup(group: THREE.Group) {
    this.scene.remove(group);
    group.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const materials = Array.isArray(m.material) ? m.material : [m.material];
      materials.filter(Boolean).forEach((material) => {
        const textured = material as THREE.Material & { map?: THREE.Texture };
        textured.map?.dispose();
        material.dispose();
      });
    });
  }
  dispose() {
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener("pointerup", this.pick);
    this.renderer.domElement.removeEventListener("pointermove", this.hover);
    this.controls.dispose();
    this.disposeGroup(this.structureGroup);
    this.disposeGroup(this.overlayGroup);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
