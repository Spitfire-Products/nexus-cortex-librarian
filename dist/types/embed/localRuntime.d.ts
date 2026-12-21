import { type BackendInit, type LocalBackend } from './localBackend.js';
/** Create the real backend (or return the one already made in this thread for the same file and thread count). */
export declare function createOrtBackend(init: BackendInit): Promise<LocalBackend>;
