import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase";
import { getAppOrigin, getInternalDestination } from "@/lib/app-url";

export async function GET(request: Request) {
    const params = new URL(request.url).searchParams;
    const origin = getAppOrigin();
    const code = params.get("code");

    if (code && code.length <= 2048) {
        try {
            const supabase = await createClient();
            const { error } = await supabase.auth.exchangeCodeForSession(code);
            if (!error) {
                return NextResponse.redirect(getInternalDestination(params.get("next"), origin));
            }
        } catch {
            console.error("Supabase authentication callback failed.");
        }
    }

    return NextResponse.redirect(new URL("/login?error=auth-code-error", origin));
}
