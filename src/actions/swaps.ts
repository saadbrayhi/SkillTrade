"use server";

import { prisma, publicUserFields } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { escapeEmailHtml, sendEmail } from "@/lib/email";
import { lockProposal } from "@/lib/proposal-lock";

export async function createSwapFromApplication(applicationId: string) {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error("Not authenticated");

  const { swap, title, recipient } = await prisma.$transaction(async tx => {
    const application = await tx.application.findFirst({
      where: { id: applicationId, proposal: { ownerId: userId } },
      select: {
        proposalId: true, applicantId: true,
        proposal: { select: { title: true } },
        applicant: { select: { email: true } },
      },
    });
    if (!application || application.applicantId === userId) throw new Error("Application not found.");

    await lockProposal(tx, application.proposalId);
    const proposal = await tx.proposal.updateMany({
      where: { id: application.proposalId, ownerId: userId, status: "OPEN", swaps: { none: { status: "ACTIVE" } } },
      data: { status: "IN_PROGRESS" },
    });
    if (proposal.count !== 1) throw new Error("This proposal is no longer open.");

    const accepted = await tx.application.updateMany({
      where: { id: applicationId, status: "PENDING" },
      data: { status: "ACCEPTED" },
    });
    if (accepted.count !== 1) throw new Error("This application is no longer pending.");

    const swap = await tx.swap.create({
      data: {
        proposalId: application.proposalId,
        teacherId: userId,
        studentId: application.applicantId,
      },
    });
    await tx.application.updateMany({
      where: { proposalId: application.proposalId, status: "PENDING" },
      data: { status: "REJECTED" },
    });
    await tx.notification.create({
      data: {
        userId: application.applicantId,
        type: "SWAP_STARTED",
        message: `Sync started! Your request for "${application.proposal.title}" was accepted.`,
        link: "/dashboard?tab=active-swaps",
      },
    });
    return { swap, title: application.proposal.title, recipient: application.applicant.email };
  });

  const delivery = await sendEmail({
    to: recipient,
    subject: `Sync Started: ${title}`,
    idempotencyKey: `swap-started/${swap.id}`,
    html: `<h2>Your sync has started</h2><p>Your request for ${escapeEmailHtml(title)} was accepted. Open your dashboard to coordinate your first session.</p>`,
  });
  if (!delivery.success) console.error("Swap start email was not accepted.");
  revalidatePath("/dashboard");
  return swap;
}

/**
 * Lists all swaps for the current user.
 */
export async function listMySwaps() {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error("Not authenticated");

  return prisma.swap.findMany({
    where: {
      OR: [{ teacherId: userId }, { studentId: userId }],
    },
    include: {
      proposal: {
        include: {
          offeredSkills: true,
          neededSkills: true,
        },
      },
      teacher: { select: publicUserFields },
      student: { select: publicUserFields },
      reviews: true,
      messages: {
        select: {
          id: true,
          isRead: true,
          receiverId: true,
        }
      },
    },
    orderBy: { startedAt: "desc" },
  });
}

export async function updateSwapProgress(swapId: string) {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error("Not authenticated");

  const result = await prisma.$transaction(async tx => {
    const participant = { OR: [{ teacherId: userId }, { studentId: userId }] };
    const target = await tx.swap.findFirst({ where: { id: swapId, ...participant }, select: { proposalId: true } });
    if (!target) throw new Error("Swap not found.");
    await lockProposal(tx, target.proposalId);

    const swap = await tx.swap.findFirst({
      where: { id: swapId, ...participant, status: "ACTIVE" },
      include: { proposal: { select: { title: true } } },
    });
    if (!swap) throw new Error("This swap is no longer active.");

    const teacher = swap.teacherId === userId;
    const teacherHasCompleted = teacher ? !swap.teacherHasCompleted : swap.teacherHasCompleted;
    const studentHasCompleted = teacher ? swap.studentHasCompleted : !swap.studentHasCompleted;
    const complete = teacherHasCompleted && studentHasCompleted;
    const updatedSwap = await tx.swap.update({
      where: { id: swapId },
      data: {
        teacherHasCompleted, studentHasCompleted,
        ...(complete ? { status: "COMPLETED" as const, completedAt: new Date() } : {}),
      },
    });
    if (!complete) return { swap: updatedSwap };

    await tx.proposal.update({ where: { id: swap.proposalId }, data: { status: "CLOSED" } });
    const partnerId = teacher ? swap.studentId : swap.teacherId;
    const notification = await tx.notification.create({
      data: {
        userId: partnerId,
        type: "SWAP_COMPLETED",
        message: `Your sync for "${swap.proposal.title}" is now complete.`,
        link: "/dashboard?tab=active-swaps",
      },
      select: { user: { select: { email: true } } },
    });
    return { swap: updatedSwap, email: notification.user.email, title: swap.proposal.title };
  });

  if (result.email) {
    const delivery = await sendEmail({
      to: result.email,
      subject: `Sync Completed: ${result.title}`,
      idempotencyKey: `swap-completed/${swapId}`,
      html: `<p>Your skill exchange for <strong>${escapeEmailHtml(result.title)}</strong> is complete. You can now leave a review.</p>`,
    });
    if (!delivery.success) console.error("Swap completion email was not accepted.");
  }

  revalidatePath("/dashboard");
  return result.swap;
}

export async function cancelSwap(swapId: string) {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error("Not authenticated");

  const result = await prisma.$transaction(async tx => {
    const participant = { OR: [{ teacherId: userId }, { studentId: userId }] };
    const target = await tx.swap.findFirst({ where: { id: swapId, ...participant }, select: { proposalId: true } });
    if (!target) throw new Error("Swap not found.");
    await lockProposal(tx, target.proposalId);

    const active = await tx.swap.updateMany({
      where: { id: swapId, ...participant, status: "ACTIVE" },
      data: { status: "CANCELLED" },
    });
    if (active.count !== 1) throw new Error("This swap is no longer active.");

    const swap = await tx.swap.findUniqueOrThrow({ where: { id: swapId } });
    const proposal = await tx.proposal.update({
      where: { id: swap.proposalId },
      data: { status: "OPEN" },
      select: { title: true },
    });
    const partnerId = swap.teacherId === userId ? swap.studentId : swap.teacherId;
    const notification = await tx.notification.create({
      data: {
        userId: partnerId,
        type: "SWAP_CANCELLED",
        message: `Your sync for "${proposal.title}" was cancelled.`,
        link: "/dashboard?tab=browse",
      },
      select: { user: { select: { email: true } } },
    });
    return { swap, title: proposal.title, recipient: notification.user.email };
  });

  const delivery = await sendEmail({
    to: result.recipient,
    subject: `Sync Cancelled: ${result.title}`,
    idempotencyKey: `swap-cancelled/${swapId}`,
    html: `<p>The sync for <strong>${escapeEmailHtml(result.title)}</strong> was cancelled. You can continue browsing for exchanges.</p>`,
  });
  if (!delivery.success) console.error("Swap cancellation email was not accepted.");

  revalidatePath("/dashboard");
  return result.swap;
}

/**
 * Helper to find an existing active swap between two users.
 * Used for chat context.
 */
export async function findActiveSwapBetweenUsers(otherUserId: string) {
  const currentUserId = await getCurrentUserId();
  if (!currentUserId) return null;

  return prisma.swap.findFirst({
    where: {
      status: "ACTIVE",
      OR: [
        { teacherId: currentUserId, studentId: otherUserId },
        { teacherId: otherUserId, studentId: currentUserId },
      ],
    },
    select: {
      id: true,
    },
  });
}
