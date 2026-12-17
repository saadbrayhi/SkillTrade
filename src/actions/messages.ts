"use server";

import { MediaType } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { isSafeChatAttachment } from "@/lib/chat-attachment";

const messageInput = z.object({
    swapId: z.string().min(1).max(128),
    content: z.string().max(5000),
    mediaUrl: z.string().max(7_000_000).optional(),
    mediaType: z.enum(MediaType).optional(),
}).refine(value => {
    if (value.mediaUrl || value.mediaType) {
        return !!value.mediaUrl && !!value.mediaType && isSafeChatAttachment(value.mediaUrl, value.mediaType);
    }
    return !!value.content.trim();
}, "Provide a message or a supported attachment.");

export async function sendMessage(input: z.input<typeof messageInput>) {
    const userId = await getCurrentUserId();
    if (!userId) throw new Error("Not authenticated");
    const params = messageInput.parse(input);

    return prisma.$transaction(async tx => {
        const swap = await tx.swap.findFirst({
            where: { id: params.swapId, OR: [{ teacherId: userId }, { studentId: userId }] },
            select: {
                teacher: { select: { id: true, name: true } },
                student: { select: { id: true, name: true } },
            },
        });
        if (!swap) throw new Error("Swap not found");

        const isTeacher = swap.teacher.id === userId;
        const sender = isTeacher ? swap.teacher : swap.student;
        const receiver = isTeacher ? swap.student : swap.teacher;
        const message = await tx.message.create({
            data: { ...params, senderId: userId, receiverId: receiver.id },
            select: { id: true },
        });
        await tx.notification.create({
            data: {
                userId: receiver.id,
                type: "MESSAGE_RECEIVED",
                message: `New message from ${sender.name ?? "your swap partner"}`,
                link: `/dashboard?tab=active-swaps&swapId=${params.swapId}`,
            },
        });
        return message;
    });
}

export async function getSwapMessages(swapId: string) {
    const userId = await getCurrentUserId();
    if (!userId) throw new Error("Not authenticated");
    const participant = { OR: [{ teacherId: userId }, { studentId: userId }] };

    const swap = await prisma.swap.findFirst({ where: { id: swapId, ...participant }, select: { id: true } });
    if (!swap) throw new Error("Swap not found");

    const messages = await prisma.message.findMany({
        where: { swapId, swap: participant },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        include: { sender: { select: { name: true } } },
    });
    return messages.map(message => (
        message.mediaUrl && message.mediaType && !isSafeChatAttachment(message.mediaUrl, message.mediaType)
            ? { ...message, mediaUrl: null, mediaType: null }
            : message
    ));
}

export async function markMessagesAsRead(swapId: string) {
    const userId = await getCurrentUserId();
    if (!userId) throw new Error("Not authenticated");

    const [messages] = await prisma.$transaction([
        prisma.message.updateMany({
            where: { swapId, receiverId: userId, isRead: false },
            data: { isRead: true },
        }),
        prisma.notification.updateMany({
            where: {
                userId,
                type: "MESSAGE_RECEIVED",
                link: `/dashboard?tab=active-swaps&swapId=${swapId}`,
                isRead: false,
            },
            data: { isRead: true },
        }),
    ]);
    return messages;
}
