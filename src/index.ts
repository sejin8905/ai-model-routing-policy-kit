export type EnvironmentName = "development" | "staging" | "production" | string;
export type ModelDecision = "route" | "block" | "review";
export type FindingSeverity = "info" | "warn" | "blocker";
export type ReportStatus = "pass" | "warn" | "fail";
export type RiskLevel = "low" | "medium" | "high" | "critical";
export type DataSensitivity = "public" | "internal" | "sensitive" | "regulated";
export type TaskType = "chat" | "summarization" | "classification" | "extraction" | "tool_call" | "embedding" | "vision" | string;
export type RuleOperator = "equals" | "not_equals" | "in" | "not_in" | "contains" | "exists" | "missing";
export type RouteRuleEffect = "allow" | "deny" | "prefer" | "review";

export interface ModelCapability {
  taskTypes?: TaskType[];
  jsonMode?: boolean;
  vision?: boolean;
  toolCalling?: boolean;
  streaming?: boolean;
}

export interface ModelCandidate {
  id: string;
  provider: string;
  model: string;
  enabled: boolean;
  description?: string;
  owner?: string;
  environments?: EnvironmentName[];
  maxInputTokens: number;
  maxOutputTokens: number;
  inputCostPer1kTokensUsd: number;
  outputCostPer1kTokensUsd: number;
  expectedLatencyMs?: number;
  allowedDataSensitivity?: DataSensitivity[];
  capabilities?: ModelCapability;
  tags?: string[];
}

export interface RoutingRequest {
  taskType: TaskType;
  inputTokens: number;
  expectedOutputTokens?: number;
  environment: EnvironmentName;
  userPlan?: string;
  risk: RiskLevel;
  dataSensitivity: DataSensitivity;
  requiresJson?: boolean;
  requiresVision?: boolean;
  requiresToolCalling?: boolean;
  maxLatencyMs?: number;
  maxCostUsd?: number;
  preferredProviders?: string[];
  blockedProviders?: string[];
  traits?: Record<string, unknown>;
}

export interface RouteRule {
  id: string;
  description?: string;
  field: string;
  operator: RuleOperator;
  value?: unknown;
  effect: RouteRuleEffect;
  provider?: string;
  modelId?: string;
}

export interface RoutingPolicy {
  blockedProviders?: string[];
  blockedModelIds?: string[];
  allowedProvidersByPlan?: Record<string, string[]>;
  requireReviewForRisks?: RiskLevel[];
  requireReviewForDataSensitivity?: DataSensitivity[];
  maxEstimatedCostUsd?: number;
  maxLatencyMs?: number;
  preferLowestCost?: boolean;
  preferProviderOrder?: string[];
  rules?: RouteRule[];
}

export interface RoutingFinding {
  code: string;
  severity: FindingSeverity;
  message: string;
  modelId?: string;
  ruleId?: string;
  path?: string;
}

export interface ModelCostEstimate {
  modelId: string;
  inputCostUsd: number;
  outputCostUsd: number;
  totalCostUsd: number;
}

export interface ModelRouteOption {
  model: ModelCandidate;
  estimate: ModelCostEstimate;
  score: number;
  reasons: string[];
  warnings: string[];
}

export interface ModelRouteResult {
  decision: ModelDecision;
  selected?: {
    id: string;
    provider: string;
    model: string;
    estimatedCostUsd: number;
    expectedLatencyMs?: number;
  };
  alternatives: Array<{
    id: string;
    provider: string;
    model: string;
    estimatedCostUsd: number;
    expectedLatencyMs?: number;
  }>;
  reasons: string[];
  findings: RoutingFinding[];
  request: SafeRequestSummary;
}

export interface CatalogReport {
  status: ReportStatus;
  checkedModelCount: number;
  findings: RoutingFinding[];
  summary: {
    blockerCount: number;
    warningCount: number;
    infoCount: number;
  };
}

export interface SafeRequestSummary {
  taskType: TaskType;
  environment: EnvironmentName;
  risk: RiskLevel;
  dataSensitivity: DataSensitivity;
  inputTokens: number;
  expectedOutputTokens: number;
  userPlan?: string;
  requiresJson: boolean;
  requiresVision: boolean;
  requiresToolCalling: boolean;
  traitKeys: string[];
}

