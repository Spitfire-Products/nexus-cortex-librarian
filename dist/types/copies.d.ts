import { type LibrarianConfig } from './config.js';
import type { Hit } from './retrieve.js';
/** The text of a file with its layout set aside, as two copies are compared: heading marks, bullet marks, rules, table pipes (an empty cell stays a cell), bold and code marks, Markdown's backslashes, ligatures, page marks and
 *  page-number lines, and every run of blanks and line breaks as one space. Every letter, figure, sign and punctuation mark of the words stays, and so does upper and lower case. */
export declare function comparedText(text: string, pdf?: boolean): string;
/** The list with each PDF copy folded into its text file: the text file's passages stay (the best of them takes the best place either file had) and say `copies`; the PDF's passages leave. A file whose twin is not in the list
 *  stays as it is, so no document leaves a list. */
export declare function oneHitPerDocument(hits: Hit[], cfg: LibrarianConfig, env?: NodeJS.ProcessEnv): Hit[];
