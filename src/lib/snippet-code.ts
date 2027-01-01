// Shared by scripts/build-snippets.ts and the MCP server, so every channel hands out the same code.

/** Languages that can be installed into a JS/TS project, in order of preference. */
export const INSTALLABLE = ["ts", "tsx", "js", "jsx"];

/** Older JS snippets declare functions without `export`; add it so they can be imported once installed. */
export function ensureExports(source: string): string {
  if (/^export\b/m.test(source)) return source;
  return source.replace(/^(async function\*?|function\*?|var|const|let|class)\s+/gm, "export $1 ");
}