const DEFAULT_POLICY: Required<RoutingPolicy> = {
  blockedProviders: [],
  blockedModelIds: [],
  allowedProvidersByPlan: {},
  requireReviewForRisks: ["critical"],
  requireReviewForDataSensitivity: ["regulated"],
  maxEstimatedCostUsd: Number.POSITIVE_INFINITY,
  maxLatencyMs: Number.POSITIVE_INFINITY,
  preferLowestCost: true,
  preferProviderOrder: [],
  rules: []
};

const SENSITIVITY_ORDER: Record<DataSensitivity, number> = {
  public: 1,
  internal: 2,
  sensitive: 3,
  regulated: 4
};

export function getDefaultRoutingPolicy(overrides: RoutingPolicy = {}): Required<RoutingPolicy> {
  return {
    ...DEFAULT_POLICY,
    ...overrides,
    blockedProviders: overrides.blockedProviders ?? DEFAULT_POLICY.blockedProviders,
    blockedModelIds: overrides.blockedModelIds ?? DEFAULT_POLICY.blockedModelIds,
    allowedProvidersByPlan: overrides.allowedProvidersByPlan ?? DEFAULT_POLICY.allowedProvidersByPlan,
    requireReviewForRisks: overrides.requireReviewForRisks ?? DEFAULT_POLICY.requireReviewForRisks,
    requireReviewForDataSensitivity: overrides.requireReviewForDataSensitivity ?? DEFAULT_POLICY.requireReviewForDataSensitivity,
    preferProviderOrder: overrides.preferProviderOrder ?? DEFAULT_POLICY.preferProviderOrder,
    rules: overrides.rules ?? DEFAULT_POLICY.rules
  };
}

export function estimateModelCost(model: ModelCandidate, request: RoutingRequest): ModelCostEstimate {
  const outputTokens = request.expectedOutputTokens ?? 0;
  const inputCostUsd = (request.inputTokens / 1000) * model.inputCostPer1kTokensUsd;
  const outputCostUsd = (outputTokens / 1000) * model.outputCostPer1kTokensUsd;
  return {
    modelId: model.id,
    inputCostUsd: roundCost(inputCostUsd),
    outputCostUsd: roundCost(outputCostUsd),
    totalCostUsd: roundCost(inputCostUsd + outputCostUsd)
  };
}

