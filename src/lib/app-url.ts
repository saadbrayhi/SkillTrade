const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function getAppOrigin(): URL {
    const production = process.env.NODE_ENV === "production";
    const configured = process.env.NEXT_PUBLIC_APP_URL?.trim() || (production ? "" : "http://localhost:3000");

    if (!/^https?:\/\/[^/?#\\\s]+\/?$/i.test(configured)) {
        throw new Error("NEXT_PUBLIC_APP_URL must be a valid origin.");
    }

    const url = new URL(configured);
    const isLocal = localHosts.has(url.hostname);
    if (url.username || url.password || url.hostname.endsWith(".") ||
        (production && (url.protocol !== "https:" || isLocal || url.hostname.endsWith(".localhost"))) ||
        (url.protocol === "http:" && !isLocal)) {
        throw new Error("NEXT_PUBLIC_APP_URL must use HTTPS or a local development origin.");
    }
    return url;
}

export function getInternalDestination(path: string | null, origin: URL, fallback = "/dashboard"): URL {
    const destination = new URL(fallback, origin);
    if (!path || path.length > 2048 || /[\\\s\u0000-\u001f\u007f]/u.test(path)) return destination;

    const pathname = path.split(/[?#]/, 1)[0];
    if (!/^\/(?:dashboard\/?|browse\/?|login\/?|profile\/[a-zA-Z0-9_-]+\/?)?$/.test(pathname)) {
        return destination;
    }

    try {
        if (/[\u0000-\u001f\u007f]/u.test(decodeURIComponent(path))) return destination;
        const target = new URL(path, origin);
        return target.origin === origin.origin ? target : destination;
    } catch {
        return destination;
    }
}

export function getSupportLink(subject: string, body: string): string {
    const address = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim();
    if (!address || !/^[\w.+-]+@[a-z\d.-]+\.[a-z]{2,}$/i.test(address)) return "/#contact";
    const safeSubject = subject.replace(/[\r\n\u2028\u2029]/g, " ").toWellFormed();
    return `mailto:${address}?subject=${encodeURIComponent(safeSubject)}&body=${encodeURIComponent(body.toWellFormed())}`;
}
