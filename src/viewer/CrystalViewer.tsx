import { useEffect, useRef, useState } from "react";
import { useAppStore } from "../app/store";
import { SceneController } from "./SceneController";
import type { CanvasPoint } from "./interactions";

function handleScenePick(id: number | undefined, modified: boolean) {
  const state = useAppStore.getState();
  if (id !== undefined) {
    state.pickAtom(id);
    return;
  }
  if (state.tool === "select" && !modified) state.clearSelection();
}

export function CrystalViewer() {
  const ref = useRef<HTMLDivElement>(null);
  const controller = useRef<SceneController | null>(null);
  const [hovered, setHovered] = useState<number>();
  const [lasso, setLasso] = useState<readonly CanvasPoint[]>();
  const state = useAppStore();

  useEffect(() => {
    if (!ref.current) return;
    controller.current = new SceneController(ref.current, {
      onPick: handleScenePick,
      onHover: setHovered,
      onLasso: setLasso,
      onLassoSelect: (instanceIds) => {
        const current = useAppStore.getState();
        const stableIds = instanceIds
          .map((id) => current.display?.atoms[id]?.stableId)
          .filter((id): id is string => Boolean(id));
        current.toggleAtomSelections(stableIds);
      },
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
    const current = useAppStore.getState();
    controller.current?.update(
      state.structure,
      state.display,
      current.preset,
      state.showHydrogen,
      state.showCell,
      state.showAxes,
      state.showLabels,
      current.selectedAtomIds,
      state.contacts,
      state.showContacts,
      state.measurements,
      state.atomColorOverrides,
      state.componentColorOverrides,
      current.atomStyleOverrides,
      state.theme,
    );
  }, [
    state.structure,
    state.display,
    state.showHydrogen,
    state.showCell,
    state.showAxes,
    state.showLabels,
    state.contacts,
    state.showContacts,
    state.measurements,
    state.atomColorOverrides,
    state.componentColorOverrides,
    state.theme,
  ]);
  useEffect(
    () =>
      controller.current?.updateAtomStyles(
        state.preset,
        state.atomStyleOverrides,
        useAppStore.getState().selectedAtomIds,
      ),
    [state.preset, state.atomStyleOverrides],
  );
  useEffect(
    () => controller.current?.updateSelection(state.selectedAtomIds),
    [state.selectedAtomIds],
  );
  useEffect(
    () => controller.current?.setInteractionMode(state.tool),
    [state.tool],
  );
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
      role="application"
      tabIndex={0}
      aria-describedby="viewer-interaction-help"
      data-atom-count={state.display?.atoms.length ?? 0}
      data-bond-count={state.display?.bonds.length ?? 0}
      data-component-count={componentCount}
      data-max-bond-length={maximumBondLength}
      data-finite-offset-bond-count={finiteOffsetBondCount}
      data-component-colored-atom-count={componentColoredAtomCount}
      data-style-override-count={Object.keys(state.atomStyleOverrides).length}
      data-selected-count={state.selectedAtomIds.length}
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
      <div id="viewer-interaction-help" className="tool-instruction">
        {state.tool === "select"
          ? "Click atom: toggle · Drag: rotate model · Shift-drag: rotate in view plane · Command/Meta-drag: pan · Option/Alt-drag: lasso · Ctrl-drag: zoom"
          : `${state.tool}: click atom ${state.selectedAtomIds.length + 1} of ${
              { distance: 2, angle: 3, torsion: 4 }[state.tool]
            } · Drag rotate · Shift-drag rotate in view plane · Command/Meta-drag pan · Option/Alt-drag lasso · Ctrl-drag zoom`}
      </div>
      {lasso && lasso.length > 1 && (
        <svg className="selection-lasso" aria-hidden="true">
          <polygon
            points={lasso.map((point) => `${point.x},${point.y}`).join(" ")}
          />
        </svg>
      )}
      {hoverAtom && (
        <div className="hover-card">
          {hoverAtom.label} · {hoverAtom.element}
          <br />
          {hoverAtom.cartesian.map((value) => value.toFixed(3)).join(", ")} Å
        </div>
      )}
    </div>
  );
}
