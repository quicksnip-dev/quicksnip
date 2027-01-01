import type { SnippetType } from "@/types";

/** Accepts language ids ("ts"), names ("typescript") and common aliases. */
const LANGUAGE_ALIASES: Record<string, string> = {
  ts: "ts",
  typescript: "ts",
  tsx: "tsx",
  js: "js",
  javascript: "js",
  node: "js",
  jsx: "jsx",
  react: "jsx",
  py: "py",
  python: "py",
  java: "java",
  cs: "cs",
  csharp: "cs",
  "c#": "cs",
  cpp: "cpp",
  "c++": "cpp",
  c: "c",
  rs: "rs",
  rust: "rs",
  rb: "rb",
  ruby: "rb",
  hs: "hs",
  haskell: "hs",
  sh: "sh",
  bash: "sh",
  shell: "sh",
  css: "css",
  scss: "scss",
  sass: "scss",
  html: "html",
  regex: "regex",
};

export function normalizeLanguage(language: string | undefined): string | undefined {
  if (!language) return undefined;
  return LANGUAGE_ALIASES[language.trim().toLowerCase()];
}

const STOPWORDS = new Set(["a", "an", "the", "to", "in", "of", "for", "with", "and", "or", "how", "i", "my", "into", "from", "by", "on", "is", "if", "as", "it", "using", "code", "snippet"]);

/** Splits camelCase, snake_case and kebab-case so "deepMerge" also finds "deep-merge". */
export function tokenize(text: string): string[] {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9#+]+/)
    .filter((t) => t && !STOPWORDS.has(t));
}

/** Loose stemming so "dates", "formatting" and "formatted" match "date" and "format". */
const stem = (t: string) => {
  if (t.length <= 4) return t;
  if (t.endsWith("ies")) return `${t.slice(0, -3)}y`;
  if (/(?:ss|us|is)$/.test(t)) return t;
  const match = /(ing|ed|es|s)$/.exec(t);
  if (!match) return t;
  let base = t.slice(0, -match[0].length);
  // Undo the doubled consonant in "formatting" → "formatt" → "format".
  if ((match[0] === "ing" || match[0] === "ed") && base.length > 3 && base.at(-1) === base.at(-2)) {
    base = base.slice(0, -1);
  }
  return base || t;
};

export type SearchOptions = {
  language?: string;
  category?: string;
  verifiedOnly?: boolean;
  limit?: number;
};

/**
 * Ranks snippets for a free-text query such as "format a date as 3 hours ago".
 * Name and title hits outweigh tag hits, which outweigh description hits; verified snippets get a small boost.
 */
export function searchSnippets(snippets: SnippetType[], query: string, options: SearchOptions = {}): SnippetType[] {
  const language = normalizeLanguage(options.language);
  const category = options.category?.trim().toLowerCase();
  const limit = Math.min(Math.max(options.limit ?? 10, 1), 50);

  const pool = snippets.filter(
    (s) =>
      (!language || s.languages.includes(language)) &&
      (!category || s.category === category) &&
      (!options.verifiedOnly || s.verified),
  );

  const terms = [...new Set(tokenize(query).map(stem))];
  if (!terms.length) {
    return [...pool].sort((a, b) => Number(b.verified) - Number(a.verified)).slice(0, limit);
  }
  const phrase = query.trim().toLowerCase();

  const docs = snippets.map((s) => {
    const name = new Set(tokenize(s.slug).map(stem));
    const title = new Set(tokenize(s.title).map(stem));
    const tags = new Set(s.tags.flatMap(tokenize).map(stem));
    const description = tokenize(s.description).map(stem);
    const cat = new Set(tokenize(s.category).map(stem));
    return { s, name, title, tags, description, cat, all: new Set([...name, ...title, ...tags, ...description, ...cat]) };
  });

  // Rare words ("email", "clipboard") say more about intent than common ones ("check", "string").
  const weight = new Map(
    terms.map((t) => {
      // Count prefix hits too ("valid" → "validate"), the same way matching does below.
      const df = docs.filter((d) => d.all.has(t) || (t.length >= 3 && [...d.all].some((w) => w.startsWith(t)))).length;
      return [t, Math.log(1 + docs.length / (1 + df))];
    }),
  );
  const totalWeight = terms.reduce((sum, t) => sum + weight.get(t)!, 0);
  const rarest = terms.reduce((a, b) => (weight.get(b)! > weight.get(a)! ? b : a));
  const inPool = new Set(pool);

  const scored = docs
    .filter((d) => inPool.has(d.s))
    .map(({ s, name, title, tags, description, cat }) => {
      let score = 0;
      let coverage = 0;
      const namesRarest = name.has(rarest) || title.has(rarest) || tags.has(rarest);
      for (const term of terms) {
        let best = 0;
        if (name.has(term) || title.has(term)) best = 10;
        else if (term.length >= 3 && [...name, ...title].some((w) => w.startsWith(term))) best = 6;
        if (tags.has(term)) best = Math.max(best, 6);
        if (cat.has(term)) best = Math.max(best, 4);
        if (description.includes(term)) best = Math.max(best, 3);
        else if (term.length >= 4 && description.some((w) => w.startsWith(term))) best = Math.max(best, 2);
        if (best) coverage += weight.get(term)!;
        score += best * weight.get(term)!;
      }
      if (s.slug === phrase.replace(/\s+/g, "-") || s.title.toLowerCase() === phrase) score += 50;
      if (score && s.verified) score *= 1.15;
      return { s, score, coverage: coverage / totalWeight, namesRarest };
    });

  // Must cover half of the query's meaning, or be named after its most specific word.
  // Then rank by how much of the query it covers and how well.
  return scored
    .filter((r) => r.score > 0 && (r.coverage >= 0.5 || r.namesRarest))
    .sort((a, b) => b.coverage * b.score - a.coverage * a.score || a.s.id.localeCompare(b.s.id))
    .slice(0, limit)
    .map((r) => r.s);
}
