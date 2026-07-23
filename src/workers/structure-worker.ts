/// <reference lib="webworker" />
import { findContacts, findHydrogenBondLike } from "../core/contacts";
import { buildDisplayStructure } from "../core/pipeline";
import { loadStructure } from "../formats";
import type { WorkerRequest, WorkerResponse } from "./protocol";
const ctx = self as DedicatedWorkerGlobalScope;
ctx.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const r = event.data;
  const send = (response: WorkerResponse) => ctx.postMessage(response);
  try {
    if (r.type === "parse") {
      send({ requestId: r.requestId, type: "progress", stage: "Parsing" });
      send({
        requestId: r.requestId,
        type: "result",
        value: loadStructure(r.text, r.filename, r.format),
      });
    } else if (r.type === "build-display") {
      send({
        requestId: r.requestId,
        type: "progress",
        stage: "Applying symmetry",
      });
      send({
        requestId: r.requestId,
        type: "result",
        value: buildDisplayStructure(r.structure, r.settings),
      });
    } else {
      send({
        requestId: r.requestId,
        type: "progress",
        stage: "Finding contacts",
      });
      send({
        requestId: r.requestId,
        type: "result",
        value:
          r.type === "find-contacts"
            ? findContacts(r.display, r.query)
            : findHydrogenBondLike(r.display, r.options),
      });
    }
  } catch (error) {
    const e = error as Error;
    send({
      requestId: r.requestId,
      type: "error",
      error: { message: e.message, stack: e.stack },
    });
  }
};
export {};
