"use server";

import { z } from "zod";
import { revalidatePath, updateTag } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { lockProposal } from "@/lib/proposal-lock";

const skillsInput = z.string().max(500).transform(value =>
    [...new Set(value.split(",").map(name => name.trim()).filter(Boolean))].sort()
).pipe(z.array(z.string().min(1).max(80)).min(1).max(10));

const proposalInput = z.object({
    title: z.string().trim().min(5).max(100),
    description: z.string().trim().min(10).max(1000),
    modality: z.enum(["Remote", "In-Person"]),
    offeredSkillNames: skillsInput,
    neededSkillNames: skillsInput,
    imageUrl: z.url({ protocol: /^https$/ }).max(2048).optional().or(z.literal("")),
});
type ProposalFormData = z.input<typeof proposalInput>;

async function proposalData(tx: Pick<typeof prisma, "skill">, input: z.output<typeof proposalInput>) {
    const names = [...new Set([...input.offeredSkillNames, ...input.neededSkillNames])].sort();
    await tx.skill.createMany({ data: names.map(name => ({ name })), skipDuplicates: true });
    return {
        title: input.title,
        description: input.description,
        modality: input.modality === "Remote" ? "REMOTE" : "IN_PERSON",
        imageUrl: input.imageUrl || null,
        offered: input.offeredSkillNames.map(name => ({ name })),
        needed: input.neededSkillNames.map(name => ({ name })),
    };
}

function refreshProposals() {
    updateTag("proposals-public");
    revalidatePath("/dashboard");
    revalidatePath("/");
}

export async function createProposal(formData: ProposalFormData, options: { revalidate: boolean } = { revalidate: true }) {
    const userId = await getCurrentUserId();
    if (!userId) return { success: false, message: "You must be logged in to post a proposal." };

    const input = proposalInput.safeParse(formData);
    if (!input.success) {
        return { success: false, errors: input.error.flatten().fieldErrors, message: "Validation failed." };
    }

    try {
        const proposal = await prisma.$transaction(async tx => {
            const { offered, needed, ...fields } = await proposalData(tx, input.data);
            return tx.proposal.create({
                data: {
                    ...fields, ownerId: userId,
                    offeredSkills: { connect: offered },
                    neededSkills: { connect: needed },
                },
            });
        });

        if (options.revalidate) refreshProposals();
        return { success: true, proposalId: proposal.id, message: "Proposal posted successfully!" };
    } catch {
        console.error("Proposal creation failed.");
        return { success: false, message: "Failed to create proposal due to an unexpected server error." };
    }
}

export async function updateProposal(proposalId: string, formData: ProposalFormData) {
    const userId = await getCurrentUserId();
    if (!userId) return { success: false, message: "Not authenticated" };

    const input = proposalInput.safeParse(formData);
    if (!input.success) {
        return { success: false, errors: input.error.flatten().fieldErrors, message: "Validation failed." };
    }

    try {
        const updated = await prisma.$transaction(async tx => {
            await lockProposal(tx, proposalId);
            const proposal = await tx.proposal.findFirst({
                where: { id: proposalId, ownerId: userId, status: "OPEN" },
                select: { id: true },
            });
            if (!proposal) return false;
            const { offered, needed, ...fields } = await proposalData(tx, input.data);
            await tx.proposal.update({
                where: { id: proposalId },
                data: {
                    ...fields,
                    offeredSkills: { set: offered },
                    neededSkills: { set: needed },
                },
            });
            return true;
        });

        if (!updated) return { success: false, message: "Only open proposals you own can be edited." };
        refreshProposals();
        return { success: true, message: "Proposal updated successfully!" };
    } catch {
        console.error("Proposal update failed.");
        return { success: false, message: "Failed to update proposal." };
    }
}

export async function deleteProposal(proposalId: string) {
    const userId = await getCurrentUserId();
    if (!userId) return { success: false, message: "Not authenticated" };

    try {
        const result = await prisma.$transaction(async tx => {
            await lockProposal(tx, proposalId);
            return tx.proposal.deleteMany({
                where: { id: proposalId, ownerId: userId, swaps: { none: {} } },
            });
        });

        if (result.count !== 1) {
            return { success: false, message: "You can only delete proposals you own without swap history." };
        }
        refreshProposals();
        return { success: true, message: "Proposal deleted successfully!" };
    } catch {
        console.error("Proposal deletion failed.");
        return { success: false, message: "Failed to delete proposal." };
    }
}
