import { useEffect, useRef, useState } from "react";
import { useAppStore } from "../app/store";
import { SceneController } from "./SceneController";

function handleScenePick(id: number | undefined, shift: boolean) {
  const state = useAppStore.getState();
  if (id === undefined) {
    if (state.tool === "select") state.clearSelection();
    return;
  }
  state.pickAtom(id, shift);
}

export function CrystalViewer() {
  const ref = useRef<HTMLDivElement>(null);
  const controller = useRef<SceneController | null>(null);
  const [hovered, setHovered] = useState<number>();
  const state = useAppStore();

  useEffect(() => {
    if (!ref.current) return;
    controller.current = new SceneController(ref.current, {
      onPick: handleScenePick,
      onHover: setHovered,
    });
    const onShot = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          width: number;
          height: number;
          transparent: boolean;
        }>
      ).detail;
      const url = controller.current?.screenshot(
        detail.width,
        detail.height,
        detail.transparent,
      );
      if (url) {
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = `open-crystal-view-${detail.width}x${detail.height}.png`;
        anchor.click();
      }
    };
    window.addEventListener("ocv-screenshot", onShot);
    return () => {
      window.removeEventListener("ocv-screenshot", onShot);
      controller.current?.dispose();
    };
  }, []);

  useEffect(() => {
    controller.current?.update(
      state.structure,
      state.display,
      state.preset,
      state.showHydrogen,
      state.showCell,
      state.showAxes,
      state.showLabels,
      state.selectedAtomIds,
      state.contacts,
      state.showContacts,
      state.measurements,
      state.atomColorOverrides,
      state.componentColorOverrides,
    );
  }, [
    state.structure,
    state.display,
    state.preset,
    state.showHydrogen,
    state.showCell,
    state.showAxes,
    state.showLabels,
    state.selectedAtomIds,
    state.contacts,
    state.showContacts,
    state.measurements,
    state.atomColorOverrides,
    state.componentColorOverrides,
  ]);
  useEffect(
    () => controller.current?.setProjection(state.projection),
    [state.projection],
  );
  useEffect(() => {
    const action = state.cameraAction;
    if (!action) return;
    if (action.type === "fit") controller.current?.fit();
    else if (action.type === "reset") controller.current?.reset();
    else if (action.type === "orient" && action.axis)
      controller.current?.orientAndFit(action.axis);
    else if (action.atomId !== undefined)
      controller.current?.center(action.atomId);
  }, [state.cameraAction]);

  const hoverAtom =
    hovered !== undefined ? state.display?.atoms[hovered] : undefined;
  const componentCount = new Set(
    state.display?.atoms.map((atom) => atom.componentInstanceId),
  ).size;
  const maximumBondLength = Math.max(
    0,
    ...(state.display?.bonds.map((bond) => {
      const atomA = state.display!.atoms[bond.atomAInstanceId];
      const atomB = state.display!.atoms[bond.atomBInstanceId];
      return Math.hypot(
        atomA.cartesian[0] - atomB.cartesian[0],
        atomA.cartesian[1] - atomB.cartesian[1],
        atomA.cartesian[2] - atomB.cartesian[2],
      );
    }) ?? []),
  );
  const finiteOffsetBondCount =
    state.display?.bonds.filter((bond) => {
      const atom = state.display!.atoms[bond.atomAInstanceId];
      const offsets = [
        ...(bond.cellOffsetA ?? [0, 0, 0]),
        ...(bond.cellOffsetB ?? [0, 0, 0]),
      ];
      return atom.componentKind === "finite-molecule" && offsets.some(Boolean);
    }).length ?? 0;
  const componentColoredAtomCount =
    state.display?.atoms.filter(
      (atom) => state.componentColorOverrides[atom.componentInstanceId],
    ).length ?? 0;
  return (
    <div
      className="viewer"
      ref={ref}
      role="img"
      data-atom-count={state.display?.atoms.length ?? 0}
      data-bond-count={state.display?.bonds.length ?? 0}
      data-component-count={componentCount}
      data-max-bond-length={maximumBondLength}
      data-finite-offset-bond-count={finiteOffsetBondCount}
      data-component-colored-atom-count={componentColoredAtomCount}
      data-has-periodic-graph-shift={
        state.prepared?.bonds.some((bond) => bond.shiftAToB.some(Boolean)) ??
        false
      }
      aria-label={
        state.structure
          ? `Interactive 3D view of ${state.structure.metadata.title}`
          : "Empty crystal structure viewport"
      }
    >
      {hoverAtom && (
        <div className="hover-card">
          {hoverAtom.label} · {hoverAtom.element}
          <br />
          {hoverAtom.cartesian.map((v) => v.toFixed(3)).join(", ")} Å
        </div>
      )}
      {state.tool !== "select" && (
        <div className="tool-instruction">
          {state.tool}: select atom {state.selectedAtomIds.length + 1} of{" "}
          {{ distance: 2, angle: 3, torsion: 4 }[state.tool]}
        </div>
      )}
    </div>
  );
}
