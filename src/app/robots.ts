import type { MetadataRoute } from "next";
import { getAppOrigin } from "@/lib/app-url";

export default function robots(): MetadataRoute.Robots {
    return {
        rules: { userAgent: "*", disallow: ["/api/", "/dashboard", "/profile"] },
        sitemap: new URL("/sitemap.xml", getAppOrigin()).href,
    };
}
