"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { getCurrentUserId } from "@/lib/auth";
import { allowPublicRequest } from "@/lib/request-rate-limit";

const photoSearch = z.object({
    results: z.array(z.object({
        id: z.string(),
        urls: z.object({ small: z.url({ protocol: /^https$/ }) }),
        alt_description: z.string().nullish(),
        user: z.object({ name: z.string(), links: z.object({ html: z.url({ protocol: /^https$/ }) }) }),
    })).max(9),
});

export async function searchUnsplashImages(query: string) {
    const input = z.string().trim().min(1).max(120).safeParse(query);
    if (!input.success) return [];
    const accessKey = process.env.UNSPLASH_ACCESS_KEY;
    if (!accessKey) return [];

    const userId = await getCurrentUserId();
    if (!userId || !await allowPublicRequest("images", await headers(), userId)) return [];

    const apiUrl = new URL("https://api.unsplash.com/search/photos");
    apiUrl.search = new URLSearchParams({ query: input.data, per_page: "9", orientation: "landscape" }).toString();
    try {
        const response = await fetch(apiUrl, {
            headers: { Authorization: `Client-ID ${accessKey}` },
            next: { revalidate: 3600 },
        });
        if (!response.ok) throw new Error("Image request failed");

        const { results } = photoSearch.parse(await response.json());
        return results.map(image => ({
            id: image.id,
            url: image.urls.small,
            alt: image.alt_description || "An image from Unsplash",
            user: { name: image.user.name, link: image.user.links.html },
        }));
    } catch {
        console.error("Proposal image search failed.");
        return [];
    }
}
