# Neptune

Neptune is an original MIT-licensed, browser-only crystallographic viewer for local CIF, PDB, and XYZ workflows. Files remain in browser memory: there is no server, account, telemetry, analytics, external database, or structure upload. Neptune is not affiliated with CCDC and does not copy Mercury code, assets, definitions, branding, or interface layout.

## Features

- Local CIF 1.1, PDB, and standard XYZ import with static GitHub Pages operation.
- Symmetry-expanded periodic quotient graphs, graph-based molecular unwrapping, and whole-component packing.
- Separate finite-molecule and periodic-network display paths.
- Ball-and-stick, stick, space-filling, wireframe, and atom-only rendering.
- Direct-axis `a`, `b`, `c` and reciprocal-axis `a*`, `b*`, `c*` camera views.
- Accessible on-demand structure information, explicit stable-ID selection, measurements, atom/component coloring, and responsive inspector drawers.
- Short contacts, hydrogen-bond-like contacts, arbitrary pair contacts, and CIF disorder inspection/filtering.
- In-browser multi-CIF comparison using the original Neptune local packing fingerprint score.
- Source CIF, expanded P1 CIF, visible XYZ, contact CSV, and PNG export.

## Molecular reconstruction and packing

For periodic CIF structures, Neptune first expands symmetry-equivalent sites and constructs a periodic bonded quotient graph. Each graph edge carries an integer lattice shift. Deterministic graph traversal assigns each site an integer lift using minimum-image edge shifts. Cycle winding vectors are reduced over the rationals:

- rank 0 is a finite molecule;
- ranks 1, 2, and 3 are periodic chains, layers, and three-dimensional networks.

Finite molecules are translated with one shared canonical lattice shift based on their atomic-number × occupancy weighted centroid. Individual atoms are never wrapped again. Unit-cell display emits one contiguous canonical copy of each finite component; packing translates and replicates the complete unwrapped component and its bonds. Periodic networks retain periodic sites and shifted edges. This distinction prevents split boundary-crossing molecules and misleading long renderer bonds.

## Crystallographic camera directions

The `a`, `b`, and `c` actions look in the positive direction of the corresponding direct lattice-vector column of the fractional-to-Cartesian matrix. The `a*`, `b*`, and `c*` actions use reciprocal-vector rows of the Cartesian-to-fractional matrix, so they look normal to `(100)`, `(010)`, and `(001)` respectively.

The camera is placed at `center − distance × forward` and looks toward the displayed bounds. Direct-axis views prefer the other reciprocal vectors as stable up candidates; reciprocal-axis views prefer the other direct vectors. Candidates are projected into the view plane and selected deterministically, with Cartesian axes used only as numerical fallbacks. Fit projects all eight displayed bounding-box corners and preserves perspective or orthographic mode.

Keyboard shortcuts are `Alt+A/B/C` for direct axes and `Alt+Shift+A/B/C` for reciprocal axes.

## Contact analysis

### Short contacts

Neptune uses its documented element van der Waals radii. For atoms `i` and `j`, the signed gap is

```text
gap = distance(i,j) − (vdwRadius(i) + vdwRadius(j))
```

A pair qualifies strictly when `gap < tolerance`. The default tolerance is `0.00 Å`, bonded pairs are excluded, and the relation is intermolecular. Results report distance, radius sum, and signed gap. Bonded and molecular-relation filters each have `all`, `exclude/only`, or `intermolecular/intramolecular` choices as applicable.

### Hydrogen-bond-like contacts

This is Neptune’s geometric, chemically incomplete, non-proprietary heuristic. It is not database-derived and does not claim any proprietary CCDC definition.

Defaults and criteria:

- explicitly present H or D only; no implicit hydrogen generation;
- donor atom N, O, or S bonded to that H/D;
- acceptor N, O, S, or F with no positive formal charge;
- N with at least four covalent neighbors is excluded as an acceptor;
- Cl, Br, and I are accepted only with an explicit negative formal charge;
- `H···A ≤ 2.6 Å`;
- `D···A ≤ 3.5 Å`;
- `D–H···A ≥ 120°`.

All three geometric limits are editable. A single coherent periodic image triplet is used for each donor, hydrogen, and acceptor result.

### Arbitrary pairs

Each side can be an element/wildcard or the current explicit stable-ID atom selection. Minimum and maximum distances are inclusive. Bonded, molecular-relation, and active-disorder visibility filters apply.

For unit-cell analysis Neptune enumerates all lattice images able to fall inside the cutoff using reciprocal-vector bounds; it does not silently reduce every pair to one nearest image. Packing analysis uses displayed component instances directly.

