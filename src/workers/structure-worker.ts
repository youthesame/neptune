/// <reference lib="webworker" />
import { findContacts, findHydrogenBondLike } from "../core/contacts";
import {
  buildDisplayStructure,
  buildPreparedStructure,
} from "../core/pipeline";
import { compareLocalPacking } from "../core/similarity";
import { loadStructure } from "../formats";
import { usableCifBlocks } from "../formats/cif";
import { pdbModelCount } from "../formats/pdb";
import type { WorkerRequest, WorkerResponse } from "./protocol";

const ctx = self as DedicatedWorkerGlobalScope;
ctx.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  const send = (response: WorkerResponse) => ctx.postMessage(response);
  try {
    let value: unknown;
    if (request.type === "inspect-file") {
      send({
        requestId: request.requestId,
        type: "progress",
        stage: "Inspecting file",
      });
      value =
        request.format === "cif"
          ? { cifBlocks: usableCifBlocks(request.text) }
          : request.format === "pdb"
            ? { pdbModels: pdbModelCount(request.text) }
            : {};
    } else if (request.type === "parse") {
      send({
        requestId: request.requestId,
        type: "progress",
        stage: "Parsing",
      });
      value = loadStructure(
        request.text,
        request.filename,
        request.format,
        request.choice,
      );
    } else if (request.type === "prepare") {
      send({
        requestId: request.requestId,
        type: "progress",
        stage: "Reconstructing periodic components",
      });
      value = buildPreparedStructure(request.structure);
    } else if (request.type === "build-display") {
      send({
        requestId: request.requestId,
        type: "progress",
        stage: "Building display",
      });
      value = request.prepared
        ? buildDisplayStructure(
            request.structure,
            request.prepared,
            request.settings,
            request.disorderFilter,
          )
        : buildDisplayStructure(
            request.structure,
            request.settings,
            request.disorderFilter,
          );
    } else if (request.type === "find-contacts") {
      send({
        requestId: request.requestId,
        type: "progress",
        stage: "Finding contacts",
      });
      value = findContacts(request.display, request.query);
    } else if (request.type === "find-hydrogen-bonds") {
      send({
        requestId: request.requestId,
        type: "progress",
        stage: "Finding hydrogen-bond-like contacts",
      });
      value = findHydrogenBondLike(request.display, request.options);
    } else {
      send({
        requestId: request.requestId,
        type: "progress",
        stage: "Comparing local packing",
      });
      value = compareLocalPacking(
        request.reference,
        request.candidate,
        request.options,
      );
    }
    send({ requestId: request.requestId, type: "result", value });
  } catch (error) {
    const failure = error as Error;
    send({
      requestId: request.requestId,
      type: "error",
      error: { message: failure.message, stack: failure.stack },
    });
  }
};
export {};
