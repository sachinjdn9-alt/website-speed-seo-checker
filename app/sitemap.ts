import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://speed.shiviteq.co.in";
  return [
    { url: siteUrl, changeFrequency: "weekly", priority: 1 },
    { url: siteUrl + "/terms", changeFrequency: "monthly", priority: 0.3 },
    { url: siteUrl + "/privacy", changeFrequency: "monthly", priority: 0.3 },
    { url: siteUrl + "/refund", changeFrequency: "monthly", priority: 0.3 },
    { url: siteUrl + "/contact", changeFrequency: "monthly", priority: 0.3 },
  ];
}
