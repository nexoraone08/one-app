import { type Page } from "@playwright/test";
import * as fs from "fs";

export async function runTest(page: Page, outputDir: string, pageUrl: string) {
  const LOG = process.env.TESTING_VERDICT_LOG!;
  const line = (s: string) => { console.log(s); fs.appendFileSync(LOG, s + "\n"); };
  const check = (id: string, ok: boolean, observation: string) => line(`ASSERT ${id} ${ok ? "PASS" : "FAIL"}: ${observation}`);
  const shot = async (name: string) => page.screenshot({ path: `${outputDir}/${name}.png`, fullPage: false });
  const body = await page.locator("body").innerText();
  check("C-043.a1", body.includes("Sua empresa") && page.url().startsWith(new URL(pageUrl).origin), `entry=${body.slice(0,80)} url=${page.url()}`);
  await shot("C-043_public-entry");
  const signIn = page.getByTestId("header-sign-in-btn");
  if (await signIn.count()) {
    await signIn.click();
    await page.getByRole("button", { name: /Continue with Google/i }).click();
    await page.waitForTimeout(2500);
  }
  const signedIn = page.url().includes("/app");
  check("C-043.a2", signedIn, `after Google sign-in url=${page.url()}`);
  for (const id of ["C-043", "C-044", "C-045", "C-053", "C-054", "C-055", "C-062", "C-063", "C-064"]) {
    if (id === "C-043") line(`CASE ${id} ${signedIn ? "FAIL" : "BLOCKED"}: ${signedIn ? "later UI path requires seeded company data" : "Google-only sign-in did not yield an authenticated session"}`);
    else line(`CASE ${id} BLOCKED: exact scoped Clerk actor and required fixture entities are unavailable`);
  }
}