import type { Metadata } from "next";

import Footer from "@/components/landing/Footer";
import Navbar from "@/components/landing/Navbar";
import SearchSection from "@/components/features/search/SearchSection";
import { getCurrentUserId } from "@/lib/auth";

export const metadata: Metadata = { alternates: { canonical: "/browse" } };

export default async function BrowsePage() {
  const userId = await getCurrentUserId();

  return (
    <div className="min-h-screen flex flex-col font-sans bg-[#071a2a] text-white">
      <Navbar userId={userId} />
      <main className="flex-grow pt-28 sm:pt-32">
        <SearchSection />
      </main>
      <Footer />
    </div>
  );
}