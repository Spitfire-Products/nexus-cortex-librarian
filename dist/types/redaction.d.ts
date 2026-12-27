import { Tally, type RuleInfo, type Item, type Approval, type Approvals, type Printed, type DataClass, type Destination, type Policy, type PolicyFile, type RedactionNotice, type ScanContext, type TokenMap, type Within, type Clearance, type Cleared, type Opener } from './redact/index.js';
import type { CorpusConfig, LibrarianConfig } from './config.js';
import type { Hit } from './retrieve.js';
import { ABOVE } from './carry.js';
import { WHOLE, type PassageOf } from './wholeDocument.js';
/** Who reads a result. `agent` = a program that hands it to a hosted model (MCP, or the command line run by an agent); `terminal` = a person's command line (a terminal, a pipe or a script); `person` = a key holder over HTTP, with no more rights than the policy's `role` gives. */
export interface Reader {
    point: 'agent' | 'terminal' | 'person';
    role?: string;
}
export interface Guarding {
    policy: Policy;
    tally: Tally; /** `redactText` only: ask for the lead-ins that opened a list, with a named person's clearance. No route of the librarian sets it */
    openers?: {
        cleared: readonly Clearance[];
        found?: Opener[];
        lifted?: Cleared[];
    };
    /** `redactText` only, for a person: ask for the places masked, as a page shows them or as the text is printed. No route of the librarian sets it */ page?: {
        printed: boolean;
        approved: readonly Approval[];
        items?: Item[];
        unmasked?: Printed[];
    };
}
/** One operation's guard and who reads what it returns. */
export interface Viewer {
    g: Guarding;
    reader: Reader;
}
/** FOR TESTS ONLY (the dark control: it shows that the tests can see a planted value). Not part of the package's exports; no environment variable and no file reaches it. */
export declare function redactionOffForTests(value: boolean): void;
/** The policy in force (`NEXUS_REDACTION_POLICY`, else `<home>/.cortex/redaction.policy.json`, else built in; the project file of `cwd` may tighten) and an empty tally. The home is the one the index store uses.
 *  The policy is not looked for until something asks for it: a command that prints no library text never touches the file. */
export declare function guarding(env?: NodeJS.ProcessEnv, cwd?: string): Guarding;
/** A text on its way to a model. `refused` = no request may be made at all (the sentence says why); `blocked` = this text may not go.
 *  A library's own `sensitive` flag is the librarian's rule and is what it was: its text may go to this process, this machine or a private network (`isPrivateEndpoint`), never beyond. Whether an endpoint is LISTED in the policy's
 *  `localModels` says only HOW MUCH is masked: an unlisted one is masked like a hosted model (it can be a forwarder), a listed one gets personal details as they are. */
export declare function forModel(g: Guarding, destination: Destination, text: string, context: ScanContext, source: string, tokens?: TokenMap, reader?: Reader): {
    text: string;
    blocked?: true;
    refused?: string;
};
export declare function alreadyMasked(g: Guarding, reader: Reader, text: string): string;
/** A STRING THE LIBRARIAN COMPOSED from parts that have passed the guard (a citation, a "file, page" reference, a hint) is not source text and is not guarded again: read as a line of a document, "Password policy:3-5" would be
 *  a label and its value. Remembered for this reader under the policy in force, so every face that walks a result leaves it as it was composed. */
export declare function composed(g: Guarding, reader: Reader, text: string): string;
/** A printed text, line by line, as this reader may see it. `parts` = what stands in it that has passed the guard already (citations, headings, passage lines): it is set aside and not read again; the rest (paths, notes,
 *  names) is checked. */
