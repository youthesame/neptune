import { useEffect, useRef, useState } from "react";
import {
  Box,
  Camera,
  Download,
  FileUp,
  Focus,
  Info,
  Moon,
  PanelRight,
  Sun,
  Upload,
  X,
} from "lucide-react";
import type { CrystallographicAxis } from "../core/camera";
import { validateFileSize } from "../core/limits";
import type {
  AtomDisplayStyle,
  CrystalStructure,
  DisplayStructure,
  PreparedStructure,
} from "../core/model";
import { defaultPacking } from "../core/pipeline";
import {
  detectFormat,
  downloadText,
  writeDisplayXyz,
  writeExpandedCif,
  writeSourceCif,
} from "../formats";
import { CrystalViewer } from "../viewer/CrystalViewer";
import { StructureWorkerClient } from "../workers/client";
import type { WorkerRequest } from "../workers/protocol";
import { Inspector } from "./Inspector";
import { StructureInformationDialog } from "./StructureInformationDialog";
import { useAppStore } from "./store";

const samples = [
  {
    name: "Sodium chloride",
    file: "sodium-chloride.cif",
    kind: "Periodic ionic crystal",
  },
  { name: "Diamond", file: "diamond.cif", kind: "Covalent crystal" },
  { name: "Water", file: "water.pdb", kind: "Small PDB molecule" },
  { name: "Benzene", file: "benzene.xyz", kind: "XYZ bond inference" },
];
const presets: [AtomDisplayStyle, string][] = [
  ["ball-and-stick", "Ball-and-stick"],
  ["stick", "Stick"],
  ["space-filling", "Space-filling"],
  ["wireframe", "Wireframe"],
  ["atom-only", "Atom-only"],
];
const axes: { axis: CrystallographicAxis; label: string }[] = [
  { axis: "a", label: "View along direct lattice vector a" },
  { axis: "b", label: "View along direct lattice vector b" },
  { axis: "c", label: "View along direct lattice vector c" },
  {
    axis: "a*",
    label: "View along reciprocal vector a star, normal to the (100) plane",
  },
  {
    axis: "b*",
    label: "View along reciprocal vector b star, normal to the (010) plane",
  },
  {
    axis: "c*",
    label: "View along reciprocal vector c star, normal to the (001) plane",
  },
];

