import { type Page } from "@playwright/test";
import * as fs from "fs";

export async function runTest(page: Page, outputDir: string, pageUrl: string) {
  const log = process.env.TESTING_VERDICT_LOG!;
  const write = (s: string) => { console.log(s); fs.appendFileSync(log, s + "\n"); };
  await page.evaluate(() => document.querySelector("[class*=emergent],[id*=emergent-badge]")?.remove());
  const text = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  const expected = ["NEXORA ONE", "Nexora AI", "Sua empresa. Tudo conectado. Uma inteligência.", "Menos trabalho operacional. Mais controle. Mais crescimento."];
  const missing = expected.filter(x => !text.includes(x));
  const a = "C-004.a1";
  write(`ASSERT ${a} ${missing.length === 0 ? "PASS" : "FAIL"}: public entry identity phrases — saw missing=${JSON.stringify(missing)} url=${page.url()}`);
  await page.screenshot({ path: `${outputDir}/C-004_public-entry.png`, fullPage: false });
  write("CASE C-004 " + (missing.length === 0 ? "PASS" : "FAIL"));
  for (const id of ["C-005", "C-006", "C-013", "C-014", "C-015", "C-022", "C-023", "C-024", "C-031", "C-032", "C-033", "C-040", "C-041", "C-042", "C-049", "C-050", "C-051"]) {
    write(`CASE ${id} BLOCKED`);
  }
}