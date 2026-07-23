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
      state.selected,
      state.contacts,
      state.showContacts,
      state.measurements,
    );
  }, [
    state.structure,
    state.display,
    state.preset,
    state.showHydrogen,
    state.showCell,
    state.showAxes,
    state.showLabels,
    state.selected,
    state.contacts,
    state.showContacts,
    state.measurements,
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
    else if (action.atomId !== undefined)
      controller.current?.center(action.atomId);
  }, [state.cameraAction]);

  const hoverAtom =
    hovered !== undefined ? state.display?.atoms[hovered] : undefined;
  return (
    <div
      className="viewer"
      ref={ref}
      role="img"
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
          {state.tool}: select atom {state.selected.length + 1} of{" "}
          {{ distance: 2, angle: 3, torsion: 4 }[state.tool]}
        </div>
      )}
    </div>
  );
}
