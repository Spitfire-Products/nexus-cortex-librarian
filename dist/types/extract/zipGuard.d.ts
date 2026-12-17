export interface ZipLimits {
    maxEntries: number;
    maxEntryBytes: number;
    maxTotalBytes: number;
    maxRatio: number;
    ratioFloorBytes: number;
}
export declare const DEFAULT_ZIP_LIMITS: ZipLimits;
/** Entry names that must never be accepted: parent-directory segments, absolute paths, drive letters, NUL. */
export declare function unsafeEntryName(name: string): string | null;
interface Declared {
    name: string;
    compressed: number;
    original: number;
}
/** Names + declared sizes from the central directory; nothing is inflated. Throws `corrupt` when it is not a ZIP, `unsafe` when a declared limit is broken. */
export declare function inspectZip(bytes: Uint8Array, limits?: ZipLimits): Declared[];
export declare function oneLine(e: unknown): string;
/**
 * Read entries into memory under the guards. `only` selects entries by name (default: all); entries not selected are never inflated.
 * Inflation is streamed and aborted the moment an entry, the running total or the running ratio passes its limit.
 */
export declare function readZipSafe(bytes: Uint8Array, opts?: {
    only?: (name: string) => boolean;
    limits?: Partial<ZipLimits>;
}): Map<string, Uint8Array>;
export {};
