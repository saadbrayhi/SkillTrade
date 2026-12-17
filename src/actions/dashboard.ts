'use server';

import { prisma, publicUserFields } from "@/lib/prisma";
import { getCurrentUserId } from "@/actions/auth";
import { getBatchReputationStats } from "./reviews";
import { unstable_cache } from "next/cache";

/* -------------------------------------------------------------------------- */
/*                          GRANULAR DATA FETCHING                            */
/*       "Formula 1" Speed: Only fetch what you need for the active tab       */
/* -------------------------------------------------------------------------- */

export async function getDashboardUserBasic() {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error("Not authenticated");

  return prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      avatarUrl: true,
      industry: true,
      skills: {
        select: {
          id: true,
          skill: { select: { name: true, id: true } }
        }
      }, // Needed for PostModal
    }
  });
}

// For "Browse" tab: We need to know what I've applied to, so we can filter them out
export async function getMySentApplications() {
  const userId = await getCurrentUserId();
  if (!userId) return [];

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      applications: { select: { proposalId: true } }
    }
  });

  return user?.applications || [];
}

// For "My Proposals" tab
export async function getMyProposals() {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error("Not authenticated");

  return prisma.proposal.findMany({
    where: { ownerId: userId },
    include: {
      offeredSkills: true,
      neededSkills: true,
      applications: {
        include: {
          applicant: {
            select: {
              ...publicUserFields,
              skills: { where: { isVisible: true }, include: { skill: true } }
            }
          }
        },
        orderBy: { createdAt: "desc" }
      },
      _count: { select: { applications: true, swaps: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

// For "Active Swaps" tab
export async function getMySwapsAndInteractions() {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error("Not authenticated");

  const swaps = await prisma.swap.findMany({
    where: { OR: [{ teacherId: userId }, { studentId: userId }] },
    include: {
      proposal: { include: { offeredSkills: true, neededSkills: true } },
      teacher: { select: publicUserFields },
      student: { select: publicUserFields },
      reviews: { select: { authorId: true } },
      _count: { select: { messages: { where: { receiverId: userId, isRead: false } } } },
    },
    orderBy: [{ startedAt: "desc" }, { id: "desc" }],
    take: 20,
  });

  const receivedApplications = await prisma.application.findMany({
    where: { proposal: { ownerId: userId }, status: "PENDING" },
    include: {
      proposal: { include: { neededSkills: true, offeredSkills: true } },
      applicant: {
        select: {
          ...publicUserFields,
          skills: { where: { isVisible: true }, include: { skill: true } },
        },
      },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: 20,
  });

  return { swaps, receivedApplications };
}

const getCachedLeaderboardV5 = unstable_cache(
  async () => {
    // Fetch users who have completed swaps or received reviews
    return prisma.user.findMany({
      take: 50,
      select: {
        id: true,
        name: true,
        // avatarUrl EXCLUDED to avoid Base64 bloat
        industry: true,
      }
    });
  },
  ['v5-dashboard-leaderboard'],
  { revalidate: 60, tags: ['leaderboard'] }
);

export async function getLeaderboard() {
  const users = await getCachedLeaderboardV5();
  const userIds = users.map(u => u.id);

  const [statsMap, userAvatars] = await Promise.all([
    getBatchReputationStats(userIds),
    prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, avatarUrl: true }
    })
  ]);

  const avatarMap = Object.fromEntries(userAvatars.map(u => [u.id, u.avatarUrl]));

  return users.map(user => ({
    ...user,
    name: user.name || "Community member",
    reputation: statsMap[user.id],
    avatarUrl: avatarMap[user.id]
  })).sort((a, b) => (b.reputation?.reputationPoints || 0) - (a.reputation?.reputationPoints || 0))
    .slice(0, 10); // Return top 10
}