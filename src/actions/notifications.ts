'use server';

import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";

export async function getNotifications() {
    const userId = await getCurrentUserId();
    if (!userId) return []; // Return empty array if not auth

    const notifications = await prisma.notification.findMany({
        where: {
            userId,
        },
        select: {
            id: true,
            type: true,
            message: true,
            link: true,
            isRead: true,
            createdAt: true,
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 20
    });

    return notifications;
}

export async function markNotificationAsRead(notificationId: string) {
    const userId = await getCurrentUserId();
    if (!userId) throw new Error("Not authenticated");

    const result = await prisma.notification.updateMany({
        where: { id: notificationId, userId },
        data: { isRead: true },
    });
    if (result.count !== 1) throw new Error("Notification not found");
}

export async function markAllNotificationsAsRead() {
    const userId = await getCurrentUserId();
    if (!userId) throw new Error("Not authenticated");

    return prisma.notification.updateMany({
        where: { userId, isRead: false },
        data: { isRead: true },
    });
}