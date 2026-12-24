import { type Policy } from './policy.js';
export declare const POLICY_ENV = "NEXUS_REDACTION_POLICY";
export declare const POLICY_FILE_NAME = "redaction.policy.json";
export interface LoadPolicyOptions {
    home: string; /** the project folder whose `.cortex/` file may tighten */
    cwd?: string;
    env?: Readonly<Record<string, string | undefined>>;
}
export interface LoadedPolicy extends Policy {
    files: string[];
}
export declare function loadPolicy(o: LoadPolicyOptions): LoadedPolicy;
