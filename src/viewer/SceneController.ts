import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { effectiveAtomColor } from "../core/colors";
import {
  axisRadius,
  crystallographicAxisSegments,
  effectiveAtomRadius,
  effectiveAtomStyle,
  highlightRadius,
  isClickDistance,
  planBondKinds,
  type BondKind,
} from "../core/displayStyles";
import { getElement } from "../core/elements";
import {
  getCrystallographicView,
  type CrystallographicAxis,
} from "../core/camera";
import type {
  AtomColorOverrides,
  AtomDisplayStyle,
  AtomStyleOverrides,
  ComponentColorOverrides,
  ContactResult,
  CrystalStructure,
  DisplayAtom,
  DisplayStructure,
} from "../core/model";
import type { Measurement, Tool } from "../app/store";
import {
  exponentialZoomFactor,
  isUsableLasso,
  pointInPolygon,
  routeLeftDrag,
  type CanvasPoint,
  type LeftDragAction,
} from "./interactions";

interface PointerGesture {
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  previousX: number;
  previousY: number;
  maxDistanceSquared: number;
  action: LeftDragAction;
  pickOnClick: boolean;
  lasso: CanvasPoint[];
}
interface Options {
  onPick: (id: number | undefined, modified: boolean) => void;
  onHover: (id: number | undefined) => void;
  onLassoSelect: (ids: readonly number[]) => void;
  onLasso: (points: readonly CanvasPoint[] | undefined) => void;
}

const DEFAULT_FORWARD = new THREE.Vector3(-8, -8, -12).normalize();
const DEFAULT_UP = new THREE.Vector3(0, 1, 0);

const isHydrogen = (atom: Pick<DisplayAtom, "element">) =>
  atom.element === "H" || atom.element === "D";

export function groupAtomsByElement(
  atoms: readonly DisplayAtom[],
): Map<string, DisplayAtom[]> {
  const groups = new Map<string, DisplayAtom[]>();
  for (const atom of atoms) {
    const group = groups.get(atom.element);
    if (group) group.push(atom);
    else groups.set(atom.element, [atom]);
  }
  return groups;
}

