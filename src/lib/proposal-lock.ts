import type { prisma } from "@/lib/prisma";

/** Take this lock before changing a proposal's applications or swap state. */
export async function lockProposal(tx: Pick<typeof prisma, "$queryRaw">, proposalId: string) {
    await tx.$queryRaw`SELECT "id" FROM "Proposal" WHERE "id" = ${proposalId} FOR UPDATE`;
}