export declare function guardPrinted(g: Guarding, reader: Reader, text: string, parts?: readonly string[]): string;
/** A text on its way to a reader; null = it may not be shown to this reader. */
export declare function forReader(g: Guarding, reader: Reader, text: string, context?: ScanContext, source?: string, before?: string): string | null;
/** Every string of a result (keys and numbers untouched). For what carries no table and no label: paths, titles, notes, entity names. A string that may not be shown becomes `[WITHHELD]`. */
export declare function redactStrings<T>(value: T, g: Guarding, reader: Reader, source?: string): T;
/** What of a text this reader is not shown, with its class: what a name or an id derived from the text must not repeat. Not counted. */
export declare function maskedSpans(g: Guarding, reader: Reader, text: string, context?: ScanContext): Array<{
    start: number;
    end: number;
    value: string;
    class: DataClass;
    kind: string;
}>;
/** The labels a metadata field is read under, by its name. */
export type FieldLabels = (field: string) => readonly string[];
export declare function fieldLabels(cfg: LibrarianConfig, corpus: CorpusConfig | undefined): FieldLabels;
/** The metadata of a document as this reader may see it: every value is guarded under its field's header. The names of fields and the sources are left as they are. */
export declare function guardMeta<T extends object>(meta: T, g: Guarding, reader: Reader, labels: FieldLabels, context: ScanContext, source: string): T;
/** The rows of `documents` as this reader may see them: metadata under its fields' names, then every string. */
export declare function guardDocuments<T extends {
    corpus: string;
    meta?: object;
}>(rows: readonly T[], cfg: LibrarianConfig, g: Guarding, reader: Reader): T[];
/** The policy in force, for `status` and `doctor`: the file (or `built in`), its revision, the rule set, and why it cannot be used when it cannot. */
export interface PolicyInForce {
    policy: string;
    revision: number | null;
    rules: string;
    projectFile?: string;
    projectRevision?: number;
    problem?: string;
}
export declare function policyInForce(env?: NodeJS.ProcessEnv, cwd?: string): PolicyInForce;
export declare const formatPolicyInForce: (p: PolicyInForce) => string;
/** The libraries whose folders this reader is not told: an agent's reader is a hosted model, and a library marked `sensitive` is named to it and said to be so, no more. Empty for a person. */
export declare function hiddenLibraries(cfg: LibrarianConfig, reader: Reader): ReadonlySet<string>;
/** A printed text without the folders of those libraries, wherever one still stands (a configuration file inside the folder, a note). */
export declare function withoutFolders(text: string, cfg: LibrarianConfig, hidden: ReadonlySet<string>): string;
export declare const sourceKey: (h: Pick<Hit, "corpus" | "rel" | "start">) => string;
/** What is known about ONE passage. Every route builds it here, from the same parts: its library (and whether that is marked sensitive), its path, the FULL heading path with every ancestor, its metadata, and what stood above it. */
export declare function passageContext(p: {
    library: string;
    path: string;
    heading?: string;
    headingPath?: string[];
    department?: string;
    documentClass?: string;
    sensitive?: boolean;
    above?: string;
    within?: Within[];
}): ScanContext;
/** What is known about a passage: its library (and whether that library is marked sensitive), its path, headings and metadata. */
export declare function hitContext(h: Pick<Hit, 'corpus' | 'rel' | 'heading' | 'loc' | 'meta'> & {
    [ABOVE]?: string;
    [WHOLE]?: PassageOf;
}, corpus?: Pick<CorpusConfig, 'sensitive'>): ScanContext;
/** The context of what stands BESIDE a passage (its heading, citation, title): the labels above the passage are not labels over these. */
export declare const beside: ({ headings: _h, above: _a, within: _w, ...c }: ScanContext) => ScanContext;
/** Who a passage goes to: a reader, or a model at a destination. */
export type Who = Reader | {
    model: Destination;
};
/** A passage as a route holds it: its heading trail and its text, APART. A route that sends them as one string joins them after the guard, never before (the guard would read the trail as the passage's first line). */
export interface PassageParts {
    heading?: string;
    text: string; /** (to a reader) the lines of the document directly above the text: read for scope only, never returned */
    before?: string; /** (to a model) who reads what comes back: what they may not see has no way back */
    reader?: Reader;
}
export interface MaskedPassage {
    heading: string;
    text: string; /** it may not go there */
    blocked?: true; /** no request may be made at all, and why */
    refused?: string;
}
/** WHAT IS MASKED IN A PASSAGE, for a reader or for a model: the ONE function every route calls (index-time embedding, rerank, the answer model, MCP, HTTP, the command line), with the context of `passageContext`. The text is
 *  guarded with everything that stands above it; the heading is guarded as a heading, its own words only, one trail part at a time. */
