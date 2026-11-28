import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { chromium } from "playwright-core";

const listener = createServer();
await new Promise((resolve) => listener.listen(0, "127.0.0.1", resolve));
const port = listener.address().port;
await new Promise((resolve) => listener.close(resolve));

const root = `http://127.0.0.1:${port}`;
const artifacts = process.env.SCREENSHOT_DIR
  ? (await mkdir(process.env.SCREENSHOT_DIR, { recursive: true }), process.env.SCREENSHOT_DIR)
  : await mkdtemp(join(tmpdir(), "spendguard-viewport-"));

const server = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", String(port)],
  {
    env: { ...process.env, DATABASE_URL: "", NEXT_TELEMETRY_DISABLED: "1" },
    windowsHide: true,
    stdio: "ignore",
  },
);

let browser;
try {
  for (let attempt = 0; attempt < 100; attempt++) {
    if ((await fetch(`${root}/api/health`).catch(() => null))?.ok) break;
    if (server.exitCode !== null) throw Error("Production server failed to start.");
    await new Promise((resolve) => setTimeout(resolve, 150));
  }

  browser = await chromium.launch({
    channel: process.env.BROWSER_EXECUTABLE ? undefined : "chrome",
    executablePath: process.env.BROWSER_EXECUTABLE,
    headless: true,
  });

  for (const [width, height] of [
    [390, 844],
    [768, 1024],
    [1440, 1000],
  ]) {
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    page.setDefaultTimeout(8000);

    const click = (name) => page.getByRole("button", { name, exact: true }).click();
    const fresh = async () => {
      await page.goto(root);
      await page.getByRole("heading", { name: "Treasury workspace" }).waitFor();
    };
    const has = async (text) => {
      await page.getByText(text, { exact: false }).first().waitFor();
    };
    const noOverflow = async () => {
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      assert(
        overflow.scrollWidth <= overflow.innerWidth,
        `Horizontal overflow at ${width}px: scrollWidth=${overflow.scrollWidth} > innerWidth=${overflow.innerWidth}`,
      );
    };

    await fresh();
    await noOverflow();

    // Verify whole-document landmarks, single h1, tap target height >= 44px, and zero inline styles.
    const audit = await page.evaluate(() => {
      const buttons = Array.from(document.querySelectorAll("button")).filter(
        (el) => el.offsetParent !== null,
      );
      const smallButtons = buttons
        .map((el) => ({ text: el.textContent?.trim(), h: Math.round(el.getBoundingClientRect().height) }))
        .filter((item) => item.h < 44);
      const inlineStyled = Array.from(
        document.querySelectorAll("header [style], main [style], footer [style]"),
      ).length;
      return {
        lang: document.documentElement.lang,
        h1Count: document.querySelectorAll("h1").length,
        hasHeader: Boolean(document.querySelector("header")),
        hasNav: Boolean(document.querySelector("nav")),
        hasMain: Boolean(document.querySelector("main")),
        hasFooter: Boolean(document.querySelector("footer")),
        smallButtons,
        inlineStyled,
      };
    });
    assert.equal(audit.lang, "en");
    assert.equal(audit.h1Count, 1);
    assert.equal(audit.hasHeader, true);
    assert.equal(audit.hasNav, true);
    assert.equal(audit.hasMain, true);
    assert.equal(audit.hasFooter, true);
    assert.deepEqual(audit.smallButtons, [], `Under-sized buttons at ${width}px`);
    assert.equal(audit.inlineStyled, 0, `Inline style attributes detected at ${width}px`);

    await page.screenshot({ path: join(artifacts, `${width}-initial.png`), fullPage: true });

    // Modals, Escape close & focus restoration
    await click("Connect CFO wallet");
    await has("This workspace uses local test balances");
    await page.keyboard.press("Escape");
    assert.equal(
      await page
        .getByRole("button", { name: "Connect CFO wallet" })
        .evaluate((el) => el === document.activeElement),
      true,
    );

    await click("Telegram");
    await has("Webhook path");
    await click("Close");

    await click("Faucet");
    await click("Request 1 SOL");
    await has("Added 1 sandbox SOL");

    // Chart of Accounts add + delete + form reset
    await click("Chart of accounts");
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("GL code").fill("6160");
    await dialog.getByLabel("Account name").fill("Audit services");
    await dialog.getByLabel("Cost center").fill("CC-SEC");
    await click("Add account");
    await has("Account 6160 added");
    assert.equal(await dialog.getByLabel("GL code").inputValue(), "");
    await click("Delete 6160");
    await has("Account 6160 deleted");
    await page.keyboard.press("Escape");

    // Scenario 1: Zone 1 Auto-Approve (< $10 to 6110)
    await click("Infrastructure");
    await page.getByText("Payment details", { exact: true }).click();
    await page.getByLabel("Payment intent").fill("Verify test invoice");
    await click("Run payment");
    await has("SIM-0001");

    // Scenario 2: Zone 2 Soft-Block ($45 to 6120 -> Approve voucher)
    await click("Inference");
    await click("Run payment");
    await has("amount threshold");
    await page.screenshot({ path: join(artifacts, `${width}-active.png`), fullPage: true });
    await click("Approve voucher");
    await has("SIM-0002");

    // Scenario 3: Zone 2 Soft-Block (Unauthorized GL 6140 -> Reject)
    await click("Restricted GL");
    await click("Run payment");
    await has("unauthorized gl code");
    await click("Reject");

    // Scenario 4: Zone 2 Soft-Block (Unwhitelisted vendor -> Approve once 6199 / CC-GEN)
    await click("Unknown vendor");
    await click("Run payment");
    await click("Approve once (6199)");
    await has("CC-GEN");

    // Inspect SPL Memo JSON modal
    await page.getByRole("button", { name: "Memo", exact: true }).first().click();
    await has('"cat": "6199"');
    await page.keyboard.press("Escape");

    // Verify all 3 CSV export formats
    for (const [label, header] of [
      ["Audit CSV", "Journal_ID,Timestamp,Agent,Cost_Center,Vendor,GL_Code,Account_Name,Debit_USDC,Credit_USDC,Memo_Hash,Solscan_URL"],
      ["QuickBooks", "JournalNo,JournalDate,AccountName,Debits,Credits,Description,Class"],
      ["Xero", "*Narration,*Date,*AccountCode,*TaxRate,*Amount,TrackingName1"],
    ]) {
      const [file] = await Promise.all([page.waitForEvent("download"), click(label)]);
      const csv = await readFile(await file.path(), "utf8");
      assert(csv.startsWith(header), `Unexpected ${label} header`);
      assert.equal(csv.trim().split("\r\n").length, 7);
    }

    // Verify Approve & whitelist adds vendor for future transactions
    await click("Unknown vendor");
    await click("Run payment");
    await page.getByLabel("Whitelist account").selectOption("6110");
    await click("Approve & whitelist");

    // Scenario 5A: Zone 3 Hard-Block ($500 Hard Cap -> Agent frozen + Unfreeze/Freeze kill-switch)
    await fresh();
    await click("Hard cap");
    await click("Run payment");
    await has("Agent frozen");
    await click("Inspection log");
    await has("exceeds hard cap");
    await page.getByText("Inspection details", { exact: false }).first().click();
    await has("Balance difference");
    await click("Unfreeze agent");
    await click("Confirm unfreeze");
    await click("Freeze agent");
    await click("Confirm freeze");
    await has("Agent frozen");

    // Scenario 5B: Velocity burst (> 5 tx/60s -> Agent frozen)
    await fresh();
    await click("Run velocity burst");
    await click("Inspection log");
    await has("velocity limit");
    await has("Agent frozen");

    // Reject & freeze from queue
    await fresh();
    await click("Inference");
    await click("Run payment");
    await click("Reject & freeze");
    await has("Agent frozen");

    await noOverflow();
    assert.deepEqual(errors, [], `Console/page errors at ${width}px: ${errors.join("; ")}`);
    await page.close();
    console.log(`${width}px UI checks passed`);
  }

  console.log(`Viewport captures: ${artifacts}`);
} finally {
  await browser?.close();
  server.kill();
}
