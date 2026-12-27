import type { DataClass } from './types.js';
export interface Item {
    /** made from the MASKED text, the place and the rule: never from what is hidden */ id: string;
    /** 1-based line of `start` */ line: number;
    /** offsets in the text given, in UTF-16 code units (JavaScript string indices) */ start: number;
    end: number;
    class: DataClass;
    kind: string;
    rule: {
        id: string;
        title: string;
        origin: 'default' | 'site';
    };
    /** can two named people approve it for printing? Never where the rules are sure it is a credential */ approvable: boolean;
    /** the lead-in that made this line read as a list: its line and what it is */ opener?: {
        line: number;
        kind: 'label' | 'heading' | 'sentence';
    };
}
export interface Approval {
    item: string;
    by_writer: string;
    by_publisher: string;
}
export interface Printed {
    item: string;
    line: number;
    start: number;
    end: number;
    by_writer: string;
    by_publisher: string;
}
export type NotAppliedReason = 'name_missing' | 'same_name' | 'unknown_item' | 'not_approvable' | 'malformed' | 'not_a_person' | 'withheld' | 'policy_not_usable';
export interface NotApplied {
    item: string;
    reason: NotAppliedReason;
}
export interface Approvals {
    printed: Printed[];
    notApplied: NotApplied[];
}
/** The id of the item at a place of a text whose masked form (before any approval) has this digest. `places` = every masked place with its rule, so that a text which only spells a placeholder where another hides a value has other ids. */
export declare const itemDigest: (masked: string, places: ReadonlyArray<readonly [number, number, string]>) => string;
export declare const itemId: (digest: string, line: number, start: number, end: number, rule: string) => string;
/** What of a caller's `approved` can be applied: two non-empty names of two different people for one item. Everything else is reported with its reason. */
export declare function readApprovals(given: unknown): {
    usable: Approval[];
    notApplied: NotApplied[];
};