export function selectModelRoute(
  request: RoutingRequest,
  models: ModelCandidate[],
  policyInput: RoutingPolicy = {}
): ModelRouteResult {
  const policy = getDefaultRoutingPolicy(policyInput);
  const findings: RoutingFinding[] = [];
  const reasons: string[] = [];

  if (!Array.isArray(models) || models.length === 0) {
    return {
      decision: "block",
      alternatives: [],
      reasons: ["Model catalog is empty."],
      findings: [{ code: "empty_model_catalog", severity: "blocker", message: "No model candidates were provided." }],
      request: toSafeRequestSummary(request)
    };
  }

  const catalogReport = validateModelCatalog(models);
  findings.push(...catalogReport.findings.filter((finding) => finding.severity === "blocker"));

  if (policy.requireReviewForRisks.includes(request.risk)) {
    findings.push({
      code: "risk_requires_review",
      severity: "warn",
      message: `Request risk "${request.risk}" requires manual review before automatic routing.`
    });
  }

  if (policy.requireReviewForDataSensitivity.includes(request.dataSensitivity)) {
    findings.push({
      code: "data_sensitivity_requires_review",
      severity: "warn",
      message: `Data sensitivity "${request.dataSensitivity}" requires review before automatic routing.`
    });
  }

  const blockedByRule = findMatchingRules(policy.rules, request).filter((rule) => rule.effect === "deny");
  if (blockedByRule.length > 0) {
    return {
      decision: "block",
      alternatives: [],
      reasons: blockedByRule.map((rule) => `Denied by rule "${rule.id}".`),
      findings: blockedByRule.map((rule) => ({
        code: "denied_by_policy_rule",
        severity: "blocker",
        message: rule.description ?? `Denied by routing rule "${rule.id}".`,
        ruleId: rule.id
      })),
      request: toSafeRequestSummary(request)
    };
  }

  const routeOptions: ModelRouteOption[] = [];
  for (const model of models) {
    const assessment = assessModelCandidate(model, request, policy);
    findings.push(...assessment.findings);
    if (assessment.blocked) continue;
    routeOptions.push({
      model,
      estimate: estimateModelCost(model, request),
      score: scoreModel(model, request, policy),
      reasons: assessment.reasons,
      warnings: assessment.warnings
    });
  }

  if (routeOptions.length === 0) {
    return {
      decision: "block",
      alternatives: [],
      reasons: ["No model candidate satisfied the routing policy."],
      findings,
      request: toSafeRequestSummary(request)
    };
  }

  const preferredRules = findMatchingRules(policy.rules, request).filter((rule) => rule.effect === "prefer");
  const sorted = routeOptions.sort((a, b) => compareRouteOptions(a, b, policy, preferredRules));
  const selected = sorted[0];
  if (!selected) {
    return {
      decision: "block",
      alternatives: [],
      reasons: ["No model route could be selected."],
      findings,
      request: toSafeRequestSummary(request)
    };
  }

  const reviewRuleMatches = findMatchingRules(policy.rules, request).filter((rule) => rule.effect === "review");
  for (const rule of reviewRuleMatches) {
    findings.push({
      code: "review_required_by_rule",
      severity: "warn",
      message: rule.description ?? `Routing rule "${rule.id}" requires review.`,
      ruleId: rule.id
    });
  }

  reasons.push(...selected.reasons);
  if (policy.preferLowestCost) reasons.push("Selected the lowest scored valid route after policy filtering.");

  const decision: ModelDecision = findings.some((finding) => finding.code.includes("requires_review") || finding.code === "review_required_by_rule")
    ? "review"
    : "route";

  return {
    decision,
    selected: summarizeRouteOption(selected),
    alternatives: sorted.slice(1, 4).map(summarizeRouteOption),
    reasons,
    findings,
    request: toSafeRequestSummary(request)
  };
}

export function validateModelCatalog(models: ModelCandidate[]): CatalogReport {
  const findings: RoutingFinding[] = [];
  const seen = new Map<string, number>();

  if (!Array.isArray(models) || models.length === 0) {
    findings.push({ code: "empty_model_catalog", severity: "blocker", message: "Model catalog is empty." });
  }

  for (const [index, model] of (models ?? []).entries()) {
    const path = `models[${index}]`;
    if (model?.id) seen.set(model.id, (seen.get(model.id) ?? 0) + 1);
    findings.push(...validateModelCandidate(model, path));
  }

  for (const [id, count] of seen.entries()) {
    if (count > 1) {
      findings.push({
        code: "duplicate_model_id",
        severity: "blocker",
        message: `Model id "${id}" appears ${count} times.`,
        modelId: id
      });
    }
  }

  return {
    status: statusFromFindings(findings),
    checkedModelCount: models?.length ?? 0,
    findings,
    summary: summarizeFindings(findings)
  };
}

