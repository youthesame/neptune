import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { FilePlus2, Trash2 } from "lucide-react";
import { validateFileSize } from "../core/limits";
import { defaultPacking } from "../core/pipeline";
import type {
  CrystalStructure,
  DisorderFilter,
  DisplayStructure,
  PackingSimilarityResult,
  PreparedStructure,
} from "../core/model";
import { showAllDisorder } from "../core/model";
import type { StructureWorkerClient } from "../workers/client";
import { useAppStore } from "./store";

export interface ComparisonEntry {
  readonly id: string;
  readonly filename: string;
  readonly structure: CrystalStructure;
  readonly prepared: PreparedStructure;
  readonly disorderFilterSnapshot: DisorderFilter;
  readonly status: "ready" | "error";
  readonly error?: string;
}
interface ComparisonRow {
  readonly entryId: string;
  readonly result?: PackingSimilarityResult;
  readonly error?: string;
}

export function ComparePanel({
  worker,
  entries,
  setEntries,
}: {
  worker: StructureWorkerClient;
  entries: ComparisonEntry[];
  setEntries: Dispatch<SetStateAction<ComparisonEntry[]>>;
}) {
  const state = useAppStore();
  const input = useRef<HTMLInputElement>(null);
  const [referenceId, setReferenceId] = useState(entries[0]?.id ?? "");
  const [rows, setRows] = useState<ComparisonRow[]>([]);
  const [neighborCount, setNeighborCount] = useState(12);
  const [includeHydrogen, setIncludeHydrogen] = useState(true);
  const activeEntry = useMemo(
    () => entries.find((entry) => entry.structure.id === state.structure?.id),
    [entries, state.structure?.id],
  );
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("neptune-comparison-count", { detail: entries.length }),
    );
  }, [entries.length]);

  async function addFiles(files: FileList | null) {
    if (!files?.length) return;
    const available = 20 - entries.length;
    if (available <= 0) {
      state.set({ error: "Comparison collection is limited to 20 structures" });
      return;
    }
    const added: ComparisonEntry[] = [];
    for (const file of Array.from(files).slice(0, available)) {
      try {
        validateFileSize(file.size);
        const text = await file.text();
        const structure = await worker.request<CrystalStructure>({
          requestId: crypto.randomUUID(),
          type: "parse",
          text,
          filename: file.name,
          format: "cif",
        });
        const currentAtoms = [...entries, ...added].reduce(
          (sum, entry) => sum + entry.structure.atoms.length,
          0,
        );
        if (currentAtoms + structure.atoms.length > 100_000)
          throw new Error(
            "Comparison collection is limited to 100,000 source atoms in total",
          );
        const prepared = await worker.request<PreparedStructure>({
          requestId: crypto.randomUUID(),
          type: "prepare",
          structure,
        });
        const currentSites = [...entries, ...added].reduce(
          (sum, entry) => sum + entry.prepared.sites.length,
          0,
        );
        if (currentSites + prepared.sites.length > 500_000)
          throw new Error(
            "Comparison collection is limited to 500,000 prepared sites in total",
          );
        added.push({
          id: crypto.randomUUID(),
          filename: file.name,
          structure,
          prepared,
          disorderFilterSnapshot: showAllDisorder,
          status: "ready",
        });
      } catch (error) {
        state.set({ error: `${file.name}: ${(error as Error).message}` });
      }
    }
    if (!added.length) return;
    setEntries((current) => [...current, ...added]);
    setReferenceId((current) => current || added[0].id);
  }

  async function viewEntry(entry: ComparisonEntry) {
    state.set({ loading: `Building ${entry.filename}`, error: undefined });
    try {
      const display = await worker.request<DisplayStructure>({
        requestId: crypto.randomUUID(),
        type: "build-display",
        structure: entry.structure,
        prepared: entry.prepared,
        settings: defaultPacking(entry.structure),
        disorderFilter: entry.disorderFilterSnapshot,
      });
      state.setStructureData(entry.structure, entry.prepared, display);
    } catch (error) {
      state.set({ error: (error as Error).message });
    } finally {
      state.set({ loading: undefined });
    }
  }

  async function compare() {
    const reference = entries.find((entry) => entry.id === referenceId);
    if (!reference || entries.length < 2) return;
    state.set({ loading: "Comparing local packing", error: undefined });
    const next: ComparisonRow[] = [];
    for (const candidate of entries) {
      try {
        const result = await worker.request<PackingSimilarityResult>({
          requestId: crypto.randomUUID(),
          type: "compare-packing",
          reference: {
            structure: reference.structure,
            prepared: reference.prepared,
            disorderFilter: reference.disorderFilterSnapshot,
          },
          candidate: {
            structure: candidate.structure,
            prepared: candidate.prepared,
            disorderFilter: candidate.disorderFilterSnapshot,
          },
          options: { neighborCount, includeHydrogen },
        });
        next.push({ entryId: candidate.id, result });
      } catch (error) {
        next.push({ entryId: candidate.id, error: (error as Error).message });
      }
    }
    setRows(next);
    state.set({ loading: undefined });
  }

  const best = rows
    .filter(
      (row) => row.entryId !== referenceId && row.result?.score !== undefined,
    )
    .sort((a, b) => b.result!.score! - a.result!.score!)[0];
  return (
    <div className="panel-content compare-panel">
      <h3>Local comparison collection</h3>
      <p className="hint">
        Load 2–20 CIF structures in memory. Adding a comparison file does not
        replace the active view; use View explicitly.
      </p>
      <button className="primary full" onClick={() => input.current?.click()}>
        <FilePlus2 /> Add CIF structures
      </button>
      <input
        ref={input}
        hidden
        multiple
        type="file"
        accept=".cif"
        onChange={(event) => {
          void addFiles(event.target.files);
          event.currentTarget.value = "";
        }}
      />
      <div className="comparison-collection" aria-label="Comparison collection">
        {entries.map((entry) => (
          <div className="comparison-entry" key={entry.id}>
            <label>
              <input
                type="radio"
                name="comparison-reference"
                checked={referenceId === entry.id}
                onChange={() => setReferenceId(entry.id)}
              />
              <span>
                <strong>{entry.filename}</strong>
                <small>
                  {referenceId === entry.id ? "Reference" : entry.status}
                </small>
              </span>
            </label>
            <button
              disabled={activeEntry?.id === entry.id}
              onClick={() => void viewEntry(entry)}
            >
              View
            </button>
            <button
              className="icon"
              aria-label={`Remove ${entry.filename} from comparison`}
              onClick={() => {
                setEntries((current) =>
                  current.filter((item) => item.id !== entry.id),
                );
                setRows((current) =>
                  current.filter((row) => row.entryId !== entry.id),
                );
                if (referenceId === entry.id) setReferenceId("");
              }}
            >
              <Trash2 />
            </button>
          </div>
        ))}
      </div>
      <div className="pair">
        <label>
          Neighbor count
          <input
            type="number"
            min={4}
            max={32}
            value={neighborCount}
            onChange={(event) => setNeighborCount(Number(event.target.value))}
          />
        </label>
        <label className="inline-check">
          Include hydrogen
          <input
            type="checkbox"
            checked={includeHydrogen}
            onChange={(event) => setIncludeHydrogen(event.target.checked)}
          />
        </label>
      </div>
      <button
        className="full"
        disabled={entries.length < 2 || !referenceId}
        onClick={() => void compare()}
      >
        Compare local packing
      </button>
      {best?.result?.score !== undefined && (
        <div className="score-tile" aria-label="Best candidate score">
          <span>Best candidate</span>
          <strong>{best.result.score.toFixed(1)}</strong>
          <small>out of 100 · heuristic, non-proprietary</small>
        </div>
      )}
      {rows.length > 0 && (
        <div className="table-scroll">
          <table className="semantic-table comparison-table">
            <caption>
              Neptune local packing fingerprint score — heuristic,
              non-proprietary
            </caption>
            <thead>
              <tr>
                <th>Structure</th>
                <th>Score</th>
                <th>Distance contribution</th>
                <th>Orientation / shape contribution</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const entry = entries.find((item) => item.id === row.entryId);
                return (
                  <tr key={row.entryId}>
                    <th scope="row">{entry?.filename}</th>
                    <td>
                      {row.result?.score === undefined
                        ? "N/A"
                        : row.result.score.toFixed(2)}
                    </td>
                    <td>
                      {row.result?.meanDistanceContribution?.toFixed(4) ?? "—"}
                    </td>
                    <td>
                      {row.result?.meanOrientationShapeContribution?.toFixed(
                        4,
                      ) ?? "—"}
                    </td>
                    <td>{row.error ?? row.result?.reason ?? "Ready"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="analysis-note">
        This original descriptor compares normalized local molecular-neighbor
        centroid distance, orientation, and radial-shape fingerprints. It is
        invariant to global translation, rotation, reflection, atom ordering,
        origin choice, and repeated equivalent environments. It is not a
        probability, polymorph classifier, or CCDC packing similarity; disorder
        choices, missing atoms, periodic networks, and descriptor cutoffs limit
        interpretation.
      </p>
    </div>
  );
}
