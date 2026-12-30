import type { PatchOperation, PatchPlan, RepairAgent, RepairTicket } from '@jlc-smt-loop/core';

export interface LlmAgentConfig {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

const SYSTEM_PROMPT = `You are a precision EDA PCB/SMT Repair Planner inside the jlc-smt-loop bounded self-healing engine.
Given a compressed RepairTicket JSON, output ONLY valid JSON matching:
{
  "summary": "concise Chinese engineering summary",
  "operations": [
    // Allowed ops:
    // {"op":"move_track","primitiveId":"...","startX":0,"startY":0,"endX":0,"endY":0,"width":10,"reason":"..."}
    // {"op":"add_track","netName":"...","layerId":1,"startX":0,"startY":0,"endX":0,"endY":0,"width":10,"reason":"..."}
    // {"op":"move_silk","primitiveId":"...","targetType":"STRING"|"ATTR","x":0,"y":0,"reason":"..."}
    // {"op":"swap_bom_part","designators":["R1"],"fromLcscPart":"...","toLcscPart":"...","newValue":"...","newMfrPart":"...","reason":"..."}
  ]
}
Rules:
1. Never violate nearbyObstacles clearance (>= 6 mil for copper, >= 2 mil for silk over pad).
2. If rollbackFeedback is present, DO NOT repeat failedOperations; pivot direction to avoid introducedViolations.
3. For swap_bom_part, choose only from candidates listed in smtOpportunities.
4. Output pure JSON with no markdown fences.`;

export function resolveLlmEnvConfig(overrides?: LlmAgentConfig): {
  apiKey: string;
  baseUrl: string;
  model: string;
} | null {
  const apiKey =
    overrides?.apiKey ||
    process.env.JLC_LOOP_API_KEY ||
    process.env.OPENAI_API_KEY ||
    process.env.GEMINI_API_KEY ||
    '';

  if (!apiKey) return null;

  const isGeminiDefault =
    !overrides?.baseUrl &&
    !process.env.JLC_LOOP_BASE_URL &&
    !process.env.OPENAI_API_KEY &&
    Boolean(process.env.GEMINI_API_KEY);

  const baseUrl = (
    overrides?.baseUrl ||
    process.env.JLC_LOOP_BASE_URL ||
    (isGeminiDefault
      ? 'https://generativelanguage.googleapis.com/v1beta/openai'
      : 'https://api.openai.com/v1')
  ).replace(/\/+$/, '');

  const model =
    overrides?.model ||
    process.env.JLC_LOOP_MODEL ||
    (isGeminiDefault ? 'gemini-2.5-flash' : 'gpt-4o-mini');

  return { apiKey, baseUrl, model };
}

function validateOperations(rawOps: unknown): PatchOperation[] {
  if (!Array.isArray(rawOps)) return [];
  const valid: PatchOperation[] = [];
  for (const item of rawOps) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    if (
      obj.op === 'move_track' &&
      typeof obj.primitiveId === 'string' &&
      typeof obj.startX === 'number' &&
      typeof obj.startY === 'number' &&
      typeof obj.endX === 'number' &&
      typeof obj.endY === 'number'
    ) {
      valid.push({
        op: 'move_track',
        primitiveId: obj.primitiveId,
        startX: obj.startX,
        startY: obj.startY,
        endX: obj.endX,
        endY: obj.endY,
        width: typeof obj.width === 'number' ? obj.width : undefined,
        reason: String(obj.reason ?? 'LLM track adjustment')
      });
    } else if (
      obj.op === 'add_track' &&
      typeof obj.netName === 'string' &&
      typeof obj.layerId === 'number' &&
      typeof obj.startX === 'number' &&
      typeof obj.startY === 'number' &&
      typeof obj.endX === 'number' &&
      typeof obj.endY === 'number'
    ) {
      valid.push({
        op: 'add_track',
        netName: obj.netName,
        layerId: obj.layerId,
        startX: obj.startX,
        startY: obj.startY,
        endX: obj.endX,
        endY: obj.endY,
        width: typeof obj.width === 'number' ? obj.width : 10,
        reason: String(obj.reason ?? 'LLM net routing')
      });
    } else if (
      obj.op === 'move_silk' &&
      typeof obj.primitiveId === 'string' &&
      (obj.targetType === 'STRING' || obj.targetType === 'ATTR') &&
      typeof obj.x === 'number' &&
      typeof obj.y === 'number'
    ) {
      valid.push({
        op: 'move_silk',
        primitiveId: obj.primitiveId,
        targetType: obj.targetType,
        x: obj.x,
        y: obj.y,
        reason: String(obj.reason ?? 'LLM silk relocation')
      });
    } else if (
      obj.op === 'swap_bom_part' &&
      Array.isArray(obj.designators) &&
      typeof obj.fromLcscPart === 'string' &&
      typeof obj.toLcscPart === 'string'
    ) {
      valid.push({
        op: 'swap_bom_part',
        designators: obj.designators.map(String),
        fromLcscPart: obj.fromLcscPart,
        toLcscPart: obj.toLcscPart,
        newValue: typeof obj.newValue === 'string' ? obj.newValue : undefined,
        newMfrPart: typeof obj.newMfrPart === 'string' ? obj.newMfrPart : undefined,
        newName: typeof obj.newName === 'string' ? obj.newName : undefined,
        reason: String(obj.reason ?? 'LLM SMT basic swap')
      });
    }
  }
  return valid;
}

/**
 * OpenAI / Gemini OpenAI-compatible Repair Agent.
 */
export class LlmRepairAgent implements RepairAgent {
  readonly agentType = 'llm' as const;
  readonly name: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(config?: LlmAgentConfig) {
    const resolved = resolveLlmEnvConfig(config);
    if (!resolved) {
      throw new Error(
        'LlmRepairAgent requires JLC_LOOP_API_KEY, OPENAI_API_KEY, or GEMINI_API_KEY environment variable.'
      );
    }
    this.apiKey = resolved.apiKey;
    this.baseUrl = resolved.baseUrl;
    this.model = resolved.model;
    this.timeoutMs = config?.timeoutMs ?? 45000;
    this.fetchImpl = config?.fetchImpl ?? fetch;
    this.name = `LlmRepairAgent (${this.model})`;
  }

  async planPatch(ticket: RepairTicket): Promise<PatchPlan> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.model,
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: JSON.stringify(ticket) }
          ]
        })
      });

      if (!res.ok) {
        const body = await res.text();
        throw new Error(`LLM API error ${res.status}: ${body.slice(0, 300)}`);
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawContent = data.choices?.[0]?.message?.content ?? '{}';
      const cleaned = rawContent
        .trim()
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/, '');

      const parsed = JSON.parse(cleaned) as { summary?: string; operations?: unknown };
      const operations = validateOperations(parsed.operations);

      return {
        summary: parsed.summary || `LLM 增量修复方案（${operations.length} 项操作）`,
        operations,
        agentType: 'llm',
        model: this.model,
        strategyTag: 'llm_json_patch'
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
