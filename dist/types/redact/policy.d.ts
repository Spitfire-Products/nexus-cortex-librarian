/** The policy `nexus.redaction-policy/1`: its shape, its strict check, the built-in actions, the rule that a project file may only TIGHTEN, and which destinations are local or allowed.
 *  Pure: reading the files is node.ts. No message made here holds a value of the file: a problem names the field. */
import { type Allow } from './rules.js';
import { CODE_RULE, isCodeTier, LISTED_RULE } from './catalogue.js';
import { type DisabledDefault, type SiteRule } from './site.js';
import type { Action, DataClass, Destination, Finding, PointName, ScanContext } from './types.js';
export declare const POLICY_SCHEMA = "nexus.redaction-policy/1";
export { CODE_RULE, LISTED_RULE, isCodeTier };
type Names = string | string[];
export interface LabelMatch {
    library?: Names;
    folder?: Names;
    heading?: Names;
    department?: Names;
    documentClass?: Names;
    column?: Names;
    words?: Names; /** `table.column` of a database: kept for the ontology, not applied here */
    tableColumn?: Names;
}
export interface Label {
    name: string;
    class: DataClass;
    match: LabelMatch; /** used when it is stricter than the action of the class */
    action?: Action;
}
export interface Exception {
    label?: string;
    class?: DataClass;
    library?: string;
    department?: string;
    point: PointName;
    action: Action;
    by: string;
    at: string;
    reason: string;
    expiry?: string;
}
export type ActionTable = Partial<Record<PointName, Partial<Record<DataClass, Action>>>>;
export interface PolicyFile {
    schema: string;
    revision: number;
    rules?: string;
    actions?: ActionTable;
    hostedProviders?: string[];
    localModels?: string[];
    labels?: Label[];
    exceptions?: Exception[];
    roles?: Record<string, string[]>;
    allow?: Allow;
    pictures?: {
        libraries?: string[];
        documents?: string[];
    };
    /** rules of the site: they only add masks, for every reader */ site_rules?: SiteRule[];
    /** built-in rules the site switched off: for a person and for a printed text only */ disabled_defaults?: DisabledDefault[];
}
/** The policy in force. */
export interface Policy {
    /** the revision of the user's file; null = the built-in defaults */ revision: number | null;
    /** only when a project file applies */ projectRevision?: number;
    rules: string;
    actions: ActionTable; /** what a project file asks for: applied only where stricter */
    projectActions: ActionTable;
    hostedProviders?: string[];
    localModels: string[];
    labels: Array<Label & {
        fromProject?: true;
    }>;
    exceptions: Exception[];
    roles: Record<string, string[]>;
    allow: Allow;
    pictures: {
        libraries?: string[];
        documents?: string[];
    };
    /** set when a policy could not be used: hosted requests are refused; everything else runs on the built-in defaults */ invalid?: string;
    /** entries of the files that were not applied, by field name */ warnings: string[];
    /** only where the policy has them */ siteRules?: SiteRule[];
    disabled?: string[];
    /** an invalid policy that used `site_rules` or `disabled_defaults`: the notice says that it was not used */ extended?: true;
}
export declare const CLASSES: readonly DataClass[];
export declare const POINTS: readonly PointName[];
export declare const STRICTNESS: Record<Action, number>;
export declare const stricter: (a: Action, b: Action) => Action;
export declare const DEFAULT_ACTIONS: Readonly<Record<PointName, Readonly<Record<DataClass, Action>>>>;
export declare function defaultPolicy(): Policy;
/** A policy that could not be used: the defaults, with hosted requests refused. */
export declare function invalidPolicy(reason: string): Policy;
/** Does a parsed file try to use what 0.15.0 added? */
export declare const usesExtensions: (doc: unknown) => boolean;
/** The problems of a parsed policy file, each naming a field and never a value; an empty list = the file can be used. */
export declare function policyProblems(doc: unknown): string[];
/** The policy in force from the user's (or the named) file and a project file, both already checked. The project file only tightens: its labels are added, its actions count only where stricter, its provider list only narrows,
 *  and its `localModels`, `exceptions`, `roles`, `allow` and `pictures` are not applied. A secret can never be loosened by either file. */
export declare function buildPolicy(user?: PolicyFile, project?: PolicyFile): Policy;
/** In this process, or host:port listed in `localModels` (exactly as written: `localhost` and `127.0.0.1` are two entries). Nothing else is local. */
export declare function isLocalDestination(policy: Policy, destination: Destination | undefined): boolean;
/** `hostedProviders` unset = any hosted provider; set = only those (a provider name or a host name). */
export declare function hostedAllowed(policy: Policy, destination: Destination | undefined): boolean;
/** What happens to one finding at one point. */
export declare function actionFor(policy: Policy, point: PointName, finding: Pick<Finding, 'class' | 'rule' | 'label' | 'fromProject'>, context?: ScanContext, role?: string, now?: number): Action;
