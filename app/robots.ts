import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/app-hosts";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/pipelines", "/datasets", "/settings", "/api/", "/lab"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