export function validateModelCandidate(model: ModelCandidate, path = "model"): RoutingFinding[] {
  const findings: RoutingFinding[] = [];
  if (!model || typeof model !== "object") {
    return [{ code: "invalid_model", severity: "blocker", message: "Model candidate must be an object.", path }];
  }

  if (!hasAnyText(model.id)) findings.push({ code: "missing_model_id", severity: "blocker", message: "Model is missing id.", path: `${path}.id` });
  if (!hasAnyText(model.provider)) findings.push({ code: "missing_provider", severity: "blocker", message: "Model is missing provider.", path: `${path}.provider`, modelId: model.id });
  if (!hasAnyText(model.model)) findings.push({ code: "missing_model_name", severity: "blocker", message: "Model is missing model name.", path: `${path}.model`, modelId: model.id });
  if (!hasUsefulText(model.description)) findings.push({ code: "missing_model_description", severity: "warn", message: `Model "${model.id || path}" has no useful description.`, path: `${path}.description`, modelId: model.id });
  if (!hasAnyText(model.owner)) findings.push({ code: "missing_model_owner", severity: "warn", message: `Model "${model.id || path}" has no owner.`, path: `${path}.owner`, modelId: model.id });

  if (!Number.isFinite(model.maxInputTokens) || model.maxInputTokens <= 0) {
    findings.push({ code: "invalid_max_input_tokens", severity: "blocker", message: `Model "${model.id || path}" must have positive maxInputTokens.`, path: `${path}.maxInputTokens`, modelId: model.id });
  }

  if (!Number.isFinite(model.maxOutputTokens) || model.maxOutputTokens < 0) {
    findings.push({ code: "invalid_max_output_tokens", severity: "blocker", message: `Model "${model.id || path}" must have non-negative maxOutputTokens.`, path: `${path}.maxOutputTokens`, modelId: model.id });
  }

  for (const [field, value] of [
    ["inputCostPer1kTokensUsd", model.inputCostPer1kTokensUsd],
    ["outputCostPer1kTokensUsd", model.outputCostPer1kTokensUsd],
    ["expectedLatencyMs", model.expectedLatencyMs]
  ] as const) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
      findings.push({ code: `invalid_${field}`, severity: "blocker", message: `Model "${model.id || path}" has invalid ${field}.`, path: `${path}.${field}`, modelId: model.id });
    }
  }

  if (model.allowedDataSensitivity) {
    for (const item of model.allowedDataSensitivity) {
      if (!["public", "internal", "sensitive", "regulated"].includes(item)) {
        findings.push({ code: "invalid_data_sensitivity", severity: "blocker", message: `Model "${model.id || path}" has invalid allowedDataSensitivity "${String(item)}".`, path: `${path}.allowedDataSensitivity`, modelId: model.id });
      }
    }
  }

  return findings;
}

export function toSafeRequestSummary(request: RoutingRequest): SafeRequestSummary {
  return {
    taskType: request.taskType,
    environment: request.environment,
    risk: request.risk,
    dataSensitivity: request.dataSensitivity,
    inputTokens: request.inputTokens,
    expectedOutputTokens: request.expectedOutputTokens ?? 0,
    userPlan: request.userPlan,
    requiresJson: Boolean(request.requiresJson),
    requiresVision: Boolean(request.requiresVision),
    requiresToolCalling: Boolean(request.requiresToolCalling),
    traitKeys: Object.keys(request.traits ?? {}).sort()
  };
}

export function formatMarkdownRouteReport(report: CatalogReport | ModelRouteResult): string {
  if ("checkedModelCount" in report) {
    return formatCatalogReport(report);
  }

  const lines = [
    "# AI Model Route Report",
    "",
    `Decision: ${report.decision}`,
    report.selected ? `Selected: ${report.selected.provider}/${report.selected.model} (${report.selected.id})` : "Selected: none",
    report.selected ? `Estimated cost: $${report.selected.estimatedCostUsd.toFixed(6)}` : "",
    "",
    "## Request",
    "",
    `- Task: ${report.request.taskType}`,
    `- Environment: ${report.request.environment}`,
    `- Risk: ${report.request.risk}`,
    `- Data sensitivity: ${report.request.dataSensitivity}`,
    ""
  ].filter(Boolean);

  if (report.reasons.length > 0) {
    lines.push("## Reasons", "");
    for (const reason of report.reasons) lines.push(`- ${reason}`);
    lines.push("");
  }

  if (report.alternatives.length > 0) {
    lines.push("## Alternatives", "");
    for (const option of report.alternatives) {
      lines.push(`- ${option.provider}/${option.model}: $${option.estimatedCostUsd.toFixed(6)}`);
    }
    lines.push("");
  }

  if (report.findings.length > 0) {
    lines.push("## Findings", "");
    for (const finding of report.findings) {
      lines.push(`- [${finding.severity}] ${finding.code}: ${finding.message}`);
    }
  } else {
    lines.push("No findings.");
  }

  return lines.join("\n");
}

export function createJsonRouteReport(report: CatalogReport | ModelRouteResult): string {
  return JSON.stringify(report, null, 2);
}

