import type {
  CrystalStructure,
  DisplayStructure,
  FileFormat,
  PackingSettings,
} from "../core/model";
import type { PairContactQuery } from "../core/contacts";
export type WorkerRequest =
  | {
      readonly requestId: string;
      readonly type: "parse";
      readonly format: FileFormat;
      readonly filename: string;
      readonly text: string;
    }
  | {
      readonly requestId: string;
      readonly type: "build-display";
      readonly structure: CrystalStructure;
      readonly settings: PackingSettings;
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
      readonly options?: {
        readonly maxDistance: number;
        readonly minAngle: number;
        readonly intermolecularOnly: boolean;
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
      readonly error: { message: string; stack?: string };
    };
