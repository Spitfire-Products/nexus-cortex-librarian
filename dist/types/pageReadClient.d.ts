/** The one HTTP shape the page reader speaks: an OpenAI-compatible `POST <endpoint>/chat/completions` with the prompt and the page as an `image_url` data URL (`data:image/png;base64,...`), temperature 0, no streaming. The reply's text is the page.
 *  `probeEndpoint` is a GET of `<endpoint>/models` and never carries a page. The key is read from the environment variable the block NAMES, sent as a bearer header, and never written to a message, a file or a log. Redirects are refused (a redirect
 *  must not carry a page to another host). Every failure is a PageReadError with a one-line reason that holds no key and no body of the reply. */
import type { VisionSettings } from './pageReadConfig.js';
/** CONNECTION-LEVEL (the reader did not answer at all; the page is NOT counted as an attempt): `noreply` = refused, reset, unknown host, or no reply byte at all within the time limit.
 *  ONE EXCEPTION, decided by the caller (pageReadPhase.ts), not here: a `noreply` that is a plain TIMEOUT (`timedOut`, no byte before `timeoutSec`) is ambiguous (a dead reader, or a live one that is still working: a non-streamed reply sends no byte until the page is done), so the caller asks the
 *  endpoint's model list once; when ANY HTTP reply arrives the page counts as a try (`no answer within N s while the reader is running ... raise timeoutSec`), when none does it stays connection-level and the page is not counted.
 *  REPLY-LEVEL (the request was accepted; the page IS counted): `timeout` = the reply started and did not finish in time; `http` = an HTTP error status; `auth` = 401 / 403 (the run stops: every page would fail the same way); `cut` / `format` = the reply could not be used. */
export type PageReadErrorKind = 'noreply' | 'timeout' | 'http' | 'auth' | 'cut' | 'format';
/** Did the reader answer at all? false = a connection-level failure: it does not count against the page. */
export declare const isConnectionLevel: (e: unknown) => boolean;
export declare class PageReadError extends Error {
    readonly kind: PageReadErrorKind;
    readonly status?: number | undefined;
    readonly timedOut: boolean;
    constructor(kind: PageReadErrorKind, message: string, status?: number | undefined, /** `noreply` only: the cause was the time limit (no reply byte in time), not a refused connection or an unknown host */ timedOut?: boolean);
}
/** The output limit of one page (tokens). A reply that stops at it is not used (a half page must never look like a whole one). */
export declare const PAGE_MAX_TOKENS = 4096;
export interface AskOptions {
    env?: NodeJS.ProcessEnv;
    fetchFn?: typeof fetch;
    signal?: AbortSignal;
}
/** The text the model read from one page picture (PNG bytes). Throws PageReadError. */
export declare function askPage(s: VisionSettings, png: Uint8Array, o?: AskOptions): Promise<string>;
/** `ok` = the server is usable (an HTTP reply that is not a refused key or a server error); `answered` = ANY HTTP reply arrived, whatever its status (the server is there), false when nothing did. */
export interface ProbeResult {
    ok: boolean;
    answered: boolean;
    ms: number;
    message?: string;
}
/** Is the endpoint answering? A GET of `<endpoint>/models` with a short time limit; no page is sent. Any HTTP answer other than a refusal of the key or a server error counts as reachable (a server may have no model list: 404). */
export declare function probeEndpoint(s: VisionSettings, o?: AskOptions & {
    timeoutMs?: number;
}): Promise<ProbeResult>;