export function getRouteCliExitCode(report: CatalogReport | ModelRouteResult): 0 | 1 {
  if ("status" in report) return report.status === "fail" ? 1 : 0;
  return report.decision === "block" ? 1 : 0;
}

function assessModelCandidate(model: ModelCandidate, request: RoutingRequest, policy: Required<RoutingPolicy>) {
  const findings: RoutingFinding[] = [];
  const reasons: string[] = [];
  const warnings: string[] = [];

  function block(code: string, message: string) {
    findings.push({ code, severity: "blocker", message, modelId: model.id });
  }

  if (!model.enabled) block("model_disabled", `Model "${model.id}" is disabled.`);
  if (policy.blockedProviders.includes(model.provider) || request.blockedProviders?.includes(model.provider)) {
    block("provider_blocked", `Provider "${model.provider}" is blocked by policy or request.`);
  }
  if (policy.blockedModelIds.includes(model.id)) block("model_blocked", `Model "${model.id}" is blocked by policy.`);
  if (model.environments && !model.environments.includes(request.environment)) block("environment_not_allowed", `Model "${model.id}" is not allowed in ${request.environment}.`);
  if (request.inputTokens > model.maxInputTokens) block("input_tokens_exceed_limit", `Request input tokens exceed maxInputTokens for "${model.id}".`);
  if ((request.expectedOutputTokens ?? 0) > model.maxOutputTokens) block("output_tokens_exceed_limit", `Expected output tokens exceed maxOutputTokens for "${model.id}".`);

  if (request.requiresJson && model.capabilities?.jsonMode !== true) block("json_mode_required", `Request requires JSON mode but "${model.id}" does not advertise it.`);
  if (request.requiresVision && model.capabilities?.vision !== true) block("vision_required", `Request requires vision but "${model.id}" does not advertise it.`);
  if (request.requiresToolCalling && model.capabilities?.toolCalling !== true) block("tool_calling_required", `Request requires tool calling but "${model.id}" does not advertise it.`);
  if (model.capabilities?.taskTypes && !model.capabilities.taskTypes.includes(request.taskType)) block("task_type_not_supported", `Model "${model.id}" does not list task "${request.taskType}".`);

  const allowedSensitivities = model.allowedDataSensitivity ?? ["public", "internal", "sensitive"];
  const maxAllowedSensitivity = Math.max(...allowedSensitivities.map((item) => SENSITIVITY_ORDER[item] ?? 0));
  if (SENSITIVITY_ORDER[request.dataSensitivity] > maxAllowedSensitivity) {
    block("data_sensitivity_not_allowed", `Model "${model.id}" is not allowed for ${request.dataSensitivity} data.`);
  }

  const allowedProviders = request.userPlan ? policy.allowedProvidersByPlan[request.userPlan] : undefined;
  if (allowedProviders && !allowedProviders.includes(model.provider)) {
    block("plan_provider_not_allowed", `Provider "${model.provider}" is not allowed for plan "${request.userPlan}".`);
  }

  const estimate = estimateModelCost(model, request);
  const maxCost = Math.min(policy.maxEstimatedCostUsd, request.maxCostUsd ?? Number.POSITIVE_INFINITY);
  if (estimate.totalCostUsd > maxCost) block("estimated_cost_exceeds_cap", `Estimated cost $${estimate.totalCostUsd.toFixed(6)} exceeds cap $${maxCost.toFixed(6)}.`);

  const latencyCap = Math.min(policy.maxLatencyMs, request.maxLatencyMs ?? Number.POSITIVE_INFINITY);
  if (model.expectedLatencyMs !== undefined && model.expectedLatencyMs > latencyCap) {
    block("latency_exceeds_cap", `Expected latency ${model.expectedLatencyMs}ms exceeds cap ${latencyCap}ms.`);
  }

  if (request.preferredProviders?.includes(model.provider)) reasons.push(`Provider "${model.provider}" is preferred by request.`);
  if (estimate.totalCostUsd === 0) warnings.push(`Model "${model.id}" has zero estimated cost in catalog; verify pricing data is intentional.`);

  return { blocked: findings.length > 0, findings, reasons, warnings };
}

