# AI Model Routing Policy Kit

Free TypeScript starter code for local AI model routing policies, cost caps, risk reviews, and route reports.

Use it when your AI app needs a readable way to decide whether a request should use a low-cost model, a stronger model, a local/controlled model, or be blocked for review.

This is source code, not a hosted routing service.

## What This Helps You Build

- Route AI requests by task type, cost, latency, risk, and data sensitivity.
- Block providers or models for specific requests.
- Require review for critical-risk or regulated-data requests.
- Respect plan-specific provider rules.
- Estimate request cost before selecting a model.
- Produce safe route summaries without logging raw prompt or trait values.
- Add local CLI checks for model catalogs and routing examples.

## What Is Included

- TypeScript model routing policy engine
- Model catalog validator
- Request cost estimator
- Data-sensitivity checks
- Risk review checks
- Provider and model blocklist support
- Plan-specific provider allowlists
- JSON mode, vision, and tool-calling capability checks
- Latency and estimated-cost caps
- Policy rule effects: allow, deny, prefer, review
- Markdown and JSON route reports
- CLI checker
- Passing, blocked, and failing examples
- Next.js route reference
- Vitest test suite
- GitHub Actions workflow reference
- Buyer checklist, package contents, MIT license, and free-product refund note

## Tech Stack

- TypeScript
- Node.js
- TSX
- Vitest

No real AI provider API keys are required for the demos.

## Quickstart

```bash
npm install
npm test
npm run typecheck
npm run build
npm run dev
npm run demo:block
npm run demo:report
```

Run the CLI:

```bash
npm run cli:route
npm run cli:block
tsx src/cli.ts examples/models.fail.json
```

The failing example is intentional. It shows catalog problems such as duplicate IDs, missing providers, invalid token limits, and invalid pricing fields.

## Basic Usage

```ts
import { selectModelRoute } from "ai-model-routing-policy-kit";

const route = selectModelRoute(request, modelCatalog, policy);

if (route.decision === "block") {
  return { ok: false, reason: route.reasons[0] };
}

return {
  provider: route.selected?.provider,
  model: route.selected?.model,
  reviewRequired: route.decision === "review"
};
```

## What This Is Not

- Not a hosted SaaS
- Not an automatic model-performance optimizer
- Not a provider SDK wrapper
- Not a guaranteed cost-reduction system
- Not a compliance, privacy, security, billing, or procurement system
- Not a replacement for production observability, evals, provider benchmarks, or human review

You must review, test, and adapt the code before using it with real users, real payments, production data, regulated workflows, or provider credentials.

## Good Fit

- Indie hackers building AI apps
- SaaS builders adding multiple AI models
- Developers who want a readable model-routing starting point
- Teams that want local routing checks before adopting heavier infrastructure
- Users of Codex, Cursor, Claude Code, or similar coding tools

## Not a Good Fit

- No-code users
- Buyers expecting a hosted dashboard
- Teams expecting automatic model benchmarking
- Teams needing certified compliance or procurement controls
- Buyers who do not want to review TypeScript source code

## License

MIT License. You may use, modify, and adapt this free source kit for your own projects. See `LICENSE.md`.

## Refund / Warranty Note

This is a free downloadable source-code kit. It is provided as-is without warranty. It does not guarantee revenue, cost savings, security, compliance, provider availability, routing correctness, model quality, or production readiness.

## Created By

ArchiNode
