import { Actor, log } from "apify";
import { z } from "zod";
import { mapLegacyUrlsToTargets, parseSitemapUrls } from "./mapper.js";

const InputSchema = z.object({
  oldSitemapUrl: z.string().optional(),
  newSitemapUrl: z.string().optional(),
  oldUrls: z.array(z.string()).default([]),
  newUrls: z.array(z.string()).default([]),
  maxUrls: z.number().int().min(1).max(5000).default(1000),
});

async function fetchSitemapTree(rootSitemapUrl: string, limit: number): Promise<string[]> {
  const visited = new Set<string>();
  const queue = [rootSitemapUrl.trim()];
  const collected: string[] = [];

  while (queue.length > 0 && collected.length < limit) {
    const current = queue.shift();
    if (!current || visited.has(current)) continue;
    visited.add(current);

    try {
      const response = await fetch(current, {
        headers: { "User-Agent": "KoopeXRedirectMapper/1.0 (+https://apify.com)" },
      });
      if (!response.ok) continue;
      const xml = await response.text();
      const { urls, childSitemaps } = parseSitemapUrls(xml);
      for (const u of urls) {
        if (collected.length < limit) collected.push(u);
      }
      for (const child of childSitemaps) {
        if (!visited.has(child)) queue.push(child);
      }
    } catch (err) {
      log.warning(`Failed to fetch sitemap ${current}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return collected;
}

await Actor.init();

try {
  const rawInput = await Actor.getInput();
  const parsed = InputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new Error(`Invalid input: ${parsed.error.issues.map((i) => i.message).join("; ")}`);
  }

  const { oldSitemapUrl, newSitemapUrl, oldUrls, newUrls, maxUrls } = parsed.data;

  const legacyList =
    oldSitemapUrl && oldSitemapUrl.trim().length > 0
      ? await fetchSitemapTree(oldSitemapUrl, maxUrls)
      : oldUrls.slice(0, maxUrls);

  const targetList =
    newSitemapUrl && newSitemapUrl.trim().length > 0
      ? await fetchSitemapTree(newSitemapUrl, 10000)
      : newUrls;

  if (legacyList.length === 0 || targetList.length === 0) {
    throw new Error("Both legacy URLs and target URLs (via sitemap or direct list) are required.");
  }

  const mappings = mapLegacyUrlsToTargets(legacyList, targetList);
  for (let i = 0; i < mappings.length; i += 250) {
    await Actor.pushData(mappings.slice(i, i + 250));
  }

  log.info(`Completed. Mapped ${mappings.length} legacy URLs.`);
} finally {
  await Actor.exit();
}
