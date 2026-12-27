import type { DataClass } from './types.js';
export interface SiteRule {
    id: string;
    title: string;
    class?: DataClass;
    kind?: string;
    /** exactly one of the three */ labels?: string[];
    values?: string[];
    template?: string;
    by: string;
    at: string;
}
export interface DisabledDefault {
    rule: string;
    by: string;
    at: string;
}
export interface SiteSpan {
    class: DataClass;
    kind: string;
    rule: string;
    start: number;
    end: number;
}
/** Over one of these a policy is not valid: it is never read slowly. */
export declare const SITE_LIMITS: {
    readonly rules: 200;
    readonly words: 1000;
    readonly wordLength: 100;
    readonly templates: 20;
    readonly templateLength: 32;
};
/** Why ONE candidate rule cannot be used; undefined = it can. The sentence names the field and never a value. */
export declare function siteRuleProblem(rule: unknown): string | undefined;
/** The problems of a `site_rules` list, each naming a field; empty = it can be used. */
export declare function siteRulesProblems(list: unknown): string[];
/** Every place the site rules take in a text. `column` = the text is one cell under this header: a label word that IS the header takes the whole cell. */
export declare function siteSpans(text: string, rules: readonly SiteRule[], column?: string): SiteSpan[];
