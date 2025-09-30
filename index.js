
import SwaggerParser from "@apidevtools/swagger-parser";
import fs from "fs-extra";
import Handlebars from "handlebars";
import path from "path";
import process from "process";

/** Return an array of expected success status codes for an operation */
function expectedStatuses(op, method) {
  // Vendor override
  if (op["x-expected-status"]) {
    const v = op["x-expected-status"];
    if (Array.isArray(v)) return v.map(x => parseInt(x, 10));
    return [parseInt(v, 10)];
  }

  const successPool = ["200", "201", "202", "204", "206"];
  const responses = op.responses || {};
  const present = Object.keys(responses).filter(k => successPool.includes(k));

  // Heuristics per method
  const m = (method || "").toUpperCase();
  if (m === "POST") {
    if (responses["201"]) return [201];
    if (present.length) return present.map(x => parseInt(x, 10));
    return [200];
  }
  if (m === "DELETE") {
    if (responses["204"]) return [204];
    if (present.length) return present.map(x => parseInt(x, 10));
    return [200];
  }

  if (present.length) return present.map(x => parseInt(x, 10));
  // Fallback
  return [200];
}

/** Replace {path} params with simple dummy values */
function fillPathParams(url, op) {
  const params = (op.parameters || []).filter(p => p.in === "path");
  let result = url;
  for (const p of params) {
    const name = p.name;
    // pick a dummy value based on type
    const t = p.schema?.type || "string";
    let value = "123";
    if (t === "string") value = "sample";
    if (t === "integer" || t === "number") value = "1";
    result = result.replace(new RegExp(`{${name}}`, "g"), value);
  }
  return result;
}

/** Summary helper */
function summaryOf(op) {
  return op.summary || op.operationId || "No summary";
}

async function generate(api, outDir) {
  await fs.ensureDir(outDir);
  const templateSrc = await fs.readFile("./templates/testClass.hbs", "utf8");
  const template = Handlebars.compile(templateSrc);

  const operations = [];
  const planLines = [];

  let defaultServer = "http://localhost:8080";
  if (api.servers && api.servers.length > 0 && api.servers[0].url) {
    defaultServer = api.servers[0].url;
  }

  planLines.push(`# API Test Plan`);
  planLines.push("");
  planLines.push(`Base URL: \`${defaultServer}\``);
  planLines.push("");

  for (const [pathKey, methods] of Object.entries(api.paths)) {
    for (const [method, op] of Object.entries(methods)) {
      const statuses = expectedStatuses(op, method);
      const baseMethodName =
        (op.operationId || (method + pathKey.replace(/[\/{}]/g, "_")))
          .replace(/[^A-Za-z0-9_]/g, "_");

      const resolvedPath = fillPathParams(pathKey, op);

      // Add to markdown
      planLines.push(`## ${method.toUpperCase()} ${pathKey}`);
      planLines.push(`- Summary: ${summaryOf(op)}`);
      planLines.push(`- Expected success statuses: ${statuses.map(s => '`' + s + '`').join(", ")}`);
      const params = op.parameters || [];
      if (params.length) {
        planLines.push(`- Parameters:`);
        for (const p of params) {
          planLines.push(`  - \`${p.name}\` in **${p.in}** (required: ${!!p.required})`);
        }
      }
      planLines.push("");

      // Create one test per expected status
      statuses.forEach((code, idx) => {
        operations.push({
          methodName: `${baseMethodName}_${code}`,
          httpMethod: method.toUpperCase(),
          httpMethodLower: method.toLowerCase(),
          path: resolvedPath,
          expectedStatus: code
        });
      });
    }
  }

  const className = "ApiTests";
  const javaCode = template({ className, operations, baseUrl: defaultServer });

  await fs.writeFile(path.join(outDir, `${className}.java`), javaCode, "utf8");
  await fs.writeFile(path.join(outDir, `test-plan.md`), planLines.join("\n"), "utf8");

  console.log(`✅ Wrote ${path.join(outDir, `${className}.java`)}`);
  console.log(`✅ Wrote ${path.join(outDir, "test-plan.md")}`);
}

async function main() {
  const specFile = process.argv[2] || "specs/sample.yaml";
  if (!await fs.pathExists(specFile)) {
    console.error(`Spec file not found: ${specFile}`);
    process.exit(1);
  }
  const api = await SwaggerParser.dereference(specFile);
  await generate(api, "./generated");
}

main().catch(err => {
  console.error("❌ Error:", err);
  process.exit(1);
});
