import { describe, expect, it } from "vitest";
import {
  createJsonRouteReport,
  estimateModelCost,
  formatMarkdownRouteReport,
  getRouteCliExitCode,
  selectModelRoute,
  toSafeRequestSummary,
  validateModelCandidate,
  validateModelCatalog,
  type ModelCandidate,
  type RoutingRequest
} from "../src/index.js";

const catalog: ModelCandidate[] = [
  {
    id: "openai-fast-small",
    provider: "openai",
    model: "fast-small",
    description: "Low-cost model for simple AI tasks and routing demos.",
    owner: "ai-platform",
    enabled: true,
    environments: ["development", "staging", "production"],
    maxInputTokens: 16000,
    maxOutputTokens: 4000,
    inputCostPer1kTokensUsd: 0.0002,
    outputCostPer1kTokensUsd: 0.0006,
    expectedLatencyMs: 900,
    allowedDataSensitivity: ["public", "internal"],
    capabilities: {
      taskTypes: ["chat", "summarization", "classification", "extraction"],
      jsonMode: true,
      streaming: true
    }
  },
  {
    id: "anthropic-reasoning-large",
    provider: "anthropic",
    model: "reasoning-large",
    description: "Higher-capability model for review-heavy AI requests.",
    owner: "ai-platform",
    enabled: true,
    environments: ["staging", "production"],
    maxInputTokens: 200000,
    maxOutputTokens: 8000,
    inputCostPer1kTokensUsd: 0.003,
    outputCostPer1kTokensUsd: 0.015,
    expectedLatencyMs: 2800,
    allowedDataSensitivity: ["public", "internal", "sensitive"],
    capabilities: {
      taskTypes: ["chat", "summarization", "classification", "extraction", "tool_call"],
      jsonMode: true,
      toolCalling: true,
      streaming: true
    }
  },
  {
    id: "local-regulated-safe",
    provider: "local",
    model: "regulated-safe",
    description: "Local controlled model for regulated-data routing demos.",
    owner: "security-platform",
    enabled: true,
    environments: ["production"],
    maxInputTokens: 32000,
    maxOutputTokens: 4000,
    inputCostPer1kTokensUsd: 0.001,
    outputCostPer1kTokensUsd: 0.002,
    expectedLatencyMs: 3500,
    allowedDataSensitivity: ["public", "internal", "sensitive", "regulated"],
    capabilities: {
      taskTypes: ["classification", "extraction"],
      jsonMode: true
    }
  }
];

const request: RoutingRequest = {
  taskType: "summarization",
  inputTokens: 2000,
  expectedOutputTokens: 400,
  environment: "production",
  userPlan: "pro",
  risk: "medium",
  dataSensitivity: "internal",
  requiresJson: true,
  maxCostUsd: 0.01,
  traits: {
    promptPreview: "do not leak this text"
  }
};

describe("estimateModelCost", () => {
  it("estimates input and output costs", () => {
    const estimate = estimateModelCost(catalog[0]!, request);
    expect(estimate.inputCostUsd).toBe(0.0004);
    expect(estimate.outputCostUsd).toBe(0.00024);
    expect(estimate.totalCostUsd).toBe(0.00064);
  });
});