export default function App() {
  const state = useAppStore();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [announce, setAnnounce] = useState("");
  const [comparisonCount, setComparisonCount] = useState(0);
  const [worker] = useState(() => new StructureWorkerClient());
  const loadGeneration = useRef(0);
  const activeLoadRequest = useRef<string | undefined>(undefined);

  async function openFile(file: File) {
    if (activeLoadRequest.current) worker.cancel(activeLoadRequest.current);
    const generation = ++loadGeneration.current;
    const loading = `Reading ${file.name}`;
    const isCurrent = () => generation === loadGeneration.current;
    const request = async <T,>(payload: WorkerRequest): Promise<T> => {
      activeLoadRequest.current = payload.requestId;
      try {
        return await worker.request<T>(payload);
      } finally {
        if (activeLoadRequest.current === payload.requestId)
          activeLoadRequest.current = undefined;
      }
    };
    state.set({ loading, error: undefined });
    try {
      validateFileSize(file.size);
      const text = await file.text();
      if (!isCurrent()) return;
      const format = detectFormat(file.name, text);
      let choice: string | number | undefined;
      const inspection = await request<{
        cifBlocks?: string[];
        pdbModels?: number;
      }>({
        requestId: crypto.randomUUID(),
        type: "inspect-file",
        format,
        text,
      });
      if (!isCurrent()) return;
      if ((inspection.cifBlocks?.length ?? 0) > 1) {
        if (!isCurrent()) return;
        const blocks = inspection.cifBlocks!;
        const selected = window.prompt(
          `Choose a CIF data block:\n${blocks.join("\n")}`,
          blocks[0],
        );
        if (selected === null || !isCurrent()) return;
        choice = selected;
      } else if ((inspection.pdbModels ?? 0) > 1) {
        if (!isCurrent()) return;
        const selected = window.prompt(
          `Choose PDB model 1–${inspection.pdbModels}`,
          "1",
        );
        if (selected === null || !isCurrent()) return;
        choice = Number(selected);
      }
      const structure = await request<CrystalStructure>({
        requestId: crypto.randomUUID(),
        type: "parse",
        text,
        filename: file.name,
        format,
        choice,
      });
      if (!isCurrent()) return;
      const prepared = await request<PreparedStructure>({
        requestId: crypto.randomUUID(),
        type: "prepare",
        structure,
      });
      if (!isCurrent()) return;
      const display = await request<DisplayStructure>({
        requestId: crypto.randomUUID(),
        type: "build-display",
        structure,
        prepared,
        settings: defaultPacking(structure),
      });
      if (!isCurrent()) return;
      state.setStructureData(structure, prepared, display);
      setAnnounce(
        `${file.name} loaded with ${structure.atoms.length} source atoms`,
      );
    } catch (error) {
      if (isCurrent()) {
        state.set({ error: (error as Error).message });
        setAnnounce(`Load failure: ${(error as Error).message}`);
      }
    } finally {
      if (isCurrent()) state.clearLoading(loading);
    }
  }
  async function openSample(file: string) {
    const response = await fetch(`${import.meta.env.BASE_URL}samples/${file}`);
    if (!response.ok) throw new Error(`Could not load sample ${file}`);
    await openFile(new File([await response.blob()], file));
  }

  useEffect(() => () => worker.dispose(), [worker]);
  useEffect(() => {
    const count = (event: Event) =>
      setComparisonCount((event as CustomEvent<number>).detail);
    window.addEventListener("neptune-comparison-count", count);
    return () => window.removeEventListener("neptune-comparison-count", count);
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
        target.isContentEditable
      )
        return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === "o") {
        event.preventDefault();
        input.current?.click();
      } else if (
        event.altKey &&
        ["KeyA", "KeyB", "KeyC"].includes(event.code)
      ) {
        event.preventDefault();
        const axis = event.code.slice(-1).toLowerCase() as "a" | "b" | "c";
        state.requestCamera("orient", event.shiftKey ? `${axis}*` : axis);
      } else if (key === "f") state.requestCamera("fit");
      else if (key === "r") state.requestCamera("reset");
      else if (key === "escape") {
        state.set({
          tool: "select",
          inspectorOpen: false,
          selectionEditing: false,
        });
        state.clearSelection();
      } else if (key === "backspace" && state.tool !== "select")
        state.set({ selectedAtomIds: state.selectedAtomIds.slice(0, -1) });
      else if (key >= "1" && key <= "5")
        state.set({ preset: presets[Number(key) - 1][0] });
      else if (key === "m")
        state.set({ tool: "distance", selectedAtomIds: [] });
      else if (key === "l") state.set({ showLabels: !state.showLabels });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state]);

  const drop = (event: React.DragEvent) => {
    event.preventDefault();
    setDrag(false);
    const file = event.dataTransfer.files[0];
    if (file) void openFile(file);
  };
  return (
    <div
      className={`app ${state.theme}`}
      onDragOver={(event) => {
        event.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={drop}
    >
      <header className="topbar">
        <div className="brand">
          <Box />
          <span>Neptune</span>
        </div>
        <button className="primary" onClick={() => input.current?.click()}>
          <FileUp />
          Open file
        </button>
        <input
          ref={input}
          hidden
          type="file"
          accept=".cif,.pdb,.ent,.xyz"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void openFile(file);
            event.currentTarget.value = "";
          }}
        />
        <div className="filename">
          {state.structure?.metadata.filename ??
            "Local files stay on this device"}
        </div>
        {state.structure && (
          <button
            className="mobile-compact"
            id="structure-information-trigger"
            aria-label="Structure information"
            onClick={() => state.set({ structureInfoOpen: true })}
          >
            <Info />
            <span>Structure information</span>
          </button>
        )}
        {state.structure && (
          <button
            className="mobile-compact"
            aria-label={`Compare structures, ${comparisonCount} in collection`}
            onClick={() =>
              state.set({ rightTab: "compare", inspectorOpen: true })
            }
          >
            <span>Compare</span>
            <span className="count-badge">{comparisonCount}</span>
          </button>
        )}
        {state.structure && (
          <button
            className="inspector-toggle"
            aria-expanded={state.inspectorOpen}
            onClick={() => state.set({ inspectorOpen: !state.inspectorOpen })}
          >
            <PanelRight />
            <span>Inspector</span>
          </button>
        )}
        <button
          className="icon"
          aria-label="Toggle theme"
          onClick={() =>
            state.set({ theme: state.theme === "dark" ? "light" : "dark" })
          }
        >
          {state.theme === "dark" ? <Sun /> : <Moon />}
        </button>
        {state.structure && <ExportMenu />}
      </header>
      {state.structure ? (
        <main
          className={`workspace ${state.inspectorOpen ? "inspector-open" : ""}`}
        >
          <section className="viewport-wrap">
            <ViewportToolbar />
            <CrystalViewer />
          </section>
          <aside className="right-panel" aria-label="Inspector">
            <button
              className="drawer-close icon"
              aria-label="Close inspector"
              onClick={() => state.set({ inspectorOpen: false })}
            >
              <X />
            </button>
            <Inspector worker={worker} />
          </aside>
        </main>
      ) : (
        <EmptyState
          onOpen={() => input.current?.click()}
          onSample={(file) => void openSample(file)}
        />
      )}
      {state.selectedAtomIds.length > 0 && !state.selectionEditing && (
        <div className="selection-bar" aria-live="polite">
          <strong>{state.selectedAtomIds.length} atoms selected</strong>
          <button
            onClick={() =>
              state.set({ selectionEditing: true, inspectorOpen: true })
            }
          >
            Edit selection
          </button>
          <button onClick={state.clearSelection}>Clear selection</button>
        </div>
      )}
      <StatusBar />
      <StructureInformationDialog />
      {drag && (
        <div className="drop-overlay">
          <Upload />
          Drop CIF, PDB, or XYZ to open
        </div>
      )}
      {state.loading && (
        <div className="loading" role="status">
          {state.loading}…
        </div>
      )}
      {state.error && (
        <div className="error-banner" role="alert">
          <span>{state.error}</span>
          <button
            aria-label="Dismiss error"
            onClick={() => state.set({ error: undefined })}
          >
            <X />
          </button>
        </div>
      )}
      <div className="sr-only" aria-live="polite">
        {announce}
      </div>
    </div>
  );
}

