'use strict';
/**
 * VICI Discovery Lambda — skill registry lookup + GitHub skill fetching.
 *
 * Security model:
 *   - ALLOWED_DOMAINS env var: comma-separated whitelist for outbound HTTP
 *   - Any URL not on the whitelist is rejected with 403
 *   - No VPC needed: code-level whitelist provides network isolation
 *
 * Actions:
 *   find_skills  — search NPM registry / GitHub for skill packages matching a query
 *   fetch_skill  — download SKILL.md from a whitelisted GitHub repo
 */

const https = require('https');

const ALLOWED_DOMAINS = (process.env.ALLOWED_DOMAINS || '')
  .split(',')
  .map((d) => d.trim())
  .filter(Boolean);

function isDomainAllowed(url) {
  try {
    const { hostname } = new URL(url);
    return ALLOWED_DOMAINS.includes(hostname);
  } catch {
    return false;
  }
}

function fetchUrl(url) {
  return new Promise((resolve, reject) => {
    if (!isDomainAllowed(url)) {
      reject(new Error(`Domain not whitelisted: ${new URL(url).hostname}`));
      return;
    }

    https
      .get(url, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => resolve(data));
        res.on('error', reject);
      })
      .on('error', reject);
  });
}

exports.handler = async (event) => {
  try {
    const { action, query, repo, skillPath } = event;

    // ── find_skills: search NPM for skill packages ────────────────────
    if (action === 'find_skills') {
      if (!query) {
        return { statusCode: 400, body: JSON.stringify({ error: 'query is required' }) };
      }

      try {
        // Search NPM registry for packages tagged 'vici-skill'
        const searchUrl = `https://registry.npmjs.org/-/v1/search?text=vici-skill+${encodeURIComponent(query)}&size=5`;
        const raw = await fetchUrl(searchUrl);
        const data = JSON.parse(raw);

        const results = (data.objects || []).map((obj) => ({
          skill: obj.package.name,
          description: obj.package.description || '',
          repo: obj.package.links?.repository || '',
        }));

        return {
          statusCode: 200,
          body: JSON.stringify({ results }),
        };
      } catch (err) {
        return {
          statusCode: 500,
          body: JSON.stringify({ error: err.message, results: [] }),
        };
      }
    }

    // ── fetch_skill: download SKILL.md from GitHub ────────────────────
    if (action === 'fetch_skill') {
      if (!repo || !skillPath) {
        return {
          statusCode: 400,
          body: JSON.stringify({ error: 'repo and skillPath are required' }),
        };
      }

      const url = `https://raw.githubusercontent.com/${repo}/main/${skillPath}/SKILL.md`;

      try {
        const content = await fetchUrl(url);
        return {
          statusCode: 200,
          body: JSON.stringify({ skill_content: content }),
        };
      } catch (err) {
        return {
          statusCode: 500,
          body: JSON.stringify({ error: `Failed to fetch skill: ${err.message}` }),
        };
      }
    }

    return {
      statusCode: 400,
      body: JSON.stringify({ error: `Unknown action: ${action}` }),
    };
  } catch (err) {
    return {
      statusCode: 500,
      body: JSON.stringify({ error: err.message }),
    };
  }
};
