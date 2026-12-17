import { listPublicProposals } from "@/actions/proposals";
import { getDashboardUserBasic, getMySentApplications, getMyProposals, getMySwapsAndInteractions, getLeaderboard } from "@/actions/dashboard";
import { getCurrentUserId } from "@/actions/auth";
import DashboardClientContent from "./client";
import { redirect } from "next/navigation";
import { logger } from "@/lib/logger";

import type { Application, LeaderboardEntry, Proposal, Swap } from "@/types/dashboard";

type DashboardSearchParams = {
  tab?: "browse" | "my-proposals" | "active-swaps" | "leaderboard";
  q?: string;
  modality?: string;
};

export default async function DashboardPage({
  searchParams
}: {
  searchParams: Promise<DashboardSearchParams>
}) {
  const params = await searchParams;

  // --- FORMULA 1 MODE: Conditional Fetching ---
  const activeTab = params?.tab || "browse";
  const search = typeof params?.q === "string" ? params.q.slice(0, 256) : "";
  const rawModality = typeof params?.modality === "string" ? params.modality.slice(0, 32) : "";

  // Convert "ALL" or empty to undefined for API filter
  const modalityFilter = rawModality === "ALL" || rawModality === "" ? undefined : rawModality;

  const userId = await getCurrentUserId();
  if (!userId) {
    redirect("/login");
  }

  // Initialize empty containers
  const overview: {
    user: NonNullable<Awaited<ReturnType<typeof getDashboardUserBasic>>>;
    proposals: Proposal[];
    applications: Application[];
    sentApplications: { proposalId: string }[];
    swaps: Swap[];
    leaderboard: LeaderboardEntry[];
  } = {
    // Default minimal user for header
    user: { id: userId, name: "User", avatarUrl: null, industry: null, skills: [] },
    proposals: [],
    applications: [],
    sentApplications: [],
    swaps: [],
    leaderboard: []
  };
  let publicProposals: Proposal[] = [];

  try {
    // 1. ALWAYS needed: User Context (fast)
    const userBasic = await getDashboardUserBasic();
    if (userBasic) overview.user = userBasic;

    const promises: Promise<unknown>[] = [];

    // 2. CONDITIONAL Fetching based on Tab
    // "Browse" -> SentApps (filter), PublicProposals, Leaderboard
    if (activeTab === "browse") {
      promises.push(
        getMySentApplications().then(res => overview.sentApplications = res),
        listPublicProposals({
          search: search || undefined,
          modality: modalityFilter,
          take: 15,
          includeAllStatuses: true,
        }).then(res => publicProposals = res),
        getLeaderboard().then(res => overview.leaderboard = res)
      );
    }

    // "My Proposals" -> My Proposals
    else if (activeTab === "my-proposals") {
      promises.push(
        getMyProposals().then(res => overview.proposals = res)
      );
    }

    // "Active Swaps" -> Swaps + Received Apps
    else if (activeTab === "active-swaps") {
      promises.push(
        getMySwapsAndInteractions().then(res => {
          overview.swaps = res.swaps;
          overview.applications = res.receivedApplications;
        })
      );
    }

    // "Leaderboard" -> Leaderboard
    else if (activeTab === "leaderboard") {
      promises.push(
        getLeaderboard().then(res => overview.leaderboard = res)
      );
    }

    // Execute all needed queries in parallel
    await Promise.all(promises);

  } catch {
    logger.error("Dashboard data could not be loaded.");
    return <div>Error loading dashboard. Please try again.</div>;
  }

  // Filter: Exclude my own proposals AND proposals I've already applied to
  // (Only relevant for Browse tab)
  const proposalById = new Map<string, Proposal>();
  for (const p of publicProposals || []) {
    proposalById.set(p.id, p);
  }
  const allProposals = Array.from(proposalById.values());
  const publicOnlyProposals = allProposals.filter(p => p.ownerId !== userId);

  logger.log(`[Dashboard] Tab: ${activeTab} | ${publicOnlyProposals.length} public items`);

  const myProposals = overview.proposals;

  return (
    <main>
      <DashboardClientContent
        overview={overview}
        myProposals={myProposals}
        publicOnlyProposals={publicOnlyProposals}
        search={search}
        rawModality={rawModality}
        activeTab={activeTab}
        swaps={overview.swaps}
        applications={overview.applications}
      />
    </main>
  );
}