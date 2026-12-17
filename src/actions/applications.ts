"use server";

import { prisma, publicUserFields } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { escapeEmailHtml, sendEmail } from "@/lib/email";
import { lockProposal } from "@/lib/proposal-lock";
import { z } from "zod";

const applicationInput = z.object({
  proposalId: z.string().min(1).max(128),
  pitchMessage: z.string().trim().min(1).max(5000),
});

export async function createApplication(input: z.input<typeof applicationInput>) {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error("Not authenticated");
  const { proposalId, pitchMessage } = applicationInput.parse(input);

  const { application, proposal } = await prisma.$transaction(async tx => {
    await lockProposal(tx, proposalId);
    const proposal = await tx.proposal.findUnique({
      where: { id: proposalId },
      select: { title: true, ownerId: true, status: true, owner: { select: { email: true } } },
    });
    if (!proposal || proposal.status !== "OPEN") throw new Error("This proposal is no longer open.");
    if (proposal.ownerId === userId) throw new Error("You cannot apply to your own proposal.");

    const existing = await tx.application.findUnique({
      where: { proposalId_applicantId: { proposalId, applicantId: userId } },
      select: { id: true },
    });
    if (existing) throw new Error("You have already applied to this proposal.");

    const application = await tx.application.create({
      data: { proposalId, applicantId: userId, pitchMessage },
    });
    await tx.notification.create({
      data: {
        userId: proposal.ownerId,
        type: "APPLICATION_RECEIVED",
        message: `New application for "${proposal.title}"`,
        link: "/dashboard?tab=active-swaps",
      },
    });
    return { application, proposal };
  });

  const delivery = await sendEmail({
    to: proposal.owner.email,
    subject: `New Application: ${proposal.title}`,
    idempotencyKey: `application-received/${application.id}`,
    html: `<h2>New application for ${escapeEmailHtml(proposal.title)}</h2>
      <p style="white-space: pre-wrap">${escapeEmailHtml(pitchMessage)}</p>
      <p>Open your dashboard to review the application.</p>`,
    text: `New application for ${proposal.title}:

${pitchMessage}`,
  });
  if (!delivery.success) console.error("Application email was not accepted. The unread reminder remains eligible.");
  return application;
}

export async function listApplicationsForProposal(proposalId: string) {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error("Not authenticated");

  const proposal = await prisma.proposal.findUnique({
    where: { id: proposalId },
  });

  if (!proposal || proposal.ownerId !== userId) {
    throw new Error("Not authorized to view applications");
  }

  return prisma.application.findMany({
    where: { proposalId },
    include: { applicant: { select: publicUserFields } },
    orderBy: { createdAt: "desc" },
  });
}

export async function listMyApplications() {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error("Not authenticated");

  return prisma.application.findMany({
    where: { applicantId: userId },
    include: {
      proposal: {
        include: {
          owner: { select: publicUserFields },
          offeredSkills: true,
          neededSkills: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

const rejectionInput = z.object({
  applicationId: z.string().min(1).max(128),
  status: z.literal("REJECTED"),
});

export async function updateApplicationStatus(input: z.input<typeof rejectionInput>) {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error("Not authenticated");
  const { applicationId } = rejectionInput.parse(input);

  const { application, changed } = await prisma.$transaction(async tx => {
    const application = await tx.application.findFirst({
      where: { id: applicationId, proposal: { ownerId: userId } },
      include: { proposal: { select: { title: true } }, applicant: { select: { email: true } } },
    });
    if (!application) throw new Error("Application not found.");

    await lockProposal(tx, application.proposalId);
    const updated = await tx.application.updateMany({
      where: { id: applicationId, status: "PENDING", proposal: { ownerId: userId, status: "OPEN" } },
      data: { status: "REJECTED" },
    });
    if (updated.count === 1) {
      await tx.notification.create({
        data: {
          userId: application.applicantId,
          type: "APPLICATION_REJECTED",
          message: `Your application for "${application.proposal.title}" was rejected`,
          link: "/dashboard?tab=browse",
        },
      });
    }
    return { application, changed: updated.count === 1 };
  });

  if (!changed) return { changed: false };

  const delivery = await sendEmail({
    to: application.applicant.email,
    subject: `Application Rejected: ${application.proposal.title}`,
    idempotencyKey: `application-rejected/${applicationId}`,
    html: `<p>Your application for <strong>${escapeEmailHtml(application.proposal.title)}</strong> was rejected.</p>`,
  });
  if (!delivery.success) console.error("Application decision email was not accepted.");
  return { changed: true };
}
