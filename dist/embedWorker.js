import {
  LocalEngine,
  RerankEngines,
  serve
} from "./chunk-DX5GXZY6.js";

// src/embed/embedWorker.ts
import { isMainThread, parentPort } from "node:worker_threads";
if (!isMainThread && parentPort) {
  const port = parentPort;
  let engine = null;
  const rerankers = new RerankEngines();
  let chain = Promise.resolve();
  port.on("message", (m) => {
    if ("type" in m) {
      engine = new LocalEngine(m.init);
      return;
    }
    if (!engine) {
      port.postMessage({ id: m.id, ok: false, error: { kind: "load", message: "the embedding worker was not given its settings" } });
      return;
    }
    const e = engine;
    chain = chain.then(async () => {
      port.postMessage(await serve(e, m, rerankers));
    });
  });
  port.postMessage({ type: "ready" });
}
//# sourceMappingURL=embedWorker.js.map
