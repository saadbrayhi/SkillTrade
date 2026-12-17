
import { Resend } from 'resend';
import { getAppOrigin } from "./app-url";
import { z } from "zod";

const htmlEntities: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
};

export function escapeEmailHtml(value: string): string {
    return value.replace(/[&<>"']/g, character => htmlEntities[character]);
}

interface SendEmailParams {
    to: string;
    subject: string;
    html: string;
    text?: string;
    idempotencyKey?: string;
}

type EmailResult =
    | { success: true; simulated: boolean }
    | { success: false; retryable: boolean; code: "delivery_unconfigured" | "provider_unavailable" | "provider_rejected" };

const emailAddress = z.email().max(254);

export function isEmailDeliveryConfigured(): boolean {
    return process.env.RESEND_DEBUG !== "true" && !!process.env.RESEND_API_KEY?.trim() && emailAddress.safeParse(process.env.RESEND_FROM_EMAIL?.trim()).success;
}

export async function sendEmail({ to, subject, html, text, idempotencyKey }: SendEmailParams): Promise<EmailResult> {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    const sender = emailAddress.safeParse(process.env.RESEND_FROM_EMAIL?.trim());

    if (!apiKey && process.env.NODE_ENV === "development") return { success: true, simulated: true };
    if (!apiKey || !sender.success || process.env.RESEND_DEBUG === "true") return { success: false, retryable: true, code: "delivery_unconfigured" };
    if (!emailAddress.safeParse(to).success) return { success: false, retryable: false, code: "provider_rejected" };

    try {
        const resend = new Resend(apiKey, { baseUrl: "https://api.resend.com" });
        const result = await resend.emails.send({
            from: `SkillTrade <${sender.data}>`,
            to,
            subject: subject.replace(/[\u0000-\u001f\u007f\u0085\u2028\u2029]/g, " ").slice(0, 250).toWellFormed(),
            html: wrapEmailTemplate(html),
            text: text || html.replace(/<[^>]*>?/gm, ""),
        }, { idempotencyKey, signal: AbortSignal.timeout(5000) });

        if (result.error) {
            const status = result.error.statusCode;
            const retryable = status == null || status >= 500 || [401, 403, 408, 429].includes(status)
                || result.error.name === "concurrent_idempotent_requests";
            return { success: false, retryable, code: retryable ? "provider_unavailable" : "provider_rejected" };
        }

        return result.data?.id
            ? { success: true, simulated: false }
            : { success: false, retryable: true, code: "provider_unavailable" };
    } catch {
        return { success: false, retryable: true, code: "provider_unavailable" };
    }
}

function wrapEmailTemplate(content: string): string {
    const appUrl = getAppOrigin().origin;

    return `
<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml">
<head>
    <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
    <title>SkillTrade Update</title>
    <style type="text/css">
        @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;800&display=swap');
        
        body { 
            margin: 0; 
            padding: 0; 
            min-width: 100%; 
            width: 100% !important; 
            height: 100% !important; 
            background-color: #f8fafc;
            -webkit-text-size-adjust: none;
            -ms-text-size-adjust: none;
        }
        
        .content { 
            width: 100%; 
            max-width: 600px; 
            margin: 0 auto; 
            background-color: #16161e;
        }

        .header { 
            background: linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%); 
            padding: 60px 40px; 
            text-align: center;
        }

        .main-card {
            background-color: #ffffff;
            border-radius: 24px;
            margin: 40px 20px;
            padding: 48px;
            border: 1px solid #e2e8f0;
            box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06);
        }

        .logo-text {
            color: #1e293b;
            font-family: 'Plus Jakarta Sans', sans-serif;
            font-size: 24px;
            font-weight: 800;
            letter-spacing: -0.5px;
            margin-bottom: 32px;
            text-align: center;
        }

        .eyebrow {
            color: #6366f1;
            font-family: 'Plus Jakarta Sans', sans-serif;
            font-size: 12px;
            font-weight: 700;
            letter-spacing: 0.05em;
            text-transform: uppercase;
            margin-bottom: 12px;
            display: block;
        }

        .body-text {
            color: #475569;
            font-family: 'Plus Jakarta Sans', sans-serif;
            font-size: 16px;
            line-height: 1.6;
            margin-bottom: 32px;
        }

        .cta-button {
            display: inline-block;
            background: #6366f1;
            color: #ffffff !important;
            padding: 16px 32px;
            border-radius: 12px;
            text-decoration: none;
            font-family: 'Plus Jakarta Sans', sans-serif;
            font-size: 15px;
            font-weight: 600;
            transition: background 0.2s;
        }

        .footer {
            padding: 32px 20px;
            text-align: center;
            background-color: #f8fafc;
        }

        .footer-text {
            color: #64748b;
            font-family: 'Plus Jakarta Sans', sans-serif;
            font-size: 13px;
            margin: 8px 0;
        }

        .footer-links a {
            color: #6366f1;
            text-decoration: none;
            margin: 0 12px;
            font-size: 13px;
            font-weight: 600;
        }

        @media only screen and (max-width: 600px) {
            .main-card {
                padding: 32px 20px;
                margin: 20px 10px;
            }
        }
    </style>
</head>
<body>
    <table border="0" cellpadding="0" cellspacing="0" width="100%">
        <tr>
            <td align="center" style="padding: 20px 0;">
                <table class="content" border="0" cellpadding="0" cellspacing="0">
                    <tr>
                        <td>
                            <div class="main-card">
                                <div class="logo-text">SkillTrade</div>
                                <span class="eyebrow">Community Update</span>
                                <div class="body-text">
                                    ${content}
                                </div>
                                <div style="text-align: center; margin-top: 32px;">
                                    <a href="${escapeEmailHtml(appUrl)}/dashboard" class="cta-button">Open Dashboard</a>
                                </div>
                            </div>
                        </td>
                    </tr>
                    <tr>
                        <td class="footer">
                            <div class="footer-links">
                                <a href="${escapeEmailHtml(appUrl)}/browse">Browse</a>
                                <a href="${escapeEmailHtml(appUrl)}/dashboard">My Syncs</a>

                            </div>
                            <p class="footer-text" style="margin-top: 24px;">&copy; SkillTrade Solutions</p>
                            <p class="footer-text">Built for cooperative growth.</p>
                        </td>
                    </tr>
                </table>
            </td>
        </tr>
    </table>
</body>
</html>
    `;
}

