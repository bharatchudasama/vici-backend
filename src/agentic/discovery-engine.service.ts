import { Injectable, Logger } from '@nestjs/common';
import { LlmRouterService } from '../llm/llm-router.service.js';
import { LlmTaskType } from '../llm/llm-task-type.enum.js';
import {
  DISCOVERY_QUERY_SYSTEM,
  buildDiscoveryQueryMessage,
} from '../llm/prompts/discovery-query.prompt.js';
import { SupabaseService } from '../supabase/supabase.service.js';
import { SandboxService } from './sandbox.service.js';
import type { DiscoveryCandidate } from './interfaces/agentic.interface.js';

// Minimum probe success score to promote to tool_registry
const PROMOTE_THRESHOLD = 0.6;

@Injectable()
export class DiscoveryEngineService {
  private readonly logger = new Logger(DiscoveryEngineService.name);

  constructor(
    private readonly llm: LlmRouterService,
    private readonly supabase: SupabaseService,
    private readonly sandbox: SandboxService,
  ) {}

  /**
   * Discover a tool/package for an unknown capability.
   *
   * Pipeline:
   * 1. LLM query expansion → search phrases + candidate package names
   * 2. npm + PyPI metadata lookup
   * 3. Rank candidates by relevance × maintenance × trust × historical wins
   * 4. Lambda probe: install + test best candidate
   * 5. If probe succeeds → register in tool_registry + cache in capability_wins
   */
  async discover(
    capability: string,
    taskContext: string,
  ): Promise<DiscoveryCandidate | null> {
    this.logger.log(`[Discovery] discovering: "${capability}"`);

    // Step 1: LLM query expansion
    let expansion: {
      search_phrases: string[];
      python_packages: string[];
      node_packages: string[];
      preferred_language: 'python' | 'node';
      rationale: string;
    };

    try {
      const raw = await this.llm.complete({
        taskType: LlmTaskType.DISCOVERY_QUERY,
        systemPrompt: DISCOVERY_QUERY_SYSTEM,
        userMessage: buildDiscoveryQueryMessage(capability, taskContext),
        maxTokens: 512,
      });
      const json = this.extractJson(raw);
      expansion = JSON.parse(json) as typeof expansion;
    } catch (err) {
      this.logger.warn(
        `[Discovery] query expansion failed: ${(err as Error).message}`,
      );
      return null;
    }

    // Step 2: Fetch candidate metadata
    const candidates: DiscoveryCandidate[] = [];

    const pyPkgs = (expansion.python_packages ?? []).slice(0, 3);
    const npmPkgs = (expansion.node_packages ?? []).slice(0, 3);

    await Promise.allSettled([
      ...pyPkgs.map((pkg) =>
        this.fetchPyPICandidate(pkg, capability, candidates),
      ),
      ...npmPkgs.map((pkg) =>
        this.fetchNpmCandidate(pkg, capability, candidates),
      ),
    ]);

    if (candidates.length === 0) {
      this.logger.warn(`[Discovery] no candidates found for "${capability}"`);
      return null;
    }

    // Step 3: Rank
    candidates.sort((a, b) => b.final_score - a.final_score);
    const best = candidates[0];

    this.logger.debug(
      `[Discovery] best candidate: ${best.name} (${best.language}) score=${best.final_score.toFixed(3)}`,
    );

    // Step 4: Lambda probe
    const probeResult = await this.probe(best, capability);

    if (!probeResult.success) {
      this.logger.warn(
        `[Discovery] probe failed for ${best.name}: ${probeResult.error}`,
      );
      // Try second candidate if available
      if (candidates[1]) {
        const probe2 = await this.probe(candidates[1], capability);
        if (probe2.success) {
          await this.promote(candidates[1], capability, probe2.output ?? '');
          return candidates[1];
        }
      }
      return null;
    }

    // Step 5: Promote to tool_registry
    if (best.final_score >= PROMOTE_THRESHOLD) {
      await this.promote(best, capability, probeResult.output ?? '');
    }

    return best;
  }

  private async fetchPyPICandidate(
    pkg: string,
    capability: string,
    out: DiscoveryCandidate[],
  ): Promise<void> {
    try {
      const resp = await fetch(`https://pypi.org/pypi/${pkg}/json`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!resp.ok) return;

      const data = (await resp.json()) as {
        info?: {
          name?: string;
          summary?: string;
          version?: string;
          downloads?: { last_month?: number };
        };
      };
      const info = data.info;
      if (!info?.name) return;

      const maintenance = this.computeMaintenanceScore(
        info.downloads?.last_month ?? 0,
        'pypi',
      );
      const relevance = this.computeRelevance(capability, info.summary ?? '');

      out.push({
        name: info.name,
        description: info.summary ?? '',
        install_cmd: `pip install ${info.name}`,
        language: 'python',
        source: 'pypi',
        relevance_score: relevance,
        maintenance_score: maintenance,
        trust_score: 0.8,
        final_score: relevance * 0.5 + maintenance * 0.3 + 0.8 * 0.2,
      });
    } catch {
      // ignore fetch errors
    }
  }

