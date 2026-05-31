import {
  selectModelRoute,
  type ModelCandidate,
  type RoutingRequest
} from "../src/index.js";

const models: ModelCandidate[] = [
  {
    id: "openai-fast-small",
    provider: "openai",
    model: "fast-small",
    description: "Low-cost model for simple app-side routing.",
    owner: "ai-platform",
    enabled: true,
    environments: ["production"],
    maxInputTokens: 16000,
    maxOutputTokens: 4000,
    inputCostPer1kTokensUsd: 0.0002,
    outputCostPer1kTokensUsd: 0.0006,
    expectedLatencyMs: 900,
    allowedDataSensitivity: ["public", "internal"],
    capabilities: { taskTypes: ["summarization"], jsonMode: true }
  }
];

export async function POST(request: Request) {
  const body = (await request.json()) as { inputTokens: number; plan?: string };
  const routeRequest: RoutingRequest = {
    taskType: "summarization",
    inputTokens: body.inputTokens,
    expectedOutputTokens: 400,
    environment: "production",
    userPlan: body.plan,
    risk: "medium",
    dataSensitivity: "internal",
    requiresJson: true,
    maxCostUsd: 0.01
  };

  const route = selectModelRoute(routeRequest, models);

  if (route.decision === "block") {
    return Response.json({ ok: false, route }, { status: 422 });
  }

  return Response.json({
    ok: true,
    selectedModel: route.selected,
    decision: route.decision
  });
}