function scoreModel(model: ModelCandidate, request: RoutingRequest, policy: Required<RoutingPolicy>): number {
  const estimate = estimateModelCost(model, request);
  let score = estimate.totalCostUsd * 100000;
  if (model.expectedLatencyMs !== undefined) score += model.expectedLatencyMs / 1000;
  const providerIndex = policy.preferProviderOrder.indexOf(model.provider);
  if (providerIndex >= 0) score -= (policy.preferProviderOrder.length - providerIndex) * 10;
  if (request.preferredProviders?.includes(model.provider)) score -= 100000;
  return score;
}

function compareRouteOptions(a: ModelRouteOption, b: ModelRouteOption, policy: Required<RoutingPolicy>, preferredRules: RouteRule[]): number {
  const aRuleBoost = preferredRules.some((rule) => rule.provider === a.model.provider || rule.modelId === a.model.id) ? -100000 : 0;
  const bRuleBoost = preferredRules.some((rule) => rule.provider === b.model.provider || rule.modelId === b.model.id) ? -100000 : 0;
  return (a.score + aRuleBoost) - (b.score + bRuleBoost);
}

function summarizeRouteOption(option: ModelRouteOption) {
  return {
    id: option.model.id,
    provider: option.model.provider,
    model: option.model.model,
    estimatedCostUsd: option.estimate.totalCostUsd,
    expectedLatencyMs: option.model.expectedLatencyMs
  };
}

function findMatchingRules(rules: RouteRule[], request: RoutingRequest): RouteRule[] {
  return rules.filter((rule) => matchesRule(rule, request));
}

function matchesRule(rule: RouteRule, request: RoutingRequest): boolean {
  const actual = getRequestValue(request, rule.field);
  switch (rule.operator) {
    case "equals":
      return Object.is(actual, rule.value);
    case "not_equals":
      return !Object.is(actual, rule.value);
    case "in":
      return Array.isArray(rule.value) && rule.value.some((item) => Object.is(item, actual));
    case "not_in":
      return Array.isArray(rule.value) && !rule.value.some((item) => Object.is(item, actual));
    case "contains":
      return Array.isArray(actual) ? actual.some((item) => Object.is(item, rule.value)) : String(actual ?? "").includes(String(rule.value ?? ""));
    case "exists":
      return actual !== undefined && actual !== null && actual !== "";
    case "missing":
      return actual === undefined || actual === null || actual === "";
  }
}

function getRequestValue(request: RoutingRequest, field: string): unknown {
  if (field.startsWith("traits.")) return request.traits?.[field.slice("traits.".length)];
  return (request as unknown as Record<string, unknown>)[field];
}

function formatCatalogReport(report: CatalogReport): string {
  const lines = [
    "# AI Model Catalog Report",
    "",
    `Status: ${report.status}`,
    `Models checked: ${report.checkedModelCount}`,
    `Blockers: ${report.summary.blockerCount}`,
    `Warnings: ${report.summary.warningCount}`,
    `Info: ${report.summary.infoCount}`,
    ""
  ];
  if (report.findings.length === 0) {
    lines.push("No findings.");
    return lines.join("\n");
  }
  lines.push("## Findings", "");
  for (const finding of report.findings) {
    const location = finding.path ? ` (${finding.path})` : "";
    lines.push(`- [${finding.severity}] ${finding.code}${location}: ${finding.message}`);
  }
  return lines.join("\n");
}

function roundCost(value: number): number {
  return Number(value.toFixed(8));
}

function hasAnyText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function hasUsefulText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length >= 12;
}

function statusFromFindings(findings: RoutingFinding[]): ReportStatus {
  if (findings.some((finding) => finding.severity === "blocker")) return "fail";
  if (findings.some((finding) => finding.severity === "warn")) return "warn";
  return "pass";
}

function summarizeFindings(findings: RoutingFinding[]) {
  return {
    blockerCount: findings.filter((finding) => finding.severity === "blocker").length,
    warningCount: findings.filter((finding) => finding.severity === "warn").length,
    infoCount: findings.filter((finding) => finding.severity === "info").length
  };
}
