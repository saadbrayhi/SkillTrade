"use server";

import { escapeEmailHtml, sendEmail } from "@/lib/email";
import { z } from "zod";
import { headers } from "next/headers";
import { allowPublicRequest } from "@/lib/request-rate-limit";

const contactForm = z.object({
    name: z.string().trim().min(1).max(120).regex(/^[^\u0000-\u001f\u007f\u0085\u2028\u2029]+$/),
    email: z.string().trim().pipe(z.email().max(254)),
    message: z.string().trim().min(1).max(5000),
});

export async function submitContactForm(formData: z.input<typeof contactForm>) {
    const parsed = contactForm.safeParse(formData);
    if (!parsed.success) {
        return { success: false, error: "Enter a name, valid email address, and a message up to 5,000 characters." };
    }

    const contactEmail = process.env.CONTACT_EMAIL?.trim();
    if (!z.email().safeParse(contactEmail).success || !contactEmail) {
        return { success: false, error: "The contact form is currently unavailable." };
    }

    const { name, email, message } = parsed.data;
    try {
        if (!await allowPublicRequest("contact", await headers(), email)) {
            return { success: false, error: "Too many submissions. Please try again later." };
        }
        const result = await sendEmail({
            to: contactEmail,
            subject: `New Contact Form Submission from ${name}`,
            html: `
                <div style="font-family: sans-serif;">
                    <p style="font-size: 18px; color: #1e293b; font-weight: 600;">New Contact Message 📬</p>
                    <p>Someone reached out via the website contact form.</p>
                    <div style="background-color: #f1f5f9; padding: 24px; border-radius: 12px; margin: 24px 0; border: 1px solid #e2e8f0;">
                        <p style="margin: 0 0 10px 0;"><strong>From:</strong> ${escapeEmailHtml(name)}</p>
                        <p style="margin: 0 0 10px 0;"><strong>Email:</strong> <a href="mailto:${escapeEmailHtml(encodeURIComponent(email))}" style="color: #6366f1;">${escapeEmailHtml(email)}</a></p>
                        <p style="margin: 0 0 10px 0;"><strong>Received:</strong> ${new Date().toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' })}</p>
                        <hr style="border: 0; border-top: 1px solid #cbd5e1; margin: 20px 0;" />
                        <p style="margin: 0; font-weight: 700; text-transform: uppercase; font-size: 12px; color: #64748b; letter-spacing: 0.1em; margin-bottom: 8px;">Message:</p>
                        <p style="margin: 0; white-space: pre-wrap; line-height: 1.6; color: #334155;">${escapeEmailHtml(message)}</p>
                    </div>
                </div>
            `,
        });

        if (!result.success) {
            console.error("Contact email was not accepted.");
            return { success: false, error: "Failed to send message. Please try again later." };
        }

        return { success: true };
    } catch {
        console.error("Contact submission failed.");
        return { success: false, error: "An unexpected error occurred. Please try again." };
    }
}