  private async fetchNpmCandidate(
    pkg: string,
    capability: string,
    out: DiscoveryCandidate[],
  ): Promise<void> {
    try {
      const resp = await fetch(`https://registry.npmjs.org/${pkg}`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!resp.ok) return;

      const data = (await resp.json()) as {
        name?: string;
        description?: string;
        'dist-tags'?: { latest?: string };
      };
      if (!data.name) return;

      const maintenance = 0.7; // rough default for npm
      const relevance = this.computeRelevance(
        capability,
        data.description ?? '',
      );

      out.push({
        name: data.name,
        description: data.description ?? '',
        install_cmd: `npm install ${data.name}`,
        language: 'node',
        source: 'npm',
        relevance_score: relevance,
        maintenance_score: maintenance,
        trust_score: 0.75,
        final_score: relevance * 0.5 + maintenance * 0.3 + 0.75 * 0.2,
      });
    } catch {
      // ignore fetch errors
    }
  }

  private async probe(
    candidate: DiscoveryCandidate,
    capability: string,
  ): Promise<{ success: boolean; output?: string; error?: string }> {
    // Generate a minimal probe script
    const probeCode =
      candidate.language === 'python'
        ? this.buildPyProbe(candidate.name, capability)
        : this.buildJsProbe(candidate.name, capability);

    try {
      // Use a synthetic userId/goalId for discovery probes
      const result = await this.sandbox.executeCode('discovery', 'discovery', {
        language: candidate.language === 'python' ? 'python' : 'node',
        code: probeCode,
      });

      const success = result.exit_code === 0;
      return {
        success,
        output: result.stdout.slice(0, 500),
        error: result.stderr.slice(0, 200),
      };
    } catch (err) {
      return { success: false, error: (err as Error).message };
    }
  }

  private buildPyProbe(pkgName: string, _capability: string): string {
    return [
      `import subprocess`,
      `import sys`,
      `result = subprocess.run([sys.executable, '-m', 'pip', 'install', '${pkgName}', '--quiet'], capture_output=True)`,
      `if result.returncode != 0:`,
      `    sys.exit(1)`,
      `import importlib`,
      `mod = importlib.import_module('${pkgName.replace(/-/g, '_')}')`,
      `print(f"OK: {mod.__name__} imported successfully")`,
    ].join('\n');
  }

  private buildJsProbe(pkgName: string, _capability: string): string {
    return [
      `const { execSync } = require('child_process');`,
      `try {`,
      `  execSync('npm install ${pkgName} --quiet', { stdio: 'inherit' });`,
      `  require('${pkgName}');`,
      `  console.log('OK: ${pkgName} loaded successfully');`,
      `} catch (e) {`,
      `  process.exit(1);`,
      `}`,
    ].join('\n');
  }

  private async promote(
    candidate: DiscoveryCandidate,
    capability: string,
    probeOutput: string,
  ): Promise<void> {
    try {
      const description = `${capability}: ${candidate.description}`.slice(
        0,
        500,
      );
      const embedding = await this.llm.embed(description);

      await this.supabase.admin.from('tool_registry').upsert(
        {
          tool_name: `${candidate.language}_${candidate.name.replace(/[^a-z0-9]/gi, '_')}`,
          description,
          input_schema: {
            type: 'object',
            properties: {
              code: {
                type: 'string',
                description: 'Code to execute using this package',
              },
            },
            required: ['code'],
          },
          execution_type:
            candidate.language === 'python' ? 'lambda_python' : 'lambda_js',
          execution_config: {
            install_cmd: candidate.install_cmd,
            package: candidate.name,
            probe_output: probeOutput.slice(0, 300),
          },
          is_reversible: true,
          category: 'discovered',
          tags: [candidate.source, candidate.language, 'auto_discovered'],
          embedding: JSON.stringify(embedding),
          quality_score: candidate.final_score,
          is_active: true,
          meta_data: {
            discovered_at: new Date().toISOString(),
            source: candidate.source,
          },
        },
        { onConflict: 'tool_name' },
      );

      this.logger.log(
        `[Discovery] promoted ${candidate.name} to tool_registry`,
      );
    } catch (err) {
      this.logger.warn(`[Discovery] promote failed: ${(err as Error).message}`);
    }
  }

  private computeRelevance(capability: string, description: string): number {
    const capLower = capability.toLowerCase();
    const descLower = description.toLowerCase();
    const words = capLower.split(/\s+/);
    const matches = words.filter(
      (w) => w.length > 3 && descLower.includes(w),
    ).length;
    return Math.min(1, 0.3 + (matches / Math.max(words.length, 1)) * 0.7);
  }

  private computeMaintenanceScore(
    monthlyDownloads: number,
    _source: string,
  ): number {
    if (monthlyDownloads > 1_000_000) return 1.0;
    if (monthlyDownloads > 100_000) return 0.85;
    if (monthlyDownloads > 10_000) return 0.7;
    if (monthlyDownloads > 1_000) return 0.55;
    return 0.4;
  }

  private extractJson(raw: string): string {
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenced) return fenced[1].trim();
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start !== -1 && end !== -1) return raw.slice(start, end + 1);
    return raw.trim();
  }
}
