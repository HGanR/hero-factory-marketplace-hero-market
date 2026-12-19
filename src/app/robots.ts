import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/admin/", "/dashboard/", "/smart-trust/dashboard"],
    },
    sitemap: "https://troothhurtz.app/sitemap.xml",
  };
}
