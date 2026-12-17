'use server';

import { prisma } from "@/lib/prisma";
import { getCurrentUserId } from "@/lib/auth";
import { getReputationStats } from "./reviews";
import { unstable_cache, updateTag } from "next/cache";
import { z } from "zod";
import { isSafeProfileAvatar } from "@/lib/chat-attachment";

/* -------------------------------------------------------------------------- */
/*                              CURRENT USER                                  */
/* -------------------------------------------------------------------------- */

export async function getCurrentUserProfile() {
  const userId = await getCurrentUserId();
  if (!userId) return null;

  return prisma.user.findUnique({
    where: { id: userId },
    include: {
      skills: { include: { skill: true } },
      reviewsReceived: true,
      reviewsGiven: true,
    },
  });
}

/* -------------------------------------------------------------------------- */
/*                              PUBLIC PROFILE                                 */
/* -------------------------------------------------------------------------- */

export async function getUserProfile(userId: string) {
  if (!userId) {
    throw new Error("User ID is required");
  }

  const isOwner = (await getCurrentUserId()) === userId;

  // Wrap the expensive data fetching
  const getCachedProfileData = unstable_cache(
    async (id: string) => {
      const user = await prisma.user.findUnique({
        where: { id },
        include: {
          skills: {
            include: { skill: true },
          },

          reviewsReceived: {
            include: {
              author: {
                select: {
                  id: true,
                  name: true,
                  avatarUrl: true,
                }
              },
              swap: {
                include: {
                  teacher: { select: { id: true } },
                  proposal: {
                    include: {
                      offeredSkills: true
                    }
                  },
                },
              },
            },
            orderBy: {
              createdAt: "desc",
            },
          },

          swapsAsTeacher: {
            where: { status: "COMPLETED" },
          },

          swapsAsStudent: {
            where: { status: "COMPLETED" },
          },
        },
      });

      if (!user) return null;

      const reputation = await getReputationStats(id);

      // Calculate endorsements dynamically
      const skillEndorsementMap = new Map<string, number>();

      user.reviewsReceived.forEach((review) => {
        if (review.rating >= 4) {
          if (review.swap.teacher.id === id) {
            review.swap.proposal.offeredSkills.forEach((s) => {
              const skillId = s.id;
              skillEndorsementMap.set(skillId, (skillEndorsementMap.get(skillId) || 0) + 1);
            });
          }
        }
      });

      return {
        id: user.id,
        name: user.name,
        industry: user.industry,
        bio: user.bio,
        avatarUrl: user.avatarUrl,

        skills: user.skills.map((s) => {
          const endorsementCount = skillEndorsementMap.get(s.skillId) || 0;
          return {
            id: s.id,
            skillId: s.skillId,
            name: s.skill.name,
            source: endorsementCount > 0 ? "ENDORSED" : s.source,
            isVisible: s.isVisible,
            endorsementCount,
          };
        }),

        reviewsReceived: user.reviewsReceived.map((review) => ({
          id: review.id,
          rating: review.rating,
          comment: review.comment,
          createdAt: review.createdAt,
          author: review.author,
          swap: {
            id: review.swap.id,
            proposal: {
              title: review.swap.proposal.title,
            }
          }
        })),

        reputation,
      };
    },
    [`user-profile-v2-${userId}`],
    { revalidate: 300, tags: [`profile-${userId}`] } // Cache for 5 minutes
  );

  const [data, privateFields] = await Promise.all([
    getCachedProfileData(userId),
    isOwner
      ? prisma.user.findUnique({ where: { id: userId }, select: { phoneNumber: true } })
      : null,
  ]);

  if (!data) return null;

  return {
    ...data,
    phoneNumber: privateFields?.phoneNumber ?? null,
    skills: isOwner ? data.skills : data.skills.filter(skill => skill.isVisible),
  };
}

/* -------------------------------------------------------------------------- */
/*                              UPSERT PROFILE                                  */
/* -------------------------------------------------------------------------- */

const profileInput = z.object({
  name: z.string().trim().max(120).nullish(),
  industry: z.string().trim().max(120).nullish(),
  bio: z.string().trim().max(3000).nullish(),
  avatarUrl: z.string().refine(value => value === "" || isSafeProfileAvatar(value)).nullish(),
  phoneNumber: z.string().trim().max(32).regex(/^[+0-9 ().-]*$/).nullish(),
});

export async function upsertProfile(input: z.input<typeof profileInput>) {
  const userId = await getCurrentUserId();
  if (!userId) {
    throw new Error("Not authenticated");
  }

  const fields = profileInput.parse(input);
  const profile = await prisma.user.update({
    where: { id: userId },
    data: {
      name: fields.name ?? undefined,
      industry: fields.industry ?? undefined,
      bio: fields.bio ?? undefined,
      avatarUrl: fields.avatarUrl ?? undefined,
      phoneNumber: fields.phoneNumber ?? undefined,
    },
  });

  updateTag(`profile-${userId}`);
  return profile;
}
