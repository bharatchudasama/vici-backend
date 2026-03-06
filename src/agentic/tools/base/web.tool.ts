import { Injectable } from '@nestjs/common';
import { AgentToolProvider, tagTool } from '../agent-tool.decorator.js';
import { textResult, errorResult } from '../agent-tool.types.js';
import type { AgentTool } from '../agent-tool.types.js';

// Domain blocklist for web_fetch (security)
const BLOCKED_DOMAINS = new Set([
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '169.254.169.254', // AWS metadata
  '10.0.',
  '192.168.',
  '172.16.',
]);

@Injectable()
@AgentToolProvider({ category: 'web', optional: false })
export class WebTool {
  getTools(): AgentTool[] {
    return [
      tagTool(this.webSearchTool(), { category: 'web', optional: false }),
      tagTool(this.webFetchTool(), { category: 'web', optional: false }),
    ];
  }

  private webSearchTool(): AgentTool {
    return {
      name: 'web_search',
      description:
        'Search the internet for current information. Returns titles, snippets, and URLs.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search query' },
          num_results: {
            type: 'number',
            description: 'Number of results (1-10, default: 5)',
          },
        },
        required: ['query'],
      },
      riskTier: 0,
      requiresPermission: 'web_search_enabled',
      async execute(_toolCallId, params) {
        const query = params['query'] as string;
        const numResults = Math.min(
          10,
          Math.max(1, (params['num_results'] as number | undefined) ?? 5),
        );

        try {
          // Use DuckDuckGo Lite as a lightweight search option
          const searchUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
          const response = await fetch(searchUrl, {
            headers: { 'User-Agent': 'VICI-Agent/1.0' },
            signal: AbortSignal.timeout(10000),
          });

          if (!response.ok) {
            return errorResult(`Web search failed: HTTP ${response.status}`);
          }

          const data = (await response.json()) as {
            AbstractText?: string;
            AbstractURL?: string;
            AbstractSource?: string;
            RelatedTopics?: Array<{ Text?: string; FirstURL?: string }>;
          };

          const results: string[] = [];

          if (data.AbstractText) {
            results.push(
              `**${data.AbstractSource ?? 'Summary'}** (${data.AbstractURL})\n${data.AbstractText}`,
            );
          }

          const topics = (data.RelatedTopics ?? []).slice(
            0,
            numResults - results.length,
          );
          for (const topic of topics) {
            if (topic.Text && topic.FirstURL) {
              results.push(`**Result**: ${topic.Text}\nURL: ${topic.FirstURL}`);
            }
          }

          if (results.length === 0) {
            return textResult(
              `No results found for "${query}". Try a different search query or use web_fetch with a specific URL.`,
            );
          }

          return textResult(results.join('\n\n---\n\n'));
        } catch (err) {
          return errorResult(`web_search failed: ${(err as Error).message}`);
        }
      },
    };
  }

  private webFetchTool(): AgentTool {
    return {
      name: 'web_fetch',
      description:
        'Fetch the content of a specific URL and return it as text. Good for reading articles, documentation, and web pages.',
      inputSchema: {
        type: 'object',
        properties: {
          url: {
            type: 'string',
            description: 'Full URL to fetch (must be https://)',
          },
          extract_text_only: {
            type: 'boolean',
            description: 'If true, strip HTML tags (default: true)',
          },
        },
        required: ['url'],
      },
      riskTier: 0,
      requiresPermission: 'web_search_enabled',
      async execute(_toolCallId, params) {
        const url = params['url'] as string;

        // Security: only HTTPS, no internal networks
        if (!url.startsWith('https://')) {
          return errorResult('Only HTTPS URLs are allowed.');
        }

        const hostname = new URL(url).hostname;
        for (const blocked of BLOCKED_DOMAINS) {
          if (hostname.includes(blocked)) {
            return errorResult(
              `Access denied: ${hostname} is a blocked domain.`,
            );
          }
        }

        try {
          const response = await fetch(url, {
            headers: {
              'User-Agent': 'VICI-Agent/1.0',
              Accept: 'text/html,text/plain,application/json',
            },
            signal: AbortSignal.timeout(15000),
          });

          if (!response.ok) {
            return errorResult(
              `web_fetch failed: HTTP ${response.status} for ${url}`,
            );
          }

          const contentType = response.headers.get('content-type') ?? '';
          const text = await response.text();

          let content: string;
          if (contentType.includes('application/json')) {
            content = text;
          } else {
            // Strip HTML tags for cleaner text
            content = text
              .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
              .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
              .replace(/<[^>]+>/g, ' ')
              .replace(/\s+/g, ' ')
              .trim();
          }

          // Limit to 20K chars
          const truncated = content.slice(0, 20000);
          return textResult(
            `Content from ${url}:\n\n${truncated}${content.length > 20000 ? '\n\n[Content truncated at 20,000 chars]' : ''}`,
          );
        } catch (err) {
          return errorResult(`web_fetch failed: ${(err as Error).message}`);
        }
      },
    };
  }
}
