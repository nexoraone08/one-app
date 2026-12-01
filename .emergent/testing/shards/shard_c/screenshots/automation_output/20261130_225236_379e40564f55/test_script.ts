import { type Page } from "@playwright/test";
import * as fs from "fs";

export async function runTest(page: Page, outputDir: string, pageUrl: string) {
  const log = process.env.TESTING_VERDICT_LOG!;
  const response = await page.request.get(new URL("/api/admin/overview", pageUrl).toString());
  const body = await response.text();
  const ok = response.status() === 401 && !body.includes("TEST_F003_PRIVATE") && !body.includes("companies");
  const line = `ASSERT C-052.a1 ${ok ? "PASS" : "FAIL"}: signed-out overview status=${response.status()} body=${JSON.stringify(body.slice(0, 160))}`;
  console.log(line); fs.appendFileSync(log, line + "\n");
  const verdict = `CASE C-052 ${ok ? "PASS" : "FAIL"}`;
  console.log(verdict); fs.appendFileSync(log, verdict + "\n");
  await page.screenshot({ path: `${outputDir}/C-052_signed_out.png`, fullPage: false });
}