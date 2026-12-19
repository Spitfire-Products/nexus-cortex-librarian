/**
 * Count the text boxes whose words are read twice and, with `blank`, take the words out of the Fallback's copy. `twice` counts boxes (a drawing group of three boxes with a VML copy is three).
 * `xml` is returned unchanged when nothing is read twice or `blank` is false.
 */
export declare function readTwiceBoxes(xml: string, blank: boolean): {
    xml: string;
    twice: number;
};
