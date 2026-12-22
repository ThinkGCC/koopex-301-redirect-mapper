import * as cheerio from "cheerio";

export interface RedirectMapping {
  "Redirect from": string;
  "Redirect to": string;
  legacyUrl: string;
  targetUrl: string;
  confidenceScore: number;
  matchType: "EXACT_PATH" | "EXACT_SLUG" | "TOKEN_SIMILARITY" | "HOMEPAGE_FALLBACK";
}

export function extractPath(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "/";
  try {
    const parsed = /^https?:\/\//i.test(trimmed)
      ? new URL(trimmed)
      : new URL(trimmed.startsWith("/") ? trimmed : `/${trimmed}`, "https://placeholder.local");
    const clean = parsed.pathname.replace(/\/+$/, "");
    return clean || "/";
  } catch {
    return "/";
  }
}

function getSlug(path: string): string {
  const parts = path.split("/").filter(Boolean);
  const last = parts[parts.length - 1] ?? "";
  return last.replace(/\.(html?|php|aspx?)$/i, "").toLowerCase();
}

function tokenizePath(path: string): Set<string> {
  const clean = path
    .toLowerCase()
    .replace(/\.(html?|php|aspx?)$/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const stopWords = new Set(["product", "products", "category", "collections", "collection", "pages", "page", "blog", "p", "c"]);
  const tokens = clean
    .split(/\s+/)
    .filter((t) => t.length > 1 && !stopWords.has(t));
  return new Set(tokens);
}

function jaccardScore(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const item of a) {
    if (b.has(item)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function parseSitemapUrls(xml: string): { urls: string[]; childSitemaps: string[] } {
  const $ = cheerio.load(xml, { xmlMode: true });
  const urls: string[] = [];
  const childSitemaps: string[] = [];

  $("sitemap > loc").each((_, el) => {
    const loc = $(el).text().trim();
    if (loc) childSitemaps.push(loc);
  });

  $("url > loc").each((_, el) => {
    const loc = $(el).text().trim();
    if (loc) urls.push(loc);
  });

  return { urls, childSitemaps };
}

export function mapLegacyUrlsToTargets(
  legacyUrls: readonly string[],
  targetUrls: readonly string[]
): RedirectMapping[] {
  const normalizedTargets = targetUrls.map((url) => {
    const path = extractPath(url);
    return {
      url,
      path,
      slug: getSlug(path),
      tokens: tokenizePath(path),
    };
  });

  const byExactPath = new Map<string, (typeof normalizedTargets)[number]>();
  const bySlug = new Map<string, (typeof normalizedTargets)[number]>();

  for (const target of normalizedTargets) {
    if (!byExactPath.has(target.path)) byExactPath.set(target.path, target);
    if (target.slug && !bySlug.has(target.slug)) bySlug.set(target.slug, target);
  }

  return legacyUrls.map((legacyUrl) => {
    const legacyPath = extractPath(legacyUrl);
    const legacySlug = getSlug(legacyPath);

    const exact = byExactPath.get(legacyPath);
    if (exact) {
      return {
        "Redirect from": legacyPath,
        "Redirect to": exact.path,
        legacyUrl,
        targetUrl: exact.url,
        confidenceScore: 100,
        matchType: "EXACT_PATH",
      };
    }

    const slugMatch = legacySlug ? bySlug.get(legacySlug) : undefined;
    if (slugMatch) {
      return {
        "Redirect from": legacyPath,
        "Redirect to": slugMatch.path,
        legacyUrl,
        targetUrl: slugMatch.url,
        confidenceScore: 95,
        matchType: "EXACT_SLUG",
      };
    }

    const legacyTokens = tokenizePath(legacyPath);
    let bestTarget: (typeof normalizedTargets)[number] | null = null;
    let bestScore = 0;

    for (const target of normalizedTargets) {
      const score = jaccardScore(legacyTokens, target.tokens);
      if (score > bestScore) {
        bestScore = score;
        bestTarget = target;
      }
    }

    if (bestTarget && bestScore >= 0.25) {
      return {
        "Redirect from": legacyPath,
        "Redirect to": bestTarget.path,
        legacyUrl,
        targetUrl: bestTarget.url,
        confidenceScore: Math.round(bestScore * 90),
        matchType: "TOKEN_SIMILARITY",
      };
    }

    return {
      "Redirect from": legacyPath,
      "Redirect to": "/",
      legacyUrl,
      targetUrl: "/",
      confidenceScore: 10,
      matchType: "HOMEPAGE_FALLBACK",
    };
  });
}
