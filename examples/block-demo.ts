import { selectModelRoute, type ModelCandidate, type RoutingPolicy, type RoutingRequest } from "../src/index.js";
import catalog from "./models.current.json" with { type: "json" };
import request from "./request.regulated.json" with { type: "json" };

const typedCatalog = catalog as { models: ModelCandidate[]; policy: RoutingPolicy };
const typedRequest = request as RoutingRequest;
const result = selectModelRoute(typedRequest, typedCatalog.models, typedCatalog.policy);

console.log("Decision:", result.decision);
console.log("Selected:", result.selected?.id ?? "none");
for (const finding of result.findings) {
  console.log(`${finding.severity}: ${finding.code} - ${finding.message}`);
}
