import type { MediaType } from "@prisma/client";

const attachmentTypes: Record<MediaType, ReadonlySet<string>> = {
    IMAGE: new Set(["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"]),
    VIDEO: new Set(["video/mp4", "video/webm", "video/ogg", "video/quicktime"]),
    DOCUMENT: new Set([
        "application/pdf", "text/plain", "text/csv", "application/octet-stream",
        "application/zip", "application/msword", "application/vnd.ms-excel",
        "application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ]),
};

export function isSafeChatAttachment(url: string, type: MediaType): boolean {
    if (url.length > 7_000_000) return false;
    const separator = url.indexOf(",");
    if (separator < 0 || separator > 120 || !url.startsWith("data:") || !url.slice(0, separator).endsWith(";base64")) return false;
    const mime = url.slice(5, separator - ";base64".length);
    return attachmentTypes[type]?.has(mime) === true && /^[a-zA-Z0-9+/]+={0,2}$/.test(url.slice(separator + 1));
}


export function isSafeProfileAvatar(value: string): boolean {
    if (value.length > 1_200_000) return false;
    if (value.startsWith("data:")) return isSafeChatAttachment(value, "IMAGE");
    try {
        const url = new URL(value);
        return url.protocol === "https:" && !url.username && !url.password;
    } catch {
        return false;
    }
}
