# Open Crystal Viewer

Open Crystal Viewer is an original MIT-licensed, browser-only crystallographic viewer. It focuses on useful local-file workflows: CIF parsing, explicit symmetry expansion, cell replication, interactive Three.js rendering, atom selection, measurements, geometric contact analysis, and normalized exports. It is not affiliated with CCDC and does not copy Mercury code, assets, branding, or interface layout.

## Features

- Local CIF 1.1, PDB, and standard XYZ import; files are never uploaded.
- Triclinic unit-cell mathematics and explicit CIF symmetry operations.
- Asymmetric-unit, unit-cell, and configurable packing scopes.
- Ball-and-stick, stick, space-filling, wireframe, and atom-only styles.
- Atom picking, searchable accessible atom table, labels, perspective/orthographic cameras.
- Distance, angle, signed torsion, arbitrary element-pair contacts, van der Waals short-contact heuristics, and explicit-H hydrogen-bond-like contacts.
- Source CIF, expanded P1 CIF, visible XYZ, CSV, and PNG exports.
- Responsive desktop/mobile UI and four project-authored samples.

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

The production output is `dist/`. Vite uses `base: "./"`, so the same build works at a domain root or GitHub Pages repository subpath. The included Pages workflow deploys the static artifact without a server or history-routing configuration.

## Browser support

Current evergreen Chromium, Firefox, and Safari browsers with WebGL 2 are intended. Desktop and mobile layouts are supported. No obsolete-browser compatibility shims are included.

## Privacy

All imported data remains in browser memory. There is no server, API, account, telemetry, analytics, or database. See [docs/privacy.md](docs/privacy.md).

## Format support and limitations

See [docs/file-support.md](docs/file-support.md) for the precise support matrix. Most importantly, only explicit CIF symmetry operators are applied. A space-group symbol or PDB `CRYST1` symbol alone uses identity-only mode with a visible warning. The viewer does not claim lossless CIF round-tripping or chemical bond-order perception.

## Samples and license

Sample provenance is documented in [public/samples/README.md](public/samples/README.md). Project code is MIT licensed; see `LICENSE` and `NOTICE`. Contributions should remain dependency-light, tested, original, browser-only, and scientifically explicit about approximations.
