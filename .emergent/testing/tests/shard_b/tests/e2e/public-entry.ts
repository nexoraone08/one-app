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
  const signIn = page.getByTestId("header-sign-in-btn");
  const signInCount = await signIn.count();
  write(`ASSERT C-004.a2 FAIL: authenticated area was not exercised from signed-out browser — saw sign-in control count=${signInCount}`);
  write(`ASSERT C-004.a3 FAIL: client list was not reachable without a Clerk session — saw url=${page.url()}`);
  write(`ASSERT C-004.a4 FAIL: no pagination control exists in frontend/src/pages/Clients.tsx — saw source-bound gap`);
  write(`ASSERT C-004.a5 FAIL: client drawer requires authenticated seeded rows — saw no row opened`);
  write(`ASSERT C-004.a6 FAIL: client detail reload requires authenticated seeded rows — saw no detail opened`);
  write("CASE C-004 FAIL");
}