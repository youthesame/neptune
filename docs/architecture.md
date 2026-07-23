# Architecture

The application is a single-package React and TypeScript static site. Pure modules under `src/core` own coordinates, cells, symmetry, packing, bonds, measurements, and contacts. `src/formats` adapts text files to readonly plain objects. React and Zustand hold serializable application state. `SceneController` exclusively owns Three.js renderer, cameras, controls, scene objects, picking maps, and disposal.

Source atoms are never mutated for symmetry or replication. Display atoms carry source atom ID, symmetry operation ID, and integer cell offset. Coordinates are not identifiers. A native module worker adapter is included for parsing, display construction, and contacts; the same synchronous functions are directly testable.
