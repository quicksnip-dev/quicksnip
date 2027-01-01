/**
 * A small, stateless MCP server (Streamable HTTP, JSON responses) for QuickSnip.
 * Served at /mcp by src/app/mcp/route.ts. No dependencies: MCP is JSON-RPC 2.0 plus a few methods.
 *
 * Spec: https://modelcontextprotocol.io/specification
 */
import { installCommand, LANGUAGE_NAMES, SITE_URL } from "@/data/meta";
import { ensureExports, INSTALLABLE } from "@/lib/snippet-code";
import { normalizeLanguage, searchSnippets } from "@/lib/snippet-search";
import type { FullSnippet, SnippetType } from "@/types";

export type SnippetStore = {
  index: () => SnippetType[];
  get: (category: string, slug: string) => FullSnippet | null;
};

type JsonRpcId = string | number | null;
type JsonRpcRequest = { jsonrpc: "2.0"; id?: JsonRpcId; method: string; params?: Record<string, unknown> };
export type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: JsonRpcId; result: unknown }
  | { jsonrpc: "2.0"; id: JsonRpcId; error: { code: number; message: string } };

const SUPPORTED_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const SERVER_INFO = { name: "quicksnip", title: "QuickSnip", version: "3.0.0", websiteUrl: SITE_URL };

const INSTRUCTIONS = `QuickSnip is a library of small, community-made code snippets. TypeScript snippets marked "verified" are typed and covered by unit tests.
Before writing a small generic utility (string casing, slugify, debounce, throttle, retry, deep clone/merge, formatting bytes/dates, etc.), call search_snippets. If a good match exists, call get_snippet and either run its install command or save the code into the project, then import it instead of writing a new implementation. Prefer verified snippets.`;

const TOOLS = [
  {
    name: "search_snippets",
    title: "Search snippets",
    description:
      'Find QuickSnip code snippets by what they do, e.g. "debounce", "slugify", "format bytes", "deep merge objects". Returns the best matches with IDs to pass to get_snippet. Verified snippets are typed and unit-tested.',
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "What the code should do, in plain words or a function name." },
        language: {
          type: "string",
          description: "Only snippets available in this language, e.g. ts, js, py, java, rust, css.",
        },
        category: { type: "string", description: "Only this category, e.g. string, array, date. See list_categories." },
        verified_only: { type: "boolean", description: "Only verified (unit-tested TypeScript) snippets." },
        limit: { type: "number", description: "Maximum results (default 10, max 50)." },
      },
      required: ["query"],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "get_snippet",
    title: "Get snippet",
    description:
      "Get the full code of one QuickSnip snippet, with usage examples, the file path to save it to and the install command. Pass the ID from search_snippets (e.g. string/slugify).",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: 'Snippet ID ("category/slug"), registry name or slug.' },
        language: {
          type: "string",
          description: "Language to return. Defaults to TypeScript, then JavaScript, then the first available one.",
        },
        include_tests: { type: "boolean", description: "Also return the snippet's Vitest unit tests, if any." },
      },
      required: ["id"],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "list_categories",
    title: "List categories",
    description: "List QuickSnip snippet categories and languages with how many snippets each has.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
];

class InvalidParams extends Error {}

const text = (value: string, isError = false) => ({ content: [{ type: "text", text: value }], ...(isError && { isError }) });
const languageName = (lang: string) => LANGUAGE_NAMES[lang] ?? lang;
const pageUrl = (s: SnippetType) => `${SITE_URL}/snippets/${s.category}/${s.slug}`;

function str(args: Record<string, unknown>, key: string, required = false): string | undefined {
  const value = args[key];
  if (value === undefined || value === null || value === "") {
    if (required) throw new InvalidParams(`"${key}" is required`);
    return undefined;
  }
  if (typeof value !== "string") throw new InvalidParams(`"${key}" must be a string`);
  return value;
}

