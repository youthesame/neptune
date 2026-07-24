import type { WorkerRequest, WorkerResponse } from "./protocol";

interface PendingRequest {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

export class StructureWorkerClient {
  private worker!: Worker;
  private pending = new Map<string, PendingRequest>();
  private disposed = false;

  constructor() {
    this.startWorker();
  }

  private startWorker() {
    this.worker = new Worker(
      new URL("./structure-worker.ts", import.meta.url),
      {
        type: "module",
      },
    );
    this.worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const response = event.data;
      if (response.type === "progress") return;
      const pending = this.pending.get(response.requestId);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pending.delete(response.requestId);
      if (response.type === "error")
        pending.reject(new Error(response.error.message));
      else pending.resolve(response.value);
    };
    this.worker.onerror = (event) => {
      event.preventDefault();
      this.recover(new Error(event.message || "Structure worker crashed"));
    };
    this.worker.onmessageerror = () =>
      this.recover(
        new Error("Structure worker returned an unreadable response"),
      );
  }

  private recover(error: Error) {
    this.worker.terminate();
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
    if (!this.disposed) this.startWorker();
  }

  request<T>(request: WorkerRequest, timeoutMs = 120_000): Promise<T> {
    if (this.disposed)
      return Promise.reject(new Error("Structure worker was disposed"));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => this.recover(new Error("Structure worker request timed out")),
        timeoutMs,
      );
      this.pending.set(request.requestId, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      });
      try {
        this.worker.postMessage(request);
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(request.requestId);
        reject(error as Error);
      }
    });
  }

  cancel(requestId: string) {
    const pending = this.pending.get(requestId);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(requestId);
    pending.reject(new Error("Structure worker request was superseded"));
  }

  dispose() {
    this.disposed = true;
    this.recover(new Error("Structure worker was disposed"));
  }
}
