export type SofficeFound = {
    ok: true;
    path: string;
    via: 'configured' | 'PATH' | 'install place';
} | {
    ok: false;
    reason: string;
};
/** The first runnable file called `name` on the PATH of `env`. */
export declare function onPath(name: string, env: NodeJS.ProcessEnv): string | undefined;
/** The usual places LibreOffice installs to when it is not on PATH (macOS, Windows, Linux packages and the vendor's /opt folders). */
export declare function installPlaces(): string[];
/** Where the converter is: the configured path (or command name), else `soffice` then `libreoffice` on PATH, else the usual install places. Nothing is run. */
export declare function findSoffice(settings: {
    soffice?: string;
}, env?: NodeJS.ProcessEnv): SofficeFound;
/** The converter's own version line (`LibreOffice 7.6.4.1 ...`), asked with `--version` and a short time limit; cached per binary (and its change time). Undefined when it did not answer. */
export declare function sofficeVersion(bin: string, env?: NodeJS.ProcessEnv, timeoutMs?: number): string | undefined;
export declare const resetSofficeVersions: () => void;
/** The environment the converter and the font check run in: the caller's, without the stripped variables, and with FONTCONFIG_FILE set from the `fontconfig` setting when there is one. */
export declare function converterEnv(env: NodeJS.ProcessEnv, fontconfig?: string): NodeJS.ProcessEnv;
export interface ConvertResult {
    ok: boolean; /** the PDF (ok only) */
    pdf?: Uint8Array; /** one line (failure only) */
    reason?: string;
    ms: number;
    timedOut?: boolean; /** how it was made: in a batch, or alone (a batch that failed is retried one by one) */
    via?: 'batch' | 'single';
}
export declare const MAX_COPY_BYTES: number;
/** Most files in one soffice process, and the longest a batch may run (the per-file limit summed, capped). */
export declare const BATCH_MAX = 25;
export declare const BATCH_CAP_SEC: number;
/** Render one Word file to a PDF. Never throws: the result says what happened. */
export declare function convertToPdf(bin: string, file: string, o: {
    timeoutSec: number;
    env?: NodeJS.ProcessEnv;
}): Promise<ConvertResult>;
/** Render these Word files (at most BATCH_MAX) in ONE soffice process. Per file: the PDF, or why there is none. If the process fails or times out, every file is tried alone; if it ended well but left a file without a PDF, that file is tried alone (so its own reason is the one recorded).
 *  Never throws; the results are in the order of `files`. */
export declare function convertMany(bin: string, files: string[], o: {
    timeoutSec: number;
    env?: NodeJS.ProcessEnv;
}): Promise<ConvertResult[]>;
