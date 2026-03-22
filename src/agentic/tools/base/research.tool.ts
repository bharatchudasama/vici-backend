import { Injectable } from '@nestjs/common';
import { AgentToolProvider, tagTool } from '../agent-tool.decorator.js';
import { textResult, errorResult } from '../agent-tool.types.js';
import type { AgentTool } from '../agent-tool.types.js';

/**
 * ResearchTool — four specialist research APIs, all free with no registration.
 *
 * Tools:
 *  - arxiv_search       arXiv.org API (2M+ preprints, best for ML/AI/physics/math)
 *  - pubmed_search      NCBI Entrez API (35M+ biomedical papers, free, optional key)
 *  - crossref_search    CrossRef API (150M+ works, DOI resolution, citation counts)
 *  - wikipedia_search   Wikipedia REST API (concept lookup, definitions, overviews)
 *
 * Cost model:
 *  - All four are completely free with no API key required.
 *  - NCBI_API_KEY (optional) raises PubMed rate limit from 3/sec → 10/sec.
 *
 * Usage guidance (for domain planner):
 *  - ML/AI/physics/math recent papers → arxiv_search (preprints before peer review)
 *  - CS/ML with citation counts + peer review → semantic_scholar_search
 *  - All academic fields, cross-field synthesis → openalex_search
 *  - Biomedical/clinical/health → pubmed_search
 *  - DOI lookup / verify citation / find journal metadata → crossref_search
 *  - Concept explanation / background / definitions → wikipedia_search
 */

// ── arXiv Atom XML helpers ────────────────────────────────────────────────────

