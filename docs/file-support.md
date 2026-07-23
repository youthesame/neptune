# File support

## CIF 1.1

Supported lexical behavior includes multiple `data_` blocks, case-insensitive tags and control words, unquoted/single-quoted/double-quoted values, line-leading semicolon text, comments, scalar tags, `loop_`, `stop_`, missing `.`/`?`, source positions, decimal/scientific numeric values, and standard uncertainties. Malformed loop cardinality is blocking. `save_` frames are warned about and ignored.

Supported structural fields include all six cell parameters; fractional or Cartesian atom coordinates; labels, type symbols, occupancy, charge, disorder identifiers, and common isotropic displacement fields; explicit `_space_group_symop_operation_xyz` and `_symmetry_equiv_pos_as_xyz`; space-group name/number metadata; and unambiguous `_geom_bond_*` endpoints. Multiple usable blocks are selectable.

Explicit symmetry is authoritative. When it is absent or wholly invalid, identity is used and packing is marked incomplete. Symbols are never heuristically converted to operators. Source CIF export is normalized, not lossless. Expanded CIF is always P1.

## PDB

Fixed columns are read for `ATOM`, `HETATM`, `MODEL`, `ENDMDL`, `CONECT`, and `CRYST1`. Elements prefer columns 77–78. Models are selectable. Alternate locations resolve by occupancy, blank, A, then lexical order. `CRYST1` does not derive symmetry operations. Connectivity is retained and missing bonds may be inferred. The current UI exports CIF/XYZ rather than a dedicated PDB action; the writer enforces the 99,999-atom limit.

## XYZ

Standard atom-count, comment, and element/x/y/z rows are supported. Counts must match exactly. Extra atom columns produce one warning. XYZ is nonperiodic. XYZ export loses cell, symmetry, occupancy, disorder, and bonding.
