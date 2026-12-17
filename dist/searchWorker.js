import {
  runConfigured
} from "./chunk-V4TDLEMA.js";
import {
  normalizeAllowList,
  resetCaches
} from "./chunk-SVHAZDSX.js";
import "./chunk-XVHLTCIY.js";
import "./chunk-XLPLZCPL.js";

// src/searchWorker.ts
import { isMainThread, parentPort } from "node:worker_threads";
if (!isMainThread && parentPort) {
  const port = parentPort;
  port.on("message", (m) => {
    void (async () => {
      try {
        if (m.op === "reset") {
          resetCaches();
          port.postMessage({ id: m.id, ok: true, result: null });
          return;
        }
        const result = await runConfigured(m.op, m.args, m.env ?? {}, m.cwd ?? process.cwd(), normalizeAllowList(m.allowedCorpora));
        port.postMessage({ id: m.id, ok: true, result });
      } catch (e) {
        port.postMessage({ id: m.id, ok: false, error: { name: e?.name ?? "Error", message: e?.message ?? String(e) } });
      }
    })();
  });
  port.postMessage({ type: "ready" });
}
//# sourceMappingURL=searchWorker.js.map