export declare function maskPassage(g: Guarding, who: Who, passage: PassageParts, context: ScanContext, source: string, tokens?: TokenMap): MaskedPassage;
export interface RedactTextOptions {
    /** who the text goes to: `agent` (a program that hands it to a hosted model), `terminal` (a person reading), `person` (a key holder over HTTP, with its `role`) */ reader: Reader;
    /** what stands above the text: its heading (or heading path, `A › B`), the name of its file, and `before`, the lines that stand directly above it in its document (any length). `before` is read for scope only: a password label or list in it reaches into the text as in place; it is never returned or counted */ context?: {
        heading?: string;
        fileName?: string;
        before?: string;
    };
    /** a person at a page only (`reader.point` 'terminal'; ignored for every other reader): also return `items`, one for every masked place */ items?: boolean;
    /** a person at a page only (ignored for every other reader): the text as it is PRINTED for publishing: the policy's `published` row, never looser than what the person is shown. Short codes and personal details are masked */ publish?: boolean;
    /** a policy as its file holds it (`nexus.redaction-policy/1`), used INSTEAD of the policy files; unset = the policy the librarian reads. `cleared` (only here: a policy FILE may not hold it) = a named person has looked at
     *  the lead-ins `redaction.openers` reported and says these sentences open no password list. `{ cleared }` alone keeps the policy the librarian reads. `approved` (only here too) = the items two named people approved for printing; it implies `publish`. `{ approved }` alone keeps the policy the librarian reads */ policy?: PolicyFile & {
        cleared?: readonly Clearance[];
        approved?: readonly Approval[];
    } | {
        cleared?: readonly Clearance[];
        approved?: readonly Approval[];
    };
}
/** `text` = what this reader may see ('' when it may not see the text at all); `redaction` only when something was masked or withheld. */
export interface RedactedText {
    text: string;
    redaction?: RedactionNotice;
    /** only with `items: true` for a person: one for every masked place, in text order */ items?: Item[];
    /** only when the caller gave `policy.approved`: what was printed in the clear and by whom, and what was not applied and why */ approvals?: Approvals;
}
/** THE RULES FOR A TEXT THE CALLER RENDERS ITSELF (a page that shows a document, a check before a text is sent to a hosted model): `maskPassage` on that text, with the same context, reader and notice. The heading
 *  labels what stands under it and is not part of the result; `context.before` is read the same way. Throws for a reader that is none of the three. */
export declare function redactText(text: string, options: RedactTextOptions): RedactedText;
/** THE RULES IN FORCE under a policy (a policy file's content; unset = the policy files the librarian reads): every built-in rule with `on`, then the site rules and the declared labels. Each has an invented `example`.
 *  Throws for a policy object that cannot be used. A policy FILE that cannot be used gives the built-in rules (`status` says why). */
export declare function listRedactionRules(policy?: PolicyFile): RuleInfo[];
/** A DRY RUN of a candidate site rule: the items it would ADD to a text as it is printed, or why the rule is refused. No file is read or written: `policy` unset = the built-in defaults. A rule of the policy with the same id
 *  is replaced by the candidate (a change). */
export declare function testRedactionRule(rule: unknown, text: string, options?: {
    policy?: PolicyFile;
}): {
    items: Item[];
} | {
    refused: string;
};
/** The citation of an extracted document, composed from parts that have passed the guard (the file's path, the heading trail, the sheet): undefined for a passage without one. */
export declare function guardedCite(g: Guarding, who: Who, h: Pick<Hit, 'rel' | 'loc' | 'cite'>, context: ScanContext, source: string, tokens?: TokenMap): {
    cite: string;
    rel: string;
    loc: NonNullable<Hit['loc']>;
} | undefined;
/** The passage as this reader may see it (text, heading, citation, metadata), or null when it is withheld. `rel` and `file` stay as they are, so the original can still be opened; the faces mask them in what they print. */
export declare function guardHit(h: Hit, g: Guarding, reader: Reader, corpus?: Pick<CorpusConfig, 'sensitive'>, labels?: FieldLabels): Hit | null;
/** What was masked or withheld so far, or undefined when nothing was. */
export declare const noticeOf: (g: Guarding) => RedactionNotice | undefined;
/** What the reader is told when every passage found was withheld. */
export declare const withheldSentence: (g: Guarding) => string;
