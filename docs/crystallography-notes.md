# Crystallography notes

Lattice vectors are the columns of the fractional-to-Cartesian matrix. The inverse converts Cartesian coordinates to fractional coordinates, and the metric is `AᵀA`. Lengths are ångströms and public angles are degrees.

Symmetry expressions are parsed with a small linear grammar; no `eval` or JavaScript expression parser is used. Rational translations are reduced exactly. Operations must have determinant ±1 and, when a cell exists, preserve its metric. Equivalent operations are deduplicated modulo integer translation and identity is added if absent.

Unit-cell expansion transforms and wraps fractional coordinates. Images are deduplicated only within one source atom using nearest-periodic Cartesian distance, preserving disorder and overlapping source sites. Replication then adds unwrapped integer offsets. Packing ranges are inclusive.

Nearest periodic distance enumerates a bounded integer lattice search derived from reciprocal rows, rather than assuming componentwise rounding is correct in skewed cells.

Bond inference uses `0.40 Å ≤ d ≤ 1.20(rA+rB)`, excludes H–H and mutually exclusive disorder groups, and leaves order unknown. Contact and hydrogen-bond-like results are geometric heuristics, not chemical assertions. Explicit-H analysis requires donor–H connectivity, H···A distance, and D–H···A angle. No hydrogen positions are fabricated.

Exports are normalized subsets. Expanded crystal coordinates use P1 and never retain nontrivial source symmetry.
