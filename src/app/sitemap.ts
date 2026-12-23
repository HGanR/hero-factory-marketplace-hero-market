import type { MetadataRoute } from "next";

// Public, anonymously verified service and industry pages only. Do not add private workspaces.
const publicPaths = [
  "/",
  "/smart-trust",
  "/digital-sovereignty",
  "/ai-agent-services",
  "/for-realtors",
  "/for-salon-professionals",
  "/for-insurance-brokers",
  "/for-transportation-services",
  "/for-tax-professionals",
  "/for-barbershops",
  "/for-mechanics"
];

export default function sitemap(): MetadataRoute.Sitemap {
  return publicPaths.map((path) => ({ url: new URL(path, "https://troothhurtz.app").href }));
}
