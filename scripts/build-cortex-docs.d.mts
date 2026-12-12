// Types for scripts/build-cortex-docs.mjs (imported by the tests).
export const GENERATOR_VERSION: number;
export const CORPUS_ID: string;
export interface AllowEntry { src: string; dest: string; why: string; }
export const ALLOW_LIST: AllowEntry[];
export const LEAK_PATTERNS: Array<{ cls: string; re: RegExp }>;
export function excludeReason(name: string): string;
export function scanLeaks(file: string, text: string): Array<{ file: string; line: number; cls: string }>;
export class LeakGateError extends Error { hits: Array<{ file: string; line: number; cls: string }>; }
export interface EnvVar { name: string; value: string; active: boolean; desc: string; }
export interface EnvGroup { title: string; vars: EnvVar[]; }
export function parseEnvDefaults(text: string): EnvGroup[];
export function renderLevers(groups: EnvGroup[]): { markdown: string; count: number };
export interface SlashCmd { name: string; altName?: string; category: string; description: string; usage?: string; examples?: string[]; subcommands: Array<{ name: string; altName?: string; description: string; usage?: string }>; }
export interface CliCmd { path: string[]; name: string; aliases: string[]; description: string; hidden: boolean; args: string[]; options: Array<{ flags: string; description: string; defaultValue?: string }>; commands: CliCmd[]; }
export interface CliProgram { global: CliCmd['options']; commands: CliCmd[]; }
export function loadSlashCommands(repoRoot: string): Promise<SlashCmd[]>;
export function loadCliProgram(repoRoot: string): Promise<CliProgram>;
export function loadBinHelp(repoRoot: string): string;
export function flattenCli(commands: CliCmd[]): CliCmd[];
export function renderCommands(x: { slash: SlashCmd[]; cli: CliProgram; binHelp: string }): { markdown: string; slashCount: number; cliCount: number };
export function assertCommandCoverage(x: { slash: SlashCmd[]; cli: CliProgram }, markdown: string): void;
export interface CortexDocsManifest { corpus: string; generator: string; generatorVersion: number; nexusCortexVersion: string; counts: { docs: number; settings: number; slashCommands: number; cliCommands: number }; sources: Array<{ path: string; as: string; sha256: string; bytes: number }>; files: Array<{ path: string; sha256: string; bytes: number }>; }
export function buildCortexDocs(opts: { repoRoot: string; outDir: string; allowList?: AllowEntry[]; log?: (s: string) => void }): Promise<{ manifest: CortexDocsManifest; files: string[] }>;
export function listExcluded(repoRoot: string, allowList?: AllowEntry[]): Array<{ file: string; reason: string }>;
export function findMonorepoRoot(pkgDir: string): string | null;
export class SnapshotError extends Error { problems: string[]; }
export function verifySnapshot(dir: string): { manifest: CortexDocsManifest; fileCount: number };
export function runBuild(opts: { pkgDir: string; outDir?: string; verifyOnly?: boolean; log?: (s: string) => void }): Promise<{ mode: 'generate' | 'snapshot' | 'verify'; manifest: CortexDocsManifest; files?: string[]; fileCount?: number; repoRoot?: string }>;
