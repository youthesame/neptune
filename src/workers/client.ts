import type { WorkerRequest, WorkerResponse } from "./protocol";
export class StructureWorkerClient {
  private worker = new Worker(
    new URL("./structure-worker.ts", import.meta.url),
    { type: "module" },
  );
  private pending = new Map<
    string,
    { resolve: (v: any) => void; reject: (e: Error) => void }
  >();
  constructor() {
    this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      const r = e.data;
      if (r.type === "progress") return;
      const p = this.pending.get(r.requestId);
      if (!p) return;
      this.pending.delete(r.requestId);
      if (r.type === "error") p.reject(new Error(r.error.message));
      else p.resolve(r.value);
    };
  }
  request<T>(request: WorkerRequest): Promise<T> {
    return new Promise((resolve, reject) => {
      this.pending.set(request.requestId, { resolve, reject });
      this.worker.postMessage(request);
    });
  }
  dispose() {
    this.worker.terminate();
    this.pending.clear();
  }
}
