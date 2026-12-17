import { type Prisma, PrismaClient } from "@prisma/client";

const createPrismaClient = () => {
  const basePrisma = new PrismaClient({
    datasources: {
      db: {
        url: process.env.DATABASE_URL,
      },
    },
  });

  return basePrisma.$extends({
    query: {
      $allModels: {
        async $allOperations({ operation, args, query }) {
          const MAX_RETRIES = 5;
          let lastError;

          for (let i = 0; i < MAX_RETRIES; i++) {
            try {
              return await query(args);
            } catch (error) {
              lastError = error;
              const code = error instanceof Error && "code" in error ? error.code : undefined;
              const message = error instanceof Error ? error.message.toLowerCase() : "";
              const unavailable = code === "P1001" || code === "P2024";
              const disconnected = code === "P1017" || /connectionreset|forcibly closed|socket|10054/.test(message);
              const isRead = operation.startsWith("find") || ["aggregate", "count", "groupBy"].includes(operation);

              if ((unavailable || (isRead && disconnected)) && i < MAX_RETRIES - 1) {
                const delay = 300 * Math.pow(2, i);
                await new Promise(resolve => setTimeout(resolve, delay));
                continue;
              }
              throw error;
            }
          }
          throw lastError;
        },
      },
    },
  });
};

// Reuse the extended client across development hot reloads.
const globalForPrisma = globalThis as typeof globalThis & {
  prisma?: ReturnType<typeof createPrismaClient>;
};

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

export const publicUserFields = {
  id: true,
  name: true,
  avatarUrl: true,
  industry: true,
  bio: true,
} satisfies Prisma.UserSelect;
