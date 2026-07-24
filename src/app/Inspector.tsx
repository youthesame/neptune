import { useEffect, useMemo, useRef, useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import { ArrowLeft } from "lucide-react";
import { contactsToCsv } from "../core/contacts";
import {
  disorderAssemblyKey,
  UNASSEMBLED_DISORDER_KEY,
  type AtomDisplayStyle,
  type BondedFilter,
  type ContactResult,
  type MolecularRelation,
  type PackingSettings,
} from "../core/model";
import { downloadText } from "../formats";
import type { StructureWorkerClient } from "../workers/client";
import { ComparePanel, type ComparisonEntry } from "./ComparePanel";
import { useAppStore } from "./store";

const presets: [AtomDisplayStyle, string][] = [
  ["ball-and-stick", "Ball-and-stick"],
  ["stick", "Stick"],
  ["space-filling", "Space-filling"],
  ["wireframe", "Wireframe"],
  ["atom-only", "Atom-only"],
];

type ContactMode = "vdw" | "hbond" | "pair";
interface ContactForm {
  mode: ContactMode;
  elementA: string;
  elementB: string;
  stableAtomIdsA: string[];
  stableAtomIdsB: string[];
  minimumDistance: number;
  maximumDistance: number;
  vdwTolerance: number;
  bonded: BondedFilter;
  relation: MolecularRelation;
  maxHydrogenAcceptorDistance: number;
  maxDonorAcceptorDistance: number;
  minAngle: number;
}
const defaultContactForm: ContactForm = {
  mode: "vdw",
  elementA: "*",
  elementB: "*",
  stableAtomIdsA: [],
  stableAtomIdsB: [],
  minimumDistance: 0,
  maximumDistance: 3.5,
  vdwTolerance: 0,
  bonded: "exclude",
  relation: "intermolecular",
  maxHydrogenAcceptorDistance: 2.6,
  maxDonorAcceptorDistance: 3.5,
  minAngle: 120,
};

export function Inspector({ worker }: { worker: StructureWorkerClient }) {
  const state = useAppStore();
  const [comparisonEntries, setComparisonEntries] = useState<ComparisonEntry[]>(
    [],
  );
  useEffect(
    () =>
      useAppStore.subscribe((current, previous) => {
        const structureId = current.structure?.id;
        if (!structureId || current.disorderFilter === previous.disorderFilter)
          return;
        setComparisonEntries((entries) => {
          let changed = false;
          const next = entries.map((entry) => {
            if (
              entry.structure.id !== structureId ||
              entry.disorderFilterSnapshot === current.disorderFilter
            )
              return entry;
            changed = true;
            return {
              ...entry,
              disorderFilterSnapshot: current.disorderFilter,
            };
          });
          return changed ? next : entries;
        });
      }),
    [],
  );
  return (
    <div className="inspector-shell">
      {state.selectionEditing ? (
        <SelectionEditor />
      ) : (
        <Tabs.Root
          value={state.rightTab}
          onValueChange={(value) =>
            state.set({ rightTab: value as typeof state.rightTab })
          }
        >
          <Tabs.List className="tab-list" aria-label="Inspector sections">
            <Tabs.Trigger value="display">Display</Tabs.Trigger>
            <Tabs.Trigger value="packing">Packing</Tabs.Trigger>
            <Tabs.Trigger value="analyze">Analyze</Tabs.Trigger>
            <Tabs.Trigger value="compare">Compare</Tabs.Trigger>
          </Tabs.List>
          <Tabs.Content value="display">
            <DisplayPanel />
          </Tabs.Content>
          <Tabs.Content value="packing">
            <PackingPanel />
          </Tabs.Content>
          <Tabs.Content value="analyze">
            <AnalyzePanel worker={worker} />
          </Tabs.Content>
          <Tabs.Content value="compare">
            <ComparePanel
              worker={worker}
              entries={comparisonEntries}
              setEntries={setComparisonEntries}
            />
          </Tabs.Content>
        </Tabs.Root>
      )}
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
  set: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="toggle">
      <span>{label}</span>
      <input
        type="checkbox"
        checked={value}
        disabled={disabled}
        onChange={(event) => set(event.target.checked)}
      />
    </label>
  );
}
function DisplayPanel() {
  const state = useAppStore();
  return (
    <div className="panel-content">
      <h3>Global representation</h3>
      <div className="preset-list">
        {presets.map(([value, label]) => (
          <button
            className={state.preset === value ? "active" : ""}
            key={value}
            onClick={() => state.set({ preset: value })}
          >
            {label}
          </button>
        ))}
      </div>
      <h3>Visibility</h3>
      <Toggle
        label="Hydrogen atoms"
        value={state.showHydrogen}
        set={(showHydrogen) => state.set({ showHydrogen })}
      />
      <Toggle
        label="Unit cell"
        value={state.showCell}
        set={(showCell) => state.set({ showCell })}
        disabled={!state.structure?.cell}
      />
      <Toggle
        label="Crystallographic axes"
        value={state.showAxes}
        set={(showAxes) => state.set({ showAxes })}
        disabled={!state.structure?.cell}
      />
      <Toggle
        label="All atom labels (max 250)"
        value={state.showLabels}
        set={(showLabels) => state.set({ showLabels })}
      />
      <Toggle
        label="Contact overlays"
        value={state.showContacts}
        set={(showContacts) => state.set({ showContacts })}
      />
      <button className="full" onClick={state.resetColors}>
        Reset all custom colors
      </button>
    </div>
  );
}
function PackingPanel() {
  const state = useAppStore();
  const packing = state.packing;
  if (!packing) return null;
  const update = (patch: Partial<PackingSettings>) =>
    state.setPacking({ ...packing, ...patch });
  return (
    <div className="panel-content">
      <h3>Structure scope</h3>
      {(["asymmetric-unit", "unit-cell", "packing"] as const).map((scope) => (
        <button
          className={`scope ${packing.scope === scope ? "active" : ""}`}
          disabled={scope !== "asymmetric-unit" && !state.structure?.cell}
          key={scope}
          onClick={() => update({ scope })}
        >
          {scope.replace("-", " ")}
        </button>
      ))}
      <p className="hint">
        Finite molecules are graph-unwrapped before display and packing
        replicates each contiguous component as a whole. Periodic networks
        retain shifted periodic edges.
      </p>
      <div className="presets">
        {[
          ["1×1×1 (0…0)", 0, 0],
          ["2×2×2 (0…1)", 0, 1],
          ["3×3×3 (−1…1)", -1, 1],
        ].map(([label, min, max]) => (
          <button
            key={String(label)}
            disabled={!state.structure?.cell}
            onClick={() =>
              state.setPacking({
                ...packing,
                scope: "packing",
                a: { min: Number(min), max: Number(max) },
                b: { min: Number(min), max: Number(max) },
                c: { min: Number(min), max: Number(max) },
              })
            }
          >
            {label}
          </button>
        ))}
      </div>
      {(["a", "b", "c"] as const).map((axis) => (
        <div className="range" key={axis}>
          <b>{axis}</b>
          <input
            aria-label={`${axis} minimum`}
            type="number"
            min={-10}
            max={10}
            value={packing[axis].min}
            onChange={(event) =>
              update({
                [axis]: { ...packing[axis], min: Number(event.target.value) },
              })
            }
          />
          <span>…</span>
          <input
            aria-label={`${axis} maximum`}
            type="number"
            min={-10}
            max={10}
            value={packing[axis].max}
            onChange={(event) =>
              update({
                [axis]: { ...packing[axis], max: Number(event.target.value) },
              })
            }
          />
        </div>
      ))}
    </div>
  );
}

function AnalyzePanel({ worker }: { worker: StructureWorkerClient }) {
  const state = useAppStore();
  const [form, setForm] = useState(defaultContactForm);
  const activeRequest = useRef<string | undefined>(undefined);
  useEffect(
    () =>
      useAppStore.subscribe((current, previous) => {
        if (current.display === previous.display) return;
        const liveIds = new Set(
          current.display?.atoms.map((atom) => atom.stableId) ?? [],
        );
        setForm((currentForm) => {
          const stableAtomIdsA = currentForm.stableAtomIdsA.filter((id) =>
            liveIds.has(id),
          );
          const stableAtomIdsB = currentForm.stableAtomIdsB.filter((id) =>
            liveIds.has(id),
          );
          if (
            stableAtomIdsA.length === currentForm.stableAtomIdsA.length &&
            stableAtomIdsB.length === currentForm.stableAtomIdsB.length
          )
            return currentForm;
          return { ...currentForm, stableAtomIdsA, stableAtomIdsB };
        });
      }),
    [],
  );
  const run = async () => {
    if (!state.display) return;
    if (activeRequest.current) worker.cancel(activeRequest.current);
    const requestId = crypto.randomUUID();
    const display = state.display;
    const loading = "Finding contacts";
    activeRequest.current = requestId;
    state.set({ loading, error: undefined });
    try {
      const contacts = await worker.request<ContactResult[]>({
        requestId,
        type: form.mode === "hbond" ? "find-hydrogen-bonds" : "find-contacts",
        display,
        ...(form.mode === "hbond"
          ? {
              options: {
                maxHydrogenAcceptorDistance: form.maxHydrogenAcceptorDistance,
                maxDonorAcceptorDistance: form.maxDonorAcceptorDistance,
                minAngle: form.minAngle,
                bonded: form.bonded,
                relation: form.relation,
              },
            }
          : {
              query: {
                elementA: form.elementA,
                elementB: form.elementB,
                stableAtomIdsA: form.stableAtomIdsA,
                stableAtomIdsB: form.stableAtomIdsB,
                minimumDistance: form.minimumDistance,
                maximumDistance: form.maximumDistance,
                bonded: form.bonded,
                relation: form.relation,
                mode: form.mode,
                vdwTolerance: form.vdwTolerance,
              },
            }),
      } as Parameters<StructureWorkerClient["request"]>[0]);
      if (
        activeRequest.current === requestId &&
        useAppStore.getState().display === display
      )
        state.set({ contacts });
    } catch (error) {
      if (
        activeRequest.current === requestId &&
        !(error as Error).message.includes("superseded")
      )
        state.set({ error: (error as Error).message });
    } finally {
      if (activeRequest.current === requestId) {
        activeRequest.current = undefined;
        state.clearLoading(loading);
      }
    }
  };
  return (
    <div className="panel-content">
      <h3>Measurements</h3>
      <div className="measure-buttons">
        <button
          onClick={() => state.set({ tool: "distance", selectedAtomIds: [] })}
        >
          Distance
        </button>
        <button
          onClick={() => state.set({ tool: "angle", selectedAtomIds: [] })}
        >
          Angle
        </button>
        <button
          onClick={() => state.set({ tool: "torsion", selectedAtomIds: [] })}
        >
          Torsion
        </button>
      </div>
      {state.measurements.map((measurement) => (
        <div className="result" key={measurement.id}>
          <span>{measurement.type}</span>
          <strong>
            {measurement.value.toFixed(3)}
            {measurement.type === "distance" ? " Å" : "°"}
          </strong>
        </div>
      ))}
      <h3>Contacts</h3>
      <div
        className="analysis-presets"
        role="radiogroup"
        aria-label="Contact analysis preset"
      >
        <button
          role="radio"
          aria-checked={form.mode === "vdw"}
          className={form.mode === "vdw" ? "active" : ""}
          onClick={() =>
            setForm({
              ...form,
              mode: "vdw",
              bonded: "exclude",
              relation: "intermolecular",
            })
          }
        >
          Short contacts
        </button>
        <button
          role="radio"
          aria-checked={form.mode === "hbond"}
          className={form.mode === "hbond" ? "active" : ""}
          onClick={() => setForm({ ...form, mode: "hbond" })}
        >
          Hydrogen-bond-like
        </button>
        <button
          role="radio"
          aria-checked={form.mode === "pair"}
          className={form.mode === "pair" ? "active" : ""}
          onClick={() => setForm({ ...form, mode: "pair" })}
        >
          Arbitrary pair
        </button>
      </div>
      {form.mode === "vdw" && (
        <>
          <p className="analysis-note">
            Qualifies strictly when distance − (sum of Neptune vdW radii) &lt;
            tolerance. Signed gap and radius sum are reported.
          </p>
          <NumberField
            label="Gap / tolerance (Å)"
            value={form.vdwTolerance}
            step={0.05}
            set={(vdwTolerance) => setForm({ ...form, vdwTolerance })}
          />
          <NumberField
            label="Search maximum (Å)"
            value={form.maximumDistance}
            step={0.1}
            set={(maximumDistance) => setForm({ ...form, maximumDistance })}
          />
        </>
      )}
      {form.mode === "hbond" && (
        <>
          <div className="pair">
            <NumberField
              label="H···A maximum (Å)"
              value={form.maxHydrogenAcceptorDistance}
              step={0.1}
              set={(maxHydrogenAcceptorDistance) =>
                setForm({ ...form, maxHydrogenAcceptorDistance })
              }
            />
            <NumberField
              label="D···A maximum (Å)"
              value={form.maxDonorAcceptorDistance}
              step={0.1}
              set={(maxDonorAcceptorDistance) =>
                setForm({ ...form, maxDonorAcceptorDistance })
              }
            />
          </div>
          <NumberField
            label="D–H···A minimum angle (°)"
            value={form.minAngle}
            step={5}
            set={(minAngle) => setForm({ ...form, minAngle })}
          />
          <p className="analysis-note">
            Neptune’s geometric heuristic uses explicit H/D only; N/O/S donors;
            restricted N/O/S/F acceptors and explicitly negative halides. It is
            chemically incomplete, non-proprietary, and not database-derived.
          </p>
        </>
      )}
      {form.mode === "pair" && (
        <>
          <div className="pair">
            <label>
              Element A
              <input
                value={form.elementA}
                onChange={(event) =>
                  setForm({
                    ...form,
                    elementA: event.target.value,
                    stableAtomIdsA: [],
                  })
                }
              />
            </label>
            <label>
              Element B
              <input
                value={form.elementB}
                onChange={(event) =>
                  setForm({
                    ...form,
                    elementB: event.target.value,
                    stableAtomIdsB: [],
                  })
                }
              />
            </label>
          </div>
          <div className="pair">
            <NumberField
              label="Minimum (Å)"
              value={form.minimumDistance}
              step={0.1}
              set={(minimumDistance) => setForm({ ...form, minimumDistance })}
            />
            <NumberField
              label="Maximum (Å)"
              value={form.maximumDistance}
              step={0.1}
              set={(maximumDistance) => setForm({ ...form, maximumDistance })}
            />
          </div>
          <div className="pair">
            <button
              disabled={!state.selectedAtomIds.length}
              onClick={() =>
                setForm({
                  ...form,
                  stableAtomIdsA: state.selectedAtomIds,
                  elementA: "*",
                })
              }
            >
              Use selection as side A
            </button>
            <button
              disabled={!state.selectedAtomIds.length}
              onClick={() =>
                setForm({
                  ...form,
                  stableAtomIdsB: state.selectedAtomIds,
                  elementB: "*",
                })
              }
            >
              Use selection as side B
            </button>
          </div>
          <p className="hint">
            Side A:{" "}
            {form.stableAtomIdsA.length
              ? `${form.stableAtomIdsA.length} selected atoms`
              : form.elementA}
            ; Side B:{" "}
            {form.stableAtomIdsB.length
              ? `${form.stableAtomIdsB.length} selected atoms`
              : form.elementB}
          </p>
        </>
      )}
      <div className="pair">
        <FilterField
          label="Bonded pairs"
          value={form.bonded}
          values={["all", "exclude", "only"]}
          set={(bonded) => setForm({ ...form, bonded: bonded as BondedFilter })}
        />
        <FilterField
          label="Molecular relation"
          value={form.relation}
          values={["all", "intermolecular", "intramolecular"]}
          set={(relation) =>
            setForm({ ...form, relation: relation as MolecularRelation })
          }
        />
      </div>
      <button className="primary full" onClick={() => void run()}>
        Run{" "}
        {form.mode === "vdw"
          ? "short-contact"
          : form.mode === "hbond"
            ? "hydrogen-bond-like"
            : "pair"}{" "}
        analysis
      </button>
      <div className="contact-results">
        <div className="result">
          <span>Results</span>
          <strong>{state.contacts.length}</strong>
        </div>
        {state.contacts.slice(0, 100).map((contact) => (
          <button
            key={contact.id}
            onClick={() =>
              contact.atomAStableId &&
              state.requestCamera("center", contact.atomAStableId)
            }
          >
            <span>
              {contact.labelA} ··· {contact.labelB}
            </span>
            <strong>{contact.distance.toFixed(3)} Å</strong>
            {contact.gap !== undefined && (
              <small>
                radius sum {contact.radiusSum?.toFixed(3)} Å · gap{" "}
                {contact.gap.toFixed(3)} Å
              </small>
            )}
            {contact.angle !== undefined && (
              <small>
                D···A {contact.donorAcceptorDistance?.toFixed(3)} Å ·{" "}
                {contact.angle.toFixed(1)}°
              </small>
            )}
          </button>
        ))}
      </div>
      {state.contacts.length > 0 && (
        <button
          onClick={() =>
            downloadText(
              "contacts.csv",
              contactsToCsv(state.contacts),
              "text/csv",
            )
          }
        >
          Download CSV
        </button>
      )}
      <DisorderPanel />
    </div>
  );
}

function NumberField({
  label,
  value,
  step,
  set,
}: {
  label: string;
  value: number;
  step: number;
  set: (value: number) => void;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        step={step}
        value={value}
        onChange={(event) => set(Number(event.target.value))}
      />
    </label>
  );
}
function FilterField({
  label,
  value,
  values,
  set,
}: {
  label: string;
  value: string;
  values: string[];
  set: (value: string) => void;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(event) => set(event.target.value)}>
        {values.map((item) => (
          <option key={item}>{item}</option>
        ))}
      </select>
    </label>
  );
}

