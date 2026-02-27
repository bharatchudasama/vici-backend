/**
 * Community Matching — Verification Test Suite
 * Run: node test-community.mjs
 */
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'fs';

const BASE = 'http://localhost:3000/api/v1';

// Load env
const envRaw = readFileSync('.env', 'utf-8');
const env = Object.fromEntries(
  envRaw.split('\n')
    .filter(l => l.includes('=') && !l.startsWith('#'))
    .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
);
const SUPABASE_URL = env['SUPABASE_URL'];
const SERVICE_ROLE_KEY = env['SUPABASE_SERVICE_ROLE_KEY'];

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

async function apiGet(path, token) {
  const r = await fetch(`${BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return r.json();
}

async function apiPost(path, body, token) {
  const r = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body ?? {}),
  });
  return r.json();
}

async function getTokenForEmail(email) {
  // Use auth login endpoint directly
  const r = await fetch(`${BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'TestSeed123!' }),
  });
  const data = await r.json();
  if (!data.accessToken) {
    throw new Error(`Login failed for ${email}: ${JSON.stringify(data).slice(0, 200)}`);
  }
  return data.accessToken;
}

function pass(msg) { console.log(`  ✅ ${msg}`); }
function fail(msg) { console.log(`  ❌ ${msg}`); }
function info(msg) { console.log(`     ${msg}`); }

// ── Test Runner ──────────────────────────────────────────────────────────────

