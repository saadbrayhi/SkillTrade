import { strict as assert } from "node:assert";
import { existsSync } from "node:fs";
import { test, mock } from "node:test";

process.env.NODE_ENV = "test";
process.env.NEXT_PUBLIC_APP_URL = "https://app.example.com";
process.env.DATABASE_URL = "postgresql://test@127.0.0.1:1/skilltrade_unused_test";
delete process.env.CRON_SECRET;

const { GET: cron } = await import("../src/app/api/cron/send-delayed-emails/route.ts");
const { getAppOrigin, getInternalDestination, getSupportLink } = await import("../src/lib/app-url.ts");
const { sendEmail, escapeEmailHtml } = await import("../src/lib/email.ts");

test("cron fails closed and rejects an incorrect credential before contacting services", async () => {
    const base = "https://app.example.com/api/cron/send-delayed-emails";
    assert.equal((await cron(new Request(base))).status, 401);
    delete process.env.RESEND_API_KEY;
    process.env.CRON_SECRET = "test-only-cron-credential";
    assert.equal((await cron(new Request(base))).status, 401);
    assert.equal((await cron(new Request(base, { headers: { authorization: "Bearer incorrect" } }))).status, 401);
    assert.equal((await cron(new Request(base, { headers: { authorization: "Bearer test-only-cron-credential" } }))).status, 503);
});

test("the manual global notification route is absent", () => {
    assert.equal(existsSync(new URL("../src/app/api/notifications/process-delayed/route.ts", import.meta.url)), false);
});

test("the destination resolver accepts recognized application paths", () => {
    const origin = getAppOrigin();
    assert.equal(getInternalDestination("/dashboard?tab=active-swaps", origin).href,
        "https://app.example.com/dashboard?tab=active-swaps");
    assert.equal(getInternalDestination("/browse?search=R%26D", origin).href,
        "https://app.example.com/browse?search=R%26D");
    for (const path of ["https://elsewhere.example.com", "//elsewhere.example.com", "/unknown", "/profile/%ZZ"]) {
        assert.equal(getInternalDestination(path, origin).href, "https://app.example.com/dashboard");
    }
});

test("successful and unsuccessful callbacks always use the configured origin", async () => {
    let calls = 0;
    mock.module(new URL("../src/lib/supabase.ts", import.meta.url).href, {
        exports: {
            createClient: async () => ({
                auth: { exchangeCodeForSession: async () => { calls++; return { error: null }; } },
            }),
        },
    });
    const { GET } = await import("../src/app/api/auth/callback/route.ts");
    const success = await GET(new Request("https://preview.example.com/api/auth/callback?code=local-test&next=/browse"));
    assert.equal(success.headers.get("location"), "https://app.example.com/browse");
    const failure = await GET(new Request("https://preview.example.com/api/auth/callback"));
    assert.equal(failure.headers.get("location"), "https://app.example.com/login?error=auth-code-error");
    assert.equal(calls, 1);
    mock.restoreAll();
});

test("production requires a configured HTTPS origin and support links encode subject and body", () => {
    process.env.NODE_ENV = "production";
    delete process.env.NEXT_PUBLIC_APP_URL;
    assert.throws(getAppOrigin, /NEXT_PUBLIC_APP_URL/);
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    assert.throws(getAppOrigin, /HTTPS/);
    process.env.NEXT_PUBLIC_APP_URL = "https://app.example.com";
    process.env.NEXT_PUBLIC_SUPPORT_EMAIL = "help@example.com";
    assert.equal(getSupportLink("R&D\nquestion", "ID: 1&2"),
        "mailto:help@example.com?subject=R%26D%20question&body=ID%3A%201%262");
});

test("provider acceptance requires an ID and transport uses a stable idempotency header", async t => {
    process.env.RESEND_API_KEY = "test-only-provider-value";
    process.env.RESEND_FROM_EMAIL = "from@example.com";
    let accepted = false;
    let responseId;
    t.mock.method(globalThis, "fetch", async (url, init) => {
        assert.equal(url, "https://api.resend.com/emails");
        assert.equal(init.headers.get("idempotency-key"), "test/reminder");
        assert.equal(JSON.parse(init.body).subject, "R&D update");
        return accepted
            ? Response.json({ id: responseId })
            : Response.json({ statusCode: 429, name: "rate_limit_exceeded" }, { status: 429 });
    });

    const input = { to: "user@example.com", subject: "R&D\nupdate", html: escapeEmailHtml("R&D <Team>"), idempotencyKey: "test/reminder" };
    assert.deepEqual(await sendEmail(input), { success: false, retryable: true, code: "provider_unavailable" });
    accepted = true;
    assert.deepEqual(await sendEmail(input), { success: false, retryable: true, code: "provider_unavailable" });
    responseId = "provider-message";
    assert.deepEqual(await sendEmail(input), { success: true, simulated: false });
});
