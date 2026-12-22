import { LocalEmbedError } from './localBackend.js';
/** The name of the variable that switches off the usage telemetry of the ONNX runtime. */
export declare const RUNTIME_TELEMETRY_ENV = "ORT_DISABLE_TELEMETRY";
export declare const RUNTIME_TELEMETRY_FIX = "start the process with ORT_DISABLE_TELEMETRY=1, or create the librarian from the main thread";
/** Set the variable for the process. Only the main thread can do that, so a worker thread writes nothing (its copy would only look as if it were set). Whatever the host had put there is replaced: there is no setting of
 *  this package that turns the runtime's telemetry on. */
export declare function disableRuntimeTelemetry(env?: NodeJS.ProcessEnv, mainThread?: boolean): void;
/** The variable as the native library sees it (the environment of the process, from any thread); undefined = not set there; null = this Node cannot say. */
export declare function processEnvironmentValue(): string | undefined | null;
/** Null when the runtime may be loaded from this thread (its telemetry is off); else the error that says why it may not, with its one-line fix. In the main thread this sets the variable first. */
export declare function runtimeTelemetryRefusal(o?: {
    env?: NodeJS.ProcessEnv;
    mainThread?: boolean;
    processValue?: () => string | undefined | null;
}): LocalEmbedError | null;
/** The line `doctor` and `status` print for a built-in embedder or reranker. */
export declare const runtimeTelemetryLine: (state: "off" | "refused") => string;