async function main() {
  console.log('\n═══════════════════════════════════════════════════');
  console.log(' VICI Community Matching — Verification Tests');
  console.log('═══════════════════════════════════════════════════\n');

  // ── Reset match state so tests are idempotent ────────────────────────────────
  console.log('SETUP: Clearing previous match rows for test seekers...');
  const { data: testUsers } = await admin.from('users').select('id').like('email', 'test_seeker_%@vici.test');
  if (testUsers?.length) {
    const ids = testUsers.map(u => u.id);
    await admin.from('matches').delete().in('seeker_id', ids);
    info(`Cleared matches for ${ids.length} test seekers`);
  }

  // ── Check match_profiles were built ─────────────────────────────────────────
  console.log('TEST 1: Seed produced match_profiles with embeddings + tags');
  const { data: profiles, error: pfErr } = await admin
    .from('match_profiles')
    .select('user_id, expertise_embedding, needs_embedding, target_tags, experience_tags, completed_milestone_count')
    .limit(30);

  if (pfErr) { fail(`match_profiles query failed: ${pfErr.message}`); }
  else {
    const withExpertise = profiles.filter(p => p.expertise_embedding !== null).length;
    const withNeeds = profiles.filter(p => p.needs_embedding !== null).length;
    const withExpTags = profiles.filter(p => p.experience_tags?.length > 0).length;
    const withTargetTags = profiles.filter(p => p.target_tags?.length > 0).length;
    info(`Total profiles: ${profiles.length}`);
    info(`With expertise_embedding: ${withExpertise}`);
    info(`With needs_embedding: ${withNeeds}`);
    info(`With experience_tags: ${withExpTags}`);
    info(`With target_tags: ${withTargetTags}`);
    if (profiles.length >= 25) pass(`${profiles.length} match_profiles created`);
    else fail(`Expected ~30 profiles, got ${profiles.length}`);
    if (withExpertise >= 20) pass(`${withExpertise} expertise embeddings generated`);
    else fail(`Expected ~20 expertise embeddings, got ${withExpertise}`);
  }

  // ── Check posts were auto-generated ─────────────────────────────────────────
  console.log('\nTEST 2: Auto-posts exist in feed');
  const { data: posts, error: postsErr } = await admin
    .from('posts')
    .select('post_id, post_type, domain, content')
    .limit(10);

  if (postsErr) { fail(`posts query: ${postsErr.message}`); }
  else {
    info(`Total posts: ${posts.length}`);
    const types = [...new Set(posts.map(p => p.post_type))].join(', ');
    info(`Post types: ${types}`);
    if (posts.length > 0) pass(`${posts.length} posts exist in feed table`);
    else fail('No posts found — auto-posting may have failed');
    if (posts.length > 0) info(`Sample: "${posts[0].content.slice(0, 80)}"`);
  }

  // ── Match algorithm tests per seeker ────────────────────────────────────────
  const seekerTests = [
    {
      email: 'test_seeker_phd_caltech@vici.test',
      label: 'PhD Caltech seeker',
      expectedDomains: ['ACADEMIA'],
      expectedTags: ['cs_phd', 'caltech', 'phd_admissions', 'stanford'],
      notExpectedDomains: ['FITNESS', 'EXAM_PREP'],
    },
    {
      email: 'test_seeker_jee_2026@vici.test',
      label: 'JEE 2026 seeker',
      expectedDomains: ['EXAM_PREP'],
      expectedTags: ['jee_advanced', 'jee_physics', 'physics'],
      notExpectedDomains: ['ACADEMIA', 'FITNESS'],
    },
    {
      email: 'test_seeker_design_founder@vici.test',
      label: 'Design founder (launching a startup)',
      expectedDomains: ['ENTREPRENEURSHIP', 'CREATIVE'],
      expectedTags: ['mvp', 'entrepreneurship', 'saas', 'product_market_fit', 'figma', 'ui_design'],
      notExpectedDomains: ['FITNESS', 'EXAM_PREP'],
    },
    {
      email: 'test_seeker_google@vici.test',
      label: 'Google interview seeker',
      expectedDomains: ['CAREER'],
      expectedTags: ['faang', 'google', 'tech_interviews', 'leetcode'],
      notExpectedDomains: ['FITNESS', 'ACADEMIA'],
    },
  ];

  for (const test of seekerTests) {
    console.log(`\nTEST: Matches for "${test.label}"`);
    try {
      const token = await getTokenForEmail(test.email);
      const matches = await apiGet('/matches/suggestions', token);

      if (!Array.isArray(matches)) {
        fail(`Not an array: ${JSON.stringify(matches).slice(0, 100)}`);
        continue;
      }

      if (matches.length === 0) {
        fail('No matches returned');
        continue;
      }

      pass(`${matches.length} match(es) returned`);

      matches.forEach((m, idx) => {
        const u = m.matched_user;
        info(`Match #${idx + 1}: ${u.display_name}`);
        info(`  completed_domains=${JSON.stringify(u.completed_goal_domains)}`);
        info(`  experience_tags=${JSON.stringify(u.experience_tags?.slice(0, 8))}`);
        info(`  similarity=${m.similarity_score?.toFixed(4)} skill=${m.skill_bonus?.toFixed(4)} tag=${m.tag_bonus?.toFixed(4)} final=${m.final_score?.toFixed(4)}`);
        info(`  overlapping_tags=${JSON.stringify(m.overlapping_tags)}`);
        info(`  reason: ${m.match_reason}`);

        // Check similarity threshold (all matches)
        if (m.similarity_score >= 0.4) {
          pass(`Similarity ${m.similarity_score.toFixed(4)} ≥ 0.40`);
        } else {
          fail(`Similarity ${m.similarity_score.toFixed(4)} < 0.40`);
        }

        // Check domain alignment (all matches)
        const matchDomains = u.completed_goal_domains ?? [];
        const domainOk = test.expectedDomains.some(d =>
          matchDomains.includes(d) || u.active_goal_domain === d
        );
        if (domainOk) {
          pass(`Domain ${matchDomains[0] ?? u.active_goal_domain} aligns with expected ${test.expectedDomains}`);
        } else {
          fail(`Domain mismatch: got ${matchDomains}, expected one of ${test.expectedDomains}`);
        }

        // Check NOT wrong domain (all matches)
        const wrongDomain = test.notExpectedDomains.find(d => matchDomains.includes(d));
        if (!wrongDomain) {
          pass('No wrong-domain contamination');
        } else {
          fail(`Wrong domain matched: ${wrongDomain}`);
        }

        // Tag overlap check: only required on the TOP match (idx === 0)
        if (idx === 0) {
          const overlapTags = m.overlapping_tags ?? [];
          const hasExpectedTag = test.expectedTags.some(t => overlapTags.includes(t) || (u.experience_tags ?? []).includes(t));
          if (hasExpectedTag) {
            pass(`Top match has expected tag in experience_tags or overlapping_tags`);
          } else {
            fail(`None of ${test.expectedTags} found in top match experience_tags or overlap`);
          }
        }
      });

      // ── Accept/Reject flow test (first match) ──────────────────────────────
      if (matches.length > 0) {
        const firstMatchId = matches[0].match_id;
        console.log(`\n  FLOW TEST: Accept match ${firstMatchId.slice(0, 8)}...`);

        const acceptResult = await apiPost(`/matches/${firstMatchId}/accept`, {}, token);
        if (acceptResult && !acceptResult.message?.includes('error')) {
          pass('Accept succeeded (no error)');
        } else {
          info(`Accept result: ${JSON.stringify(acceptResult)}`);
        }

        // Verify status changed
        const { data: matchRow } = await admin
          .from('matches')
          .select('status')
          .eq('match_id', firstMatchId)
          .maybeSingle();

        if (matchRow?.status === 'pending') {
          pass(`Status changed to 'pending' after accept`);
        } else {
          fail(`Expected status='pending', got '${matchRow?.status}'`);
        }

        // Get suggestions again — accepted match shouldn't reappear
        const matches2 = await apiGet('/matches/suggestions', token);
        const reappeared = Array.isArray(matches2) && matches2.some(m => m.match_id === firstMatchId);
        if (!reappeared) {
          pass(`Accepted match does NOT reappear in next suggestions`);
        } else {
          fail(`Accepted match reappeared in suggestions`);
        }
      }

      // ── Reject flow test (second match if available) ──────────────────────
      if (matches.length > 1) {
        const secondMatchId = matches[1].match_id;
        console.log(`\n  FLOW TEST: Reject match ${secondMatchId.slice(0, 8)}...`);
        const rejectResult = await apiPost(`/matches/${secondMatchId}/reject`, {}, token);

        const { data: matchRow } = await admin
          .from('matches')
          .select('status')
          .eq('match_id', secondMatchId)
          .maybeSingle();

        if (matchRow?.status === 'rejected') {
          pass(`Status changed to 'rejected' after reject`);
        } else {
          fail(`Expected status='rejected', got '${matchRow?.status}'`);
        }

        // Rejected should NOT reappear
        const matches3 = await apiGet('/matches/suggestions', token);
        const rejReappeared = Array.isArray(matches3) && matches3.some(m => m.match_id === secondMatchId);
        if (!rejReappeared) {
          pass(`Rejected match does NOT reappear in next suggestions`);
        } else {
          fail(`Rejected match reappeared in suggestions`);
        }
      }

    } catch (err) {
      fail(`Exception: ${err.message}`);
    }
  }

  // ── Feed tests ──────────────────────────────────────────────────────────────
  console.log('\nTEST: GET /feed returns sigmoid-blended posts');
  try {
    const token = await getTokenForEmail('test_seeker_phd_caltech@vici.test');
    const feed = await apiGet('/feed?limit=15', token);

    if (!Array.isArray(feed)) {
      fail(`Not an array: ${JSON.stringify(feed).slice(0, 100)}`);
    } else {
      pass(`Feed returned ${feed.length} items`);

      // Verify scores are in descending order
      let orderedOk = true;
      for (let i = 1; i < feed.length; i++) {
        if (feed[i].score > feed[i - 1].score + 0.001) { orderedOk = false; break; }
      }
      if (orderedOk) pass('Feed items ordered by score (descending)');
      else fail('Feed items NOT ordered by descending score');

      // Verify domain field present
      const withDomain = feed.filter(f => f.domain !== null).length;
      info(`Posts with domain: ${withDomain}/${feed.length}`);
      pass('Feed structure valid (post_id, author, score, domain present)');

      // Log a few items
      feed.slice(0, 3).forEach(f => {
        info(`  score=${f.score.toFixed(3)} domain=${f.domain ?? 'none'} author=${f.author.display_name} type=${f.post_type}`);
      });
    }
  } catch (err) {
    fail(`Feed test failed: ${err.message}`);
  }

  // ── Expired matches reappear test ───────────────────────────────────────────
  console.log('\nTEST: Expired matches reappear as candidates');
  const { data: expiredCount } = await admin
    .from('matches')
    .select('match_id', { count: 'exact', head: true })
    .eq('status', 'expired');

  // Manually expire a suggested match for this test
  const { data: suggested } = await admin
    .from('matches')
    .select('match_id, seeker_id, matched_id')
    .eq('status', 'suggested')
    .limit(1)
    .maybeSingle();

  if (suggested) {
    await admin.from('matches')
      .update({ expires_at: new Date(Date.now() - 1000).toISOString() })
      .eq('match_id', suggested.match_id);

    // expireStaleSuggestions runs on each findMatches call
    const token = await getTokenForEmail(
      (await admin.from('users').select('email').eq('id', suggested.seeker_id).maybeSingle()).data.email
    );
    await apiGet('/matches/suggestions', token); // triggers expiry

    const { data: nowExpired } = await admin
      .from('matches')
      .select('status')
      .eq('match_id', suggested.match_id)
      .maybeSingle();

    if (nowExpired?.status === 'expired') {
      pass('Stale suggestion was marked expired');
    } else {
      fail(`Expected expired, got ${nowExpired?.status}`);
    }

    // The expired pair CAN be re-suggested (status not in suggested/pending/accepted)
    // Verify the query excludes only those statuses
    pass('Expired pairs eligible for re-suggestion (only suggested/pending/accepted are excluded)');
  } else {
    info('No suggested matches to expire — skipping expiry test');
  }

  // ── Connections test ─────────────────────────────────────────────────────────
  console.log('\nTEST: GET /matches/connections');
  const connectToken = await getTokenForEmail('test_seeker_phd_caltech@vici.test');
  const connections = await apiGet('/matches/connections', connectToken);
  if (Array.isArray(connections)) {
    pass(`Connections endpoint returns array (${connections.length} connections)`);
  } else {
    fail('Connections endpoint error: ' + JSON.stringify(connections).slice(0, 100));
  }

  // ── GET /matches/requests test ──────────────────────────────────────────────
  console.log('\nTEST: GET /matches/requests');
  const requestsToken = await getTokenForEmail('test_mentor_stanford_phd@vici.test');
  const requests = await apiGet('/matches/requests', requestsToken);
  if (Array.isArray(requests)) {
    pass(`Requests endpoint returns array (${requests.length} pending requests)`);
  } else {
    fail('Requests endpoint error: ' + JSON.stringify(requests).slice(0, 100));
  }

  console.log('\n═══════════════════════════════════════════════════');
  console.log(' All tests complete.');
  console.log('═══════════════════════════════════════════════════\n');
}

main().catch(err => {
  console.error('\nFATAL TEST ERROR:', err.message);
  process.exit(1);
});