describe("selectModelRoute", () => {
  it("routes to the lowest-cost valid model by default", () => {
    const result = selectModelRoute(request, catalog);
    expect(result.decision).toBe("route");
    expect(result.selected?.id).toBe("openai-fast-small");
  });

  it("honors preferred providers when valid", () => {
    const result = selectModelRoute({ ...request, preferredProviders: ["anthropic"], maxCostUsd: 0.05 }, catalog);
    expect(result.selected?.provider).toBe("anthropic");
  });

  it("blocks an explicitly blocked provider", () => {
    const result = selectModelRoute({ ...request, blockedProviders: ["openai"], maxCostUsd: 0.05 }, catalog);
    expect(result.selected?.provider).toBe("anthropic");
  });

  it("blocks if all providers are blocked", () => {
    const result = selectModelRoute({ ...request, blockedProviders: ["openai", "anthropic", "local"] }, catalog);
    expect(result.decision).toBe("block");
    expect(result.reasons.join(" ")).toContain("No model candidate");
  });

  it("blocks when request tokens exceed model limits", () => {
    const result = selectModelRoute({ ...request, inputTokens: 500000 }, catalog);
    expect(result.decision).toBe("block");
    expect(result.findings.some((finding) => finding.code === "input_tokens_exceed_limit")).toBe(true);
  });

  it("blocks when JSON mode is required and unsupported", () => {
    const noJson = [{ ...catalog[0]!, capabilities: { taskTypes: ["summarization"], jsonMode: false } }];
    const result = selectModelRoute({ ...request, requiresJson: true }, noJson);
    expect(result.decision).toBe("block");
    expect(result.findings.some((finding) => finding.code === "json_mode_required")).toBe(true);
  });

  it("blocks when tool calling is required and unsupported", () => {
    const result = selectModelRoute({ ...request, requiresToolCalling: true }, [catalog[0]!]);
    expect(result.decision).toBe("block");
    expect(result.findings.some((finding) => finding.code === "tool_calling_required")).toBe(true);
  });

  it("routes to a model that supports tool calling", () => {
    const result = selectModelRoute({ ...request, taskType: "tool_call", requiresToolCalling: true, maxCostUsd: 0.05 }, catalog);
    expect(result.selected?.id).toBe("anthropic-reasoning-large");
  });

  it("blocks when model data-sensitivity policy is too low", () => {
    const result = selectModelRoute({ ...request, dataSensitivity: "regulated" }, [catalog[0]!, catalog[1]!]);
    expect(result.decision).toBe("block");
    expect(result.findings.some((finding) => finding.code === "data_sensitivity_not_allowed")).toBe(true);
  });

  it("returns review for regulated data when an allowed model exists", () => {
    const result = selectModelRoute({ ...request, taskType: "extraction", dataSensitivity: "regulated" }, catalog);
    expect(result.decision).toBe("review");
    expect(result.selected?.provider).toBe("local");
  });

  it("returns review for critical risk", () => {
    const result = selectModelRoute({ ...request, risk: "critical" }, catalog);
    expect(result.decision).toBe("review");
    expect(result.findings.some((finding) => finding.code === "risk_requires_review")).toBe(true);
  });

  it("blocks when estimated cost exceeds request cap", () => {
    const result = selectModelRoute({ ...request, maxCostUsd: 0.00001 }, catalog);
    expect(result.decision).toBe("block");
    expect(result.findings.some((finding) => finding.code === "estimated_cost_exceeds_cap")).toBe(true);
  });

  it("blocks when latency exceeds the cap", () => {
    const result = selectModelRoute({ ...request, maxLatencyMs: 500 }, catalog);
    expect(result.decision).toBe("block");
    expect(result.findings.some((finding) => finding.code === "latency_exceeds_cap")).toBe(true);
  });

  it("uses plan provider restrictions", () => {
    const result = selectModelRoute({ ...request, maxCostUsd: 0.05 }, catalog, {
      allowedProvidersByPlan: {
        pro: ["anthropic"]
      }
    });
    expect(result.selected?.provider).toBe("anthropic");
  });

  it("uses deny rules before model scoring", () => {
    const result = selectModelRoute(request, catalog, {
      rules: [
        {
          id: "deny-production-routing",
          field: "environment",
          operator: "equals",
          value: "production",
          effect: "deny",
          description: "Do not route this class of request in production."
        }
      ]
    });
    expect(result.decision).toBe("block");
    expect(result.findings[0]?.code).toBe("denied_by_policy_rule");
  });

  it("uses review rules", () => {
    const result = selectModelRoute(request, catalog, {
      rules: [{ id: "review-pro", field: "userPlan", operator: "equals", value: "pro", effect: "review" }]
    });
    expect(result.decision).toBe("review");
    expect(result.findings.some((finding) => finding.code === "review_required_by_rule")).toBe(true);
  });

  it("uses prefer rules to select a provider", () => {
    const result = selectModelRoute({ ...request, maxCostUsd: 0.05 }, catalog, {
      rules: [{ id: "prefer-anthropic", field: "taskType", operator: "equals", value: "summarization", effect: "prefer", provider: "anthropic" }]
    });
    expect(result.selected?.provider).toBe("anthropic");
  });

  it("does not leak raw trait values in request summaries", () => {
    const summary = toSafeRequestSummary(request);
    expect(JSON.stringify(summary)).not.toContain("do not leak");
    expect(summary.traitKeys).toEqual(["promptPreview"]);
  });
});

