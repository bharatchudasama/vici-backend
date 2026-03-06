import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service.js';
import { MatchProfileBuilderService } from './match-profile-builder.service.js';
import {
  ALL_ARCHETYPES,
  type UserArchetype,
} from './interfaces/seed-archetypes.js';

/**
 * SeedService
 *
 * Creates 30 test archetype users (20 mentors + 10 seekers) for manual
 * match testing. Each user gets:
 *   - auth.users entry (via Supabase Admin API)
 *   - users table row
 *   - public_profiles row (display_name, bio)
 *   - Goals with phases + milestones (completed status for mentors, active for seekers)
 *   - user_skill_levels rows
 *   - match_profiles row (via rebuildProfile)
 *   - ~50 auto-posts spread across archetypes
 *
 * Idempotent: skips users whose email already exists in auth.users.
 */
@Injectable()
export class SeedService {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly profileBuilder: MatchProfileBuilderService,
  ) {}

  async seedTestUsers(): Promise<{
    created: number;
    skipped: number;
    errors: string[];
    cohorts_seeded: number;
  }> {
    let created = 0;
    let skipped = 0;
    const errors: string[] = [];

    for (const archetype of ALL_ARCHETYPES) {
      try {
        const result = await this.createArchetypeUser(archetype);
        if (result === 'skipped') {
          skipped++;
        } else {
          created++;
        }
      } catch (err) {
        const msg = `Failed to seed ${archetype.email}: ${String(err)}`;
        this.logger.error(msg);
        errors.push(msg);
      }
    }

    // Seed cohorts after all users are created
    const cohortsSeeded = await this.seedCohorts();

    this.logger.log(
      `Seed complete: created=${created}, skipped=${skipped}, errors=${errors.length}, cohorts=${cohortsSeeded}`,
    );
    return { created, skipped, errors, cohorts_seeded: cohortsSeeded };
  }

  /**
   * Creates 8 system cohorts with seed archetype users as members.
   * Idempotent: skips cohorts whose name already exists.
   */
  private async seedCohorts(): Promise<number> {
    const SEED_COHORTS = [
      {
        name: 'JEE 2026 Preparation',
        purpose:
          'Crack JEE Advanced & Mains 2026 together. Physics, Chemistry, Math — all topics covered.',
        domain: 'EXAM_PREP',
        join_mode: 'open',
        member_domains: ['EXAM_PREP'],
        messages: [
          "Welcome everyone! Let's crack JEE 2026 together 💪",
          'Just finished Irodov problems set — electrostatics chapter is done!',
          'Anyone else using PW for physics? The HC Verma solutions playlist is gold.',
          "Mock test this Sunday 10am — who's in?",
          'Chemistry organic reactions study group at 9pm today in Discord',
          'Binomial theorem shortcut: write it down once a day for 7 days, it sticks.',
          'AIR target: under 500. Lets go 🎯',
        ],
      },
      {
        name: 'ML Research Community',
        purpose:
          'Research papers, implementations, NeurIPS/ICML discussion, and academic job hunting.',
        domain: 'ACADEMIA',
        join_mode: 'open',
        member_domains: ['ACADEMIA', 'ENGINEERING'],
        messages: [
          'Paper of the week: "Attention Is All You Need" — still the most cited paper in DL history.',
          'Anyone working on RL for robotics? Looking for collaborators.',
          'NeurIPS 2026 deadline in 8 weeks. Who is submitting?',
          'Shared my transformer implementation on GitHub — feedback welcome.',
          'Reading group Thursday 7pm: "Scaling Laws for Neural Language Models"',
          'Reminder: arXiv daily digest at 8am in #papers channel.',
        ],
      },
      {
        name: 'Indie Founders & Builders',
        purpose:
          "Build in public, get early users, share what's working, and navigate the founder journey together.",
        domain: 'ENTREPRENEURSHIP',
        join_mode: 'open',
        member_domains: ['ENTREPRENEURSHIP', 'CAREER'],
        messages: [
          'Just hit ₹50k MRR on my SaaS! 6 months of grinding paid off.',
          'Cold email template that got me 23% reply rate — happy to share if anyone wants it.',
          'Who else is building with AI? The barrier to prototype has never been lower.',
          "Launching on Product Hunt next week — who will support? I'll return the favor.",
          'PSA: Stripe fees in India are brutal. Paddle or Lemon Squeezy worth it for B2B.',
          'YC application tips thread — drop your learnings below 👇',
          'Co-founder speed dating event this Friday — DM to join!',
        ],
      },
      {
        name: 'Marathon & Running',
        purpose:
          'Training logs, race tips, injury prevention, and motivation for runners at every level.',
        domain: 'FITNESS',
        join_mode: 'open',
        member_domains: ['FITNESS'],
        messages: [
          'Morning run done: 12km at 5:48/km. Felt strong after the taper week.',
          'Tata Mumbai Marathon registration is open — who is signing up?',
          'Long run tip: fuel every 45 min with gels, do NOT wait until you are depleted.',
          'Anyone else struggling with IT band issues? Foam rolling + lateral lunges saved me.',
          'Weekly mileage check-in: what did everyone hit this week?',
          'Nike Vaporfly vs ASICS Metaspeed — honest review thread below.',
        ],
      },
      {
        name: 'GRE & Grad School Prep',
        purpose:
          'GRE verbal/quant strategy, SOP writing, recommendation letters, and admit decisions.',
        domain: 'EXAM_PREP',
        join_mode: 'open',
        member_domains: ['EXAM_PREP', 'ACADEMIA'],
        messages: [
          'Scored 168Q 162V on GRE. Happy to help with quant strategy.',
          'SOP workshop this weekend — share your drafts in #sop-feedback channel.',
          'V2 of my email template for professor cold outreach — super important for research admits.',
          'Magoosh vs Manhattan Prep — what worked best for you?',
          'Rolling admits: apply by December for best chances at funded spots.',
        ],
      },
      {
        name: 'NEET 2026 Biology',
        purpose:
          'NCERT deep dives, PYQ analysis, botany & zoology breakdowns for NEET 2026.',
        domain: 'EXAM_PREP',
        join_mode: 'open',
        member_domains: ['EXAM_PREP'],
        messages: [
          'Botany NCERT chapter 1-5 revision notes shared in #resources.',
          'Human physiology is the highest weightage chapter — do NOT skip it.',
          'Daily PYQ target: 30 questions minimum. Consistency > intensity.',
          'Anyone else using Aakash test series? The level 3 papers are brutally good.',
        ],
      },
      {
        name: 'Tech Interview Prep',
        purpose:
          'LeetCode strategy, system design mock interviews, FAANG and startup interview prep.',
        domain: 'CAREER',
        join_mode: 'open',
        member_domains: ['CAREER', 'ENGINEERING'],
        messages: [
          'Just got Google offer after 4 months of prep. AMA!',
          'Mock interview Saturday 11am — need 2 more people for system design round.',
          'Blind 75 is still the best structured list. Do it 3x for confidence.',
          'System design primer updated with Kafka patterns — link in pinned message.',
          'Negotiation tip: NEVER give a number first. Let them anchor.',
          'Weekly goal: 1 easy + 2 medium + 1 hard LeetCode per day.',
        ],
      },
      {
        name: 'Writers & Authors',
        purpose:
          'Fiction, non-fiction, newsletters, and creative writing — craft development and accountability.',
        domain: 'CREATIVE',
        join_mode: 'open',
        member_domains: ['CREATIVE'],
        messages: [
          'Shared chapter 3 of my debut novel in #critique — would love honest feedback.',
          'Daily writing target: 500 words. Bad days too. Especially bad days.',
          'The war of art by Steven Pressfield — mandatory reading for every creative here.',
          'Newsletter milestone: 1,000 subscribers! Thank you all for early support.',
          'Writing sprint tonight 8-10pm — who is joining?',
        ],
      },
    ];

    let cohortsCreated = 0;

    for (const spec of SEED_COHORTS) {
      try {
        // Idempotency: skip if cohort with this name already exists
        const { data: existing } = await this.supabase.admin
          .from('cohorts')
          .select('cohort_id')
          .eq('name', spec.name)
          .maybeSingle();

        if (existing) {
          this.logger.debug(`Cohort "${spec.name}" already exists — skipping`);
          continue;
        }

        // Find seed users in the member domains to act as cohort members
        const { data: matchProfiles } = await this.supabase.admin
          .from('match_profiles')
          .select('user_id, completed_goal_domains, active_goal_domain')
          .limit(50);

        const domainUsers = (
          (matchProfiles ?? []) as Array<{
            user_id: string;
            completed_goal_domains: string[];
            active_goal_domain: string | null;
          }>
        )
          .filter((mp) =>
            spec.member_domains.some(
              (d) =>
                (mp.completed_goal_domains ?? []).includes(d) ||
                mp.active_goal_domain === d,
            ),
          )
          .map((mp) => mp.user_id)
          .slice(0, 12); // cap at 12 seed members per cohort

        if (domainUsers.length === 0) {
          this.logger.warn(
            `No seed users found for cohort "${spec.name}" — skipping`,
          );
          continue;
        }

        // Creator = first user in the list
        const [creatorId, ...restMembers] = domainUsers;

        // Create cohort
        const { data: cohort, error: cohortErr } = await this.supabase.admin
          .from('cohorts')
          .insert({
            name: spec.name,
            purpose: spec.purpose,
            domain: spec.domain,
            join_mode: spec.join_mode,
            is_private: false,
            created_by: creatorId,
          })
          .select()
          .single();

        if (cohortErr || !cohort) {
          this.logger.error(
            `Cohort insert failed for "${spec.name}": ${cohortErr?.message}`,
          );
          continue;
        }

        const cohortId = (cohort as { cohort_id: string }).cohort_id;

        // Add creator as admin
        await this.supabase.admin.from('cohort_members').insert({
          cohort_id: cohortId,
          user_id: creatorId,
          role: 'admin',
          status: 'active',
        });

        // Add rest as members
        if (restMembers.length > 0) {
          await this.supabase.admin.from('cohort_members').insert(
            restMembers.map((uid) => ({
              cohort_id: cohortId,
              user_id: uid,
              role: 'member',
              status: 'active',
            })),
          );
        }

        // Post seed messages — spread across domain users
        const allMemberIds = domainUsers;
        const msgInserts = spec.messages.map((content, idx) => ({
          cohort_id: cohortId,
          user_id: allMemberIds[idx % allMemberIds.length],
          content,
          is_system: false,
          created_at: new Date(
            Date.now() - (spec.messages.length - idx) * 3600 * 1000,
          ).toISOString(),
        }));

        await this.supabase.admin.from('cohort_messages').insert(msgInserts);

        this.logger.log(
          `Seeded cohort "${spec.name}" — ${allMemberIds.length} members, ${spec.messages.length} messages`,
        );
        cohortsCreated++;
      } catch (err) {
        this.logger.error(
          `Failed to seed cohort "${spec.name}": ${String(err)}`,
        );
      }
    }

    return cohortsCreated;
  }

  private async createArchetypeUser(
    archetype: UserArchetype,
  ): Promise<'created' | 'skipped'> {
    // ── 1. Check if user already exists ─────────────────────────────────────
    const { data: existingUsers } = await this.supabase.admin
      .from('users')
      .select('id')
      .eq('email', archetype.email)
      .maybeSingle();

    if (existingUsers) {
      this.logger.debug(`Skipping ${archetype.email} — already exists`);
      return 'skipped';
    }

    // ── 2. Create auth user ──────────────────────────────────────────────────
    const { data: authUser, error: authErr } =
      await this.supabase.admin.auth.admin.createUser({
        email: archetype.email,
        password: 'TestSeed123!',
        email_confirm: true,
        user_metadata: { name: archetype.name },
      });

    if (authErr || !authUser.user) {
      throw new Error(
        `Auth create failed: ${authErr?.message ?? 'no user returned'}`,
      );
    }

    const userId = authUser.user.id;

    // ── 3. Insert users row ──────────────────────────────────────────────────
    const { error: userErr } = await this.supabase.admin.from('users').insert({
      id: userId,
      email: archetype.email,
      name: archetype.name,
      timezone: 'Asia/Kolkata',
      status: 'active',
      subscription_tier:
        archetype.tier ?? (archetype.role === 'mentor' ? 'pro' : 'free'),
    });

    if (userErr) throw new Error(`users insert failed: ${userErr.message}`);

    // ── 4. Insert user_profiles row ──────────────────────────────────────────
    await this.supabase.admin.from('user_profiles').insert({
      user_id: userId,
      domain: archetype.goals[0]?.domain ?? null,
      subdomain: archetype.goals[0]?.subdomain ?? null,
      skill_level: 'intermediate',
    });

    // ── 5. Insert public_profiles row ────────────────────────────────────────
    await this.supabase.admin.from('public_profiles').insert({
      user_id: userId,
      profile_document: {
        display_name: archetype.display_name,
        name: archetype.name,
        bio: archetype.bio,
      },
      public_goals: archetype.goals.map((g) => g.title),
      interests: archetype.goals.map((g) => g.domain),
    });

    // ── 6. Insert goals, phases, milestones ─────────────────────────────────
    const today = new Date().toISOString().slice(0, 10);
    const futureDate = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    for (const goalSpec of archetype.goals) {
      const { data: goalRow, error: goalErr } = await this.supabase.admin
        .from('user_goals')
        .insert({
          user_id: userId,
          title: goalSpec.title,
          description: goalSpec.description,
          domain: goalSpec.domain,
          subdomain: goalSpec.subdomain,
          target_date: futureDate,
          start_date: today,
          status: goalSpec.status,
          share_activity: true,
        })
        .select()
        .single();

      if (goalErr || !goalRow) {
        this.logger.warn(
          `Goal insert failed for ${archetype.email}: ${goalErr?.message}`,
        );
        continue;
      }

      const goalId = (goalRow as { id: string }).id;

      for (let phaseIdx = 0; phaseIdx < goalSpec.phases.length; phaseIdx++) {
        const phaseSpec = goalSpec.phases[phaseIdx];
        const { data: phaseRow, error: phaseErr } = await this.supabase.admin
          .from('goal_phases')
          .insert({
            goal_id: goalId,
            user_id: userId,
            phase_number: phaseIdx + 1,
            title: phaseSpec.title,
            estimated_duration_days: 30,
            status: goalSpec.status === 'completed' ? 'completed' : 'active',
          })
          .select()
          .single();

        if (phaseErr || !phaseRow) continue;

        const phaseId = (phaseRow as { id: string }).id;
        const milestoneInserts = phaseSpec.milestones.map((m) => ({
          phase_id: phaseId,
          user_id: userId,
          title: m.title,
          effort_score: 3,
          estimated_duration_minutes: 120,
          energy_level_required: 'medium',
          week_number: 1,
          week_start_date: today,
          week_end_date: futureDate,
          status: m.completed ? 'completed' : 'pending',
          completed: m.completed,
          completed_at: m.completed ? new Date().toISOString() : null,
        }));

        await this.supabase.admin.from('milestones').insert(milestoneInserts);

        // Auto-posts for completed milestones (mentor archetypes)
        if (goalSpec.status === 'completed') {
          const completedMs = phaseSpec.milestones.filter((m) => m.completed);
          // Post a selection (not all, to keep feed realistic)
          const toPost = completedMs.slice(0, 2);
          for (const ms of toPost) {
            await this.supabase.admin.from('posts').insert({
              user_id: userId,
              goal_id: goalId,
              post_type: 'milestone_share',
              content: `✅ ${archetype.display_name} completed "${ms.title}" on their goal "${goalSpec.title}"`,
              domain: goalSpec.domain,
              visibility: 'public',
            });
          }
        }
      }

      // Goal announcement post
      const postContent =
        goalSpec.status === 'completed'
          ? `🏆 ${archetype.display_name} completed their goal "${goalSpec.title}"!`
          : `🎯 ${archetype.display_name} started working on "${goalSpec.title}"`;

      await this.supabase.admin.from('posts').insert({
        user_id: userId,
        goal_id: goalId,
        post_type: 'goal_announcement',
        content: postContent,
        domain: goalSpec.domain,
        visibility: 'public',
      });
    }

    // ── 7. Insert skill levels ───────────────────────────────────────────────
    for (const skill of archetype.skills) {
      await this.supabase.admin.rpc('increment_domain_skill_level', {
        p_user_id: userId,
        p_domain: skill.domain,
        p_subdomain: skill.subdomain,
        p_jump: skill.level,
      });
    }

    // ── 8. Build match profile (generates embeddings + tags) ─────────────────
    await this.profileBuilder.rebuildProfile(userId);

    this.logger.log(
      `Seeded archetype: ${archetype.email} (${archetype.role}) — userId=${userId}`,
    );
    return 'created';
  }
}
