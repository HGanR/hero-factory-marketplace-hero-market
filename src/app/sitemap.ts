import type { MetadataRoute } from "next";

// Conservative initial allowlist; add services only after anonymous crawl validation.
export default function sitemap(): MetadataRoute.Sitemap {
  return ["/", "/smart-trust"].map((path) => ({
    url: new URL(path, "https://troothhurtz.app").href,
  }));
}
