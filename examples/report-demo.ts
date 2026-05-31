import { formatMarkdownRouteReport, validateModelCatalog, type ModelCandidate } from "../src/index.js";
import badCatalog from "./models.fail.json" with { type: "json" };

const typedCatalog = badCatalog as { models: ModelCandidate[] };
const report = validateModelCatalog(typedCatalog.models);

console.log(formatMarkdownRouteReport(report));
