import { describe, it, expect } from "vitest";
import { mapLegacyUrlsToTargets, parseSitemapUrls } from "./mapper.js";

describe("parseSitemapUrls", () => {
  it("extracts url locs and child sitemaps", () => {
    const xml = `
      <sitemapindex>
        <sitemap><loc>https://example.com/sitemap_products.xml</loc></sitemap>
      </sitemapindex>
    `;
    const parsed = parseSitemapUrls(xml);
    expect(parsed.childSitemaps).toEqual(["https://example.com/sitemap_products.xml"]);
  });
});

describe("mapLegacyUrlsToTargets", () => {
  it("maps WooCommerce/legacy URLs to Shopify URLs with accurate match types", () => {
    const oldUrls = [
      "https://old.com/product/minimal-running-shoe",
      "https://old.com/category/running-accessories",
      "https://old.com/about-our-brand",
      "https://old.com/totally-unrelated-legacy-promo",
    ];
    const newUrls = [
      "https://new.com/products/minimal-running-shoe",
      "https://new.com/collections/accessories",
      "https://new.com/pages/about",
    ];

    const mappings = mapLegacyUrlsToTargets(oldUrls, newUrls);

    expect(mappings[0]).toMatchObject({
      "Redirect from": "/product/minimal-running-shoe",
      "Redirect to": "/products/minimal-running-shoe",
      matchType: "EXACT_SLUG",
      confidenceScore: 95,
    });
    expect(mappings[1]?.matchType).toBe("TOKEN_SIMILARITY");
    expect(mappings[1]?.["Redirect to"]).toBe("/collections/accessories");
    expect(mappings[3]?.matchType).toBe("HOMEPAGE_FALLBACK");
    expect(mappings[3]?.["Redirect to"]).toBe("/");
  });
});