describe("validateModelCatalog", () => {
  it("passes a clean catalog with warnings only when metadata is complete", () => {
    const report = validateModelCatalog(catalog);
    expect(report.status).toBe("pass");
  });

  it("fails an empty catalog", () => {
    const report = validateModelCatalog([]);
    expect(report.status).toBe("fail");
    expect(report.findings[0]?.code).toBe("empty_model_catalog");
  });

  it("fails duplicate model ids", () => {
    const report = validateModelCatalog([catalog[0]!, catalog[0]!]);
    expect(report.findings.some((finding) => finding.code === "duplicate_model_id")).toBe(true);
  });

  it("finds missing provider and model names", () => {
    const findings = validateModelCandidate({ ...catalog[0]!, provider: "", model: "" });
    expect(findings.some((finding) => finding.code === "missing_provider")).toBe(true);
    expect(findings.some((finding) => finding.code === "missing_model_name")).toBe(true);
  });

  it("finds weak descriptions and missing owners", () => {
    const findings = validateModelCandidate({ ...catalog[0]!, description: "short", owner: "" });
    expect(findings.some((finding) => finding.code === "missing_model_description")).toBe(true);
    expect(findings.some((finding) => finding.code === "missing_model_owner")).toBe(true);
  });

  it("fails invalid token limits and costs", () => {
    const findings = validateModelCandidate({
      ...catalog[0]!,
      maxInputTokens: 0,
      maxOutputTokens: -1,
      inputCostPer1kTokensUsd: -0.1,
      outputCostPer1kTokensUsd: -0.1,
      expectedLatencyMs: -1
    });
    expect(findings.some((finding) => finding.code === "invalid_max_input_tokens")).toBe(true);
    expect(findings.some((finding) => finding.code === "invalid_max_output_tokens")).toBe(true);
    expect(findings.some((finding) => finding.code === "invalid_inputCostPer1kTokensUsd")).toBe(true);
    expect(findings.some((finding) => finding.code === "invalid_outputCostPer1kTokensUsd")).toBe(true);
    expect(findings.some((finding) => finding.code === "invalid_expectedLatencyMs")).toBe(true);
  });

  it("fails invalid data sensitivity values", () => {
    const findings = validateModelCandidate({
      ...catalog[0]!,
      allowedDataSensitivity: ["secret" as "public"]
    });
    expect(findings.some((finding) => finding.code === "invalid_data_sensitivity")).toBe(true);
  });
});

describe("reports and CLI helpers", () => {
  it("formats Markdown and JSON route reports", () => {
    const result = selectModelRoute(request, catalog);
    expect(formatMarkdownRouteReport(result)).toContain("AI Model Route Report");
    expect(JSON.parse(createJsonRouteReport(result)).decision).toBe("route");
    expect(getRouteCliExitCode(result)).toBe(0);
  });

  it("formats catalog reports", () => {
    const report = validateModelCatalog(catalog);
    expect(formatMarkdownRouteReport(report)).toContain("AI Model Catalog Report");
    expect(getRouteCliExitCode(report)).toBe(0);
  });

  it("returns CLI exit 1 for blocked routes", () => {
    const result = selectModelRoute({ ...request, blockedProviders: ["openai", "anthropic", "local"] }, catalog);
    expect(getRouteCliExitCode(result)).toBe(1);
  });
});
