/** The text without its last visible character: an emoji made of several code points goes in one step. */
export function deleteLastCharacter(text: string): string {
  if (typeof Intl === "undefined" || !("Segmenter" in Intl)) return Array.from(text).slice(0, -1).join("");
  const segments = [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)];
  return text.slice(0, segments[segments.length - 1]?.index ?? 0);
}
