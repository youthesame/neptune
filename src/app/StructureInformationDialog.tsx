import { useMemo, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Search, X } from "lucide-react";
import { useAppStore } from "./store";

export function StructureInformationDialog() {
  const state = useAppStore();
  const [search, setSearch] = useState("");
  const matches = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (state.display?.atoms ?? []).filter(
      (atom) =>
        !query ||
        atom.label.toLowerCase().includes(query) ||
        atom.element.toLowerCase().includes(query) ||
        atom.componentInstanceId.toLowerCase().includes(query),
    );
  }, [search, state.display]);
  const shown = matches.slice(0, 500);
  const selectedSet = new Set(state.selectedAtomIds);
  const selectedShown = shown.filter((atom) => selectedSet.has(atom.stableId));
  const allShownSelected =
    shown.length > 0 && selectedShown.length === shown.length;
  const toggleShown = () =>
    state.toggleAtomSelections(
      allShownSelected
        ? shown.map((atom) => atom.stableId)
        : shown
            .filter((atom) => !selectedSet.has(atom.stableId))
            .map((atom) => atom.stableId),
    );
  return (
    <Dialog.Root
      open={state.structureInfoOpen}
      onOpenChange={(structureInfoOpen) => state.set({ structureInfoOpen })}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={`dialog-overlay ${state.theme}`} />
        <Dialog.Content
          className={`structure-dialog ${state.theme}`}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            document.getElementById("structure-information-trigger")?.focus();
          }}
        >
          <div className="dialog-heading">
            <div>
              <Dialog.Title>Structure information</Dialog.Title>
              <Dialog.Description>
                Source metadata, displayed atoms, component identity, and
                warnings.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button className="icon" aria-label="Close structure information">
                <X />
              </button>
            </Dialog.Close>
          </div>
          <section aria-labelledby="structure-summary-heading">
            <h2 id="structure-summary-heading">Summary</h2>
            <div className="summary-grid dialog-summary">
              <span>
                Title<strong>{state.structure?.metadata.title}</strong>
              </span>
              <span>
                Format
                <strong>{state.structure?.sourceFormat.toUpperCase()}</strong>
              </span>
              <span>
                Source atoms
                <strong>{state.structure?.atoms.length ?? 0}</strong>
              </span>
              <span>
                Displayed atoms
                <strong>{state.display?.atoms.length ?? 0}</strong>
              </span>
              <span>
                Symmetry operations
                <strong>
                  {state.structure?.symmetryOperations.length ?? 0}
                </strong>
              </span>
              <span>
                Bonds<strong>{state.display?.bonds.length ?? 0}</strong>
              </span>
            </div>
          </section>
          <section
            className="dialog-atoms"
            aria-labelledby="structure-atoms-heading"
          >
            <div className="section-heading">
              <h2 id="structure-atoms-heading">Atoms</h2>
              <span>
                Showing {shown.length} of {matches.length} matching atoms
              </span>
            </div>
            <div className="atom-table-actions" aria-live="polite">
              <span>{state.selectedAtomIds.length} selected</span>
              <button onClick={toggleShown} disabled={!shown.length}>
                {allShownSelected
                  ? "Clear shown selection"
                  : "Select all shown"}
              </button>
              <button
                onClick={state.clearSelection}
                disabled={!state.selectedAtomIds.length}
              >
                Clear selection
              </button>
            </div>
            <label className="search">
              <Search />
              <span className="sr-only">Search atoms</span>
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Find atom, element, or component"
              />
            </label>
            <div className="table-scroll">
              <table className="semantic-table atom-info-table">
                <thead>
                  <tr>
                    <th>Selected</th>
                    <th>Atom</th>
                    <th>Element</th>
                    <th>Cartesian coordinates (Å)</th>
                    <th>Occupancy</th>
                    <th>Disorder</th>
                    <th>Component</th>
                    <th>Symmetry operation</th>
                    <th>Replica / cell identity</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((atom) => {
                    const selected = selectedSet.has(atom.stableId);
                    const select = () =>
                      state.toggleAtomSelection(atom.stableId);
                    return (
                      <tr
                        key={atom.stableId}
                        tabIndex={0}
                        aria-selected={selected}
                        onClick={select}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            select();
                          }
                        }}
                      >
                        <td>
                          <input
                            type="checkbox"
                            checked={selected}
                            aria-label={`Select ${atom.label}, component ${atom.componentInstanceId}`}
                            onClick={(event) => event.stopPropagation()}
                            onKeyDown={(event) => {
                              event.stopPropagation();
                              if (event.key === "Enter") {
                                event.preventDefault();
                                select();
                              }
                            }}
                            onChange={select}
                          />
                        </td>
                        <th scope="row">{atom.label}</th>
                        <td>{atom.element}</td>
                        <td>
                          {atom.cartesian
                            .map((value) => value.toFixed(3))
                            .join(", ")}
                        </td>
                        <td>{atom.occupancy.toFixed(3)}</td>
                        <td>
                          {atom.disorderAssembly && atom.disorderGroup
                            ? `${atom.disorderAssembly}/${atom.disorderGroup}`
                            : "Common"}
                        </td>
                        <td>
                          {atom.componentTemplateId} · {atom.componentKind}
                        </td>
                        <td>{atom.representativeSymmetryOperationId + 1}</td>
                        <td>{atom.componentInstanceId}</td>
                        <td>
                          <button
                            onClick={(event) => {
                              event.stopPropagation();
                              state.requestCamera("center", atom.stableId);
                            }}
                          >
                            Center
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
          <section aria-labelledby="structure-warnings-heading">
            <h2 id="structure-warnings-heading">Warnings</h2>
            {state.display?.warnings.length ? (
              <ul className="warning-list">
                {state.display.warnings.map((warning, index) => (
                  <li key={index}>{warning.message}</li>
                ))}
              </ul>
            ) : (
              <p className="hint">No parser or display warnings.</p>
            )}
          </section>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