function DisorderPanel() {
  const state = useAppStore();
  const assemblies = useMemo(() => {
    const map = new Map<
      string,
      Map<string, { count: number; min: number; max: number }>
    >();
    for (const atom of state.structure?.atoms ?? []) {
      const assembly = disorderAssemblyKey(
        atom.disorderAssembly,
        atom.disorderGroup,
      );
      if (!assembly || !atom.disorderGroup) continue;
      const groups = map.get(assembly) ?? new Map();
      const current = groups.get(atom.disorderGroup) ?? {
        count: 0,
        min: Infinity,
        max: -Infinity,
      };
      groups.set(atom.disorderGroup, {
        count: current.count + 1,
        min: Math.min(current.min, atom.occupancy),
        max: Math.max(current.max, atom.occupancy),
      });
      map.set(assembly, groups);
    }
    return map;
  }, [state.structure]);
  const common = (state.structure?.atoms ?? []).filter(
    (atom) => !atom.disorderGroup,
  ).length;
  return (
    <section className="disorder-section" aria-labelledby="disorder-heading">
      <h3 id="disorder-heading">Disorder inspection</h3>
      <p className="analysis-note">
        Visibility filtering changes only the display and analysis view. Source
        CIF data and prepared periodic components are not mutated.
      </p>
      <Toggle
        label={`Common atoms (${common})`}
        value={state.disorderFilter.showCommon}
        set={(showCommon) =>
          state.setDisorderFilter({ ...state.disorderFilter, showCommon })
        }
      />
      {assemblies.size === 0 ? (
        <p className="hint">
          No CIF disorder assembly/group metadata is present.
        </p>
      ) : (
        [...assemblies].map(([assembly, groups]) => (
          <fieldset className="disorder-assembly" key={assembly}>
            <legend>
              {assembly === UNASSEMBLED_DISORDER_KEY
                ? "Groups without assembly"
                : `Assembly ${assembly}`}
            </legend>
            {[...groups].map(([group, stats]) => {
              const configured =
                state.disorderFilter.visibleGroupsByAssembly[assembly];
              const checked = !configured || configured.includes(group);
              return (
                <label key={group}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(event) => {
                      const all = [...groups.keys()];
                      const visible = configured ?? all;
                      const next = event.target.checked
                        ? [...new Set([...visible, group])]
                        : visible.filter((item) => item !== group);
                      state.setDisorderFilter({
                        ...state.disorderFilter,
                        visibleGroupsByAssembly: {
                          ...state.disorderFilter.visibleGroupsByAssembly,
                          [assembly]: next,
                        },
                      });
                    }}
                  />
                  <span>
                    Group {group}
                    <small>
                      {stats.count} atoms · occupancy {stats.min.toFixed(2)}–
                      {stats.max.toFixed(2)}
                    </small>
                  </span>
                </label>
              );
            })}
          </fieldset>
        ))
      )}
    </section>
  );
}

