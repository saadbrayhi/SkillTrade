BEGIN;

CREATE UNIQUE INDEX "Swap_one_active_per_proposal_idx" ON "Swap"("proposalId") WHERE "status" = 'ACTIVE';
CREATE UNIQUE INDEX "Review_swapId_authorId_key" ON "Review"("swapId", "authorId");

ALTER TABLE "Swap" ADD CONSTRAINT "Swap_distinct_participants_check" CHECK ("teacherId" <> "studentId") NOT VALID;
ALTER TABLE "Review" ADD CONSTRAINT "Review_rating_range_check" CHECK ("rating" BETWEEN 1 AND 5) NOT VALID;

-- SkillTrade uses Supabase for Auth and Prisma for application data. Keep these
-- tables out of direct browser access, including projects with legacy Supabase grants.
REVOKE ALL PRIVILEGES ON TABLE
    "User", "Skill", "UserSkill", "Proposal", "Application", "Swap", "Review",
    "Message", "Notification", "_OfferedSkills", "_ProposalToSkill", "RequestRateLimit"
FROM PUBLIC;

DO $$
DECLARE
    api_role text;
BEGIN
    FOR api_role IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
    LOOP
        EXECUTE format('REVOKE ALL PRIVILEGES ON TABLE
            "User", "Skill", "UserSkill", "Proposal", "Application", "Swap", "Review",
            "Message", "Notification", "_OfferedSkills", "_ProposalToSkill", "RequestRateLimit"
            FROM %I', api_role);
    END LOOP;
END $$;

COMMIT;
