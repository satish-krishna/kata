// Release screenshot capture for the Kata Workbench.
//
// Serves the Angular app with `ng serve` on port 4318 (so it won't clash with
// `tauri:dev` on 1420), drives the installed Chrome via playwright-core, and
// captures the key views in browser/fixtures mode (outside Tauri the transport
// is the mock one — deterministic, no live engine): the Workbench (compose, observe, library), then
// the `sdlc-*` views of parity/capture.mjs (the mode choice), then the change screens (`changes-*`).
//
//   npm run screenshots                 # serve with ng serve, capture all views
//   npm run screenshots -- --url URL    # capture against an already-running server
//   SCREENSHOTS_OUT=path npm run screenshots
//
// Requires Google Chrome (channel: "chrome"); falls back to Edge if absent.

import { spawn, execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join, resolve, isAbsolute } from "node:path";
import { mkdir } from "node:fs/promises";
import { answerAsk, launchBrowser, startRun, VIEWS } from "../parity/capture.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, "..");
const repoRoot = resolve(appRoot, "..");

const args = process.argv.slice(2);
const argVal = (flag) => {
  const i = args.indexOf(flag);
  return i !== -1 ? args[i + 1] : undefined;
};

const urlArg = argVal("--url");
const outArg = argVal("--out") ?? process.env.SCREENSHOTS_OUT;
const outDir = outArg ? (isAbsolute(outArg) ? outArg : resolve(process.cwd(), outArg)) : join(repoRoot, "docs", "images");

// Desktop-only product (laptop → ultrawide); 2x for crisp retina output.
const VIEWPORT = { width: 1440, height: 900 };
const SCALE = 2;
const PORT = 4318;

// Copied from check-parity.mjs: start `ng serve`, resolve once it is listening.
async function serve() {
  const child = spawn("npx", ["ng", "serve", "--port", String(PORT), "--configuration", "production"], { cwd: appRoot, shell: true });
  let seen = "";
  try {
    await new Promise((ok, fail) => {
      const t = setTimeout(() => fail(new Error("ng serve did not start in 180s")), 180000);
      child.stdout.on("data", (d) => {
        // ng colors "Local" and ":" separately, so strip ANSI before matching.
        seen += String(d).replace(/\u001b\[[0-9;]*m/g, "");
        if (/Local:\s+http/.test(seen)) { clearTimeout(t); ok(); }
      });
      child.on("exit", (c) => fail(new Error(`ng serve exited ${c}`)));
    });
  } catch (e) { stop(child); throw e; }
  return child;
}

// `shell: true` puts a shell between us and ng, so child.kill() would leave ng
// serving on the port. Kill the whole tree.
function stop(child) {
  try {
    if (process.platform === "win32") execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: "ignore" });
    else child.kill();
  } catch { /* already gone */ }
}

async function main() {
  await mkdir(outDir, { recursive: true });

  let server;
  let base = urlArg?.replace(/\/$/, "");
  if (!base) {
    server = await serve();
    base = `http://localhost:${PORT}`;
    console.log(`serving ${base}`);
  } else {
    console.log(`using ${base}`);
  }

  // A failed capture must not leave ng serve holding the port.
  try {
    await capture(base);
  } finally {
    if (server) stop(server);
  }
}

