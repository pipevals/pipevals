import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/app-hosts";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: SITE_URL, changeFrequency: "monthly", priority: 1 },
    { url: `${SITE_URL}/credits`, changeFrequency: "yearly", priority: 0.3 },
  ];
}
