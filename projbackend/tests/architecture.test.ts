import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve, dirname, relative } from "node:path";
import ts from "typescript";
import { requireLocalTestDatabase } from "./support/local-database.js";

const source = resolve("src");
function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.name === "generated" ? [] : entry.isDirectory() ? files(resolve(dir, entry.name)) : entry.name.endsWith(".ts") ? [resolve(dir, entry.name)] : []);
}
describe("architecture boundaries", () => {
  it("keeps dependency arrows pointing inward and HTTP independent of storage", () => {
    const permitted: Record<string, string[]> = { domain: ["domain"], application: ["application", "domain"], presentation: ["presentation", "application", "domain"], infrastructure: ["infrastructure", "application", "domain", "generated"] };
    const violations: string[] = [];
    for (const file of files(source)) {
      const layer = relative(source, file).split(/[\\/]/)[0];
      if (!permitted[layer]) continue;
      const text = readFileSync(file, "utf8");
      for (const imported of ts.preProcessFile(text, true, true).importedFiles) {
        const specifier = imported.fileName;
        if (!specifier.startsWith(".")) {
          if (layer === "domain" || layer === "application") violations.push(`${relative(source, file)} imports external ${specifier}`);
          continue;
        }
        const target = relative(source, resolve(dirname(file), specifier)).split(/[\\/]/)[0];
        if (!permitted[layer].includes(target)) violations.push(`${relative(source, file)} imports ${specifier}`);
      }
      if (["domain", "application", "presentation"].includes(layer) && /\b(?:PrismaClient|TransactionClient|\$queryRaw|\$transaction)\b/.test(text)) violations.push(`${file} contains database implementation details`);
      if (["domain", "application"].includes(layer) && /\b(?:process\.env|Buffer)\b/.test(text)) violations.push(`${file} depends on Node runtime globals`);
    }
    expect(violations).toEqual([]);
  });
  it("refuses remote test servers and hotel databases before any connection", () => {
    expect(() => requireLocalTestDatabase("mysql://test:example@remote.example/folio_test_run")).toThrow("local loopback");
    expect(() => requireLocalTestDatabase("mysql://test:example@127.0.0.1/folio_hotel")).toThrow("folio_test_");
    expect(() => requireLocalTestDatabase("postgresql://test:example@localhost/folio_test_run")).toThrow();
    expect(requireLocalTestDatabase("mysql://test:example@127.0.0.1/folio_test_run").hostname).toBe("127.0.0.1");
  });
});
