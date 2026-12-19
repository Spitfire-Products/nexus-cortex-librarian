/** The one HTTP shape the page reader speaks: an OpenAI-compatible `POST <endpoint>/chat/completions` with the prompt and the page as an `image_url` data URL (`data:image/png;base64,...`), temperature 0, no streaming. The reply's text is the page.
 *  `probeEndpoint` is a GET of `<endpoint>/models` and never carries a page. The key is read from the environment variable the block NAMES, sent as a bearer header, and never written to a message, a file or a log. Redirects are refused (a redirect
 *  must not carry a page to another host). Every failure is a PageReadError with a one-line reason that holds no key and no body of the reply. */
import type { VisionSettings } from './pageReadConfig.js';
/** timeout = no answer in time; network = refused, reset, unknown host ...; http = an HTTP error status; auth = 401 / 403 (the run stops: every page would fail the same way); empty / cut / format = the reply could not be used. */
export type PageReadErrorKind = 'timeout' | 'network' | 'http' | 'auth' | 'cut' | 'format';
export declare class PageReadError extends Error {
    readonly kind: PageReadErrorKind;
    readonly status?: number | undefined;
    constructor(kind: PageReadErrorKind, message: string, status?: number | undefined);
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
export interface ProbeResult {
    ok: boolean;
    ms: number;
    message?: string;
}
/** Is the endpoint answering? A GET of `<endpoint>/models` with a short time limit; no page is sent. Any HTTP answer other than a refusal of the key or a server error counts as reachable (a server may have no model list: 404). */
export declare function probeEndpoint(s: VisionSettings, o?: AskOptions & {
    timeoutMs?: number;
}): Promise<ProbeResult>;
