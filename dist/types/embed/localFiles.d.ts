import { LocalEmbedError } from './localBackend.js';
export declare const DEFAULT_MODEL_FILE = "model_optimized.onnx";
export declare const TOKENIZER_FILE = "tokenizer.json";
/** The runtime package, and the range the package was tested with (the peer dependency says the same). */
export declare const RUNTIME_PACKAGE = "onnxruntime-node";
export declare const RUNTIME_RANGE = "~1.31.0";
/** The install line for the runtime: the variable stops the package from downloading a large GPU library this embedder never uses. */
export declare const runtimeInstallLine: (runtimeDir?: string) => string;
export interface FileFact {
    path: string;
    exists: boolean;
    bytes?: number;
}
export interface ModelFacts {
    modelDir: string;
    dirExists: boolean;
    model: FileFact;
    tokenizer: FileFact;
}
/** What is in the model folder (a stat of two files). */
export declare function modelFacts(modelDir: string, modelFile: string): ModelFacts;
/** The first thing wrong with the model folder, as an error with its one-line fix; null when both files are there. */
export declare function modelProblem(f: ModelFacts): LocalEmbedError | null;
/** The sha256 of a file, read as a stream (a 200 MB model never sits in memory); remembered for the life of the process by path, size and change time. */
export declare function sha256File(file: string): Promise<string>;
export type RuntimeLocation = {
    found: true;
    entry: string;
    packageDir: string;
    version: string;
    via: 'runtimeDir' | 'install' | 'cwd';
    looked: string[];
} | {
    found: false;
    looked: string[];
};
/** Where the runtime package is, without loading it: in `<runtimeDir>/node_modules` (or `runtimeDir` itself when it is a node_modules folder), else on the way up from where the librarian is installed (`runtimeFrom`, default the
 *  folder of this file), else on the way up from the working folder. `looked` lists what was examined, for a message. */
export declare function locateRuntime(o: {
    runtimeDir?: string;
    cwd: string;
    runtimeFrom?: string;
}): RuntimeLocation;
/** The error for a missing runtime, with the exact install line. */
export declare function runtimeMissing(loc: Extract<RuntimeLocation, {
    found: false;
}>, runtimeDir?: string): LocalEmbedError;