function SelectionEditor() {
  const state = useAppStore();
  const [color, setColor] = useState("#e55f8a");
  const selected = (state.display?.atoms ?? []).filter((atom) =>
    state.selectedAtomIds.includes(atom.stableId),
  );
  const explicitStyles = selected.map(
    (atom) => state.atomStyleOverrides[atom.stableId],
  );
  const firstStyle = explicitStyles[0];
  const mixedStyles = explicitStyles.some((style) => style !== firstStyle);
  const resolvedStyle = mixedStyles
    ? "mixed"
    : (firstStyle ?? "inherit-global");
  return (
    <div className="panel-content selection-editor">
      <header className="selection-editor-header">
        <button onClick={() => state.set({ selectionEditing: false })}>
          <ArrowLeft />
          Back
        </button>
        <div>
          <h2>Edit selection</h2>
          <span>{selected.length} selected</span>
        </div>
        <button onClick={state.clearSelection}>Clear selection</button>
      </header>

      <section aria-labelledby="selected-style-heading">
        <h3 id="selected-style-heading">Selected atom style</h3>
        <label>
          Display style
          <select
            aria-label="Selected atom display style"
            value={resolvedStyle}
            onChange={(event) => {
              const style = event.target.value as
                AtomDisplayStyle | "inherit-global";
              if (style === "inherit-global")
                state.clearSelectedStyleOverrides();
              else state.applySelectedStyle(style);
            }}
          >
            {mixedStyles && (
              <option value="mixed" disabled>
                Mixed styles
              </option>
            )}
            <option value="inherit-global">Inherit global</option>
            {presets.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button className="full" onClick={state.clearSelectedStyleOverrides}>
          Clear selected style overrides
        </button>
        <button className="full" onClick={state.resetStyleOverrides}>
          Reset all style overrides
        </button>
        <p className="hint">
          Applies only to selected atoms. Unselected atoms continue to use the
          global display style. Bonds remain visible when either endpoint uses a
          bonded style. Wireframe endpoints use line bonds; solid bonded styles
          use cylinders.
        </p>
      </section>

      <section aria-labelledby="selected-colors-heading">
        <h3 id="selected-colors-heading">Selected colors</h3>
        <label className="color-picker">
          Selected color
          <input
            type="color"
            value={color}
            onChange={(event) => setColor(event.target.value)}
          />
        </label>
        <button
          className="primary full"
          onClick={() => state.applySelectedAtomColor(color)}
        >
          Color selected atoms
        </button>
        <button
          className="full"
          onClick={() => state.applySelectedComponentColor(color)}
        >
          Color their whole components
        </button>
        <button className="full" onClick={state.clearSelectedColors}>
          Clear colors in selected scope
        </button>
        <button className="full" onClick={state.resetColors}>
          Reset all custom colors
        </button>
        <p className="hint">
          Color and style overrides are independent. Color precedence is atom
          override, then component override, then the element default.
        </p>
      </section>

      <details className="selection-list">
        <summary>Selected atoms ({selected.length})</summary>
        {selected.slice(0, 100).map((atom) => (
          <div className="selection-card" key={atom.stableId}>
            <b>
              {atom.label}
              <span>{atom.element}</span>
            </b>
            <code>{atom.stableId}</code>
            <p>
              {atom.cartesian.map((value) => value.toFixed(4)).join(", ")} Å
            </p>
            <p>
              Component {atom.componentInstanceId} · occupancy {atom.occupancy}
            </p>
          </div>
        ))}
      </details>
    </div>
  );
}