function extractArxivTag(entry: string, tag: string): string {
  return entry.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`))?.[1]?.trim() ?? '';
}

function extractAllArxivAuthors(entry: string): string[] {
  return [...entry.matchAll(/<name>([^<]+)<\/name>/g)].map((m) => m[1].trim());
}

// ── PubMed types (esummary JSON) ──────────────────────────────────────────────

interface PubMedSummary {
  uid?: string;
  pubdate?: string;
  source?: string;
  authors?: Array<{ name?: string; authtype?: string }>;
  title?: string;
  volume?: string;
  issue?: string;
  pages?: string;
  elocationid?: string;
  articleids?: Array<{ idtype?: string; value?: string }>;
}

interface PubMedSummaryResult {
  uids?: string[];
  [pmid: string]: PubMedSummary | string[] | undefined;
}

// ── CrossRef types ────────────────────────────────────────────────────────────

interface CrossRefWork {
  DOI?: string;
  title?: string[];
  author?: Array<{ given?: string; family?: string }>;
  published?: { 'date-parts'?: number[][] };
  abstract?: string;
  'is-referenced-by-count'?: number;
  'container-title'?: string[];
  publisher?: string;
  type?: string;
}

@Injectable()
@AgentToolProvider({ category: 'research', optional: false })
export class ResearchTool {
  getTools(): AgentTool[] {
    return [
      tagTool(this.arxivSearchTool(), { category: 'research', optional: false }),
      tagTool(this.pubmedSearchTool(), { category: 'research', optional: false }),
      tagTool(this.crossrefSearchTool(), { category: 'research', optional: false }),
      tagTool(this.wikipediaSearchTool(), { category: 'research', optional: false }),
    ];
  }

  // ── arXiv ─────────────────────────────────────────────────────────────────

  private arxivSearchTool(): AgentTool {
    return {
      name: 'arxiv_search',
      description:
        'Search arXiv for preprints and papers (2M+ works: ML, AI, physics, math, CS, biology, economics). ' +
        'Best source for cutting-edge ML/AI papers published in the last 1-2 years before peer review. ' +
        'Returns title, authors, abstract, arXiv ID, and publication date. ' +
        'Use sort=recent for latest work, sort=relevance (default) for most relevant.',
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Search query (e.g. "flash attention transformer" or "diffusion models image generation")',
          },
          max_results: {
            type: 'number',
            description: 'Number of papers to return (1-10, default: 5)',
          },
          sort: {
            type: 'string',
            enum: ['relevance', 'recent', 'cited'],
            description: 'Sort by: relevance (default), recent (newest first), cited (most discussed)',
          },
          category: {
            type: 'string',
            description: 'Optional arXiv category filter (e.g. "cs.AI", "cs.LG", "stat.ML", "q-bio", "econ")',
          },
        },
        required: ['query'],
      },
      riskTier: 0,
      requiresPermission: 'web_search_enabled',
      async execute(_toolCallId, params) {
        const query = params['query'] as string;
        const maxResults = Math.min(10, Math.max(1, (params['max_results'] as number | undefined) ?? 5));
        const sort = (params['sort'] as string | undefined) ?? 'relevance';
        const category = params['category'] as string | undefined;

        // Build arXiv query — scope to category if provided
        const searchQuery = category
          ? `cat:${category} AND all:${query}`
          : `all:${query}`;

        const sortByMap: Record<string, string> = {
          relevance: 'relevance',
          recent: 'lastUpdatedDate',
          cited: 'relevance', // arXiv doesn't expose citation counts — relevance is closest proxy
        };
        const sortBy = sortByMap[sort] ?? 'relevance';

        const url =
          `https://export.arxiv.org/api/query` +
          `?search_query=${encodeURIComponent(searchQuery)}` +
          `&start=0&max_results=${maxResults}` +
          `&sortBy=${sortBy}&sortOrder=descending`;

        try {
          const res = await fetch(url, {
            headers: { 'User-Agent': 'VICI-Agent/1.0' },
            signal: AbortSignal.timeout(15000),
          });

          if (!res.ok) {
            return errorResult(`arXiv search failed: HTTP ${res.status}`);
          }

          const raw = await res.text();
          const entries = raw.match(/<entry>([\s\S]*?)<\/entry>/g) ?? [];

          if (entries.length === 0) {
            return textResult(`No arXiv papers found for "${query}". Try a broader query or different terms.`);
          }

          const papers = entries.map((entry) => {
            const id = extractArxivTag(entry, 'id')
              .replace(/^https?:\/\/arxiv\.org\/abs\//, '')
              .replace(/v\d+$/, '');
            const title = extractArxivTag(entry, 'title').replace(/\s+/g, ' ');
            const summary = extractArxivTag(entry, 'summary').replace(/\s+/g, ' ').slice(0, 700);
            const published = extractArxivTag(entry, 'published').slice(0, 10);
            const authors = extractAllArxivAuthors(entry);

            const firstLast = authors[0]?.split(' ').pop() ?? 'Unknown';
            const citation = authors.length > 1 ? `${firstLast} et al.` : firstLast;
            const year = published.slice(0, 4);
            const allAuthors = authors.slice(0, 5).join(', ');

            return (
              `**[${citation}, ${year}]** "${title}"\n` +
              `arXiv: ${id} | Published: ${published}\n` +
              `Authors: ${allAuthors}${authors.length > 5 ? ` +${authors.length - 5} more` : ''}\n` +
              `Abstract: ${summary}${summary.length >= 700 ? '...' : ''}\n` +
              `URL: https://arxiv.org/abs/${id}`
            );
          });

          return textResult(`arXiv results for "${query}":\n\n${papers.join('\n\n---\n\n')}`);
        } catch (err) {
          return errorResult(`arxiv_search failed: ${(err as Error).message}`);
        }
      },
    };
  }

  // ── PubMed ────────────────────────────────────────────────────────────────

  private pubmedSearchTool(): AgentTool {
    return {
      name: 'pubmed_search',
      description:
        'Search PubMed/NCBI for biomedical and life science papers (35M+ articles: medicine, biology, pharmacology, neuroscience, public health). ' +
        'Returns title, authors, journal, year, DOI, and PubMed link. ' +
        'Best for clinical research, health science, and biomedical topics. ' +
        'Optional: set NCBI_API_KEY for higher rate limits (3/sec → 10/sec).',
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Search query (e.g. "CRISPR gene editing cancer treatment" or "COVID-19 long-term effects")',
          },
          max_results: {
            type: 'number',
            description: 'Number of papers to return (1-10, default: 5)',
          },
          date_range: {
            type: 'string',
            description: 'Optional date filter e.g. "2020/01/01:2024/12/31" or "2023/01/01:3000/12/31" for recent',
          },
        },
        required: ['query'],
      },
      riskTier: 0,
      requiresPermission: 'web_search_enabled',
      async execute(_toolCallId, params) {
        const query = params['query'] as string;
        const maxResults = Math.min(10, Math.max(1, (params['max_results'] as number | undefined) ?? 5));
        const dateRange = params['date_range'] as string | undefined;
        const apiKey = process.env['NCBI_API_KEY'];

        const keyParam = apiKey ? `&api_key=${apiKey}` : '';
        const dateParam = dateRange ? `&datetype=pdat&mindate=${dateRange.split(':')[0]}&maxdate=${dateRange.split(':')[1]}` : '';

        try {
          // Step 1: search for PMIDs
          const searchUrl =
            `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi` +
            `?db=pubmed&term=${encodeURIComponent(query)}&retmax=${maxResults}&retmode=json&sort=relevance` +
            dateParam + keyParam;

          const searchRes = await fetch(searchUrl, {
            headers: { 'User-Agent': 'VICI-Agent/1.0 (mailto:assistant@vici.to)' },
            signal: AbortSignal.timeout(12000),
          });

          if (!searchRes.ok) {
            return errorResult(`PubMed search failed: HTTP ${searchRes.status}`);
          }

          const searchData = (await searchRes.json()) as {
            esearchresult?: { idlist?: string[] };
          };
          const ids = searchData.esearchresult?.idlist ?? [];

          if (ids.length === 0) {
            return textResult(`No PubMed results for "${query}". Try different MeSH terms or a broader query.`);
          }

          // Step 2: fetch summaries for those IDs
          const summaryUrl =
            `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi` +
            `?db=pubmed&id=${ids.join(',')}&retmode=json` + keyParam;

          const summaryRes = await fetch(summaryUrl, {
            headers: { 'User-Agent': 'VICI-Agent/1.0 (mailto:assistant@vici.to)' },
            signal: AbortSignal.timeout(12000),
          });

          if (!summaryRes.ok) {
            return errorResult(`PubMed summary fetch failed: HTTP ${summaryRes.status}`);
          }

          const summaryData = (await summaryRes.json()) as { result?: PubMedSummaryResult };
          const result = summaryData.result ?? {};

          const papers = ids.map((pmid) => {
            const paper = result[pmid] as PubMedSummary | undefined;
            if (!paper || typeof paper === 'object' && 'length' in paper) {
              return `PMID ${pmid}: metadata unavailable`;
            }

            const title = (paper.title ?? 'Untitled').replace(/\.$/, '');
            const authors = (paper.authors ?? [])
              .filter((a) => a.authtype === 'Author')
              .slice(0, 5)
              .map((a) => a.name ?? '')
              .filter(Boolean);

            const firstLast = authors[0]?.split(' ').slice(-1)[0] ?? 'Unknown';
            const citation = authors.length > 1 ? `${firstLast} et al.` : firstLast;
            const year = (paper.pubdate ?? '????').slice(0, 4);

            const journal = paper.source ?? '';
            const volume = paper.volume ? `${paper.volume}` : '';
            const issue = paper.issue ? `(${paper.issue})` : '';
            const pages = paper.pages ? `:${paper.pages}` : '';
            const doi = paper.articleids?.find((a) => a.idtype === 'doi')?.value ?? '';

            return (
              `**[${citation}, ${year}]** "${title}"\n` +
              `Journal: ${journal}${volume}${issue}${pages}\n` +
              `Authors: ${authors.join(', ')}${(paper.authors?.length ?? 0) > 5 ? ` +${(paper.authors?.length ?? 0) - 5} more` : ''}\n` +
              (doi ? `DOI: ${doi}\n` : '') +
              `URL: https://pubmed.ncbi.nlm.nih.gov/${pmid}/`
            );
          });

          return textResult(
            `PubMed results for "${query}" (${ids.length} found):\n\n${papers.join('\n\n---\n\n')}\n\nNote: Use web_fetch on any URL above for the full abstract.`,
          );
        } catch (err) {
          return errorResult(`pubmed_search failed: ${(err as Error).message}`);
        }
      },
    };
  }

  // ── CrossRef ──────────────────────────────────────────────────────────────

  private crossrefSearchTool(): AgentTool {
    return {
      name: 'crossref_search',
      description:
        'Search CrossRef for academic works (150M+ records across all publishers). ' +
        'Best for: resolving a DOI, finding citation counts, discovering papers by specific authors or journals, ' +
        'and verifying publication metadata. Returns DOI, authors, journal, year, citation count, and abstract when available. ' +
        'Free, no API key needed. Use crossref_search when you have a DOI to look up or need authoritative publication metadata.',
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Search query, paper title, or DOI (e.g. "attention is all you need" or "10.48550/arXiv.1706.03762")',
          },
          max_results: {
            type: 'number',
            description: 'Number of results to return (1-10, default: 5)',
          },
          filter_type: {
            type: 'string',
            enum: ['journal-article', 'conference-paper', 'book-chapter', 'preprint', 'dataset'],
            description: 'Optional: filter by publication type',
          },
        },
        required: ['query'],
      },
      riskTier: 0,
      requiresPermission: 'web_search_enabled',
      async execute(_toolCallId, params) {
        const query = params['query'] as string;
        const maxResults = Math.min(10, Math.max(1, (params['max_results'] as number | undefined) ?? 5));
        const filterType = params['filter_type'] as string | undefined;

        // Detect if query is a DOI — use direct works endpoint
        const isDoi = /^10\.\d{4,}\//.test(query.trim());

        const fields = 'DOI,title,author,published,abstract,is-referenced-by-count,container-title,publisher,type';

        let url: string;
        if (isDoi) {
          url = `https://api.crossref.org/works/${encodeURIComponent(query.trim())}`;
        } else {
          url =
            `https://api.crossref.org/works` +
            `?query=${encodeURIComponent(query)}` +
            `&rows=${maxResults}` +
            `&select=${fields}` +
            (filterType ? `&filter=type:${filterType}` : '') +
            `&sort=relevance`;
        }

        try {
          const res = await fetch(url, {
            headers: {
              'User-Agent': 'VICI-Agent/1.0 (mailto:assistant@vici.to)',
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(15000),
          });

          if (!res.ok) {
            return errorResult(`CrossRef search failed: HTTP ${res.status}`);
          }

          const data = (await res.json()) as {
            message?: CrossRefWork | { items?: CrossRefWork[] };
            status?: string;
          };

          const message = data.message;
          const items: CrossRefWork[] = isDoi
            ? [message as CrossRefWork]
            : ((message as { items?: CrossRefWork[] }).items ?? []);

          if (items.length === 0) {
            return textResult(`No CrossRef results for "${query}". Try a different query or a direct DOI.`);
          }

          const papers = items.map((work) => {
            const title = (work.title ?? ['Untitled'])[0];
            const doi = work.DOI ?? '';
            const authors = (work.author ?? []).slice(0, 5)
              .map((a) => [a.given, a.family].filter(Boolean).join(' '))
              .filter(Boolean);

            const firstLast = work.author?.[0]?.family ?? 'Unknown';
            const citation =
              (work.author?.length ?? 0) > 1 ? `${firstLast} et al.` : firstLast;
            const dateParts = work.published?.['date-parts']?.[0];
            const year = dateParts?.[0] ?? '????';

            const journal = work['container-title']?.[0] ?? work.publisher ?? '';
            const citedBy = work['is-referenced-by-count'];

            // Strip JATS XML tags from abstract
            const rawAbstract = work.abstract ?? '';
            const abstract = rawAbstract
              .replace(/<[^>]+>/g, ' ')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 600);

            return (
              `**[${citation}, ${year}]** "${title}"\n` +
              (journal ? `Journal: ${journal}\n` : '') +
              `Authors: ${authors.join(', ')}${(work.author?.length ?? 0) > 5 ? ` +${(work.author?.length ?? 0) - 5} more` : ''}\n` +
              (citedBy !== undefined ? `Cited by: ${citedBy}\n` : '') +
              (doi ? `DOI: ${doi} | URL: https://doi.org/${doi}\n` : '') +
              (abstract ? `Abstract: ${abstract}${rawAbstract.length > 600 ? '...' : ''}` : '')
            );
          });

          return textResult(
            `CrossRef results for "${query}":\n\n${papers.join('\n\n---\n\n')}`,
          );
        } catch (err) {
          return errorResult(`crossref_search failed: ${(err as Error).message}`);
        }
      },
    };
  }

  // ── Wikipedia ─────────────────────────────────────────────────────────────

  private wikipediaSearchTool(): AgentTool {
    return {
      name: 'wikipedia_search',
      description:
        'Look up a concept, term, person, place, or event on Wikipedia. ' +
        'Returns a clean plain-text summary (introduction section). ' +
        'Best for: definitions, background context, historical facts, biographies, and concept explanations. ' +
        'NOT a substitute for academic papers — use for general knowledge and framing only. ' +
        'Free, no API key needed.',
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Concept or topic to look up (e.g. "transformer architecture" or "CRISPR" or "marathon training periodization")',
          },
          language: {
            type: 'string',
            description: 'Wikipedia language code (default: "en"). E.g. "es" for Spanish, "fr" for French.',
          },
        },
        required: ['query'],
      },
      riskTier: 0,
      requiresPermission: 'web_search_enabled',
      async execute(_toolCallId, params) {
        const query = params['query'] as string;
        const lang = (params['language'] as string | undefined) ?? 'en';

        try {
          // Step 1: search for article titles
          const searchUrl =
            `https://${lang}.wikipedia.org/w/api.php` +
            `?action=opensearch&search=${encodeURIComponent(query)}&limit=3&namespace=0&format=json`;

          const searchRes = await fetch(searchUrl, {
            headers: { 'User-Agent': 'VICI-Agent/1.0 (assistant@vici.to)' },
            signal: AbortSignal.timeout(10000),
          });

          if (!searchRes.ok) {
            return errorResult(`Wikipedia search failed: HTTP ${searchRes.status}`);
          }

          // opensearch returns [query, [titles], [descriptions], [urls]]
          const searchData = (await searchRes.json()) as [
            string,
            string[],
            string[],
            string[],
          ];
          const titles = searchData[1] ?? [];
          const urls = searchData[3] ?? [];

          if (titles.length === 0) {
            return textResult(`No Wikipedia article found for "${query}". Try a different search term.`);
          }

          // Step 2: fetch summary for the top result using REST API
          const topTitle = encodeURIComponent(titles[0].replace(/ /g, '_'));
          const summaryUrl = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${topTitle}`;

          const summaryRes = await fetch(summaryUrl, {
            headers: { 'User-Agent': 'VICI-Agent/1.0 (assistant@vici.to)', Accept: 'application/json' },
            signal: AbortSignal.timeout(10000),
          });

          let extractText = '';
          if (summaryRes.ok) {
            const summary = (await summaryRes.json()) as {
              title?: string;
              description?: string;
              extract?: string;
            };
            extractText = summary.extract ?? '';
          }

          // Build output with top match + alternatives
          const parts: string[] = [];
          parts.push(
            `**${titles[0]}**\n` +
            (extractText ? extractText.slice(0, 2000) + (extractText.length > 2000 ? '...' : '') : 'No extract available.') +
            `\nSource: ${urls[0] ?? ''}`,
          );

          if (titles.length > 1) {
            const alternatives = titles
              .slice(1)
              .map((t, i) => `- ${t}: ${urls[i + 1] ?? ''}`)
              .join('\n');
            parts.push(`Other matches:\n${alternatives}`);
          }

          return textResult(parts.join('\n\n'));
        } catch (err) {
          return errorResult(`wikipedia_search failed: ${(err as Error).message}`);
        }
      },
    };
  }
}
