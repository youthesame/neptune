import { useEffect, useRef, useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import {
  Box,
  Camera,
  Download,
  FileUp,
  Focus,
  Moon,
  Ruler,
  Search,
  Sun,
  Upload,
  X,
} from "lucide-react";
import { contactsToCsv } from "../core/contacts";
import { validateFileSize } from "../core/limits";
import { angle, distance, periodicDistance, torsion } from "../core/math";
import type { AxisRange, ContactResult, PackingSettings } from "../core/model";
import {
  detectFormat,
  downloadText,
  loadStructure,
  writeDisplayXyz,
  writeExpandedCif,
  writeSourceCif,
} from "../formats";
import { pdbModelCount } from "../formats/pdb";
import { usableCifBlocks } from "../formats/cif";
import { CrystalViewer } from "../viewer/CrystalViewer";
import { StructureWorkerClient } from "../workers/client";
import { useAppStore, type DisplayPreset } from "./store";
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
const presets: [DisplayPreset, string][] = [
  ["ball-and-stick", "Ball-and-stick"],
  ["stick", "Stick"],
  ["space-filling", "Space-filling"],
  ["wireframe", "Wireframe"],
  ["atom-only", "Atom-only"],
];
export default function App() {
  const s = useAppStore();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [search, setSearch] = useState("");
  const [contactForm, setContactForm] = useState({
    a: "*",
    b: "*",
    min: 0,
    max: 3.5,
    includeBonded: false,
    intermolecular: false,
    mode: "pair",
  });
  const [announce, setAnnounce] = useState("");
  const [worker] = useState(() => new StructureWorkerClient());
  async function openFile(file: File) {
    const previous = s.structure;
    try {
      validateFileSize(file.size);
    } catch (error) {
      s.set({ error: (error as Error).message });
      return;
    }
    s.set({ loading: `Reading ${file.name}`, error: undefined });
    try {
      const text = await file.text();
      const format = detectFormat(file.name, text);
      let choice: string | number | undefined;
      if (format === "cif") {
        const blocks = usableCifBlocks(text);
        if (blocks.length > 1)
          choice =
            window.prompt(
              `Choose a CIF data block:\n${blocks.join("\n")}`,
              blocks[0],
            ) ?? undefined;
      }
      if (format === "pdb") {
        const count = pdbModelCount(text);
        if (count > 1)
          choice = Number(
            window.prompt(`Choose PDB model 1–${count}`, "1") ?? 1,
          );
      }
      const structure = loadStructure(text, file.name, format, choice);
      s.setStructure(structure);
      setAnnounce(
        `${file.name} loaded with ${structure.atoms.length} source atoms`,
      );
    } catch (e) {
      s.set({ error: (e as Error).message });
      if (previous) s.set({ structure: previous });
      setAnnounce(`Parse failure: ${(e as Error).message}`);
    } finally {
      s.set({ loading: undefined });
    }
  }
  async function openSample(file: string) {
    const url = `${import.meta.env.BASE_URL}samples/${file}`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load sample ${file}`);
    await openFile(new File([await response.blob()], file));
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
        target.isContentEditable
      )
        return;
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && key === "o") {
        e.preventDefault();
        input.current?.click();
      } else if (key === "f") s.requestCamera("fit");
      else if (key === "r") s.requestCamera("reset");
      else if (key === "escape") {
        s.set({ tool: "select" });
        s.clearSelection();
      } else if (key === "backspace" && s.tool !== "select")
        s.set({ selected: s.selected.slice(0, -1) });
      else if (key >= "1" && key <= "5")
        s.set({ preset: presets[Number(key) - 1][0] });
      else if (key === "m") s.set({ tool: "distance", selected: [] });
      else if (key === "c") s.set({ rightTab: "analyze" });
      else if (key === "p") s.set({ rightTab: "packing" });
      else if (key === "l") s.set({ showLabels: !s.showLabels });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [s]);
  const drop = (e: React.DragEvent) => {
    e.preventDefault();
    setDrag(false);
    const f = e.dataTransfer.files[0];
    if (f) void openFile(f);
  };
  return (
    <div
      className={`app ${s.theme}`}
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={drop}
    >
      <header className="topbar">
        <div className="brand">
          <Box /> <span>Open Crystal Viewer</span>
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
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void openFile(f);
            e.currentTarget.value = "";
          }}
        />
        <div className="filename">
          {s.structure?.metadata.filename ?? "Local files stay on this device"}
        </div>
        <button
          className="icon"
          aria-label="Toggle theme"
          onClick={() =>
            s.set({ theme: s.theme === "dark" ? "light" : "dark" })
          }
        >
          {s.theme === "dark" ? <Sun /> : <Moon />}
        </button>
        {s.structure && <ExportMenu />}
      </header>
      {s.structure ? (
        <main className="workspace">
          <section className="left-panel">
            <StructurePanel search={search} setSearch={setSearch} />
          </section>
          <section className="viewport-wrap">
            <ViewportToolbar />
            <CrystalViewer />
          </section>
          <aside className="right-panel">
            <Inspector
              contactForm={contactForm}
              setContactForm={setContactForm}
              worker={worker}
            />
          </aside>
        </main>
      ) : (
        <EmptyState
          onOpen={() => input.current?.click()}
          onSample={(f) => void openSample(f)}
        />
      )}
      <StatusBar />
      {drag && (
        <div className="drop-overlay">
          <Upload />
          Drop CIF, PDB, or XYZ to open
        </div>
      )}
      {s.loading && <div className="loading">{s.loading}…</div>}
      {s.error && (
        <div className="error-banner" role="alert">
          <span>{s.error}</span>
          <button
            aria-label="Dismiss error"
            onClick={() => s.set({ error: undefined })}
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
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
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
          symmetry, packing, measurements, and geometric contacts in an original
          open-source viewer.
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
          {samples.map((x) => (
            <button key={x.file} onClick={() => onSample(x.file)}>
              <Box />
              <strong>{x.name}</strong>
              <span>{x.kind}</span>
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}
function ViewportToolbar() {
  const s = useAppStore();
  return (
    <div className="viewport-toolbar">
      <button
        className={s.tool === "select" ? "active" : ""}
        onClick={() => s.set({ tool: "select" })}
      >
        Select
      </button>
      <button onClick={() => s.requestCamera("fit")}>
        <Focus />
        Fit
      </button>
      <button onClick={() => s.requestCamera("reset")}>Reset</button>
      <select
        aria-label="Display style"
        value={s.preset}
        onChange={(e) => s.set({ preset: e.target.value as DisplayPreset })}
      >
        {presets.map(([v, n]) => (
          <option key={v} value={v}>
            {n}
          </option>
        ))}
      </select>
      <button
        onClick={() =>
          s.set({
            projection:
              s.projection === "perspective" ? "orthographic" : "perspective",
          })
        }
      >
        <Camera />
        {s.projection}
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
function StructurePanel({
  search,
  setSearch,
}: {
  search: string;
  setSearch: (x: string) => void;
}) {
  const s = useAppStore();
  const atoms =
    s.display?.atoms
      .filter(
        (a) =>
          a.label.toLowerCase().includes(search.toLowerCase()) ||
          a.element.toLowerCase().includes(search.toLowerCase()),
      )
      .slice(0, 500) ?? [];
  return (
    <>
      <div className="panel-heading">
        <div>
          <span>STRUCTURE</span>
          <h2>{s.structure?.metadata.title}</h2>
        </div>
        <span className="badge">{s.structure?.sourceFormat.toUpperCase()}</span>
      </div>
      <div className="summary-grid">
        <span>
          Source atoms<strong>{s.structure?.atoms.length}</strong>
        </span>
        <span>
          Displayed<strong>{s.display?.atoms.length}</strong>
        </span>
        <span>
          Symmetry ops<strong>{s.structure?.symmetryOperations.length}</strong>
        </span>
        <span>
          Bonds<strong>{s.display?.bonds.length}</strong>
        </span>
      </div>
      {s.structure?.warnings.length ? (
        <details className="warnings">
          <summary>
            {s.structure.warnings.length} warning
            {s.structure.warnings.length === 1 ? "" : "s"}
          </summary>
          {s.structure.warnings.map((w, i) => (
            <p key={i}>{w.message}</p>
          ))}
        </details>
      ) : null}
      <label className="search">
        <Search />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Find atom label or element"
        />
      </label>
      <div className="atom-table" role="table" aria-label="Atoms">
        <div className="atom-row head">
          <span>Atom</span>
          <span>x</span>
          <span>y</span>
          <span>z</span>
        </div>
        {atoms.map((a) => (
          <button
            className={`atom-row ${s.selected.includes(a.instanceId) ? "selected" : ""}`}
            key={a.instanceId}
            onClick={(e) => s.pickAtom(a.instanceId, e.shiftKey)}
            onDoubleClick={() => s.requestCamera("center", a.instanceId)}
          >
            <span>
              <b>{a.label}</b> {a.element}
            </span>
            {a.cartesian.map((v, i) => (
              <span key={i}>{v.toFixed(2)}</span>
            ))}
          </button>
        ))}
      </div>
    </>
  );
}
function Inspector({
  contactForm,
  setContactForm,
  worker,
}: {
  contactForm: any;
  setContactForm: (x: any) => void;
  worker: StructureWorkerClient;
}) {
  const s = useAppStore();
  return (
    <Tabs.Root
      value={s.rightTab}
      onValueChange={(v) => s.set({ rightTab: v as any })}
    >
      <Tabs.List className="tab-list">
        <Tabs.Trigger value="display">Display</Tabs.Trigger>
        <Tabs.Trigger value="packing">Packing</Tabs.Trigger>
        <Tabs.Trigger value="analyze">Analyze</Tabs.Trigger>
        <Tabs.Trigger value="selection">Selection</Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value="display">
        <DisplayPanel />
      </Tabs.Content>
      <Tabs.Content value="packing">
        <PackingPanel />
      </Tabs.Content>
      <Tabs.Content value="analyze">
        <AnalyzePanel
          form={contactForm}
          setForm={setContactForm}
          worker={worker}
        />
      </Tabs.Content>
      <Tabs.Content value="selection">
        <SelectionPanel />
      </Tabs.Content>
    </Tabs.Root>
  );
}
function DisplayPanel() {
  const s = useAppStore();
  return (
    <div className="panel-content">
      <h3>Representation</h3>
      <div className="preset-list">
        {presets.map(([v, n]) => (
          <button
            className={s.preset === v ? "active" : ""}
            key={v}
            onClick={() => s.set({ preset: v })}
          >
            {n}
          </button>
        ))}
      </div>
      <h3>Visibility</h3>
      <Toggle
        label="Hydrogen atoms"
        value={s.showHydrogen}
        set={(v) => s.set({ showHydrogen: v })}
      />
      <Toggle
        label="Unit cell"
        value={s.showCell}
        set={(v) => s.set({ showCell: v })}
        disabled={!s.structure?.cell}
      />
      <Toggle
        label="Crystallographic axes"
        value={s.showAxes}
        set={(v) => s.set({ showAxes: v })}
        disabled={!s.structure?.cell}
      />
      <Toggle
        label="All atom labels (max 250)"
        value={s.showLabels}
        set={(v) => s.set({ showLabels: v })}
      />
      <Toggle
        label="Contact overlays"
        value={s.showContacts}
        set={(v) => s.set({ showContacts: v })}
      />
    </div>
  );
}
function Toggle({
  label,
  value,
  set,
  disabled,
}: {
  label: string;
  value: boolean;
  set: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="toggle">
      <span>{label}</span>
      <input
        type="checkbox"
        checked={value}
        disabled={disabled}
        onChange={(e) => set(e.target.checked)}
      />
    </label>
  );
}
function PackingPanel() {
  const s = useAppStore();
  const p = s.packing;
  if (!p) return null;
  const update = (patch: Partial<PackingSettings>) =>
    s.setPacking({ ...p, ...patch });
  const range = (axis: "a" | "b" | "c", value: AxisRange) =>
    update({ [axis]: value });
  return (
    <div className="panel-content">
      <h3>Structure scope</h3>
      {(["asymmetric-unit", "unit-cell", "packing"] as const).map((scope) => (
        <button
          className={`scope ${p.scope === scope ? "active" : ""}`}
          disabled={scope !== "asymmetric-unit" && !s.structure?.cell}
          key={scope}
          onClick={() => update({ scope })}
        >
          {scope.replace("-", " ")}
        </button>
      ))}
      {!s.structure?.cell && (
        <p className="hint">Periodic controls require a valid unit cell.</p>
      )}
      <div className="presets">
        <button
          onClick={() =>
            s.setPacking({
              ...p,
              scope: "packing",
              a: { min: 0, max: 0 },
              b: { min: 0, max: 0 },
              c: { min: 0, max: 0 },
            })
          }
        >
          1×1×1 (0…0)
        </button>
        <button
          onClick={() =>
            s.setPacking({
              ...p,
              scope: "packing",
              a: { min: 0, max: 1 },
              b: { min: 0, max: 1 },
              c: { min: 0, max: 1 },
            })
          }
        >
          2×2×2 (0…1)
        </button>
        <button
          onClick={() =>
            s.setPacking({
              ...p,
              scope: "packing",
              a: { min: -1, max: 1 },
              b: { min: -1, max: 1 },
              c: { min: -1, max: 1 },
            })
          }
        >
          3×3×3 (−1…1)
        </button>
      </div>
      {(["a", "b", "c"] as const).map((axis) => (
        <div className="range" key={axis}>
          <b>{axis}</b>
          <input
            aria-label={`${axis} minimum`}
            type="number"
            min={-10}
            max={10}
            value={p[axis].min}
            onChange={(e) =>
              range(axis, { ...p[axis], min: Number(e.target.value) })
            }
          />
          <span>…</span>
          <input
            aria-label={`${axis} maximum`}
            type="number"
            min={-10}
            max={10}
            value={p[axis].max}
            onChange={(e) =>
              range(axis, { ...p[axis], max: Number(e.target.value) })
            }
          />
        </div>
      ))}
    </div>
  );
}
function AnalyzePanel({
  form,
  setForm,
  worker,
}: {
  form: any;
  setForm: (x: any) => void;
  worker: StructureWorkerClient;
}) {
  const s = useAppStore();
  const run = async () => {
    if (!s.display) return;
    const requestId = crypto.randomUUID();
    s.set({ loading: "Finding contacts", error: undefined });
    try {
      const contacts = await worker.request<ContactResult[]>(
        form.mode === "hbond"
          ? {
              requestId,
              type: "find-hydrogen-bonds",
              display: s.display,
            }
          : {
              requestId,
              type: "find-contacts",
              display: s.display,
              query: {
                elementA: form.a,
                elementB: form.b,
                minimumDistance: Number(form.min),
                maximumDistance: Number(form.max),
                includeBonded: form.includeBonded,
                intermolecularOnly: form.intermolecular,
                mode: form.mode,
              },
            },
      );
      s.set({ contacts });
    } catch (error) {
      s.set({ error: (error as Error).message });
    } finally {
      s.set({ loading: undefined });
    }
  };
  return (
    <div className="panel-content">
      <h3>Measurements</h3>
      <div className="measure-buttons">
        <button onClick={() => s.set({ tool: "distance", selected: [] })}>
          <Ruler />
          Distance
        </button>
        <button onClick={() => s.set({ tool: "angle", selected: [] })}>
          Angle
        </button>
        <button onClick={() => s.set({ tool: "torsion", selected: [] })}>
          Torsion
        </button>
      </div>
      {s.measurements.map((m) => (
        <div className="result" key={m.id}>
          <span>{m.type}</span>
          <strong>
            {m.value.toFixed(3)}
            {m.type === "distance" ? " Å" : "°"}
          </strong>
        </div>
      ))}
      <h3>Geometric contacts</h3>
      <label>
        Mode
        <select
          value={form.mode}
          onChange={(e) => setForm({ ...form, mode: e.target.value })}
        >
          <option value="pair">Element pair</option>
          <option value="vdw">van der Waals short contacts</option>
          <option value="hbond">Hydrogen-bond-like</option>
        </select>
      </label>
      {form.mode !== "hbond" && (
        <>
          <div className="pair">
            <label>
              Element A
              <input
                value={form.a}
                onChange={(e) => setForm({ ...form, a: e.target.value })}
              />
            </label>
            <label>
              Element B
              <input
                value={form.b}
                onChange={(e) => setForm({ ...form, b: e.target.value })}
              />
            </label>
          </div>
          <div className="pair">
            <label>
              Min Å
              <input
                type="number"
                step="0.1"
                value={form.min}
                onChange={(e) => setForm({ ...form, min: e.target.value })}
              />
            </label>
            <label>
              Max Å
              <input
                type="number"
                step="0.1"
                value={form.max}
                onChange={(e) => setForm({ ...form, max: e.target.value })}
              />
            </label>
          </div>
          <Toggle
            label="Include bonded pairs"
            value={form.includeBonded}
            set={(v) => setForm({ ...form, includeBonded: v })}
          />
          <Toggle
            label="Intermolecular only"
            value={form.intermolecular}
            set={(v) => setForm({ ...form, intermolecular: v })}
          />
        </>
      )}
      <button className="primary full" onClick={run}>
        Run analysis
      </button>
      <div className="contact-results">
        <div className="result">
          <span>Results</span>
          <strong>{s.contacts.length}</strong>
        </div>
        {s.contacts.slice(0, 100).map((c) => (
          <button
            key={c.id}
            onClick={() => s.requestCamera("center", c.atomAInstanceId)}
          >
            <span>
              {c.labelA} ··· {c.labelB}
            </span>
            <strong>{c.distance.toFixed(3)} Å</strong>
            {c.angle !== undefined && <small>{c.angle.toFixed(1)}°</small>}
          </button>
        ))}
      </div>
      {s.contacts.length > 0 && (
        <button
          onClick={() =>
            downloadText("contacts.csv", contactsToCsv(s.contacts), "text/csv")
          }
        >
          Download CSV
        </button>
      )}
    </div>
  );
}
function SelectionPanel() {
  const s = useAppStore();
  const atoms = s.selected.map((i) => s.display?.atoms[i]).filter(Boolean);
  let preview: string | undefined;
  if (atoms.length === 2) {
    const r = distance(atoms[0]!.cartesian, atoms[1]!.cartesian);
    if (r.valid) preview = `Distance ${r.value.toFixed(4)} Å`;
  }
  if (atoms.length === 3) {
    const r = angle(
      atoms[0]!.cartesian,
      atoms[1]!.cartesian,
      atoms[2]!.cartesian,
    );
    if (r.valid) preview = `Angle ${r.value.toFixed(3)}°`;
  }
  if (atoms.length === 4) {
    const r = torsion(
      atoms[0]!.cartesian,
      atoms[1]!.cartesian,
      atoms[2]!.cartesian,
      atoms[3]!.cartesian,
    );
    if (r.valid) preview = `Torsion ${r.value.toFixed(3)}°`;
  }
  return (
    <div className="panel-content">
      <h3>{atoms.length} selected</h3>
      {preview && <p className="measurement-preview">{preview}</p>}
      {atoms.map((a, i) => (
        <div className="selection-card" key={a!.instanceId}>
          <b>
            {i + 1}. {a!.label} <span>{a!.element}</span>
          </b>
          <code>
            {a!.key.sourceAtomId}:{a!.key.symmetryOperationId} [
            {a!.key.cellOffset.join(",")}]
          </code>
          <p>{a!.cartesian.map((v) => v.toFixed(4)).join(", ")} Å</p>
          <p>
            Occupancy {a!.occupancy} · Component {a!.componentId}
          </p>
        </div>
      ))}
      {atoms.length === 2 &&
        s.structure?.cell &&
        atoms[0]!.fractional &&
        atoms[1]!.fractional && (
          <button
            onClick={() => {
              const r = periodicDistance(
                atoms[0]!.fractional!,
                atoms[1]!.fractional!,
                s.structure!.cell!,
              );
              alert(
                `Minimum periodic distance: ${r.distance.toFixed(5)} Å; lattice shift [${r.latticeShift.join(", ")}]`,
              );
            }}
          >
            Minimum periodic distance
          </button>
        )}
      <button onClick={s.clearSelection}>Clear selection</button>
    </div>
  );
}
function ExportMenu() {
  const s = useAppStore();
  return (
    <details className="export">
      <summary>
        <Download />
        Export
      </summary>
      <div>
        <button
          onClick={() =>
            s.structure &&
            downloadText("source.cif", writeSourceCif(s.structure))
          }
        >
          Source CIF
        </button>
        <button
          disabled={!s.structure?.cell || !s.display}
          onClick={() =>
            s.structure &&
            s.display &&
            downloadText(
              "expanded-p1.cif",
              writeExpandedCif(s.structure, s.display),
            )
          }
        >
          Expanded P1 CIF
        </button>
        <button
          onClick={() =>
            s.display && downloadText("visible.xyz", writeDisplayXyz(s.display))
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
  const s = useAppStore();
  const p = s.packing;
  return (
    <footer className="status">
      <span>
        {s.structure
          ? `${s.structure.atoms.length} source atoms · ${s.display?.atoms.length ?? 0} displayed`
          : "Ready"}
      </span>
      {s.structure?.spaceGroup?.name && (
        <span>{s.structure.spaceGroup.name}</span>
      )}
      {p && (
        <span>
          a {p.a.min}…{p.a.max}, b {p.b.min}…{p.b.max}, c {p.c.min}…{p.c.max}
        </span>
      )}
      <span>{s.selected.length} selected</span>
      <span>{s.structure?.warnings.length ?? 0} warnings</span>
    </footer>
  );
}
