import type {
  CrystalStructure,
  DisorderFilter,
  DisplayStructure,
  FileFormat,
  PackingSettings,
  PreparedComparisonStructure,
  PreparedStructure,
} from "../core/model";
import type { HydrogenBondOptions, PairContactQuery } from "../core/contacts";

export type WorkerRequest =
  | {
      readonly requestId: string;
      readonly type: "inspect-file";
      readonly format: FileFormat;
      readonly text: string;
    }
  | {
      readonly requestId: string;
      readonly type: "parse";
      readonly format: FileFormat;
      readonly filename: string;
      readonly text: string;
      readonly choice?: string | number;
    }
  | {
      readonly requestId: string;
      readonly type: "prepare";
      readonly structure: CrystalStructure;
    }
  | {
      readonly requestId: string;
      readonly type: "build-display";
      readonly structure: CrystalStructure;
      readonly prepared?: PreparedStructure;
      readonly settings: PackingSettings;
      readonly disorderFilter?: DisorderFilter;
    }
  | {
      readonly requestId: string;
      readonly type: "find-contacts";
      readonly display: DisplayStructure;
      readonly query: PairContactQuery;
    }
  | {
      readonly requestId: string;
      readonly type: "find-hydrogen-bonds";
      readonly display: DisplayStructure;
      readonly options?: HydrogenBondOptions;
    }
  | {
      readonly requestId: string;
      readonly type: "compare-packing";
      readonly reference: PreparedComparisonStructure;
      readonly candidate: PreparedComparisonStructure;
      readonly options?: {
        readonly neighborCount?: number;
        readonly includeHydrogen?: boolean;
      };
    };

export type WorkerResponse =
  | {
      readonly requestId: string;
      readonly type: "progress";
      readonly stage: string;
      readonly fraction?: number;
    }
  | {
      readonly requestId: string;
      readonly type: "result";
      readonly value: unknown;
    }
  | {
      readonly requestId: string;
      readonly type: "error";
      readonly error: { readonly message: string; readonly stack?: string };
    };