function ViewportToolbar() {
  const state = useAppStore();
  return (
    <div className="viewport-toolbar">
      <button
        className={state.tool === "select" ? "active" : ""}
        onClick={() => state.set({ tool: "select" })}
      >
        Select
      </button>
      <button onClick={() => state.requestCamera("fit")}>
        <Focus />
        Fit
      </button>
      <button onClick={() => state.requestCamera("reset")}>Reset</button>
      <div
        className="axis-group"
        aria-label="Crystallographic camera orientations"
      >
        {axes.map(({ axis, label }) => (
          <button
            key={axis}
            disabled={!state.structure?.cell}
            aria-label={label}
            title={label}
            onClick={() => state.requestCamera("orient", axis)}
          >
            {axis}
          </button>
        ))}
      </div>
      <select
        aria-label="Global display style"
        value={state.preset}
        onChange={(event) =>
          state.set({ preset: event.target.value as AtomDisplayStyle })
        }
      >
        {presets.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <button
        onClick={() =>
          state.set({
            projection:
              state.projection === "perspective"
                ? "orthographic"
                : "perspective",
          })
        }
      >
        <Camera />
        {state.projection}
      </button>
      <button
        onClick={() =>
          window.dispatchEvent(
            new CustomEvent("ocv-screenshot", {
              detail: { width: 1920, height: 1080, transparent: false },
            }),
          )
        }
      >
        PNG
      </button>
    </div>
  );
}
function EmptyState({
  onOpen,
  onSample,
}: {
  onOpen: () => void;
  onSample: (file: string) => void;
}) {
  return (
    <main className="empty">
      <div className="cell-illustration" aria-hidden="true">
        {Array.from({ length: 8 }, (_, index) => (
          <i key={index} />
        ))}
      </div>
      <div>
        <p className="eyebrow">BROWSER-ONLY CRYSTALLOGRAPHY</p>
        <h1>
          Inspect crystal structures
          <br />
          without sending them anywhere.
        </h1>
        <p className="lede">
          Open CIF as the primary format, plus useful PDB and XYZ files. Explore
          symmetry, contiguous molecular packing, measurements, disorder, and
          geometric contacts in an original open-source viewer.
        </p>
        <button className="hero-button" onClick={onOpen}>
          <FileUp />
          Open CIF, PDB, or XYZ
        </button>
        <p className="privacy">
          Files stay on this device and are processed in your browser.
        </p>
      </div>
      <section className="samples">
        <h2>Project-authored samples</h2>
        <div className="sample-grid">
          {samples.map((sample) => (
            <button key={sample.file} onClick={() => onSample(sample.file)}>
              <Box />
              <strong>{sample.name}</strong>
              <span>{sample.kind}</span>
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}
function ExportMenu() {
  const state = useAppStore();
  return (
    <details className="export">
      <summary>
        <Download />
        Export
      </summary>
      <div>
        <button
          onClick={() =>
            state.structure &&
            downloadText("source.cif", writeSourceCif(state.structure))
          }
        >
          Source CIF
        </button>
        <button
          disabled={!state.structure?.cell || !state.display}
          onClick={() =>
            state.structure &&
            state.display &&
            downloadText(
              "expanded-p1.cif",
              writeExpandedCif(state.structure, state.display),
            )
          }
        >
          Expanded P1 CIF
        </button>
        <button
          onClick={() =>
            state.display &&
            downloadText("visible.xyz", writeDisplayXyz(state.display))
          }
        >
          Visible XYZ
        </button>
        <button
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent("ocv-screenshot", {
                detail: { width: 1920, height: 1080, transparent: false },
              }),
            )
          }
        >
          PNG 1920×1080
        </button>
      </div>
    </details>
  );
}
function StatusBar() {
  const state = useAppStore();
  return (
    <footer className="status">
      <span>
        {state.structure
          ? `${state.structure.atoms.length} source atoms · ${state.display?.atoms.length ?? 0} displayed`
          : "Ready"}
      </span>
      {state.structure?.spaceGroup?.name && (
        <span>{state.structure.spaceGroup.name}</span>
      )}
      <span>{state.selectedAtomIds.length} selected</span>
      <span>{state.display?.warnings.length ?? 0} warnings</span>
    </footer>
  );
}
