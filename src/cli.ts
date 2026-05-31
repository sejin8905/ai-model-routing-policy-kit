#!/usr/bin/env node
import { readFileSync } from "node:fs";
import process from "node:process";
import {
  createJsonRouteReport,
  formatMarkdownRouteReport,
  getRouteCliExitCode,
  selectModelRoute,
  validateModelCatalog,
  type ModelCandidate,
  type RoutingPolicy,
  type RoutingRequest
} from "./index.js";

interface CatalogFile {
  models: ModelCandidate[];
  policy?: RoutingPolicy;
}

function usage() {
  console.log(`AI Model Routing Policy Kit

Usage:
  ai-model-route-check examples/models.current.json --request examples/request.standard.json
  ai-model-route-check examples/models.current.json --request examples/request.regulated.json
  ai-model-route-check examples/models.fail.json
  ai-model-route-check examples/models.current.json --request examples/request.standard.json --json
`);
}

function parseArgs(argv: string[]) {
  const args: { catalog?: string; request?: string; json?: boolean; help?: boolean } = {};
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (item === "--help" || item === "-h") args.help = true;
    else if (item === "--request") {
      args.request = argv[index + 1];
      index += 1;
    } else if (item === "--json") args.json = true;
    else if (!args.catalog) args.catalog = item;
  }
  return args;
}

function readCatalog(filePath: string): CatalogFile {
  const parsed = JSON.parse(readFileSync(filePath, "utf8")) as CatalogFile;
  if (!Array.isArray(parsed.models)) throw new Error(`Catalog file "${filePath}" must contain a models array.`);
  return parsed;
}

function readRequest(filePath: string): RoutingRequest {
  const parsed = JSON.parse(readFileSync(filePath, "utf8")) as RoutingRequest;
  if (!parsed.taskType || !parsed.environment || !parsed.risk || !parsed.dataSensitivity) {
    throw new Error(`Request file "${filePath}" is missing required routing fields.`);
  }
  return parsed;
}

const args = parseArgs(process.argv.slice(2));

if (args.help || !args.catalog) {
  usage();
  process.exit(args.help ? 0 : 1);
}

try {
  const catalog = readCatalog(args.catalog);
  const report = args.request
    ? selectModelRoute(readRequest(args.request), catalog.models, catalog.policy)
    : validateModelCatalog(catalog.models);
  console.log(args.json ? createJsonRouteReport(report) : formatMarkdownRouteReport(report));
  process.exit(getRouteCliExitCode(report));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
