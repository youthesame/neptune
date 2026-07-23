import { describe, expect, it } from "vitest";
import {
  cifNumber,
  parseCif,
  readCif,
  tokenizeCif,
} from "../../src/formats/cif";
import { readPdb } from "../../src/formats/pdb";
import { readXyz } from "../../src/formats/xyz";
describe("CIF", () => {
  it("tokenizes quotes, comments, and multiline text", () => {
    const t = tokenizeCif(
      "data_a\n_title 'quoted # value' # comment\n_note\n;multi\nline\n;\n",
    );
    expect(t.map((x) => x.value)).toContain("quoted # value");
    expect(t.map((x) => x.value)).toContain("multi\nline");
  });
  it("rejects malformed loop cardinality", () =>
    expect(() => parseCif("data_a\nloop_\n_a\n_b\n1 2 3")).toThrow(/Loop/));
  it("parses uncertainties and exponents", () => {
    expect(cifNumber("12.345(6)")).toBeCloseTo(12.345);
    expect(cifNumber("1.234(5)e2")).toBeCloseTo(123.4);
  });
  it("loads fractional atoms and identity fallback", () => {
    const s = readCif(
      "data_a\n_cell_length_a 10\n_cell_length_b 10\n_cell_length_c 10\n_cell_angle_alpha 90\n_cell_angle_beta 90\n_cell_angle_gamma 90\nloop_\n_atom_site_label\n_atom_site_type_symbol\n_atom_site_fract_x\n_atom_site_fract_y\n_atom_site_fract_z\nC1 C .1 .2 .3\n",
    );
    expect(s.atoms[0].cartesian).toEqual(
      expect.arrayContaining([
        expect.closeTo(1, 10),
        expect.closeTo(2, 10),
        expect.closeTo(3, 10),
      ]),
    );
    expect(s.warnings.some((w) => w.message.includes("identity-only"))).toBe(
      true,
    );
  });
});
describe("PDB and XYZ", () => {
  it("parses fixed-column PDB and CONECT", () => {
    const s = readPdb(
      "HETATM    1  O   HOH A   1       0.000   0.000   0.000  1.00  0.00           O\nHETATM    2  H1  HOH A   1       0.957   0.000   0.000  1.00  0.00           H\nCONECT    1    2\nEND\n",
    );
    expect(s.atoms).toHaveLength(2);
    expect(s.explicitBonds).toHaveLength(1);
  });
  it("preserves zero occupancy and global post-model CONECT records", () => {
    const s = readPdb(
      "MODEL        1\nHETATM    1  O   HOH A   1       0.000   0.000   0.000  0.00  0.00           O\nHETATM    2  H1  HOH A   1       0.957   0.000   0.000  1.00  0.00           H\nENDMDL\nCONECT    1    2\nEND\n",
    );
    expect(s.atoms.map((atom) => atom.occupancy)).toEqual([0, 1]);
    expect(s.explicitBonds).toHaveLength(1);
  });
  it("validates XYZ count", () =>
    expect(() => readXyz("2\nx\nH 0 0 0\n")).toThrow());
});
