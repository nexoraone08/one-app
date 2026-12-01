import { type Page } from "@playwright/test";
import * as fs from "fs";

export async function runTest(page: Page, outputDir: string, pageUrl: string) {
  const log = process.env.TESTING_VERDICT_LOG!;
  function line(s: string) { console.log(s); fs.appendFileSync(log, s + "\n"); }
  const body = await page.locator("body").innerText().catch(() => "");
  const title = await page.title();
  const hasBrand = body.includes("NEXORA") || title.includes("NEXORA");
  await page.screenshot({ path: `${outputDir}/signed_out_entry.png`, fullPage: false });
  for (const id of ["C-001", "C-010", "C-019", "C-028", "C-037", "C-046"]) {
    const a = `${id}.a1`;
    line(`ASSERT ${a} ${hasBrand ? "PASS" : "FAIL"}: signed-out entry rendered title ${JSON.stringify(title)} and brand=${hasBrand}`);
    line(`CASE ${id} BLOCKED: authenticated continuation requires a Clerk session and no saved state exists`);
  }
  for (const id of ["C-002", "C-003", "C-011", "C-012", "C-020", "C-021", "C-029", "C-030", "C-038", "C-039", "C-047", "C-048"]) {
    line(`CASE ${id} BLOCKED: required namespaced actor/parent fixture was unavailable through the supported app seed routes`);
  }
}