import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { isEmailDeliveryConfigured } from "@/lib/email";
import { deliverReminders } from "@/lib/reminder-delivery";

export const maxDuration = 90;

export async function GET(request: Request) {
    const secret = process.env.CRON_SECRET;
    const authorization = request.headers.get("authorization");

    if (!secret?.trim() || !authorization || !timingSafeEqual(
        createHash("sha256").update(authorization).digest(),
        createHash("sha256").update(`Bearer ${secret}`).digest(),
    )) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (!isEmailDeliveryConfigured()) {
        return NextResponse.json({ error: "Email delivery unavailable" }, { status: 503 });
    }

    try {
        return NextResponse.json(await deliverReminders(), { headers: { "Cache-Control": "no-store" } });
    } catch {
        console.error("Delayed reminder processing failed.");
        return NextResponse.json({ error: "Reminder processing unavailable" }, { status: 503 });
    }
}
