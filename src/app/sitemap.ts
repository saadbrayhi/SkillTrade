import type { MetadataRoute } from "next";
import { getAppOrigin } from "@/lib/app-url";

export default function sitemap(): MetadataRoute.Sitemap {
    const origin = getAppOrigin();
    return ["/", "/browse", "/login"].map(path => ({ url: new URL(path, origin).href }));
}
