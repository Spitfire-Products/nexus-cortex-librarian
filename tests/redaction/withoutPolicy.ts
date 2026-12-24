// SPDX-License-Identifier: AGPL-3.0-only OR LicenseRef-Spitfire-Commercial
// Copyright (c) 2025-2026 Spitfire Products. See LICENSE and LICENSE-COMMERCIAL.md.
// The dark-identity goldens were captured before `status` and `doctor` named the redaction policy in force. What is taken out here is EXACTLY what was added with no policy file: the one line of the text, and the one
// `redaction` key that ends the JSON. Anything else still differs from the golden.
const LINE = /\nredaction policy: built in; rule set nexus\.redact\.rules\/1(?=\n)/g;
const KEY = /,\n  "redaction": \{\n    "policy": "built in",\n    "revision": null,\n    "rules": "nexus\.redact\.rules\/1"\n  \}(?=\n\})/g;

export function withoutPolicy<T extends Record<string, string>>(capture: T): T {
  return Object.fromEntries(Object.entries(capture).map(([k, v]) => [k, /: (status|doctor)/.test(k) ? v.replace(LINE, '').replace(KEY, '') : v])) as T;
}
