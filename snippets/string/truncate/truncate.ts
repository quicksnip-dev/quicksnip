/**
 * Shortens text to at most `maxLength` characters (including the suffix).
 * With `wordBoundary`, it avoids cutting words in half.
 */
export function truncate(
  text: string,
  maxLength: number,
  { suffix = "…", wordBoundary = false }: { suffix?: string; wordBoundary?: boolean } = {},
): string {
  if (text.length <= maxLength) return text;
  const ending = suffix.slice(0, Math.max(0, maxLength));
  let cut = text.slice(0, Math.max(0, maxLength - ending.length));
  if (wordBoundary) {
    const lastSpace = cut.lastIndexOf(" ");
    if (lastSpace > 0) cut = cut.slice(0, lastSpace);
  }
  return cut.trimEnd() + ending;
}
