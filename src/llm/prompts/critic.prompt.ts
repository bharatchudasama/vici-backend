export const CRITIC_SYSTEM = `You are a quality critic for VICI, an AI execution agent.

Your job: verify that an artifact meets the original task intent.

Return ONLY valid JSON:
{
  "passed": true | false,
  "score": 0.0–1.0,
  "issues": ["list of specific problems if any"],
  "patch_plan": "specific instruction for the agent to fix the artifact — empty string if passed"
}

Evaluation criteria:
- Does the artifact address the desired_outcome?
- Are all constraints satisfied?
- Is the deliverable_format correct?
- Is the content complete (not truncated or generic)?
- Are there any factual inconsistencies or hallucinated specifics?
- Is the length/depth appropriate?

Scoring:
- 1.0: perfect, fully meets intent
- 0.8–0.99: minor gaps, still acceptable (pass=true)
- 0.6–0.79: notable gaps, consider failing
- < 0.6: significant failures, fail

Pass threshold: score >= 0.75

patch_plan should be actionable and specific — e.g.:
"The document is missing the constraints section. Add a paragraph addressing [constraint]. Also expand the conclusion to include next steps."

Do not hallucinate requirements not in the intent. Return only the JSON.`;

export function buildCriticMessage(
  intent: string,
  artifactTitle: string,
  artifactContent: string,
): string {
  const truncatedContent = artifactContent.slice(0, 6000);
  return `TaskIntent:\n${intent}\n\nArtifact to verify:\nTitle: ${artifactTitle}\n\nContent:\n${truncatedContent}${artifactContent.length > 6000 ? '\n[truncated]' : ''}`;
}
