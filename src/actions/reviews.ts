'use server';

import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { cache } from "react";
import { unstable_cache, revalidatePath } from "next/cache";

export async function createReview(input: {
  swapId: string;
  rating: number;
  comment?: string;
}) {
  const userId = await getCurrentUserId();
  if (!userId) throw new Error("Not authenticated");

  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
    throw new Error("Rating must be a whole number from 1 to 5");
  }
  if (input.comment !== undefined && (typeof input.comment !== "string" || input.comment.length > 5000)) {
    throw new Error("Review comment is too long");
  }

  const review = await prisma.$transaction(async tx => {
    const swap = await tx.swap.findFirst({
      where: { id: input.swapId, OR: [{ teacherId: userId }, { studentId: userId }] },
      select: {
        status: true, teacherId: true, studentId: true,
        proposal: { select: { offeredSkills: { select: { id: true } } } },
      },
    });
    if (!swap || swap.status !== "COMPLETED") throw new Error("Completed swap not found");

    const existing = await tx.review.findUnique({
      where: { swapId_authorId: { swapId: input.swapId, authorId: userId } },
    });
    if (existing) throw new Error("You have already reviewed this swap");

    const isStudent = swap.studentId === userId;
    const receiverId = isStudent ? swap.teacherId : swap.studentId;
    const review = await tx.review.create({
      data: { swapId: input.swapId, authorId: userId, receiverId, rating: input.rating, comment: input.comment },
    });
    if (isStudent && input.rating >= 4) {
      await tx.userSkill.updateMany({
        where: { userId: receiverId, skillId: { in: swap.proposal.offeredSkills.map(skill => skill.id) } },
        data: { endorsementCount: { increment: 1 }, source: "ENDORSED" },
      });
    }
    return review;
  });

  revalidatePath('/');
  return review;
}

const getCachedPublicReviewsV3 = unstable_cache(
  async (limit: number) => {
    return prisma.review.findMany({
      select: {
        id: true,
        rating: true,
        comment: true,
        createdAt: true,
        author: {
          select: {
            id: true,
            name: true,
            avatarUrl: true
          }
        },
        swap: {
          select: {
            id: true,
            proposal: {
              select: {
                title: true
              }
            }
          }
        },
      },
      orderBy: { createdAt: "desc" },
      take: limit,
    });
  },
  ['v3-public-reviews'],
  { tags: ['reviews-public'], revalidate: 3600 }
);

export async function getPublicReviews(limit = 6) {
  if (!Number.isInteger(limit) || limit < 1) return [];
  return getCachedPublicReviewsV3(Math.min(limit, 50));
}


export type ReputationStats = {
  completedSwaps: number;
  totalReviews: number;
  positiveReviews: number;
  averageRating: number;
  totalEndorsements: number;
  reputationPoints: number;
  level: number;
  title: string;
  color: string;
  battingAverage: number;
};

function calculateReputation(
  completedSwaps: number,
  totalReviews: number,
  positiveReviews: number,
  totalRating: number,
  endorsements: number,
): ReputationStats {
  const averageRating = totalReviews > 0 ? Number((totalRating / totalReviews).toFixed(1)) : 0;

  // Creative Reputation Logic
  // Points: Completed Swap (10) + Positive Review (5) + Endorsement (3)
  const basePoints = (completedSwaps * 10) + (positiveReviews * 5) + (endorsements * 3);
  const reputationPoints = Math.floor(basePoints * (1 + (averageRating / 5)));

  let level = 1;
  let title = "Newcomer";
  let color = "text-slate-400";

  if (reputationPoints >= 1000) {
    level = 5;
    title = "Skill Legend";
    color = "text-amber-400";
  } else if (reputationPoints >= 400) {
    level = 4;
    title = "Master Mentor";
    color = "text-purple-400";
  } else if (reputationPoints >= 150) {
    level = 3;
    title = "Swap Pro";
    color = "text-sky-400";
  } else if (reputationPoints >= 50) {
    level = 2;
    title = "Rising Talent";
    color = "text-emerald-400";
  }

  return {
    completedSwaps,
    totalReviews,
    positiveReviews,
    averageRating,
    totalEndorsements: endorsements,
    reputationPoints,
    level,
    title,
    color,
    battingAverage:
      totalReviews === 0 ? 0 : Number((positiveReviews / totalReviews).toFixed(2)),
  };
}

export const getReputationStats = cache(async (userId: string): Promise<ReputationStats> => {
  const completedSwaps = await prisma.swap.count({
    where: {
      OR: [{ teacherId: userId }, { studentId: userId }],
      status: "COMPLETED",
    },
  });

  const reviews = await prisma.review.findMany({
    where: { receiverId: userId },
    select: { rating: true }
  });

  const endorsements = await prisma.userSkill.count({
    where: {
      userId,
      source: "ENDORSED"
    }
  });

  return calculateReputation(
    completedSwaps,
    reviews.length,
    reviews.filter(review => review.rating >= 4).length,
    reviews.reduce((sum, review) => sum + review.rating, 0),
    endorsements,
  );
});

export const getBatchReputationStats = cache(async (userIds: string[]): Promise<Record<string, ReputationStats>> => {
  if (userIds.length === 0) return {};

  const uniqueUserIds = [...new Set(userIds)];

  const [swapsAsTeacher, swapsAsStudent, reviewAggregates, endorsementCounts, positiveReviewCounts] = await Promise.all([
    prisma.swap.groupBy({
      by: ["teacherId"],
      where: { teacherId: { in: uniqueUserIds }, status: "COMPLETED" },
      _count: { _all: true },
    }),
    prisma.swap.groupBy({
      by: ["studentId"],
      where: { studentId: { in: uniqueUserIds }, status: "COMPLETED" },
      _count: { _all: true },
    }),
    prisma.review.groupBy({
      by: ["receiverId"],
      where: { receiverId: { in: uniqueUserIds } },
      _count: { _all: true },
      _sum: { rating: true },
    }),
    prisma.userSkill.groupBy({
      by: ["userId"],
      where: { userId: { in: uniqueUserIds }, source: "ENDORSED" },
      _count: { _all: true },
    }),
    prisma.review.groupBy({
      by: ["receiverId"],
      where: { receiverId: { in: uniqueUserIds }, rating: { gte: 4 } },
      _count: { _all: true },
    }),
  ]);

  const teacherCounts = new Map(swapsAsTeacher.map(group => [group.teacherId, group._count._all]));
  const studentCounts = new Map(swapsAsStudent.map(group => [group.studentId, group._count._all]));
  const reviews = new Map(reviewAggregates.map(group => [group.receiverId, group]));
  const endorsements = new Map(endorsementCounts.map(group => [group.userId, group._count._all]));
  const positives = new Map(positiveReviewCounts.map(group => [group.receiverId, group._count._all]));

  return Object.fromEntries(uniqueUserIds.map(userId => {
    const review = reviews.get(userId);
    const completedSwaps = (teacherCounts.get(userId) ?? 0) + (studentCounts.get(userId) ?? 0);
    return [userId, calculateReputation(
      completedSwaps,
      review?._count._all ?? 0,
      positives.get(userId) ?? 0,
      review?._sum.rating ?? 0,
      endorsements.get(userId) ?? 0,
    )];
  }));
});