export function calculateAtomFitPadding(
  atoms: readonly DisplayAtom[],
  preset: AtomDisplayStyle,
  atomStyleOverrides: AtomStyleOverrides,
): number {
  let padding = 0.6;
  for (const atom of atoms) {
    const radius = effectiveAtomRadius(
      atom,
      effectiveAtomStyle(atom.stableId, preset, atomStyleOverrides),
    );
    if (radius > padding) padding = radius;
  }
  return padding;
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
  private rotatablePivot = new THREE.Group();
  private rotatableContent = new THREE.Group();
  private referenceGroup = new THREE.Group();
  private structureGroup = new THREE.Group();
  private bondGroup = new THREE.Group();
  private overlayGroup = new THREE.Group();
  private selectionGroup = new THREE.Group();
  private cellGroup = new THREE.Group();
  private axesGroup = new THREE.Group();
  private referenceOverlayGroup = new THREE.Group();
  private atomPickMaps = new Map<THREE.InstancedMesh, number[]>();
  private atomBatches: { mesh: THREE.InstancedMesh; atoms: DisplayAtom[] }[] =
    [];
  private display?: DisplayStructure;
  private visibleAtoms: readonly DisplayAtom[] = [];
  private rotatableFitPoints: THREE.Vector3[] = [];
  private referenceFitPoints: THREE.Vector3[] = [];
  private referenceProbePoints: THREE.Vector3[] = [];
  private gesture?: PointerGesture;
  private trackballPrevious?: THREE.Vector3;
  private resizeObserver: ResizeObserver;
  private frame = 0;
  private sceneRevision = 0;
  private theme: "dark" | "light" = "dark";
  private preset: AtomDisplayStyle = "ball-and-stick";
  private atomStyleOverrides: AtomStyleOverrides = {};
  private showHydrogen = true;
  private structureRadius = 5;
  private fitPadding = 0.6;
  private key = new THREE.DirectionalLight(0xffffff, 1.7);
  private fill = new THREE.DirectionalLight(0xc9ddff, 0.5);
  private rim = new THREE.DirectionalLight(0xffe3d0, 0.6);
  private hemisphere = new THREE.HemisphereLight(0xddeeff, 0x172128, 0.8);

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
    this.rotatableContent.add(
      this.structureGroup,
      this.bondGroup,
      this.overlayGroup,
      this.selectionGroup,
    );
    this.rotatablePivot.add(this.rotatableContent, this.referenceGroup);
    this.referenceGroup.add(
      this.cellGroup,
      this.axesGroup,
      this.referenceOverlayGroup,
    );
    this.scene.add(
      this.rotatablePivot,
      this.key,
      this.key.target,
      this.fill,
      this.fill.target,
      this.rim,
      this.rim.target,
      this.hemisphere,
    );
    this.perspective.position.set(8, 8, 12);
    this.orthographic.position.copy(this.perspective.position);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.rotateSpeed = -1;
    this.controls.mouseButtons.LEFT = null;
    this.controls.touches.ONE = THREE.TOUCH.ROTATE;
    this.controls.enablePan = true;
    this.controls.enableZoom = true;
    this.controls.addEventListener("change", () => this.render());
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    const canvas = this.renderer.domElement;
    canvas.addEventListener("pointerdown", this.pointerDown, true);
    canvas.addEventListener("pointermove", this.pointerMove, true);
    canvas.addEventListener("pointerup", this.pointerUp, true);
    canvas.addEventListener("pointercancel", this.pointerCancel, true);
    canvas.addEventListener("lostpointercapture", this.pointerCancel, true);
    window.addEventListener("keydown", this.escapeGesture, true);
    this.resize();
  }

  setInteractionMode(mode: Tool) {
    this.container.dataset.interactionMode = mode;
  }

  private pointerDown = (event: PointerEvent) => {
    if (event.pointerType === "touch") {
      if (this.gesture) {
        this.gesture.pickOnClick = false;
        return;
      }
      this.gesture = {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        startX: event.clientX,
        startY: event.clientY,
        previousX: event.clientX,
        previousY: event.clientY,
        maxDistanceSquared: 0,
        action: "noop",
        pickOnClick: true,
        lasso: [],
      };
      return;
    }
    if (this.gesture || !event.isPrimary || event.button !== 0) return;
    const action = routeLeftDrag({
      shift: event.shiftKey,
      meta: event.metaKey,
      alt: event.altKey,
      ctrl: event.ctrlKey,
    });
    const point = this.canvasPoint(event);
    this.gesture = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startX: event.clientX,
      startY: event.clientY,
      previousX: event.clientX,
      previousY: event.clientY,
      maxDistanceSquared: 0,
      action,
      pickOnClick:
        !event.shiftKey && !event.metaKey && !event.altKey && !event.ctrlKey,
      lasso: action === "lasso" ? [point] : [],
    };
    this.trackballPrevious =
      action === "rotate" ? this.trackballVector(event) : undefined;
    event.stopImmediatePropagation();
    this.renderer.domElement.setPointerCapture(event.pointerId);
  };

  private pointerMove = (event: PointerEvent) => {
    const gesture = this.gesture;
    if (!gesture || event.pointerId !== gesture.pointerId) {
      if (!this.gesture && event.pointerType !== "touch")
        this.options.onHover(this.raycast(event));
      return;
    }
    if (gesture.pointerType !== "touch") event.stopImmediatePropagation();
    const totalX = event.clientX - gesture.startX;
    const totalY = event.clientY - gesture.startY;
    gesture.maxDistanceSquared = Math.max(
      gesture.maxDistanceSquared,
      totalX * totalX + totalY * totalY,
    );
    const dx = event.clientX - gesture.previousX;
    const dy = event.clientY - gesture.previousY;
    gesture.previousX = event.clientX;
    gesture.previousY = event.clientY;
    if (gesture.action === "rotate") this.rotateStructure(event);
    else if (gesture.action === "rotate-plane") this.rotateInViewPlane(dx);
    else if (gesture.action === "pan") this.panCamera(dx, dy);
    else if (gesture.action === "zoom") this.zoomCamera(dy);
    else if (gesture.action === "lasso") {
      const point = this.canvasPoint(event);
      const previous = gesture.lasso.at(-1)!;
      if ((point.x - previous.x) ** 2 + (point.y - previous.y) ** 2 >= 4)
        gesture.lasso.push(point);
      this.options.onLasso([...gesture.lasso]);
    }
  };

  private pointerUp = (event: PointerEvent) => {
    const gesture = this.gesture;
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    if (gesture.pointerType !== "touch") event.stopImmediatePropagation();
    if (gesture.action === "lasso") {
      const points = gesture.lasso;
      if (isUsableLasso(points))
        this.options.onLassoSelect(this.atomsInLasso(points));
    } else if (
      gesture.pickOnClick &&
      isClickDistance(gesture.maxDistanceSquared)
    ) {
      this.options.onPick(this.raycast(event), false);
    }
    this.clearGesture();
  };

  private pointerCancel = (event: PointerEvent) => {
    if (this.gesture?.pointerId === event.pointerId) this.clearGesture();
  };
  private escapeGesture = (event: KeyboardEvent) => {
    if (event.key === "Escape" && this.gesture) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.clearGesture();
    }
  };
  private clearGesture() {
    const gesture = this.gesture;
    this.gesture = undefined;
    this.trackballPrevious = undefined;
    this.options.onLasso(undefined);
    if (
      gesture?.pointerType !== "touch" &&
      gesture?.pointerId !== undefined &&
      this.renderer.domElement.hasPointerCapture(gesture.pointerId)
    )
      this.renderer.domElement.releasePointerCapture(gesture.pointerId);
  }
  private canvasPoint(event: PointerEvent): CanvasPoint {
    const rect = this.renderer.domElement.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }
  private worldAtomPoint(atom: DisplayAtom): THREE.Vector3 {
    this.rotatableContent.updateWorldMatrix(true, false);
    return this.rotatableContent.localToWorld(
      new THREE.Vector3().fromArray(atom.cartesian),
    );
  }
  private atomsInLasso(points: readonly CanvasPoint[]): number[] {
    const result: number[] = [];
    this.camera.updateMatrixWorld();
    for (const atom of this.visibleAtoms) {
      const projected = this.worldAtomPoint(atom).project(this.camera);
      if (projected.z < -1 || projected.z > 1) continue;
      const point = {
        x: ((projected.x + 1) * this.container.clientWidth) / 2,
        y: ((1 - projected.y) * this.container.clientHeight) / 2,
      };
      if (pointInPolygon(point, points)) result.push(atom.instanceId);
    }
    return result;
  }
  private raycast(event: PointerEvent): number | undefined {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((event.clientX - r.left) / r.width) * 2 - 1,
      -(((event.clientY - r.top) / r.height) * 2 - 1),
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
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

  private trackballVector(event: PointerEvent) {
    const bounds = this.renderer.domElement.getBoundingClientRect();
    const vector = new THREE.Vector3(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      1 - ((event.clientY - bounds.top) / bounds.height) * 2,
      0,
    );
    const lengthSquared = vector.x * vector.x + vector.y * vector.y;
    if (lengthSquared <= 1) vector.z = Math.sqrt(1 - lengthSquared);
    else vector.normalize();
    return vector;
  }

  private rotateStructure(event: PointerEvent) {
    const previous = this.trackballPrevious;
    const current = this.trackballVector(event);
    this.trackballPrevious = current;
    if (!previous || previous.distanceToSquared(current) < 1e-12) return;
    const cameraRotation = this.camera.quaternion.clone();
    const localRotation = new THREE.Quaternion().setFromUnitVectors(
      previous,
      current,
    );
    const worldRotation = cameraRotation
      .clone()
      .multiply(localRotation)
      .multiply(cameraRotation.invert());
    this.rotatablePivot.quaternion.premultiply(worldRotation).normalize();
    this.render();
  }

  private rotateInViewPlane(dx: number) {
    if (!dx) return;
    const viewAxis = new THREE.Vector3();
    this.camera.getWorldDirection(viewAxis);
    const rotation = new THREE.Quaternion().setFromAxisAngle(
      viewAxis.normalize(),
      -dx * 0.01,
    );
    this.rotatablePivot.quaternion.premultiply(rotation).normalize();
    this.render();
  }

  private unitsPerPixel(): number {
    const height = Math.max(1, this.container.clientHeight);
    if (this.camera instanceof THREE.PerspectiveCamera) {
      const distance = this.camera.position.distanceTo(this.controls.target);
      return (
        (2 *
          distance *
          Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2)) /
        height
      );
    }
    const camera = this.camera as THREE.OrthographicCamera;
    return (camera.top - camera.bottom) / (camera.zoom * height);
  }

  private panCamera(dx: number, dy: number) {
    if (!dx && !dy) return;
    const units = this.unitsPerPixel();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(
      this.camera.quaternion,
    );
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(
      this.camera.quaternion,
    );
    const translation = right
      .multiplyScalar(-dx * units)
      .addScaledVector(up, dy * units);
    this.camera.position.add(translation);
    this.controls.target.add(translation);
    this.controls.update();
    this.render();
  }

  private zoomCamera(deltaY: number) {
    if (!deltaY) return;
    const factor = exponentialZoomFactor(deltaY);
    if (this.camera instanceof THREE.PerspectiveCamera) {
      const offset = this.camera.position.clone().sub(this.controls.target);
      const nextDistance = THREE.MathUtils.clamp(
        offset.length() * factor,
        0.05,
        5000,
      );
      this.camera.position
        .copy(this.controls.target)
        .add(offset.setLength(nextDistance));
    } else {
      this.orthographic.zoom = THREE.MathUtils.clamp(
        this.orthographic.zoom / factor,
        0.01,
        100,
      );
      this.orthographic.updateProjectionMatrix();
    }
    this.controls.update();
    this.render();
  }

  setProjection(type: "perspective" | "orthographic") {
    const old = this.camera;
    this.camera = type === "perspective" ? this.perspective : this.orthographic;
    this.camera.position.copy(old.position);
    this.camera.quaternion.copy(old.quaternion);
    this.camera.up.copy(old.up);
    this.controls.object = this.camera;
    this.controls.update();
    this.resize();
  }

  update(
    structure: CrystalStructure | undefined,
    display: DisplayStructure | undefined,
    preset: AtomDisplayStyle,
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
    atomStyleOverrides: AtomStyleOverrides,
    theme: "dark" | "light",
  ) {
    this.clearGesture();
    this.container.dataset.sceneRevision = String(++this.sceneRevision);
    this.container.dataset.axesDepthTest = "false";
    this.container.dataset.labelsDepthTest = "false";
    for (const group of [
      this.structureGroup,
      this.bondGroup,
      this.overlayGroup,
      this.selectionGroup,
      this.cellGroup,
      this.axesGroup,
      this.referenceOverlayGroup,
    ])
      this.disposeGroup(group);
    this.structureGroup = new THREE.Group();
    this.bondGroup = new THREE.Group();
    this.overlayGroup = new THREE.Group();
    this.selectionGroup = new THREE.Group();
    this.cellGroup = new THREE.Group();
    this.axesGroup = new THREE.Group();
    this.referenceOverlayGroup = new THREE.Group();
    this.rotatableContent.add(
      this.structureGroup,
      this.bondGroup,
      this.overlayGroup,
      this.selectionGroup,
    );
    this.referenceGroup.add(
      this.cellGroup,
      this.axesGroup,
      this.referenceOverlayGroup,
    );
    this.atomPickMaps.clear();
    this.atomBatches = [];
    this.display = display;
    this.visibleAtoms = [];
    this.rotatableFitPoints = [];
    this.referenceFitPoints = [];
    this.referenceProbePoints = [];
    this.theme = theme;
    this.preset = preset;
    this.atomStyleOverrides = atomStyleOverrides;
    this.showHydrogen = showHydrogen;
    this.renderer.setClearColor(theme === "dark" ? 0x071014 : 0xf4f7f7, 1);
    this.hemisphere.color.set(theme === "dark" ? 0xddeeff : 0xffffff);
    this.hemisphere.groundColor.set(theme === "dark" ? 0x172128 : 0x89979b);
    if (!display) return this.render();

    this.visibleAtoms = display.atoms.filter(
      (atom) => showHydrogen || !isHydrogen(atom),
    );
    const centroid = this.visibleAtoms
      .reduce(
        (sum, atom) => sum.add(new THREE.Vector3().fromArray(atom.cartesian)),
        new THREE.Vector3(),
      )
      .multiplyScalar(1 / Math.max(1, this.visibleAtoms.length));
    this.rotatablePivot.position.copy(centroid);
    this.rotatableContent.position.copy(centroid).multiplyScalar(-1);
    this.referenceGroup.position.copy(this.rotatableContent.position);
    this.rotatableFitPoints = this.visibleAtoms.map((atom) =>
      new THREE.Vector3().fromArray(atom.cartesian),
    );
    if (showAxes && structure?.cell) {
      const axisSegments = crystallographicAxisSegments(
        structure.cell.fractionalToCartesian,
      );
      const radius = axisRadius(
        axisSegments.map(([, endpoint]) =>
          new THREE.Vector3().fromArray(endpoint).length(),
        ),
      );
      const labelOffset = Math.max(0.18, radius * 3);
      this.referenceFitPoints.push(new THREE.Vector3());
      this.referenceProbePoints = axisSegments.map(([, endpoint]) =>
        new THREE.Vector3().fromArray(endpoint),
      );
      for (const [, endpoint] of axisSegments) {
        const vector = new THREE.Vector3().fromArray(endpoint);
        this.referenceFitPoints.push(
          vector
            .clone()
            .addScaledVector(vector.clone().normalize(), labelOffset),
        );
      }
    }
    const box = new THREE.Box3();
    this.visibleAtoms.forEach((atom) =>
      box.expandByPoint(new THREE.Vector3().fromArray(atom.cartesian)),
    );
    this.structureRadius = box.isEmpty()
      ? 5
      : Math.max(1, box.getBoundingSphere(new THREE.Sphere()).radius);
    this.fitPadding = calculateAtomFitPadding(
      this.visibleAtoms,
      preset,
      atomStyleOverrides,
    );

    const groups = groupAtomsByElement(this.visibleAtoms);
    const geometry = new THREE.SphereGeometry(1, 24, 16);
    for (const [element, atoms] of groups) {
      const el = getElement(element);
      const mesh = new THREE.InstancedMesh(
        geometry,
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.46,
          metalness: el.metal ? 0.12 : 0,
        }),
        atoms.length,
      );
      const ids: number[] = [];
      const dummy = new THREE.Object3D();
      atoms.forEach((atom, index) => {
        const style = effectiveAtomStyle(
          atom.stableId,
          preset,
          atomStyleOverrides,
        );
        dummy.position.fromArray(atom.cartesian);
        dummy.scale.setScalar(effectiveAtomRadius(atom, style));
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
        mesh.setColorAt(
          index,
          new THREE.Color(
            effectiveAtomColor(
              atom,
              atomColorOverrides,
              componentColorOverrides,
            ),
          ),
        );
        ids.push(atom.instanceId);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.atomPickMaps.set(mesh, ids);
      this.atomBatches.push({ mesh, atoms });
      this.structureGroup.add(mesh);
    }

    const offsetPoint = (
      point: readonly [number, number, number],
      offset: readonly [number, number, number] = [0, 0, 0],
    ): readonly [number, number, number] => {
      if (!display.cell) return point;
      const m = display.cell.fractionalToCartesian;
      return [
        point[0] + m[0] * offset[0] + m[1] * offset[1] + m[2] * offset[2],
        point[1] + m[3] * offset[0] + m[4] * offset[1] + m[5] * offset[2],
        point[2] + m[6] * offset[0] + m[7] * offset[1] + m[8] * offset[2],
      ];
    };
    this.rebuildBonds();

    if (showCell && structure?.cell) this.addCell(structure, display);
    if (showAxes && structure?.cell) this.addAxes(structure);
    if (showLabels)
      for (const atom of this.visibleAtoms.slice(0, 250))
        this.overlayGroup.add(
          this.makeLabel(atom.label, atom.cartesian, false),
        );

    this.updateSelection(selected, false);

    if (showContacts)
      for (const contact of contacts.slice(0, 100)) {
        const a = display.atoms[contact.atomAInstanceId];
        const b = display.atoms[contact.atomBInstanceId];
        if (a && b && (showHydrogen || (!isHydrogen(a) && !isHydrogen(b))))
          this.overlayGroup.add(
            this.makeDashed(
              a.cartesian,
              offsetPoint(b.cartesian, contact.latticeShift),
              0xf1b75b,
            ),
          );
      }
    const atomsByStableId = new Map(
      display.atoms.map((atom) => [atom.stableId, atom]),
    );
    for (const measurement of measurements) {
      const atoms = measurement.atomIds
        .map((id) => atomsByStableId.get(id))
        .filter(Boolean);
      for (let index = 1; index < atoms.length; index++)
        this.overlayGroup.add(
          this.makeLine(
            atoms[index - 1]!.cartesian,
            atoms[index]!.cartesian,
            0x62d8cc,
          ),
        );
    }
    this.render();
  }

  updateAtomStyles(
    preset: AtomDisplayStyle,
    atomStyleOverrides: AtomStyleOverrides,
    selected: readonly string[],
  ) {
    this.preset = preset;
    this.atomStyleOverrides = atomStyleOverrides;
    this.fitPadding = calculateAtomFitPadding(
      this.visibleAtoms,
      preset,
      atomStyleOverrides,
    );
    const dummy = new THREE.Object3D();
    for (const { mesh, atoms } of this.atomBatches) {
      atoms.forEach((atom, index) => {
        const style = effectiveAtomStyle(
          atom.stableId,
          preset,
          atomStyleOverrides,
        );
        dummy.position.fromArray(atom.cartesian);
        dummy.scale.setScalar(effectiveAtomRadius(atom, style));
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.rebuildBonds();
    this.updateSelection(selected, false);
    this.render();
  }

  private rebuildBonds() {
    this.disposeGroup(this.bondGroup);
    this.bondGroup = new THREE.Group();
    this.rotatableContent.add(this.bondGroup);
    const display = this.display;
    if (!display) return;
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
    const halves: Record<BondKind, [readonly number[], readonly number[]][]> = {
      line: [],
      "ball-cylinder": [],
      "stick-cylinder": [],
    };
    for (const bond of display.bonds) {
      const atomA = display.atoms[bond.atomAInstanceId];
      const atomB = display.atoms[bond.atomBInstanceId];
      if (!this.showHydrogen && (isHydrogen(atomA) || isHydrogen(atomB)))
        continue;
      const kinds = planBondKinds(
        effectiveAtomStyle(
          atomA.stableId,
          this.preset,
          this.atomStyleOverrides,
        ),
        effectiveAtomStyle(
          atomB.stableId,
          this.preset,
          this.atomStyleOverrides,
        ),
      );
      if (!kinds) continue;
      const a = offsetPoint(atomA.cartesian, bond.cellOffsetA);
      const b = offsetPoint(atomB.cartesian, bond.cellOffsetB);
      const midpoint: readonly number[] = [
        (a[0] + b[0]) / 2,
        (a[1] + b[1]) / 2,
        (a[2] + b[2]) / 2,
      ];
      halves[kinds[0]].push([a, midpoint]);
      halves[kinds[1]].push([midpoint, b]);
    }
    if (halves.line.length)
      this.bondGroup.add(this.makeLineSegments(halves.line, 0x879ba5));
    if (halves["ball-cylinder"].length)
      this.bondGroup.add(
        this.makeInstancedCylinders(halves["ball-cylinder"], 0.1, 0xa8b1b6),
      );
    if (halves["stick-cylinder"].length)
      this.bondGroup.add(
        this.makeInstancedCylinders(halves["stick-cylinder"], 0.16, 0xa8b1b6),
      );
  }

  updateSelection(selected: readonly string[], render = true) {
    this.disposeGroup(this.selectionGroup);
    this.selectionGroup = new THREE.Group();
    this.rotatableContent.add(this.selectionGroup);
    const selectedIds = new Set(selected);
    const selectedAtoms = this.visibleAtoms.filter((atom) =>
      selectedIds.has(atom.stableId),
    );
    if (selectedAtoms.length) {
      const mesh = new THREE.InstancedMesh(
        new THREE.SphereGeometry(1, 24, 16),
        new THREE.MeshBasicMaterial({
          color: this.theme === "dark" ? 0xff77c8 : 0xb0006f,
          side: THREE.BackSide,
          transparent: true,
          opacity: 0.95,
          depthTest: true,
          depthWrite: false,
        }),
        selectedAtoms.length,
      );
      const dummy = new THREE.Object3D();
      selectedAtoms.forEach((atom, index) => {
        const style = effectiveAtomStyle(
          atom.stableId,
          this.preset,
          this.atomStyleOverrides,
        );
        dummy.position.fromArray(atom.cartesian);
        dummy.scale.setScalar(
          highlightRadius(effectiveAtomRadius(atom, style), style),
        );
        dummy.updateMatrix();
        mesh.setMatrixAt(index, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.userData.selectionHighlight = true;
      this.selectionGroup.add(mesh);
    }
    if (render) this.render();
  }

  private addCell(structure: CrystalStructure, display: DisplayStructure) {
    const cell = structure.cell!;
    const p = display.packing;
    const ranges =
      p.scope === "packing"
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
            new THREE.Vector3(
              cell.fractionalToCartesian[0] * x +
                cell.fractionalToCartesian[1] * y +
                cell.fractionalToCartesian[2] * z,
              cell.fractionalToCartesian[3] * x +
                cell.fractionalToCartesian[4] * y +
                cell.fractionalToCartesian[5] * z,
              cell.fractionalToCartesian[6] * x +
                cell.fractionalToCartesian[7] * y +
                cell.fractionalToCartesian[8] * z,
            ),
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
    this.referenceFitPoints.push(...corners.map((corner) => corner.clone()));
    this.cellGroup.add(
      this.makeLineSegments(
        edges.map(([a, b]) => [corners[a].toArray(), corners[b].toArray()]),
        this.theme === "dark" ? 0x52636b : 0x66757b,
      ),
    );
  }

  private addAxes(structure: CrystalStructure) {
    const m = structure.cell!.fractionalToCartesian;
    const segments = crystallographicAxisSegments(m);
    const vectors = segments.map(([, endpoint]) =>
      new THREE.Vector3().fromArray(endpoint),
    );
    const radius = axisRadius(vectors.map((vector) => vector.length()));
    const mesh = this.makeInstancedCylinders(segments, radius, 0xffffff, true);
    this.container.dataset.axesDepthTest = String(
      mesh.material.depthTest && mesh.material.depthWrite,
    );
    [0xef6767, 0x78ce78, 0x6b9dea].forEach((color, index) =>
      mesh.setColorAt(index, new THREE.Color(color)),
    );
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.userData.crystallographicAxes = true;
    this.axesGroup.add(mesh);
    const offset = Math.max(0.18, radius * 3);
    vectors.forEach((vector, index) => {
      const position = vector
        .clone()
        .addScaledVector(vector.clone().normalize(), offset);
      this.referenceOverlayGroup.add(
        this.makeLabel(["a", "b", "c"][index], position.toArray(), true),
      );
    });
  }

  private makeInstancedCylinders(
    segments: readonly (readonly [readonly number[], readonly number[]])[],
    radius: number,
    color: number,
    unlit = false,
  ) {
    const material = unlit
      ? new THREE.MeshBasicMaterial({ color })
      : new THREE.MeshStandardMaterial({ color, roughness: 0.55 });
    const mesh = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(radius, radius, 1, 12),
      material,
      segments.length,
    );
    const up = new THREE.Vector3(0, 1, 0);
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const midpoint = new THREE.Vector3();
    const direction = new THREE.Vector3();
    const scale = new THREE.Vector3();
    segments.forEach(([a, b], index) => {
      const start = new THREE.Vector3().fromArray(a);
      const end = new THREE.Vector3().fromArray(b);
      direction.subVectors(end, start);
      midpoint.addVectors(start, end).multiplyScalar(0.5);
      const length = direction.length();
      quaternion.setFromUnitVectors(
        up,
        length > 1e-12 ? direction.clone().normalize() : up,
      );
      scale.set(1, length, 1);
      matrix.compose(midpoint, quaternion, scale);
      mesh.setMatrixAt(index, matrix);
      mesh.setColorAt(index, new THREE.Color(color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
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
  private makeLabel(
    text: string,
    position: readonly number[],
    compact: boolean,
  ) {
    const canvas = document.createElement("canvas");
    canvas.width = compact ? 96 : 256;
    canvas.height = 64;
    const context = canvas.getContext("2d")!;
    context.fillStyle =
      this.theme === "dark" ? "rgba(7,16,20,.9)" : "rgba(244,247,247,.94)";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = this.theme === "dark" ? "#78909a" : "#596a70";
    context.strokeRect(1, 1, canvas.width - 2, canvas.height - 2);
    context.fillStyle = this.theme === "dark" ? "#f4fbfb" : "#132126";
    context.font = `${compact ? 42 : 30}px system-ui`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(text, canvas.width / 2, 32);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.SpriteMaterial({
      map: texture,
      depthTest: true,
      depthWrite: false,
    });
    this.container.dataset.labelsDepthTest = String(material.depthTest);
    const sprite = new THREE.Sprite(material);
    sprite.position.fromArray(position);
    if (!compact) sprite.position.y += 0.55;
    sprite.scale.set(compact ? 0.6 : 1.6, 0.4, 1);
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

  private worldFitBounds(): THREE.Box3 {
    this.rotatableContent.updateWorldMatrix(true, false);
    this.referenceGroup.updateWorldMatrix(true, false);
    const box = new THREE.Box3();
    for (const point of this.rotatableFitPoints)
      box.expandByPoint(this.rotatableContent.localToWorld(point.clone()));
    for (const point of this.referenceFitPoints)
      box.expandByPoint(this.referenceGroup.localToWorld(point.clone()));
    if (!box.isEmpty()) box.expandByScalar(this.fitPadding);
    return box;
  }

  private fitWithBasis(forward: THREE.Vector3, up: THREE.Vector3) {
    const box = this.worldFitBounds();
    if (box.isEmpty()) return;
    forward.normalize();
    up.addScaledVector(forward, -up.dot(forward)).normalize();
    const right = new THREE.Vector3().crossVectors(forward, up).normalize();
    const center = box.getCenter(new THREE.Vector3());
    const corners: THREE.Vector3[] = [];
    for (const x of [box.min.x, box.max.x])
      for (const y of [box.min.y, box.max.y])
        for (const z of [box.min.z, box.max.z])
          corners.push(new THREE.Vector3(x, y, z).sub(center));
    const halfWidth = Math.max(
      0.5,
      ...corners.map((corner) => Math.abs(corner.dot(right)) * 1.08),
    );
    const halfHeight = Math.max(
      0.5,
      ...corners.map((corner) => Math.abs(corner.dot(up)) * 1.08),
    );
    const halfDepth = Math.max(
      0.5,
      ...corners.map((corner) => Math.abs(corner.dot(forward)) * 1.08),
    );
    const aspect = Math.max(
      0.01,
      this.container.clientWidth / this.container.clientHeight,
    );
    const tangent = Math.tan(
      THREE.MathUtils.degToRad(this.perspective.fov) / 2,
    );
    const distance =
      Math.max(halfHeight / tangent, halfWidth / (tangent * aspect)) +
      halfDepth;
    this.camera.up.copy(up);
    this.camera.position.copy(center).addScaledVector(forward, -distance);
    this.controls.target.copy(center);
    this.perspective.near = Math.max(0.01, distance - halfDepth * 1.5);
    this.perspective.far = Math.max(
      this.perspective.near + 1,
      distance + halfDepth * 2,
    );
    const orthoHeight = Math.max(halfHeight, halfWidth / aspect);
    this.orthographic.zoom = 1;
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
    if (forward.lengthSq() < 1e-12) forward.copy(DEFAULT_FORWARD);
    this.fitWithBasis(forward, this.camera.up.clone());
  }
  orientAndFit(axis: CrystallographicAxis) {
    if (!this.display?.cell) return;
    const view = getCrystallographicView(this.display.cell, axis);
    this.fitWithBasis(
      new THREE.Vector3()
        .fromArray(view.forward)
        .applyQuaternion(this.rotatablePivot.quaternion),
      new THREE.Vector3()
        .fromArray(view.up)
        .applyQuaternion(this.rotatablePivot.quaternion),
    );
  }
  center(stableId: string) {
    const atom = this.display?.atoms.find((item) => item.stableId === stableId);
    if (atom) {
      this.controls.target.copy(this.worldAtomPoint(atom));
      this.controls.update();
      this.render();
    }
  }
  project(
    atomId: number,
  ): { x: number; y: number; visible: boolean } | undefined {
    const atom = this.display?.atoms[atomId];
    if (!atom) return;
    const p = this.worldAtomPoint(atom).project(this.camera);
    return {
      x: ((p.x + 1) * this.container.clientWidth) / 2,
      y: ((1 - p.y) * this.container.clientHeight) / 2,
      visible: p.z >= -1 && p.z <= 1,
    };
  }
  reset() {
    this.clearGesture();
    this.rotatablePivot.quaternion.identity();
    this.orthographic.zoom = 1;
    this.orthographic.updateProjectionMatrix();
    this.fitWithBasis(DEFAULT_FORWARD.clone(), DEFAULT_UP.clone());
  }
  private resize() {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(width, height, false);
    this.resizeCamera(width / height);
    this.render();
  }
  private updateLights() {
    this.camera.updateMatrixWorld();
    const quaternion = this.camera.quaternion;
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(quaternion);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(quaternion);
    const target = this.controls.target;
    const distance = Math.max(10, this.structureRadius * 2);
    this.key.position
      .copy(target)
      .addScaledVector(forward, -distance)
      .addScaledVector(right, 0.5 * distance)
      .addScaledVector(up, 0.6 * distance);
    this.fill.position
      .copy(target)
      .addScaledVector(forward, -0.7 * distance)
      .addScaledVector(right, -0.6 * distance)
      .addScaledVector(up, -0.1 * distance);
    this.rim.position
      .copy(target)
      .addScaledVector(forward, 0.8 * distance)
      .addScaledVector(up, 0.5 * distance);
    for (const light of [this.key, this.fill, this.rim]) {
      light.target.position.copy(target);
      light.target.updateMatrixWorld();
    }
  }
  private updateDebugData() {
    this.camera.updateMatrixWorld();
    const project = (point: THREE.Vector3) => {
      const value = point.clone().project(this.camera);
      return [value.x, value.y, value.z].map((item) => Number(item.toFixed(6)));
    };
    this.container.dataset.structureQuaternion = [
      this.rotatablePivot.quaternion.x,
      this.rotatablePivot.quaternion.y,
      this.rotatablePivot.quaternion.z,
      this.rotatablePivot.quaternion.w,
    ]
      .map((item) => item.toFixed(6))
      .join(",");
    this.container.dataset.cameraPosition = this.camera.position
      .toArray()
      .map((item) => item.toFixed(6))
      .join(",");
    this.container.dataset.cameraTarget = this.controls.target
      .toArray()
      .map((item) => item.toFixed(6))
      .join(",");
    this.container.dataset.orthographicZoom = this.orthographic.zoom.toFixed(6);
    this.referenceGroup.updateWorldMatrix(true, false);
    this.container.dataset.referenceProjection = JSON.stringify(
      this.referenceProbePoints.map((point) =>
        project(this.referenceGroup.localToWorld(point.clone())),
      ),
    );
    this.container.dataset.structureProjection = JSON.stringify(
      this.visibleAtoms
        .slice(0, 8)
        .map((atom) => project(this.worldAtomPoint(atom))),
    );
    const bounds = this.worldFitBounds();
    const projectedBounds: number[][] = [];
    if (!bounds.isEmpty())
      for (const x of [bounds.min.x, bounds.max.x])
        for (const y of [bounds.min.y, bounds.max.y])
          for (const z of [bounds.min.z, bounds.max.z])
            projectedBounds.push(project(new THREE.Vector3(x, y, z)));
    this.container.dataset.fitBoundsProjection =
      JSON.stringify(projectedBounds);
  }
  private renderNow() {
    this.updateLights();
    this.updateDebugData();
    this.renderer.render(this.scene, this.camera);
  }
  render() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.renderNow());
  }
  screenshot(width: number, height: number, transparent = false): string {
    const size = new THREE.Vector2();
    this.renderer.getSize(size);
    const clear = this.renderer.getClearAlpha();
    this.renderer.setClearAlpha(transparent ? 0 : 1);
    this.renderer.setSize(width, height, false);
    this.resizeCamera(width / height);
    this.renderNow();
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
    const span = (this.orthographic.top - this.orthographic.bottom) / 2;
    this.orthographic.left = -span * aspect;
    this.orthographic.right = span * aspect;
    this.orthographic.updateProjectionMatrix();
  }
  private disposeGroup(group: THREE.Group) {
    group.parent?.remove(group);
    group.traverse((object) => {
      const mesh = object as THREE.Mesh;
      mesh.geometry?.dispose();
      const materials = Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material];
      materials.filter(Boolean).forEach((material) => {
        const textured = material as THREE.Material & { map?: THREE.Texture };
        textured.map?.dispose();
        material.dispose();
      });
    });
  }
  dispose() {
    this.clearGesture();
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener("pointerdown", this.pointerDown, true);
    canvas.removeEventListener("pointermove", this.pointerMove, true);
    canvas.removeEventListener("pointerup", this.pointerUp, true);
    canvas.removeEventListener("pointercancel", this.pointerCancel, true);
    canvas.removeEventListener("lostpointercapture", this.pointerCancel, true);
    window.removeEventListener("keydown", this.escapeGesture, true);
    this.controls.dispose();
    for (const group of [
      this.structureGroup,
      this.bondGroup,
      this.overlayGroup,
      this.selectionGroup,
      this.cellGroup,
      this.axesGroup,
      this.referenceOverlayGroup,
    ])
      this.disposeGroup(group);
    this.renderer.dispose();
    canvas.remove();
  }
}
