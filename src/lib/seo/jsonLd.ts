/**
 * Serialize a JSON-LD payload for `dangerouslySetInnerHTML` without letting it break out of its
 * own `<script type="application/ld+json">` tag.
 *
 * `JSON.stringify` does not escape `<`, so a data value containing the literal text `</script>`
 * closes the script element early once it reaches the HTML parser. A Unicode escape
 * also keeps HTML comments valid JSON and round-trips the original text.
 */
export function toJsonLdScript(data: unknown): string {
  return JSON.stringify(data).replaceAll('<', '\\u003c');
}
