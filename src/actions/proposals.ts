'use server';

import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { unstable_cache } from "next/cache";
import { z } from "zod";
import { getBatchReputationStats } from "./reviews";

const proposalQuery = z.object({
  wantSkillIds: z.array(z.string().max(64)).max(100).optional(),
  haveSkillIds: z.array(z.string().max(64)).max(100).optional(),
  modality: z.string().max(32).nullish(),
  search: z.string().max(256).optional(),
  take: z.number().int().min(1).max(1000).default(25),
  skip: z.number().int().min(0).max(100_000).default(0),
  includeAllStatuses: z.boolean().default(false),
  dateRange: z.string().max(20).optional(),
});

const getCachedPublicProposals = unstable_cache(
  async (params: z.output<typeof proposalQuery>) => {
    const {
      wantSkillIds,
      haveSkillIds,
      modality,
      search,
      take,
      skip,
      includeAllStatuses,
      dateRange,
    } = params;

    const dateFilter = dateRange ? {
      createdAt: {
        gte: dateRange === 'today' ? new Date(Date.now() - 86400000) :
          dateRange === 'week' ? new Date(Date.now() - 604800000) :
            dateRange === 'month' ? new Date(Date.now() - 2592000000) : undefined
      }
    } : {};

    const searchFilter = search ? {
      OR: [
        { title: { contains: search, mode: "insensitive" as const } },
        { owner: { name: { contains: search, mode: "insensitive" as const } } },
      ],
    } : {};

    return prisma.proposal.findMany({
      where: {
        status: includeAllStatuses ? undefined : "OPEN",
        modality: modality ?? undefined,
        ...searchFilter,
        ...(dateFilter.createdAt?.gte ? dateFilter : {}),
        AND: [
          wantSkillIds?.length ? { neededSkills: { some: { id: { in: wantSkillIds } } } } : {},
          haveSkillIds?.length ? { offeredSkills: { some: { id: { in: haveSkillIds } } } } : {},
        ],
      },
      select: {
        id: true,
        title: true,
        description: true,
        modality: true,
        status: true,
        imageUrl: true,
        createdAt: true,
        ownerId: true,
        owner: {
          select: {
            id: true,
            name: true,
            // avatarUrl EXCLUDED to stay under Next.js 2MB cache limit (prevents payload bloat)
            industry: true,
          }
        },
        offeredSkills: { select: { id: true, name: true } },
        neededSkills: { select: { id: true, name: true } },
        _count: { select: { applications: true, swaps: true } },
      },
      orderBy: { createdAt: "desc" },
      take,
      skip,
    });
  },
  ['public-proposals-v6'],
  { tags: ['proposals-public'], revalidate: 3600 }
);

export async function listPublicProposals(params: z.input<typeof proposalQuery> = {}) {
  const query = proposalQuery.safeParse(params);
  if (!query.success) return [];

  const proposals = await getCachedPublicProposals(query.data);

  // Batch fetch reputation AND avatars efficiently outside of cache
  const ownerIds = [...new Set(proposals.map(p => p.ownerId))];

  const [reputationMap, ownersWithAvatars] = await Promise.all([
    getBatchReputationStats(ownerIds),
    prisma.user.findMany({
      where: { id: { in: ownerIds } },
      select: { id: true, avatarUrl: true }
    })
  ]);

  const avatarMap = Object.fromEntries(ownersWithAvatars.map(u => [u.id, u.avatarUrl]));

  return proposals.map(p => ({
    ...p,
    owner: {
      ...p.owner,
      reputation: reputationMap[p.ownerId],
      avatarUrl: avatarMap[p.ownerId]
    },
  }));
}

export async function listMyProposals() {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error("Not authenticated");

  return prisma.proposal.findMany({
    where: { ownerId: userId },
    include: {
      offeredSkills: true,
      neededSkills: true,
      _count: {
        select: {
          applications: true,
          swaps: true,
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}
