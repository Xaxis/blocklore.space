// Where a reader meant to go when an address is not quite right: a link that took the punctuation
// after it along ("see blocklore.space/claims/segwit.activation-height,"), or a claim id or topic
// slug with a typo in it. Pure; the site's proxy and its 404 page use it.

/** Punctuation a link takes from the sentence around it, as typed or percent-encoded. */
const TRAILING = /(?:[,.;:!)\]'"]|%2[279cC]|%5[dD]|%[eE]2%80%9[89cdCD])+$/;

/** The path without the punctuation a link took along, or null when it has none. */
export function tidyPath(path: string): string | null {
  const t = path.replace(TRAILING, "");
  return t !== path && t.length > 1 ? t : null;
}

/** A claim id or topic slug as words to search for: "lightning.chanel" is "lightning chanel". */
export function addressWords(id: string): string {
  let s = id;
  try {
    s = decodeURIComponent(id);
  } catch {
    // A malformed escape: search the address as it came.
  }
  return s.replace(/[\s._-]+/g, " ").trim();
}

/** Edit distance (insertions, deletions, substitutions) between two strings. */
export function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (row[j - 1] ?? 0) + 1,
        (prev[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    prev = row;
  }
  return prev[b.length] ?? 0;
}

/**
 * The `n` candidates nearest the address a reader asked for, by edit distance, keeping the
 * candidates' own order (search's ranking) between equally near ones.
 */
export function nearest(asked: string, candidates: readonly string[], n = 3): string[] {
  const a = asked.toLowerCase();
  return candidates
    .map((c, i) => ({ c, i, d: editDistance(a, c.toLowerCase()) }))
    .sort((x, y) => x.d - y.d || x.i - y.i)
    .slice(0, n)
    .map((x) => x.c);
}
