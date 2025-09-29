import SwaggerParser from "@apidevtools/swagger-parser";
import fs from "fs-extra";
import Handlebars from "handlebars";
import path from "path";
import process from "process";

function chooseExpectedStatus(op) {
  const preferred = ["200", "201", "202", "204"];
  const responses = op.responses || {};
  for (const p of preferred) {
    if (responses[p]) return parseInt(p, 10);
  }
  const keys = Object.keys(responses);
  if (keys.length > 0) return parseInt(keys[0], 10);
  return 200;
}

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
      const expected = chooseExpectedStatus(op);
      const methodName = (
        op.operationId || method + pathKey.replace(/[\/{}]/g, "_")
      ).replace(/[^A-Za-z0-9_]/g, "_");

      operations.push({
        methodName,
        httpMethod: method.toUpperCase(),
        httpMethodLower: method.toLowerCase(),
        path: pathKey,
        expectedStatus: expected,
      });

      planLines.push(`## ${method.toUpperCase()} ${pathKey}`);
      planLines.push(`- Summary: ${summaryOf(op)}`);
      planLines.push(`- Expected success status: \`${expected}\``);
      const produces = (
        op.responses &&
        Object.values(op.responses)
          .map((r) => (r?.content ? Object.keys(r.content) : []))
          .flat()
      ).filter(Boolean);
      if (produces.length) {
        planLines.push(
          `- Response content types: ${Array.from(new Set(produces))
            .map((s) => `\`${s}\``)
            .join(", ")}`
        );
      }
      const params = op.parameters || [];
      if (params.length) {
        planLines.push(`- Parameters:`);
        for (const p of params) {
          planLines.push(
            `  - \`${p.name}\` in **${p.in}** (required: ${!!p.required})`
          );
        }
      }
      planLines.push("");
    }
  }

  const className = "ApiTests";
  const javaCode = template({ className, operations, baseUrl: defaultServer });

  await fs.writeFile(path.join(outDir, `${className}.java`), javaCode, "utf8");
  await fs.writeFile(
    path.join(outDir, `test-plan.md`),
    planLines.join("\n"),
    "utf8"
  );

  console.log(`Wrote ${path.join(outDir, `${className}.java`)}`);
  console.log(`Wrote ${path.join(outDir, "test-plan.md")}`);
}

async function main() {
  const specFile = process.argv[2] || "specs/sample.yaml";
  if (!(await fs.pathExists(specFile))) {
    console.error(`Specification file not found: ${specFile}`);
    process.exit(1);
  }
  const api = await SwaggerParser.dereference(specFile);
  await generate(api, "./generated");
}

main().catch((err) => {
  console.error("Error:", err);
  process.exit(1);
});
