/** SHA-256 of a byte array as lowercase hex, for the browser entry (the Node entry uses node:crypto). Uses the Web Crypto digest when the page has it (https or localhost), else a plain implementation, so a page served over plain http still works. */
export declare function sha256Plain(data: Uint8Array): string;
export declare function sha256Hex(data: Uint8Array): Promise<string>;
