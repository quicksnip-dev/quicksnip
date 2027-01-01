import { describe, expect, it } from "vitest";
import { handleMessage, type SnippetStore } from "./mcp";
import { searchSnippets, tokenize } from "./snippet-search";
import type { FullSnippet, SnippetType } from "@/types";

const snippet = (id: string, extra: Partial<FullSnippet> = {}): FullSnippet => {
  const [category, slug] = id.split("/");
  return {
    id,
    category,
    slug,
    name: slug,
    title: slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    description: `Does ${slug}.`,
    tags: [],
    contributors: ["someone"],
    languages: ["ts"],
    verified: false,
    installable: true,
    code: { ts: `export function x() {}` },
    ...extra,
  };
};

const FIXTURES: FullSnippet[] = [
  snippet("string/slugify", {
    description: "Converts a string into a URL-friendly slug.",
    tags: ["url", "seo"],
    verified: true,
    code: { ts: "export function slugify(s: string) { return s; }" },
    usage: { ts: ['slugify("Hi there"); // "hi-there"'] },
    tests: "it('works', () => {});",
  }),
  snippet("function/debounce", { description: "Delays calling a function until input stops.", verified: true }),
  snippet("object/deep-merge", { description: "Recursively merges objects.", tags: ["merge"] }),
  snippet("date/time-ago", { description: "Formats a date as relative time, like 3 hours ago.", tags: ["format", "relative"] }),
  snippet("array/unique", {
    name: "array-unique",
    languages: ["js", "py"],
    code: { js: "function unique(a) { return [...new Set(a)]; }", py: "def unique(a): return list(set(a))" },
  }),
  snippet("algorithm/unique", { name: "algorithm-unique", languages: ["c"], installable: false, code: { c: "int unique() {}" } }),
];

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- drop the fields that index.json omits
const index: SnippetType[] = FIXTURES.map(({ code, tests, usage, ...meta }) => meta);
const store: SnippetStore = {
  index: () => index,
  get: (category, slug) => FIXTURES.find((s) => s.category === category && s.slug === slug) ?? null,
};

const call = (name: string, args: Record<string, unknown> = {}) => {
  const res = handleMessage(store, { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
  return (res as { result: { content: { text: string }[]; isError?: boolean } }).result;
};

describe("tokenize", () => {
  it("splits camelCase, kebab-case and drops stopwords", () => {
    expect(tokenize("deepMerge the objects")).toEqual(["deep", "merge", "objects"]);
    expect(tokenize("time-ago")).toEqual(["time", "ago"]);
  });
  it("strips accents and combining marks", () => {
    expect(tokenize("Crème Brûlée")).toEqual(["creme", "brulee"]);
  });
});

describe("searchSnippets", () => {
  it("ranks name matches first", () => {
    expect(searchSnippets(index, "slugify")[0].id).toBe("string/slugify");
    expect(searchSnippets(index, "deepMerge")[0].id).toBe("object/deep-merge");
  });
  it("matches descriptions and stems words", () => {
    expect(searchSnippets(index, "format a date as 3 hours ago")[0].id).toBe("date/time-ago");
  });
  it("matches inflected forms", () => {
    expect(searchSnippets(index, "formatting")[0].id).toBe("date/time-ago");
    expect(searchSnippets(index, "formatted")[0].id).toBe("date/time-ago");
    const queryString = snippet("object/to-query-string", {
      description: "Converts an object to a URL query string.",
    });
    expect(searchSnippets([queryString], "queries")[0].id).toBe("object/to-query-string");
  });
  it("filters by language alias, category and verified", () => {
    expect(searchSnippets(index, "unique", { language: "python" }).map((s) => s.id)).toEqual(["array/unique"]);
    expect(searchSnippets(index, "unique", { category: "algorithm" }).map((s) => s.id)).toEqual(["algorithm/unique"]);
    expect(searchSnippets(index, "", { verifiedOnly: true }).every((s) => s.verified)).toBe(true);
  });
  it("returns nothing for unrelated queries", () => {
    expect(searchSnippets(index, "quantum teleportation")).toEqual([]);
  });
});

describe("MCP protocol", () => {
  it("negotiates the protocol version on initialize", () => {
    const res = handleMessage(store, {
      jsonrpc: "2.0",
      id: 0,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } },
    });
    expect(res).toMatchObject({ id: 0, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} } } });

    const old = handleMessage(store, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "1999-01-01" } });
    expect(old).toMatchObject({ result: { protocolVersion: "2025-11-25" } });
  });

  it("ignores notifications and answers ping", () => {
    expect(handleMessage(store, { jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    expect(handleMessage(store, { jsonrpc: "2.0", id: "p", method: "ping" })).toEqual({ jsonrpc: "2.0", id: "p", result: {} });
  });

  it("lists the tools", () => {
    const res = handleMessage(store, { jsonrpc: "2.0", id: 2, method: "tools/list" }) as { result: { tools: { name: string }[] } };
    expect(res.result.tools.map((t) => t.name)).toEqual(["search_snippets", "get_snippet", "list_categories"]);
  });

  it("returns protocol errors for bad requests", () => {
    expect(handleMessage(store, { id: 3, method: "ping" })).toMatchObject({ error: { code: -32600 } });
    expect(handleMessage(store, { jsonrpc: "2.0", id: 4, method: "nope" })).toMatchObject({ error: { code: -32601 } });
    expect(
      handleMessage(store, { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "toString" } }),
    ).toMatchObject({ error: { code: -32602 } });
  });
});

describe("tools", () => {
  it("search_snippets lists IDs and verified status", () => {
    const { content, isError } = call("search_snippets", { query: "slugify" });
    expect(isError).toBeUndefined();
    expect(content[0].text).toContain("- string/slugify ✓ verified");
  });

  it("search_snippets reports bad arguments as tool errors", () => {
    expect(call("search_snippets", {}).isError).toBe(true);
    expect(call("search_snippets", { query: "x", language: "klingon" }).isError).toBe(true);
  });

  it("get_snippet returns code, usage, install command and tests", () => {
    const { content } = call("get_snippet", { id: "string/slugify", include_tests: true });
    const out = content[0].text;
    expect(out).toContain("✓ Verified");
    expect(out).toContain("npx shadcn@latest add");
    expect(out).toContain("/r/slugify.json");
    expect(out).toContain("export function slugify");
    expect(out).toContain('slugify("Hi there")');
    expect(out).toContain("Tests (Vitest)");
  });

  it("get_snippet resolves registry names and unique slugs, and adds exports to JS", () => {
    expect(call("get_snippet", { id: "deep-merge" }).content[0].text).toContain("(object/deep-merge)");
    const js = call("get_snippet", { id: "array/unique" }).content[0].text;
    expect(js).toContain("export function unique");
    expect(call("get_snippet", { id: "unique" }).isError).toBe(true); // ambiguous slug
  });

  it("get_snippet picks the requested language", () => {
    const py = call("get_snippet", { id: "array/unique", language: "python" }).content[0].text;
    expect(py).toContain("def unique");
    expect(py).not.toContain("npx shadcn");
    expect(call("get_snippet", { id: "array/unique", language: "rust" }).isError).toBe(true);
    expect(call("get_snippet", { id: "array/unique", language: "klingon" }).content[0].text).toContain(
      'Unknown language "klingon"',
    );
  });

  it("list_categories counts snippets", () => {
    const out = call("list_categories").content[0].text;
    expect(out).toContain("6 snippets, 2 verified.");
    expect(out).toContain("- string (1)");
  });
});
