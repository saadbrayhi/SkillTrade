import { getCurrentUserId } from "@/lib/auth";
import { notFound } from "next/navigation";
import { getUserProfile } from "@/actions/profile";
import ProfileClientContent from "./client";

export default async function ProfilePage({
    params,
}: {
    params: Promise<{ userId: string }>;
}) {
    const { userId } = await params;
    const [currentUserId, profileData] = await Promise.all([
        getCurrentUserId(),
        getUserProfile(userId),
    ]);

    if (!profileData) notFound();

    return (
        <main className="min-h-screen bg-gradient-to-br from-background via-background to-muted/20 dark:from-background dark:via-background dark:to-muted/10 transition-colors duration-300">
            <ProfileClientContent
                profileData={profileData}
                isOwnProfile={currentUserId === userId}
                currentUserId={currentUserId}
            />
        </main>
    );
}
