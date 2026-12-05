/** npm run docs:api: writes docs/openapi.json, docs/api.md and the sales import template. */
import { mkdirSync, writeFileSync } from "node:fs";
import { apiMarkdown, openApiDocument } from "../src/lib/api-spec";
import { IMPORT_TEMPLATE } from "../src/lib/store/imports";

mkdirSync("docs", { recursive: true });
writeFileSync("docs/openapi.json", JSON.stringify(openApiDocument(), null, 2) + "\n");
writeFileSync("docs/api.md", apiMarkdown());
writeFileSync("docs/sales-import-template.csv", IMPORT_TEMPLATE);
console.log("Wrote docs/openapi.json, docs/api.md and docs/sales-import-template.csv.");
