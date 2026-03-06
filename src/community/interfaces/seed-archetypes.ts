export interface ArchetypeGoal {
  title: string;
  description: string;
  domain: string;
  subdomain: string;
  status: 'active' | 'completed';
  phases: ArchetypePhase[];
}

export interface ArchetypePhase {
  title: string;
  milestones: ArchetypeMilestone[];
}

export interface ArchetypeMilestone {
  title: string;
  completed: boolean;
}

export interface ArchetypeSkill {
  domain: string;
  subdomain: string;
  level: number;
}

export interface UserArchetype {
  email: string;
  name: string;
  display_name: string;
  bio: string;
  role: 'mentor' | 'seeker';
  /** Override subscription tier (defaults: mentor=pro, seeker=free) */
  tier?: 'free' | 'pro' | 'team';
  goals: ArchetypeGoal[];
  skills: ArchetypeSkill[];
}

// ── 20 Mentor Archetypes ──────────────────────────────────────────────────────
export const MENTOR_ARCHETYPES: UserArchetype[] = [
  {
    email: 'test_mentor_stanford_phd@vici.test',
    name: 'Arjun Sharma',
    display_name: 'Arjun S.',
    bio: 'CS grad from IIT Bombay, admitted to Stanford PhD in CS (Reinforcement Learning). Published workshop paper at NeurIPS.',
    role: 'mentor',
    goals: [
      {
        title: 'Get admitted to Stanford CS PhD program',
        description: 'Apply to top-10 CS PhD programs focusing on RL research',
        domain: 'ACADEMIA',
        subdomain: 'phd_admissions',
        status: 'completed',
        phases: [
          {
            title: 'Application preparation',
            milestones: [
              {
                title: 'Research potential PhD advisors at Stanford and MIT',
                completed: true,
              },
              {
                title: 'Write Statement of Purpose (SOP) for 8 universities',
                completed: true,
              },
              {
                title:
                  'Request 3 strong recommendation letters from professors',
                completed: true,
              },
              {
                title: 'Publish workshop paper on RL for NeurIPS',
                completed: true,
              },
              { title: 'Submit GRE scores (330+)', completed: true },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'ACADEMIA', subdomain: 'phd_admissions', level: 90 },
      { domain: 'ACADEMIA', subdomain: 'reinforcement_learning', level: 75 },
      { domain: 'ACADEMIA', subdomain: 'machine_learning', level: 70 },
    ],
  },
  {
    email: 'test_mentor_jee_ranker@vici.test',
    name: 'Priya Nair',
    display_name: 'Priya N.',
    bio: 'JEE Advanced All India Rank 847. Now in 3rd year at IIT Bombay (Electrical). Scored 95/120 in Physics.',
    role: 'mentor',
    goals: [
      {
        title: 'Clear JEE Advanced in top 1000',
        description:
          'Systematic preparation for JEE Advanced with focus on Physics and Maths',
        domain: 'EXAM_PREP',
        subdomain: 'jee_advanced',
        status: 'completed',
        phases: [
          {
            title: 'JEE Advanced preparation',
            milestones: [
              { title: 'Complete HC Verma volumes 1 and 2', completed: true },
              {
                title: 'Solve 5 years of JEE Advanced past papers',
                completed: true,
              },
              {
                title: 'Master mechanics and electromagnetism',
                completed: true,
              },
              {
                title: 'Complete mock test series (50 tests)',
                completed: true,
              },
              { title: 'Score above 250 in JEE Advanced', completed: true },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'EXAM_PREP', subdomain: 'jee_advanced', level: 92 },
      { domain: 'EXAM_PREP', subdomain: 'jee_physics', level: 88 },
    ],
  },
  {
    email: 'test_mentor_saas_founder@vici.test',
    name: 'Rahul Mehta',
    display_name: 'Rahul M.',
    bio: 'Bootstrapped SaaS MVP from idea to $8k MRR in 9 months. Cold email expert, converted 40+ B2B clients.',
    role: 'mentor',
    goals: [
      {
        title: 'Launch profitable B2B SaaS MVP',
        description:
          'Build and launch a SaaS product targeting SMBs, reach $10k MRR',
        domain: 'ENTREPRENEURSHIP',
        subdomain: 'saas',
        status: 'completed',
        phases: [
          {
            title: 'MVP build and launch',
            milestones: [
              {
                title:
                  'Define ICP and validate problem with 20 customer interviews',
                completed: true,
              },
              {
                title: 'Build MVP in 6 weeks using no-code + custom backend',
                completed: true,
              },
              {
                title: 'Set up cold email outreach sequence (200 leads/week)',
                completed: true,
              },
              { title: 'Close first 10 paying customers', completed: true },
              { title: 'Reach $5k MRR milestone', completed: true },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'ENTREPRENEURSHIP', subdomain: 'saas', level: 82 },
      { domain: 'ENTREPRENEURSHIP', subdomain: 'b2b_sales', level: 78 },
    ],
  },
  {
    email: 'test_mentor_ui_designer@vici.test',
    name: 'Sneha Kapoor',
    display_name: 'Sneha K.',
    bio: 'Product designer with 5 years at startups. Expert in Figma, user research, and mobile app UI. Helped 8 startups launch their MVP design.',
    role: 'mentor',
    goals: [
      {
        title: 'Build a freelance design practice for startups',
        description:
          'Transition from in-house designer to independent design consultant',
        domain: 'CREATIVE',
        subdomain: 'ui_design',
        status: 'completed',
        phases: [
          {
            title: 'Portfolio and client acquisition',
            milestones: [
              {
                title: 'Create Figma portfolio with 5 case studies',
                completed: true,
              },
              {
                title: 'Design MVP UI for 3 early-stage startups',
                completed: true,
              },
              { title: 'Conduct 20 user research interviews', completed: true },
              {
                title: 'Build design system in Figma for reuse',
                completed: true,
              },
              { title: 'Land first $5k design contract', completed: true },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'CREATIVE', subdomain: 'ui_design', level: 85 },
      { domain: 'CREATIVE', subdomain: 'figma', level: 90 },
      { domain: 'CREATIVE', subdomain: 'user_research', level: 75 },
    ],
  },
  {
    email: 'test_mentor_marathon@vici.test',
    name: 'Vikram Singh',
    display_name: 'Vikram S.',
    bio: 'Ran first marathon in 3:45 after starting from zero fitness. Completed 2 half marathons before the full. Amateur running coach now.',
    role: 'mentor',
    goals: [
      {
        title: 'Run first full marathon under 4 hours',
        description:
          'Train from zero running background to complete a full marathon',
        domain: 'FITNESS',
        subdomain: 'running',
        status: 'completed',
        phases: [
          {
            title: 'Marathon training',
            milestones: [
              { title: 'Complete Couch to 5k program', completed: true },
              { title: 'Run first half marathon', completed: true },
              {
                title: 'Complete 18-week marathon training plan',
                completed: true,
              },
              { title: 'Run 30km long run successfully', completed: true },
              { title: 'Cross marathon finish line', completed: true },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'FITNESS', subdomain: 'running', level: 80 },
      { domain: 'FITNESS', subdomain: 'marathon_training', level: 78 },
    ],
  },
  {
    email: 'test_mentor_gre@vici.test',
    name: 'Ananya Krishnan',
    display_name: 'Ananya K.',
    bio: 'GRE 332 (V:167, Q:165). Helped 15 students improve GRE score. Currently at Carnegie Mellon for MS CS.',
    role: 'mentor',
    goals: [
      {
        title: 'Score 330+ on GRE for grad school applications',
        description: 'Systematic GRE preparation targeting top 5% scores',
        domain: 'EXAM_PREP',
        subdomain: 'gre',
        status: 'completed',
        phases: [
          {
            title: 'GRE preparation',
            milestones: [
              {
                title: 'Complete Manhattan Prep GRE verbal workbook',
                completed: true,
              },
              {
                title: 'Learn 500 high-frequency GRE vocabulary words',
                completed: true,
              },
              {
                title: 'Complete ETS Official Guide problems',
                completed: true,
              },
              { title: 'Take 5 full-length practice tests', completed: true },
              { title: 'Score 330+ on actual GRE', completed: true },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'EXAM_PREP', subdomain: 'gre', level: 88 },
      { domain: 'EXAM_PREP', subdomain: 'gre_verbal', level: 85 },
    ],
  },
  {
    email: 'test_mentor_neurips@vici.test',
    name: 'Dr. Kavya Reddy',
    display_name: 'Kavya R.',
    bio: 'Published 2 papers at NeurIPS and 1 at ICML. PhD from IISc. Research area: deep learning for vision + NLP.',
    role: 'mentor',
    goals: [
      {
        title: 'Publish first-author paper at NeurIPS',
        description: 'Complete ML research project from idea to accepted paper',
        domain: 'ACADEMIA',
        subdomain: 'machine_learning',
        status: 'completed',
        phases: [
          {
            title: 'Research and publication',
            milestones: [
              {
                title: 'Survey 100+ papers in target research area',
                completed: true,
              },
              {
                title: 'Identify novel research gap and formulate hypothesis',
                completed: true,
              },
              {
                title: 'Implement baseline models and run ablations',
                completed: true,
              },
              { title: 'Write and submit paper to NeurIPS', completed: true },
              {
                title: 'Revise based on reviewer comments and get accepted',
                completed: true,
              },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'ACADEMIA', subdomain: 'machine_learning', level: 92 },
      { domain: 'ACADEMIA', subdomain: 'deep_learning', level: 88 },
      { domain: 'ACADEMIA', subdomain: 'research_writing', level: 85 },
    ],
  },
  {
    email: 'test_mentor_seed_raise@vici.test',
    name: 'Nikhil Gupta',
    display_name: 'Nikhil G.',
    bio: 'Raised $800k seed round for B2B SaaS startup. Former Flipkart PM. Helped 3 founders close their first checks.',
    role: 'mentor',
    goals: [
      {
        title: 'Raise seed funding for B2B SaaS',
        description: 'Close $750k seed round from angels and early-stage VCs',
        domain: 'ENTREPRENEURSHIP',
        subdomain: 'fundraising',
        status: 'completed',
        phases: [
          {
            title: 'Fundraising process',
            milestones: [
              {
                title: 'Build compelling pitch deck (10 slides)',
                completed: true,
              },
              {
                title: 'Create detailed financial model and projections',
                completed: true,
              },
              {
                title: 'Secure 5 warm intros to seed-stage investors',
                completed: true,
              },
              {
                title: 'Complete 40 investor meetings in 6 weeks',
                completed: true,
              },
              {
                title: 'Sign term sheet and close seed round',
                completed: true,
              },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'ENTREPRENEURSHIP', subdomain: 'fundraising', level: 85 },
      { domain: 'ENTREPRENEURSHIP', subdomain: 'pitch_deck', level: 82 },
    ],
  },
  {
    email: 'test_mentor_aws_cert@vici.test',
    name: 'Rohan Tiwari',
    display_name: 'Rohan T.',
    bio: 'AWS Certified Solutions Architect Professional + Associate. Cloud architect at a fintech startup. Passed both certifications first attempt.',
    role: 'mentor',
    goals: [
      {
        title: 'Pass AWS Solutions Architect certification',
        description: 'Earn AWS Solutions Architect Associate certification',
        domain: 'ENGINEERING',
        subdomain: 'cloud',
        status: 'completed',
        phases: [
          {
            title: 'AWS certification prep',
            milestones: [
              {
                title: 'Complete AWS official training course (40 hours)',
                completed: true,
              },
              { title: 'Build 10 hands-on AWS practice labs', completed: true },
              {
                title: 'Pass 3 practice exams with 80%+ score',
                completed: true,
              },
              {
                title: 'Pass AWS Solutions Architect Associate exam',
                completed: true,
              },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'ENGINEERING', subdomain: 'cloud', level: 85 },
      { domain: 'ENGINEERING', subdomain: 'aws', level: 88 },
    ],
  },
  {
    email: 'test_mentor_mobile_app@vici.test',
    name: 'Aditya Kumar',
    display_name: 'Aditya K.',
    bio: 'Built and launched React Native app with 12k downloads on App Store. Solo indie developer. App reached #4 in Productivity category.',
    role: 'mentor',
    goals: [
      {
        title: 'Launch React Native app to 10k downloads',
        description:
          'Build and market a mobile productivity app to 10,000 downloads',
        domain: 'ENGINEERING',
        subdomain: 'mobile_dev',
        status: 'completed',
        phases: [
          {
            title: 'Build and launch',
            milestones: [
              {
                title: 'Build MVP React Native app in 8 weeks',
                completed: true,
              },
              {
                title:
                  'Create App Store listing with screenshots and description',
                completed: true,
              },
              { title: 'Launch with Product Hunt post', completed: true },
              {
                title: 'Reach 1,000 downloads in first month',
                completed: true,
              },
              { title: 'Reach 10,000 total downloads', completed: true },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'ENGINEERING', subdomain: 'mobile_dev', level: 85 },
      { domain: 'ENGINEERING', subdomain: 'react_native', level: 88 },
    ],
  },
  {
    email: 'test_mentor_neet@vici.test',
    name: 'Deepa Pillai',
    display_name: 'Deepa P.',
    bio: 'NEET 2023: 710/720. Currently at AIIMS Delhi MBBS. Biology AIR under 200. Helped 5 students crack NEET.',
    role: 'mentor',
    goals: [
      {
        title: 'Score 700+ in NEET and secure AIIMS seat',
        description:
          'Systematic NEET preparation to get into top medical college',
        domain: 'EXAM_PREP',
        subdomain: 'neet',
        status: 'completed',
        phases: [
          {
            title: 'NEET preparation',
            milestones: [
              {
                title: 'Complete NCERT Biology (both volumes) 3 times',
                completed: true,
              },
              {
                title: 'Master all high-yield chapters in organic chemistry',
                completed: true,
              },
              { title: 'Solve 10 years of NEET past papers', completed: true },
              { title: 'Complete 30 full-length mock tests', completed: true },
              { title: 'Score 700+ in NEET exam', completed: true },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'EXAM_PREP', subdomain: 'neet', level: 92 },
      { domain: 'EXAM_PREP', subdomain: 'neet_biology', level: 90 },
    ],
  },
  {
    email: 'test_mentor_meditation@vici.test',
    name: 'Meera Iyer',
    display_name: 'Meera I.',
    bio: 'Completed 365-day meditation streak. Former anxiety sufferer, now mindfulness coach. Teaches corporate mindfulness workshops.',
    role: 'mentor',
    goals: [
      {
        title: 'Build a daily meditation practice for one year',
        description:
          'Develop consistent mindfulness practice and become certified coach',
        domain: 'PRODUCTIVITY',
        subdomain: 'mindfulness',
        status: 'completed',
        phases: [
          {
            title: 'Building the habit',
            milestones: [
              {
                title: 'Meditate daily for 30 days (Headspace)',
                completed: true,
              },
              {
                title: 'Complete 100-day Wim Hof breathing challenge',
                completed: true,
              },
              {
                title: 'Attend 5-day silent vipassana retreat',
                completed: true,
              },
              {
                title: 'Complete mindfulness coach certification',
                completed: true,
              },
              {
                title: 'Reach 365-day streak without missing a day',
                completed: true,
              },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'PRODUCTIVITY', subdomain: 'mindfulness', level: 88 },
      { domain: 'PRODUCTIVITY', subdomain: 'habit_building', level: 82 },
    ],
  },
  {
    email: 'test_mentor_weight_loss@vici.test',
    name: 'Suresh Patel',
    display_name: 'Suresh P.',
    bio: 'Lost 22kg in 8 months through structured nutrition and strength training. Former 95kg, now 73kg. Natural bodybuilder.',
    role: 'mentor',
    goals: [
      {
        title: 'Lose 20kg through structured fitness program',
        description:
          'Sustainable weight loss through calorie deficit, nutrition, and strength training',
        domain: 'FITNESS',
        subdomain: 'weight_loss',
        status: 'completed',
        phases: [
          {
            title: 'Transformation journey',
            milestones: [
              {
                title: 'Set calorie deficit diet plan with nutritionist',
                completed: true,
              },
              {
                title: 'Start 3x/week strength training program',
                completed: true,
              },
              {
                title: 'Log food intake every day for 3 months',
                completed: true,
              },
              { title: 'Lose first 10kg milestone', completed: true },
              {
                title: 'Reach goal weight and maintain for 30 days',
                completed: true,
              },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'FITNESS', subdomain: 'weight_loss', level: 85 },
      { domain: 'FITNESS', subdomain: 'nutrition', level: 80 },
      { domain: 'FITNESS', subdomain: 'strength_training', level: 78 },
    ],
  },
  {
    email: 'test_mentor_novelist@vici.test',
    name: 'Kiran Bose',
    display_name: 'Kiran B.',
    bio: 'Published debut novel with a Big Five imprint. Signed by literary agent after 18 months. Wrote 3 manuscript drafts before acceptance.',
    role: 'mentor',
    goals: [
      {
        title: 'Publish debut literary novel with traditional publisher',
        description: 'Write, revise, query agents, and land a publishing deal',
        domain: 'CREATIVE',
        subdomain: 'writing',
        status: 'completed',
        phases: [
          {
            title: 'Writing and publishing journey',
            milestones: [
              { title: 'Complete first draft (80,000 words)', completed: true },
              {
                title: 'Revise and self-edit the manuscript twice',
                completed: true,
              },
              { title: 'Work with developmental editor', completed: true },
              {
                title: 'Query 50 literary agents and get representation',
                completed: true,
              },
              {
                title: 'Sign publishing deal with Big Five imprint',
                completed: true,
              },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'CREATIVE', subdomain: 'writing', level: 88 },
      { domain: 'CREATIVE', subdomain: 'novel_writing', level: 85 },
    ],
  },
  {
    email: 'test_mentor_faang@vici.test',
    name: 'Amit Choudhary',
    display_name: 'Amit C.',
    bio: 'Got Google L4 offer from a tier-2 college (VIT). Spent 8 months on LeetCode and system design. Now mentors 20+ students at big tech.',
    role: 'mentor',
    goals: [
      {
        title: 'Land FAANG software engineering job from tier-2 college',
        description:
          'Crack Google/Meta/Amazon interviews through systematic preparation',
        domain: 'CAREER',
        subdomain: 'tech_interviews',
        status: 'completed',
        phases: [
          {
            title: 'Interview preparation',
            milestones: [
              {
                title:
                  'Solve 300 LeetCode problems (100 easy, 150 medium, 50 hard)',
                completed: true,
              },
              {
                title:
                  'Complete 30 mock interviews on Pramp and Interviewing.io',
                completed: true,
              },
              {
                title:
                  'Build system design knowledge (Designing Data-Intensive Applications)',
                completed: true,
              },
              {
                title:
                  'Apply to 50 FAANG companies and get 5 onsite interviews',
                completed: true,
              },
              { title: 'Accept Google L4 offer', completed: true },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'CAREER', subdomain: 'tech_interviews', level: 90 },
      { domain: 'CAREER', subdomain: 'system_design', level: 82 },
      { domain: 'ENGINEERING', subdomain: 'algorithms', level: 85 },
    ],
  },
  {
    email: 'test_mentor_cat@vici.test',
    name: 'Rashmi Verma',
    display_name: 'Rashmi V.',
    bio: 'CAT 99.5 percentile. Currently at IIM Ahmedabad PGP. Quant 99.8 percentile. Helped 12 students get IIM calls.',
    role: 'mentor',
    goals: [
      {
        title: 'Score 99+ percentile in CAT for IIM admission',
        description:
          'Systematic CAT preparation targeting 99th percentile in all sections',
        domain: 'EXAM_PREP',
        subdomain: 'cat',
        status: 'completed',
        phases: [
          {
            title: 'CAT preparation',
            milestones: [
              {
                title: 'Complete IMS and TIME study material for Quant',
                completed: true,
              },
              {
                title:
                  'Master all CAT Quant topics: Algebra, Geometry, Numbers',
                completed: true,
              },
              { title: 'Take 20 full-length CAT mock tests', completed: true },
              { title: 'Score 99.5 percentile in CAT', completed: true },
              { title: 'Clear WAT-PI at IIM Ahmedabad', completed: true },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'EXAM_PREP', subdomain: 'cat', level: 93 },
      { domain: 'EXAM_PREP', subdomain: 'cat_quant', level: 95 },
    ],
  },
  {
    email: 'test_mentor_oss@vici.test',
    name: 'Dhruv Malhotra',
    display_name: 'Dhruv M.',
    bio: 'Maintainer of an open source TypeScript library with 6.2k GitHub stars. Published to npm, 500k monthly downloads.',
    role: 'mentor',
    goals: [
      {
        title: 'Build open source project to 5k GitHub stars',
        description:
          'Create a useful TypeScript library and grow its community to 5k stars',
        domain: 'ENGINEERING',
        subdomain: 'open_source',
        status: 'completed',
        phases: [
          {
            title: 'Build and grow open source project',
            milestones: [
              {
                title:
                  'Identify gap in TypeScript ecosystem and build initial library',
                completed: true,
              },
              {
                title: 'Write comprehensive documentation and examples',
                completed: true,
              },
              {
                title: 'Post on Hacker News and Reddit to get first 100 stars',
                completed: true,
              },
              {
                title: 'Build CLI tool companion to extend utility',
                completed: true,
              },
              {
                title:
                  'Reach 5,000 GitHub stars and 200k monthly npm downloads',
                completed: true,
              },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'ENGINEERING', subdomain: 'open_source', level: 88 },
      { domain: 'ENGINEERING', subdomain: 'typescript', level: 90 },
    ],
  },
  {
    email: 'test_mentor_pivot@vici.test',
    name: 'Sandeep Agarwal',
    display_name: 'Sandeep A.',
    bio: 'Pivoted startup from B2C consumer app to B2B SaaS. Went from 3 months runway to product-market fit in 4 months post-pivot.',
    role: 'mentor',
    goals: [
      {
        title: 'Successfully pivot startup to new market and achieve PMF',
        description:
          'Execute strategic pivot from B2C to B2B and find product-market fit',
        domain: 'ENTREPRENEURSHIP',
        subdomain: 'product_strategy',
        status: 'completed',
        phases: [
          {
            title: 'Pivot execution',
            milestones: [
              {
                title:
                  'Conduct 30 customer discovery interviews in new target market',
                completed: true,
              },
              {
                title: 'Define new ICP and value proposition',
                completed: true,
              },
              {
                title: 'Rebuild MVP for B2B use case in 6 weeks',
                completed: true,
              },
              { title: 'Close first 5 B2B pilot customers', completed: true },
              {
                title: 'Achieve positive NPS and expand to 20 customers',
                completed: true,
              },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'ENTREPRENEURSHIP', subdomain: 'pivot', level: 85 },
      {
        domain: 'ENTREPRENEURSHIP',
        subdomain: 'product_market_fit',
        level: 82,
      },
    ],
  },
  {
    email: 'test_mentor_cfa@vici.test',
    name: 'Pooja Joshi',
    display_name: 'Pooja J.',
    bio: 'CFA Charterholder (all 3 levels passed). Portfolio manager at a hedge fund. Passed CFA Level 3 on first attempt.',
    role: 'mentor',
    goals: [
      {
        title: 'Earn CFA Charter by passing all 3 levels',
        description:
          'Complete the CFA program and earn charterholder designation',
        domain: 'FINANCE',
        subdomain: 'cfa',
        status: 'completed',
        phases: [
          {
            title: 'CFA preparation',
            milestones: [
              {
                title: 'Pass CFA Level 1 (Ethics, Quant, Economics)',
                completed: true,
              },
              {
                title: 'Pass CFA Level 2 (Equity Valuation, Fixed Income)',
                completed: true,
              },
              {
                title: 'Pass CFA Level 3 (Portfolio Management)',
                completed: true,
              },
              {
                title: 'Complete work experience requirement (4 years)',
                completed: true,
              },
              {
                title: 'Receive CFA Charter from CFA Institute',
                completed: true,
              },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'FINANCE', subdomain: 'cfa', level: 90 },
      { domain: 'FINANCE', subdomain: 'portfolio_management', level: 85 },
    ],
  },
  {
    email: 'test_mentor_ml_prod@vici.test',
    name: 'Siddharth Rao',
    display_name: 'Siddharth R.',
    bio: 'ML Engineer at a Series B startup. Deployed 4 ML models to production (PyTorch). Built MLOps pipelines serving 1M+ daily requests.',
    role: 'mentor',
    goals: [
      {
        title: 'Deploy production ML model serving 1M daily requests',
        description:
          'Build end-to-end ML pipeline from training to production deployment',
        domain: 'ENGINEERING',
        subdomain: 'machine_learning',
        status: 'completed',
        phases: [
          {
            title: 'ML production deployment',
            milestones: [
              {
                title: 'Train and evaluate PyTorch model with 90%+ accuracy',
                completed: true,
              },
              {
                title: 'Build FastAPI inference server with model serving',
                completed: true,
              },
              {
                title: 'Containerize with Docker and deploy to Kubernetes',
                completed: true,
              },
              {
                title:
                  'Set up MLOps pipeline (feature store, model registry, monitoring)',
                completed: true,
              },
              {
                title: 'Scale to 1M daily requests with <100ms P99 latency',
                completed: true,
              },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'ENGINEERING', subdomain: 'machine_learning', level: 88 },
      { domain: 'ENGINEERING', subdomain: 'mlops', level: 82 },
      { domain: 'ENGINEERING', subdomain: 'pytorch', level: 85 },
    ],
  },
];

// ── 10 Seeker Archetypes ──────────────────────────────────────────────────────
export const SEEKER_ARCHETYPES: UserArchetype[] = [
  {
    email: 'test_seeker_phd_caltech@vici.test',
    name: 'Ishaan Bhatia',
    display_name: 'Ishaan B.',
    bio: 'Final year CS at IIT Delhi. Research interest in robotics and planning. Targeting Caltech and MIT for PhD in CS.',
    role: 'seeker',
    goals: [
      {
        title: 'Get admitted to Caltech CS PhD program by Dec 2026',
        description:
          'Apply to top CS PhD programs with focus on robotics and planning research',
        domain: 'ACADEMIA',
        subdomain: 'phd_admissions',
        status: 'active',
        phases: [
          {
            title: 'Application preparation',
            milestones: [
              {
                title: 'Research potential PhD advisors at Caltech and MIT',
                completed: false,
              },
              {
                title: 'Draft statement of purpose for robotics PhD',
                completed: false,
              },
              {
                title: 'Request recommendation letters from 3 professors',
                completed: false,
              },
            ],
          },
        ],
      },
    ],
    skills: [{ domain: 'ACADEMIA', subdomain: 'phd_admissions', level: 15 }],
  },
  {
    email: 'test_seeker_jee_2026@vici.test',
    name: 'Tanvi Sharma',
    display_name: 'Tanvi S.',
    bio: 'Class 12 student preparing for JEE Advanced 2026. Strong in Maths and Chemistry, weak in Physics (especially mechanics).',
    role: 'seeker',
    goals: [
      {
        title: 'Clear JEE Advanced 2026 with AIR under 5000',
        description:
          'Prepare for JEE Advanced with focus on improving Physics score',
        domain: 'EXAM_PREP',
        subdomain: 'jee_advanced',
        status: 'active',
        phases: [
          {
            title: 'JEE Advanced preparation',
            milestones: [
              {
                title: 'Master HC Verma mechanics chapters 1-10',
                completed: false,
              },
              {
                title: 'Solve JEE Advanced 2019-2023 Physics papers',
                completed: false,
              },
            ],
          },
        ],
      },
    ],
    skills: [{ domain: 'EXAM_PREP', subdomain: 'jee_advanced', level: 25 }],
  },
  {
    email: 'test_seeker_design_founder@vici.test',
    name: 'Yash Patel',
    display_name: 'Yash P.',
    bio: 'Solo founder building a marketplace MVP. Need to hire a Figma-skilled UI/UX designer for my app. No design background myself.',
    role: 'seeker',
    goals: [
      {
        title:
          'Find and hire a skilled UI designer to build MVP designs in Figma',
        description:
          'Hire a UI/UX designer who knows Figma for my marketplace MVP',
        domain: 'ENTREPRENEURSHIP',
        subdomain: 'hiring',
        status: 'active',
        phases: [
          {
            title: 'Designer search and hiring',
            milestones: [
              {
                title: 'Create design brief and requirements document',
                completed: false,
              },
              {
                title: 'Post job on Toptal and Dribbble for Figma designers',
                completed: false,
              },
              {
                title: 'Review portfolios and conduct 5 interviews',
                completed: false,
              },
            ],
          },
        ],
      },
    ],
    skills: [{ domain: 'ENTREPRENEURSHIP', subdomain: 'hiring', level: 10 }],
  },
  {
    email: 'test_seeker_half_marathon@vici.test',
    name: 'Neha Gupta',
    display_name: 'Neha G.',
    bio: 'Beginner runner. Currently doing 2km walks. Goal is to complete first half marathon in 6 months. Never run more than 5km.',
    role: 'seeker',
    goals: [
      {
        title: 'Complete first half marathon in under 2:30',
        description:
          'Train from beginner to half marathon finisher in 6 months',
        domain: 'FITNESS',
        subdomain: 'running',
        status: 'active',
        phases: [
          {
            title: 'Half marathon training',
            milestones: [
              {
                title: 'Complete Couch to 5k program in 8 weeks',
                completed: false,
              },
              { title: 'Run 10km without stopping', completed: false },
              {
                title: 'Complete 12-week half marathon training plan',
                completed: false,
              },
            ],
          },
        ],
      },
    ],
    skills: [{ domain: 'FITNESS', subdomain: 'running', level: 5 }],
  },
  {
    email: 'test_seeker_gre@vici.test',
    name: 'Rohan Das',
    display_name: 'Rohan D.',
    bio: 'Planning to apply to US MS programs in CS. Need GRE 325+ for target schools (CMU, UCSD). Verbal is my weakness.',
    role: 'seeker',
    goals: [
      {
        title: 'Score 325+ on GRE for grad school applications',
        description:
          'Prepare for GRE targeting 325+ total score for top MS CS programs',
        domain: 'EXAM_PREP',
        subdomain: 'gre',
        status: 'active',
        phases: [
          {
            title: 'GRE preparation',
            milestones: [
              {
                title: 'Build vocabulary using Manhattan Prep word list',
                completed: false,
              },
              { title: 'Complete 3 ETS practice tests', completed: false },
            ],
          },
        ],
      },
    ],
    skills: [{ domain: 'EXAM_PREP', subdomain: 'gre', level: 20 }],
  },
  {
    email: 'test_seeker_neet@vici.test',
    name: 'Ayesha Khan',
    display_name: 'Ayesha K.',
    bio: 'Repeating NEET 2026. Scored 580 last year. Targeting AIIMS Delhi. Biology is strong but Chemistry needs work.',
    role: 'seeker',
    goals: [
      {
        title: 'Score 700+ in NEET 2026 and secure AIIMS seat',
        description: 'Improve NEET score from 580 to 700+ in repeat attempt',
        domain: 'EXAM_PREP',
        subdomain: 'neet',
        status: 'active',
        phases: [
          {
            title: 'NEET 2026 preparation',
            milestones: [
              {
                title: 'Revise all NCERT Biology chapters with active recall',
                completed: false,
              },
              {
                title: 'Complete inorganic chemistry revision for NEET',
                completed: false,
              },
            ],
          },
        ],
      },
    ],
    skills: [{ domain: 'EXAM_PREP', subdomain: 'neet', level: 40 }],
  },
  {
    email: 'test_seeker_react_native@vici.test',
    name: 'Farhan Sheikh',
    display_name: 'Farhan S.',
    bio: 'Web developer (React). Building first mobile app with React Native for iOS. Never shipped to App Store before.',
    role: 'seeker',
    goals: [
      {
        title: 'Build and launch first React Native iOS app to App Store',
        description:
          'Learn React Native and ship a productivity app to the App Store',
        domain: 'ENGINEERING',
        subdomain: 'mobile_dev',
        status: 'active',
        phases: [
          {
            title: 'Mobile app development',
            milestones: [
              {
                title: 'Learn React Native basics and build tutorial apps',
                completed: false,
              },
              { title: 'Build MVP with core features', completed: false },
              {
                title: 'Set up Apple Developer account and TestFlight',
                completed: false,
              },
            ],
          },
        ],
      },
    ],
    skills: [
      { domain: 'ENGINEERING', subdomain: 'mobile_dev', level: 15 },
      { domain: 'ENGINEERING', subdomain: 'react_native', level: 12 },
    ],
  },
  {
    email: 'test_seeker_google@vici.test',
    name: 'Chirag Mathur',
    display_name: 'Chirag M.',
    bio: 'SDE-2 at a mid-size startup. Targeting Google L5 in 6 months. Good at coding but system design and FAANG-style interviews are new.',
    role: 'seeker',
    goals: [
      {
        title: 'Land Google L5 Software Engineer role in 6 months',
        description: 'Prepare for Google SWE interviews targeting L5 offer',
        domain: 'CAREER',
        subdomain: 'tech_interviews',
        status: 'active',
        phases: [
          {
            title: 'Google interview preparation',
            milestones: [
              {
                title: 'Solve 200 LeetCode problems focused on Google tag',
                completed: false,
              },
              {
                title: 'Complete system design study (DDIA + Grokking)',
                completed: false,
              },
              {
                title: 'Do 10 mock interviews with Google engineers',
                completed: false,
              },
            ],
          },
        ],
      },
    ],
    skills: [{ domain: 'CAREER', subdomain: 'tech_interviews', level: 40 }],
  },
  {
    email: 'test_seeker_ml_research@vici.test',
    name: 'Priyanka Menon',
    display_name: 'Priyanka M.',
    bio: 'MS CS student starting ML research for the first time. Need to understand how to find a research area and write my first paper.',
    role: 'seeker',
    goals: [
      {
        title: 'Complete literature review and submit first ML research paper',
        description:
          'Navigate ML research from literature review to first paper submission',
        domain: 'ACADEMIA',
        subdomain: 'machine_learning',
        status: 'active',
        phases: [
          {
            title: 'First ML research project',
            milestones: [
              {
                title: 'Survey 50 papers in deep learning for vision',
                completed: false,
              },
              {
                title: 'Identify a research gap and write a 2-page proposal',
                completed: false,
              },
              {
                title: 'Implement and run baselines for the research idea',
                completed: false,
              },
            ],
          },
        ],
      },
    ],
    skills: [{ domain: 'ACADEMIA', subdomain: 'machine_learning', level: 20 }],
  },
  {
    email: 'test_seeker_novelist@vici.test',
    name: 'Lakshmi Devi',
    display_name: 'Lakshmi D.',
    bio: 'Aspiring author with a half-written novel. Struggling to complete the manuscript and unsure how to approach publishing.',
    role: 'seeker',
    goals: [
      {
        title: 'Complete and publish debut literary novel',
        description:
          'Finish writing novel manuscript and navigate the publishing process',
        domain: 'CREATIVE',
        subdomain: 'writing',
        status: 'active',
        phases: [
          {
            title: 'Complete and publish novel',
            milestones: [
              {
                title: 'Complete first draft of the full manuscript',
                completed: false,
              },
              {
                title: 'Self-edit and revise the manuscript twice',
                completed: false,
              },
              {
                title: 'Research and query 20 literary agents',
                completed: false,
              },
            ],
          },
        ],
      },
    ],
    skills: [{ domain: 'CREATIVE', subdomain: 'writing', level: 25 }],
  },
];

export const ALL_ARCHETYPES = [...MENTOR_ARCHETYPES, ...SEEKER_ARCHETYPES];