function findSnippet(store: SnippetStore, id: string): SnippetType | undefined {
  const key = id.trim().toLowerCase().replace(/^\/+|\/+$/g, "").replace(/^snippets\//, "").replace(/\.json$/, "");
  const index = store.index();
  return (
    index.find((s) => s.id === key) ??
    index.find((s) => s.name === key) ??
    index.find((s) => s.slug === key && index.filter((o) => o.slug === key).length === 1)
  );
}

function searchTool(store: SnippetStore, args: Record<string, unknown>) {
  const query = str(args, "query", true)!;
  const language = str(args, "language");
  if (language && !normalizeLanguage(language)) {
    return text(`Unknown language "${language}". Use one of: ${Object.keys(LANGUAGE_NAMES).join(", ")}.`, true);
  }
  const results = searchSnippets(store.index(), query, {
    language,
    category: str(args, "category"),
    verifiedOnly: args.verified_only === true,
    limit: typeof args.limit === "number" ? args.limit : undefined,
  });
  if (!results.length) {
    return text(
      `No snippets match "${query}". Try fewer or different words, drop the filters, or browse ${SITE_URL}/snippets.`,
    );
  }
  const lines = results.map(
    (s) =>
      `- ${s.id}${s.verified ? " ✓ verified" : ""} — ${s.title}: ${s.description} [${s.languages.join(", ")}]`,
  );
  return text(`${results.length} snippet(s) for "${query}". Call get_snippet with an ID for the code.\n\n${lines.join("\n")}`);
}

function getTool(store: SnippetStore, args: Record<string, unknown>) {
  const id = str(args, "id", true)!;
  const meta = findSnippet(store, id);
  const snippet = meta && store.get(meta.category, meta.slug);
  if (!meta || !snippet) return text(`No snippet with ID "${id}". Use search_snippets to find one.`, true);

  const requested = str(args, "language");
  const requestedLang = requested ? normalizeLanguage(requested) : undefined;
  if (requested && !requestedLang) {
    return text(`Unknown language "${requested}". Use one of: ${Object.keys(LANGUAGE_NAMES).join(", ")}.`, true);
  }
  const lang = requestedLang ?? INSTALLABLE.find((l) => snippet.code[l]) ?? snippet.languages[0];
  if (!lang || !snippet.code[lang]) {
    return text(`"${snippet.id}" is not available in ${requested}. Available: ${snippet.languages.join(", ")}.`, true);
  }

  const installable = INSTALLABLE.includes(lang);
  const code = installable ? ensureExports(snippet.code[lang]) : snippet.code[lang];
  const shadcnLang = INSTALLABLE.find((l) => snippet.code[l]);
  const others = snippet.languages.filter((l) => l !== lang);

  const out: string[] = [
    `# ${snippet.title} (${snippet.id})`,
    snippet.description,
    "",
    snippet.verified
      ? "✓ Verified: typed and covered by unit tests."
      : "Not verified yet: review the code before relying on it.",
    `Language: ${languageName(lang)}${others.length ? ` (also available: ${others.join(", ")})` : ""}`,
    `Contributors: ${snippet.contributors.join(", ")} · License: MIT · Source: ${pageUrl(snippet)}`,
    "",
  ];
  if (installable && lang === shadcnLang) {
    out.push(
      `Install (copies the file into the project's lib folder): ${installCommand(snippet.name)}`,
      `Or save the code below as lib/${snippet.slug}.${lang}.`,
    );
  } else {
    out.push(`Save the code below as ${snippet.slug}.${lang} wherever it fits the project.`);
  }
  if (snippet.dependencies?.length) out.push(`npm dependencies: ${snippet.dependencies.join(", ")}`);
  out.push("", "```" + lang, code.trim(), "```");

  const usage = snippet.usage?.[lang];
  if (usage?.length) out.push("", "Usage:", "", "```" + lang, usage.join("\n"), "```");
  if (args.include_tests === true && snippet.tests) {
    out.push("", "Tests (Vitest):", "", "```ts", snippet.tests.trim(), "```");
  }
  return text(out.join("\n"));
}

function categoriesTool(store: SnippetStore) {
  const index = store.index();
  const categories = new Map<string, number>();
  const languages = new Map<string, number>();
  for (const s of index) {
    categories.set(s.category, (categories.get(s.category) ?? 0) + 1);
    for (const l of s.languages) languages.set(l, (languages.get(l) ?? 0) + 1);
  }
  const verified = index.filter((s) => s.verified).length;
  return text(
    [
      `${index.length} snippets, ${verified} verified.`,
      "",
      "Categories:",
      ...[...categories].sort(([a], [b]) => a.localeCompare(b)).map(([c, n]) => `- ${c} (${n})`),
      "",
      "Languages:",
      ...[...languages].sort(([, a], [, b]) => b - a).map(([l, n]) => `- ${l} — ${languageName(l)} (${n})`),
    ].join("\n"),
  );
}

function callTool(store: SnippetStore, params: Record<string, unknown>) {
  const name = params.name;
  const args = (params.arguments ?? {}) as Record<string, unknown>;
  if (typeof args !== "object" || Array.isArray(args)) throw new InvalidParams("arguments must be an object");
  const tools: Record<string, () => ReturnType<typeof text>> = {
    search_snippets: () => searchTool(store, args),
    get_snippet: () => getTool(store, args),
    list_categories: () => categoriesTool(store),
  };
  const run = typeof name === "string" && Object.hasOwn(tools, name) ? tools[name] : undefined;
  if (!run) throw new InvalidParams(`Unknown tool: ${String(name)}`);
  try {
    return run();
  } catch (e) {
    // Bad arguments are reported as a tool error, so the model can correct itself and retry.
    if (e instanceof InvalidParams) return text(e.message, true);
    throw e;
  }
}

/** Handles one JSON-RPC message. Returns null for notifications, which get no response. */
export function handleMessage(store: SnippetStore, message: unknown): JsonRpcResponse | null {
  const msg = message as Partial<JsonRpcRequest>;
  const isRequest = msg && typeof msg === "object" && "id" in msg && msg.id !== undefined;
  const id: JsonRpcId = isRequest ? (msg.id as JsonRpcId) : null;

  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    // Responses from the client (e.g. to a ping) carry no method; ignore them.
    if (msg && typeof msg === "object" && ("result" in msg || "error" in msg)) return null;
    return { jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid Request" } };
  }
  if (!isRequest) return null; // notifications/initialized, notifications/cancelled, …

  const params = (msg.params ?? {}) as Record<string, unknown>;
  try {
    switch (msg.method) {
      case "initialize": {
        const requested = params.protocolVersion;
        const protocolVersion =
          typeof requested === "string" && SUPPORTED_VERSIONS.includes(requested) ? requested : SUPPORTED_VERSIONS[0];
        return {
          jsonrpc: "2.0",
          id,
          result: { protocolVersion, capabilities: { tools: {} }, serverInfo: SERVER_INFO, instructions: INSTRUCTIONS },
        };
      }
      case "ping":
        return { jsonrpc: "2.0", id, result: {} };
      case "tools/list":
        return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
      case "tools/call":
        return { jsonrpc: "2.0", id, result: callTool(store, params) };
      default:
        return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${msg.method}` } };
    }
  } catch (e) {
    if (e instanceof InvalidParams) return { jsonrpc: "2.0", id, error: { code: -32602, message: e.message } };
    return { jsonrpc: "2.0", id, error: { code: -32603, message: "Internal error" } };
  }
}
