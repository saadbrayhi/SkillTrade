import { Prisma } from "@prisma/client";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import { createClient } from "@/lib/supabase";
import { isSafeProfileAvatar } from "@/lib/chat-attachment";

/** Verify the Supabase session and provision the matching Prisma user once per request. */
export const getCurrentUserId = cache(async (): Promise<string | null> => {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user?.email) return null;

  const where = { id: user.id };
  const select = { id: true } as const;
  const existingUser = await prisma.user.findUnique({ where, select });
  if (existingUser) return existingUser.id;

  const { full_name, avatar_url } = user.user_metadata;
  const name = typeof full_name === "string" ? full_name.trim().slice(0, 120).toWellFormed() : "";
  const avatarUrl = typeof avatar_url === "string" && isSafeProfileAvatar(avatar_url) ? avatar_url : null;

  try {
    const newUser = await prisma.user.create({
      data: {
        id: user.id,
        email: user.email,
        name: name || "New User",
        avatarUrl,
      },
      select,
    });
    return newUser.id;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const concurrentUser = await prisma.user.findUnique({ where, select });
      if (concurrentUser) return concurrentUser.id;
    }
    throw error;
  }
});
