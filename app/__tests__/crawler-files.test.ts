import { describe, expect, test } from "bun:test";
import robots from "../robots";
import sitemap from "../sitemap";

describe("robots.txt", () => {
  test("keeps crawlers on the public site and names the sitemap", () => {
    expect(robots()).toEqual({
      rules: {
        userAgent: "*",
        allow: "/",
        disallow: ["/pipelines", "/datasets", "/settings", "/api/", "/lab"],
      },
      sitemap: "https://www.pipevals.com/sitemap.xml",
    });
  });
});

describe("sitemap.xml", () => {
  test("lists the public pages on the canonical origin", () => {
    expect(sitemap().map((entry) => entry.url)).toEqual([
      "https://www.pipevals.com",
      "https://www.pipevals.com/credits",
    ]);
  });
});
