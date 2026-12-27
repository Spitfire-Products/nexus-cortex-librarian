/** THE RULES BY NAME: every built-in rule with a stable id, a title for the person who administers a site, and an invented example it masks. Examples are built from parts: no line of this source looks like a key or an address. */
import type { Policy } from './policy.js';
import type { DataClass, Finding } from './types.js';
/** The rules of the second tier of secrets (rules.ts): a short code under an access label, and a value with a secret's shape that only stands within a label's REACH (not in the block the label introduces). Neither can be told from a
 *  figure or a part number for certain: kept from models, agents and network callers, shown to a person at a terminal, and each granted to a network role only by its own rule name. */
export declare const CODE_RULE = "secret.code";
export declare const LISTED_RULE = "secret.listed";
export declare const isCodeTier: (rule: string) => boolean;
/** A SURE CREDENTIAL: a secret that is not of the code tier. Decided by the tier, so a rule added later is one until it says otherwise. It is never printed by an approval and its rule cannot be switched off. */
export declare const isSureCredential: (cls: DataClass, rule: string) => boolean;
export interface RuleInfo {
    id: string;
    title: string;
    kind: string;
    class: DataClass;
    origin: 'default' | 'site';
    on: boolean; /** may `disabled_defaults` name it? Only a built-in rule that is not sure of a credential (a site rule is taken out of the policy, not switched off) */
    canDisable: boolean;
    /** an invented text the rule masks ('' = none can be built for it) */ example: string;
}
export declare const DEFAULT_RULE_IDS: readonly string[];
/** Is this the id of a built-in rule that `disabled_defaults` may name? */
export declare const canDisableRule: (id: string) => boolean;
/** The public id of the rule behind a finding. */
export declare function ruleIdOf(f: Pick<Finding, 'rule' | 'class' | 'label'>): string;
/** A rule's id, title and origin. `label:<name>` is a label the policy declares, `site.<id>` a site rule. */
export declare function ruleNamed(policy: Policy, id: string): {
    id: string;
    title: string;
    origin: 'default' | 'site';
};
/** THE RULES IN FORCE under a policy: every built-in rule (`on: false` when the site switched it off: for a person and for printing only), then the site rules and the policy's declared labels. */
export declare function listRules(policy: Policy): RuleInfo[];