## Disorder

CIF disorder assembly and group labels are treated as opaque source strings. Common atoms are controlled separately. Each assembly lists its groups, atom counts, and occupancy range. Filtering is a pure display/analysis visibility predicate: it never mutates the parsed source structure or prepared periodic graph. Mutually exclusive groups in one assembly are excluded from inferred bonding.

## Selection colors

Selection uses stable string identities rather than transient renderer instance indexes. Users can color selected atoms or every displayed component containing a selected atom, clear colors in the selected scope, or reset all custom colors. Effective color precedence is:

1. atom override;
2. component-instance override;
3. element default.

Uncolored atoms therefore retain element colors, and selection remains visible as an independent wireframe halo.

## Neptune local packing fingerprint score

The comparison collection stores up to 20 structures entirely in memory. Loading comparison files does not replace the viewport; `View` is explicit. The default neighbor count is `K = 12` with an allowed range of 4–32, and hydrogen is included by default.

Only active-disorder finite molecules are described. For each molecule Neptune calculates an atomic-number × occupancy centroid `c`, radius of gyration `Rg`, normalized second-moment tensor

```text
Q = M / trace(M)
```

and traceless orientation tensor

```text
T = Q − I/3.
```

Orientation terms are omitted when `||T||F < 1e-6`. A molecular signature combines sorted element counts and sorted `(element, bonded degree)` tuples. The `K` nearest periodic centroid images contribute:

- normalized centroid distance `ρ = |Δc| / (Rg_i + Rg_j)`;
- normalized orientation relationship from the two `T` tensors when defined;
- radial shape projections `dᵀQ_i d` and `dᵀQ_j d`.

Neighbor mismatch weights are 0.50 for distance, 0.20 for orientation, and 0.15 for each radial-shape projection. Undefined orientation terms are omitted and the remaining weights are renormalized. Deterministic Hungarian assignment matches neighbors and compatible molecular-signature environment strata. Numerically identical environments are collapsed before crystal-level matching so repeated equivalent environments or equivalent supercells are not penalized merely for multiplicity.

```text
score = 100 × max(0, 1 − crystalDistance)
```

The UI also reports mean distance and orientation/shape contributions. The score is heuristic and non-proprietary. It is not a probability, a “same polymorph” threshold, or CCDC packing similarity. It is invariant to global translation, rotation, reflection, **uniform scale**, atom order, origin choice, unimodular unit-cell basis changes, and repetition of numerically equivalent environments. Uniform scaling therefore cannot be detected by this normalized descriptor; non-uniform distance/orientation/shape changes can lower the score. It remains sensitive to missing atoms, molecular signatures, disorder choices, neighbor count, and the descriptor’s local neighborhood size. Periodic networks and structures without usable finite molecular environments return N/A. Exact nearest-image enumeration uses reciprocal-lattice bounds rather than a fixed cell cube. Comparison is limited to 2,000 finite molecules per structure and 5,000,000 candidate checks.

## Development

Requires the current Node.js LTS release.

```sh
npm ci
npm run dev
```

Validation commands:

```sh
npm run check
npm run test:coverage
npm run build
npm run test:e2e
```

An authorized local acceptance CIF can be supplied without copying it into the repository:

```sh
NEPTUNE_C8_BTBT_CIF='/absolute/path/to/local-test.cif' npm run test:e2e
```

The optional test is skipped when the variable is absent. Local screenshots remain under ignored `test-results/`; no external CIF content or derived fixture is committed.

The production output is `dist/`. Vite uses `base: "./"`, so generated asset URLs are relative and the same build works at a domain root or a GitHub Pages repository subpath. The included Pages workflow deploys the static artifact without a server or history routing.

## Resource limits

- imported file size follows the application file-size validator;
- automatic bond inference rejects work above 10,000,000 candidate pair checks;
- contact analysis rejects work above 5,000,000 candidate pair checks and returns at most 10,000 contacts;
- packing is limited to 500,000 displayed atoms and lattice ranges from −10 to 10;
- atom-information rendering is limited to the first 500 search matches with an explicit shown/total count;
- comparison collections contain at most 20 structures and use 4–32 neighbors.

## Browser support, formats, and license

Current evergreen Chromium, Firefox, and Safari browsers with WebGL 2 are intended. See [docs/file-support.md](docs/file-support.md) for the format support matrix and [docs/privacy.md](docs/privacy.md) for privacy details. Project-authored sample provenance is documented in [public/samples/README.md](public/samples/README.md). Project code is MIT licensed; see `LICENSE` and `NOTICE`.
