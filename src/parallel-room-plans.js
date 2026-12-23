export async function planRoomsInParallel({ fullDrawing, figure, jobs, signal }) {
  signal?.throwIfAborted();
  if (!jobs.length) return [];

  const cores = globalThis.navigator?.hardwareConcurrency || 2;
  const size = Math.min(jobs.length, Math.max(2, Math.min(4, Math.floor(cores / 2))));
  const workers = [];
  const results = new Array(jobs.length);
  let next = 0;
  let completed = 0;
  let abort;

  try {
    return await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal?.addEventListener("abort", abort, { once: true });

      for (let number = 0; number < size; number++) {
        const worker = new Worker(new URL("./room-plan-worker.js", import.meta.url), { type: "module" });
        workers.push(worker);
        let index;
        function dispatch() {
          if (next === jobs.length) return;
          index = next++;
          worker.postMessage({ job: jobs[index] });
        }

        worker.onmessage = ({ data }) => {
          if (data.error !== undefined) {
            reject(new Error(data.error));
            return;
          }
          results[index] = data.result;
          completed++;
          if (completed === jobs.length) resolve(results);
          else {
            try {
              dispatch();
            } catch (error) {
              reject(error);
            }
          }
        };
        worker.onerror = event => reject(event.error ?? new Error(event.message || "A room planning worker failed."));
        worker.onmessageerror = () => reject(new Error("A room planning worker returned an unreadable result."));
        worker.postMessage({ type: "init", fullDrawing, figure });
        dispatch();
      }
    });
  } finally {
    signal?.removeEventListener("abort", abort);
    for (const worker of workers) worker.terminate();
  }
}