async function capture(base) {
  const browser = await launchBrowser();
  const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: SCALE });
  const written = [];

  const ready = async (selector, timeout = 10_000) => {
    await page.waitForSelector(selector, { state: "visible", timeout });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(450);
  };
  const shoot = async (name) => {
    const file = join(outDir, `${name}.png`);
    await page.screenshot({ path: file });
    written.push(file);
    console.log(`captured ${name}`);
  };

  // Compose pane — the form at rest.
  await page.goto(base + "/", { waitUntil: "networkidle" });
  await ready(".wb-toolbar");
  await shoot("01-compose");

  // Observe pane — the scripted run pauses on the interactive ask_user panel.
  await page.goto(base + "/?demo=run", { waitUntil: "networkidle" });
  await page.getByRole("dialog").waitFor();
  await startRun(page);
  await ready(".k-ask", 30_000);
  await shoot("02-observe-ask");

  // Answer the ask (first choice / sample text per step) so the run resumes
  // and finishes, surfacing the run.completed summary (exit / turns / cost).
  // Shared with the parity capture, so the two cannot drift apart again.
  await answerAsk(page);

  // The resumed run then pauses on a permission check; allow it so it finishes.
  const allow = page.getByRole("button", { name: "Allow · resume" });
  await allow.waitFor({ state: "visible", timeout: 15_000 });
  await allow.click();
  await ready(".wb-summary", 15_000);

  // Open the subagent's tool card so the shot shows its nested calls, then scroll the event stream so the whole card sits at the top
  // of the viewport with the denied Bash call below it and the run.completed summary underneath. The scroller's "Scroll to latest
  // event" button shows whenever the stream is not at its end, so hide it for this shot.
  await page.locator(".k-toolcard__row", { hasText: "Agent" }).first().click();
  await page.waitForTimeout(300);
  await page.locator("hlm-message-scroller-viewport").first().evaluate((el) => {
    const row = [...el.querySelectorAll(".k-toolcard__row")].find((r) => r.textContent.includes("Agent"));
    el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top - 8;
  });
  await page.addStyleTag({ content: "hlm-message-scroller [hlmMessageScrollerButton] { visibility: hidden !important; }" });
  await page.waitForTimeout(500);
  await shoot("03-observe-complete");

  // Library — saved katas, run history, and the run detail.
  await page.goto(base + "/library", { waitUntil: "networkidle" });
  await ready(".wb-kata");
  await shoot("04-library");

  // AI-SDLC mode: the same views the parity gate freezes, so the two cannot drift apart.
  await page.close();
  for (const v of VIEWS.filter((x) => x.name.startsWith("sdlc-"))) {
    const shot = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: SCALE });
    await shot.emulateMedia({ reducedMotion: "reduce" });
    await shot.goto(base + v.path, { waitUntil: "networkidle" });
    await shot.waitForSelector(v.ready, { state: "visible", timeout: 30_000 });
    if (v.act) await v.act(shot);
    await shot.evaluate(() => document.fonts.ready);
    await shot.waitForTimeout(450);
    const file = join(outDir, `${v.name}.png`);
    await shot.screenshot({ path: file, animations: "disabled", caret: "hide" });
    written.push(file);
    console.log(`captured ${v.name}`);
    await shot.close();
  }

  // The change screens (hoshin 3.x): the README's AI-SDLC table.
  const changePage = async (change) => {
    const p = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: SCALE });
    await p.emulateMedia({ reducedMotion: "reduce" });
    await p.goto(`${base}/changes?folder=/work/shop&change=shop/${change}`, { waitUntil: "networkidle" });
    await p.waitForSelector(".kc-tabs", { state: "visible", timeout: 30_000 });
    await p.evaluate(() => document.fonts.ready);
    return p;
  };
  const changeShot = async (p, name) => {
    await p.waitForTimeout(450);
    const file = join(outDir, `${name}.png`);
    await p.screenshot({ path: file, animations: "disabled", caret: "hide" });
    written.push(file);
    console.log(`captured ${name}`);
  };
  let cp = await changePage("greet-by-name");
  await changeShot(cp, "changes-review");
  await cp.getByRole("tab", { name: "Build" }).click();
  await cp.locator('button[aria-label="Changed files of T1"]').click();
  await cp.locator("[data-file]").first().click();
  await changeShot(cp, "changes-files");
  await cp.locator("[data-pane-move]").click();
  await changeShot(cp, "changes-pane-bottom");
  await cp.locator("[data-pane-move]").click();
  await cp.locator("[data-pane-expand]").click();
  await changeShot(cp, "changes-pane-expanded");
  await cp.locator("[data-pane-close]").click();
  await cp.locator("[data-context-file]").nth(1).click();
  await changeShot(cp, "changes-context");
  await cp.close();
  cp = await changePage("keep-basket");
  await changeShot(cp, "changes-intent");
  await cp.locator('[data-action="acceptIntent"]').click();
  await cp.locator('[data-action="writeSpec"]').click();
  await cp.getByRole("dialog").waitFor();
  await changeShot(cp, "changes-preview");
  await cp.getByRole("button", { name: "Start run" }).click();
  await cp.waitForSelector(".k-ask", { timeout: 30_000 });
  await changeShot(cp, "changes-conversation");
  await cp.locator("[data-agents]").click();
  await changeShot(cp, "changes-agents");
  await cp.close();

  // The optional Jira integration: the README's Jira table.
  cp = await changePage("greet-by-name");
  await cp.locator("[data-ticket]").waitFor();
  await changeShot(cp, "jira-ticket");
  await cp.locator("[data-move-ticket]").click();
  await cp.locator("[data-moves] [data-move]").first().waitFor();
  await changeShot(cp, "jira-move");
  await cp.locator("[data-new-change]").first().click();
  await cp.getByLabel("Ticket", { exact: true }).fill("SHOP-7");
  await cp.locator("[data-look-up-ticket]").click();
  await cp.locator("[data-ticket-preview]").waitFor();
  await cp.getByLabel("What the change is for").fill("Only orders from the last 90 days for now.");
  await changeShot(cp, "jira-new-change");
  await cp.locator("[data-ticket-settings]").click();
  await cp.getByRole("dialog").waitFor();
  await changeShot(cp, "jira-settings");

  // The same system switched to a GitHub project: the README's GitHub table.
  await cp.locator("[data-tracker-github]").click();
  await cp.locator("[data-github-owner]").fill("acme");
  await cp.locator("[data-github-number]").fill("3");
  await cp.locator("[data-github-repository]").fill("acme/shop");
  await cp.getByLabel("Token for shop").fill("ghp_example");
  await changeShot(cp, "github-settings");
  await cp.locator("[data-ticket-save]").click();
  await cp.getByRole("dialog").waitFor({ state: "detached" });
  await cp.getByLabel("Read the repository again").click();
  await cp.getByLabel("Open change Greet visitors by name").click();
  await cp.locator("[data-ticket]", { hasText: "acme/shop#12" }).waitFor();
  await cp.getByText("Saved the ticket settings").waitFor({ state: "detached", timeout: 15_000 });
  await changeShot(cp, "github-ticket");
  await cp.locator("[data-move-ticket]").click();
  await cp.locator("[data-moves] [data-move]").first().waitFor();
  await changeShot(cp, "github-move");
  await cp.locator("[data-new-change]").first().click();
  await cp.getByLabel("Ticket", { exact: true }).fill("#7");
  await cp.locator("[data-look-up-ticket]").click();
  await cp.locator("[data-ticket-preview]").waitFor();
  await cp.getByLabel("What the change is for").fill("Only orders from the last 90 days for now.");
  await changeShot(cp, "github-new-change");
  await cp.close();

  const empty = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: SCALE });
  await empty.emulateMedia({ reducedMotion: "reduce" });
  await empty.goto(`${base}/changes?folder=/work/empty`, { waitUntil: "networkidle" });
  await empty.waitForSelector("[data-build-context-primary]", { state: "visible", timeout: 30_000 });
  await empty.evaluate(() => document.fonts.ready);
  await changeShot(empty, "changes-empty");
  await empty.locator("[data-build-context-primary]").click();
  await empty.waitForSelector("[data-start-build-context]", { state: "visible", timeout: 30_000 });
  await changeShot(empty, "changes-build-context");
  await empty.close();

  await browser.close();

  console.log(`\n${written.length} screenshot(s) written to ${outDir}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
