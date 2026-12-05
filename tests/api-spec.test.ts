/** The published API specification stays true to the route files. */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ERRORS, OPERATIONS, accessErrors, apiMarkdown, openApiDocument } from "@/lib/api-spec";
import { IMPORT_TEMPLATE } from "@/lib/store/imports";

const API = path.join(process.cwd(), "src", "app", "api");

function files(dir: string, keep: (name: string) => boolean): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return files(full, keep);
    return keep(name) ? [full] : [];
  });
}
const routeFiles = (dir: string) => files(dir, (name) => name === "route.ts");

/** Each exported handler: method, path and the permission it checks. */
const handlers = routeFiles(API).flatMap((file) => {
  const source = readFileSync(file, "utf8");
  const route =
    "/api/" +
    path
      .relative(API, path.dirname(file))
      .split(path.sep)
      .map((part) => part.replace(/^\[(\w+)\]$/, "{$1}"))
      .join("/");
  const blocks = source.split(/(?=^export )/m);
  return [...source.matchAll(/^export (?:async function|const) (GET|POST|DELETE|PUT|PATCH)\b/gm)].map((match) => {
    const block = blocks.find((text) => text.startsWith(match[0])) ?? "";
    return { method: match[1], path: route, permission: /requireStaff\(request, "([\w.]+)"\)/.exec(block)?.[1] ?? null };
  });
});

describe("API specification", () => {
  it("documents every route handler, and nothing else", () => {
    const inCode = handlers.map((h) => `${h.method} ${h.path}`).sort();
    const inSpec = OPERATIONS.map((op) => `${op.method} ${op.path}`).sort();
    expect(inSpec).toEqual(inCode);
    expect(new Set(inSpec).size).toBe(inSpec.length);
  });

  it("states the same permission each handler checks", () => {
    for (const handler of handlers.filter((h) => h.permission)) {
      const op = OPERATIONS.find((item) => item.method === handler.method && item.path === handler.path)!;
      expect({ route: `${handler.method} ${handler.path}`, permission: op.access.kind === "staff" ? op.access.permission : op.access.kind }).toEqual({
        route: `${handler.method} ${handler.path}`,
        permission: handler.permission,
      });
    }
  });

  it("only lists error codes the code really returns", () => {
    const source = [...routeFiles(API), ...files(path.join(process.cwd(), "src", "lib"), (name) => name.endsWith(".ts"))]
      .filter((file) => !file.endsWith("api-spec.ts"))
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    const unused = Object.keys(ERRORS).filter((code) => !source.includes(`"${code}"`));
    expect(unused).toEqual([]);
    for (const op of OPERATIONS) {
      for (const code of [...accessErrors(op.access, Boolean(op.body)), ...op.errors]) expect(ERRORS, `${op.method} ${op.path}: ${code}`).toHaveProperty(code);
    }
  });

  it("is published in docs/ exactly as generated (run npm run docs:api)", () => {
    const read = (name: string) => readFileSync(path.join(process.cwd(), "docs", name), "utf8").replace(/\r\n/g, "\n");
    expect(read("openapi.json")).toBe(JSON.stringify(openApiDocument(), null, 2) + "\n");
    expect(read("api.md")).toBe(apiMarkdown());
    expect(read("sales-import-template.csv")).toBe(IMPORT_TEMPLATE);
  });
});
