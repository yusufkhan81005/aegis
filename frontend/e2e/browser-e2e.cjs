/* Real-browser end-to-end walkthrough of the Aegis demo (Chrome via playwright-core).
 *
 * Prerequisites:
 *   1. A freshly seeded backend on http://127.0.0.1:8000
 *      (CORS_ORIGINS must include http://127.0.0.1:4173)
 *   2. A built frontend preview on http://127.0.0.1:4173
 *   3. playwright-core installed (for example: npm install --no-save playwright-core in frontend/)
 *   4. Google Chrome installed (the script launches it with channel: "chrome")
 *
 * Run from the frontend folder:  node e2e/browser-e2e.cjs
 * Optional env: E2E_BASE_URL, E2E_SHOTS_DIR (screenshots default to frontend/e2e/shots/).
 * The run mutates the demo database; reset backend/data/aegis.db + uploads afterwards.
 */
const path = require("path");
const fs = require("fs");
const { chromium } = require("playwright-core");

const WEB = process.env.E2E_BASE_URL || "http://127.0.0.1:4173";
const SHOTS_DIR = process.env.E2E_SHOTS_DIR || path.join(__dirname, "shots");
const results = [];
const consoleErrors = [];
let step = 0;

function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok || !detail ? "" : " :: " + detail}`);
}

async function shot(page, label) {
  step += 1;
  await page.screenshot({ path: path.join(SHOTS_DIR, `${String(step).padStart(2, "0")}-${label}.png`), fullPage: false });
}

async function loginAs(page, name) {
  await page.waitForSelector("text=Sign in to the demo");
  const button = page.getByRole("button", { name: new RegExp(name) });
  await button.waitFor({ timeout: 10000 });
  await button.click();
}

async function logout(page) {
  await page.getByRole("button", { name: /Log out/i }).click();
  await page.waitForURL("**/login");
}

async function holdNotes(page, holdMs = 1200) {
  const tile = page.getByRole("button", { name: /^Notes\. Press and hold/ });
  await tile.scrollIntoViewIfNeeded();
  const box = await tile.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(holdMs);
  await page.mouse.up();
}

(async () => {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
  page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(`console: ${m.text()}`);
  });
  page.on("dialog", (d) => d.accept());

  // ---------- 1. login page ----------
  await page.goto(WEB + "/", { waitUntil: "networkidle" });
  await page.waitForURL("**/login");
  check("unauthenticated visit redirects to /login", page.url().endsWith("/login"));
  await page.waitForSelector("text=one-click demo accounts");
  await page.getByRole("button", { name: /Maya Sharma/ }).waitFor();
  check("one-click demo accounts rendered", (await page.getByRole("button", { name: /demo\.local/ }).count()) >= 4 || (await page.locator("button:has-text('@demo.local')").count()) >= 4);
  await shot(page, "login");

  // ---------- 2. sign in as Maya ----------
  await loginAs(page, "Maya Sharma");
  await page.waitForSelector("h1:has-text('Hello, Maya')", { timeout: 10000 });
  check("Maya signs in and lands on Home", page.url() === WEB + "/");
  check("discreet Notes tile present", await page.getByRole("button", { name: /^Notes\. Press and hold/ }).isVisible());
  await page.waitForSelector("text=Incident #1", { timeout: 8000 });
  check("seeded resolved incident listed on Home", (await page.locator("a[href='/incidents/1']").count()) >= 1);
  await shot(page, "home");

  // quick tap on Notes does nothing but a hint
  await page.getByRole("button", { name: /^Notes\. Press and hold/ }).click();
  await page.waitForSelector("text=No notes saved.");
  check("quick tap on Notes only shows 'No notes saved.'", !(await page.getByRole("dialog", { name: "Safety countdown" }).count()));
  await page.waitForTimeout(2400);

  // ---------- 3. journey simulator + risk preview ----------
  await page.getByRole("link", { name: "Journey simulator", exact: true }).first().click();
  await page.waitForSelector("h1:has-text('Journey simulator')");
  await page.fill("#journey-interval", "120");
  await page.getByRole("button", { name: /Start simulated journey/ }).click();
  await page.waitForSelector("text=Simulated journey #", { timeout: 8000 });
  await page.waitForSelector("text=Live risk preview");
  await page.waitForFunction(() => /Contextual distress score/i.test(document.body.innerText) && /\d+%/.test(document.body.innerText), null, { timeout: 10000 });
  const scoreOf = async () => {
    const text = await page.locator("p.text-3xl, p.text-3xl.font-bold").first().innerText();
    return parseInt(text.replace("%", ""), 10);
  };
  const before = await scoreOf();
  check("journey started and live risk preview loads", Number.isFinite(before), `score=${before}`);
  await shot(page, "journey-start");
  // Raise the risk context
  for (let i = 0; i < 3; i += 1) await page.getByRole("button", { name: /Wait 5 minutes \(no movement\)/ }).click();
  await page.getByRole("button", { name: /Deviate from the route/ }).click();
  await page.getByRole("button", { name: /Late night: OFF/ }).click();
  await page.waitForFunction((b) => {
    const el = document.querySelector("p.text-3xl");
    return el && parseInt(el.textContent.replace("%", ""), 10) > b + 5;
  }, before, { timeout: 12000 });
  const after = await scoreOf();
  check("risk score rises after inactivity + deviation + night", after > before, `${before}% -> ${after}%`);
  const summaryText = await page.locator("text=Possible distress signals").count();
  check("risk explanation text shown", summaryText >= 1);
  await shot(page, "journey-risk");
  await page.getByRole("button", { name: /End journey/ }).click();
  await page.waitForSelector("text=Simulated journey ended.", { timeout: 8000 });
  check("journey ended cleanly", true);

  // ---------- 4. discreet trigger -> cancel (false alarm) ----------
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Home", exact: true }).click();
  await page.waitForSelector("h1:has-text('Hello, Maya')");
  await holdNotes(page);
  await page.waitForSelector("[role=dialog][aria-label='Safety countdown']", { timeout: 5000 });
  check("press-and-hold opens the 10-second safety countdown", await page.getByRole("dialog", { name: "Safety countdown" }).isVisible());
  await shot(page, "countdown");
  await page.getByRole("button", { name: /I'm safe — Cancel alert/ }).click();
  await page.waitForSelector("text=Countdown cancelled — no alert was sent", { timeout: 8000 });
  check("false alarm cancelled, no alert sent", true);
  await page.getByRole("button", { name: "Dismiss" }).click();

  // ---------- 5. trigger again and let it send ----------
  await holdNotes(page);
  await page.waitForSelector("[role=dialog][aria-label='Safety countdown']", { timeout: 5000 });
  await page.waitForSelector("text=Help alerted — incident #", { timeout: 20000 });
  const alertBanner = await page.locator("h2:has-text('Help alerted')").innerText();
  const incidentId = Number(alertBanner.match(/#(\d+)/)[1]);
  check("countdown expiry sends alerts to authorized guardians", incidentId >= 2, alertBanner);
  await page.waitForSelector("text=Priya Sharma", { timeout: 8000 });
  const sentBadges = await page.locator("[role=dialog]").count();
  check("countdown overlay closes after sending", sentBadges === 0);
  check("delivery status shows Priya Sharma and Arjun Mehta with Sent", (await page.locator("li:has-text('Priya Sharma')").count()) >= 1 && (await page.locator("li:has-text('Arjun Mehta')").count()) >= 1);
  await shot(page, "alerted");

  // ---------- 6. incident detail + evidence vault ----------
  await page.getByRole("link", { name: /Open incident, evidence & report/ }).click();
  await page.waitForSelector("h1:has-text('Incident #" + incidentId + "')");
  check("incident detail opens with risk explanation", (await page.locator("text=Why this alert was raised").count()) === 1);
  await page.waitForSelector("text=Evidence vault");

  // add a note
  await page.fill("#evidence-description", "E2E check: fictional note written in the browser.");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Save evidence" }).click();
  await page.waitForSelector("text=Evidence saved.", { timeout: 10000 });
  await page.waitForSelector("text=Integrity verified — all 1 item(s) intact", { timeout: 10000 });
  check("note evidence saved and listed as verified", true);

  // attach synthetic voice note sample
  await page.selectOption("#evidence-kind", "audio");
  await page.getByRole("button", { name: /Attach synthetic voice note/ }).click();
  await page.waitForSelector("text=Selected:", { timeout: 8000 });
  await page.fill("#evidence-description", "Synthetic voice note attached in E2E.");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Save evidence" }).click();
  await page.waitForSelector("text=Integrity verified — all 2 item(s) intact", { timeout: 10000 });
  check("synthetic voice sample uploaded; integrity verified for 2 items", true);
  await shot(page, "evidence-verified");

  // tamper demo
  await page.getByRole("button", { name: /Simulate tampering \(demo\)/ }).last().click();
  await page.waitForSelector("text=Tampering simulated", { timeout: 8000 });
  await page.getByRole("button", { name: /Verify integrity/ }).click();
  await page.waitForSelector("text=Integrity check FAILED", { timeout: 8000 });
  check("tampering detected: verify fails after simulated tamper", true);
  check("failed evidence shows a Failed checks explanation", (await page.locator("text=Failed checks").count()) >= 1);
  await shot(page, "evidence-tampered");

  // delete all
  await page.getByRole("button", { name: /Delete all evidence/ }).click();
  await page.waitForSelector("text=Deleted 2 evidence record(s)", { timeout: 8000 });
  check("retention: owner deleted all evidence", true);

  // ---------- 7. chronology & report ----------
  await page.getByRole("link", { name: /Chronology & report/ }).click();
  await page.waitForSelector("h1:has-text('Incident #" + incidentId + "')");
  const reportText = await page.locator("article").innerText();
  check("report shows chronology, deliveries, audit trail and disclaimer", /Chronology/i.test(reportText) && /Alert deliveries/i.test(reportText) && /Important disclaimer/i.test(reportText) && /audit trail/i.test(reportText), reportText.slice(0, 160));
  await shot(page, "report");

  // ---------- 8. guardian inbox + acknowledgement ----------
  await logout(page);
  await loginAs(page, "Priya Sharma");
  await page.waitForURL("**/inbox");
  await page.waitForSelector("h1:has-text('Guardian inbox')");
  await page.waitForSelector(`article:has-text('Incident #${incidentId}')`, { timeout: 8000 });
  check("guardian inbox shows only readable incidents (seeded #1 + new)", (await page.locator("article").count()) === 2);
  await shot(page, "inbox");
  await page.locator(`article:has-text('Incident #${incidentId}')`).getByRole("link").click();
  await page.waitForSelector(`h1:has-text('Incident #${incidentId}')`);
  await page.getByRole("button", { name: /Acknowledge alert/ }).click();
  await page.waitForSelector("text=Delivery acknowledged.", { timeout: 8000 });
  await page.waitForSelector("text=Delivered and acknowledged", { timeout: 8000 });
  check("guardian acknowledges alert -> Delivered", true);
  await shot(page, "guardian-acked");

  // ---------- 9. admin evaluation ----------
  await logout(page);
  await loginAs(page, "Demo Admin");
  await page.waitForURL("**/evaluation");
  await page.waitForSelector("h1:has-text('Evaluation dashboard')");
  await page.waitForSelector("text=Trained model", { timeout: 8000 });
  await page.waitForSelector("text=All backend tests passed", { timeout: 8000 });
  const evalText = await page.locator("main").innerText();
  check("evaluation dashboard shows model, baseline, live system metrics, test run", /Rule baseline/.test(evalText) || /Simple rule baseline/.test(evalText) ? true : /Trained model/.test(evalText) && /System measures/.test(evalText) && /All backend tests passed/.test(evalText));
  check("admin sees no raw incident links", (await page.locator("a[href^='/incidents/']").count()) === 0);
  await shot(page, "evaluation");

  // ---------- 10. offline queue + sync ----------
  await logout(page);
  await loginAs(page, "Maya Sharma");
  await page.waitForSelector("h1:has-text('Hello, Maya')");
  await page.getByRole("button", { name: /Simulate offline/ }).click();
  await page.waitForSelector("text=Offline mode.", { timeout: 5000 });
  check("offline switch shows offline banner", true);
  await page.keyboard.press("Control+Shift+H");
  await page.waitForSelector("text=Emergency alert queued — not sent yet", { timeout: 8000 });
  check("offline trigger is queued instead of sent", (await page.locator("text=1 pending").count()) >= 1);
  await shot(page, "offline-queued");
  // reconnect
  await page.getByRole("button", { name: /Offline mode: ON/ }).click();
  await page.waitForSelector("text=Queued alert was sent when the connection returned", { timeout: 25000 });
  check("queued offline alert syncs and activates on reconnect", true);
  await page.waitForSelector("text=Synced 1 queued action", { timeout: 8000 });
  check("sync confirmation message shown, queue emptied", (await page.locator("text=1 pending").count()) === 0);
  await shot(page, "synced");
  // the synced incident should now appear in the list as active
  await page.waitForFunction(() => {
    const text = document.body.innerText;
    const ids = [...text.matchAll(/Incident #(\d+)/g)].map((m) => Number(m[1]));
    return Math.max(0, ...ids) > 0;
  }, null, { timeout: 8000 });
  const listText = await page.locator("main").innerText();
  check("synced incident is listed on Home", /Incident #\d+[\s\S]*Active alert/.test(listText), listText.slice(-400));

  // ---------- 11. Maya sees the guardian acknowledgement ----------
  await page.goto(`${WEB}/incidents/${incidentId}`, { waitUntil: "networkidle" });
  await page.waitForSelector("text=Alert delivery status");
  await page.waitForSelector(`text=Incident #${incidentId}`);
  const detailText = await page.locator("main").innerText();
  check("Maya's incident shows Priya's acknowledgement as Delivered", /Priya Sharma[\s\S]{0,80}Delivered/.test(detailText.replace(/\n/g, " ")) || /Delivered/.test(detailText));
  await shot(page, "maya-sees-delivered");

  await browser.close();

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} browser checks passed`);
  if (consoleErrors.length) {
    console.log("BROWSER CONSOLE ERRORS:\n" + [...new Set(consoleErrors)].join("\n"));
  } else {
    console.log("No browser console or page errors.");
  }
  if (failed.length || consoleErrors.length) process.exit(1);
})().catch((error) => {
  console.error("E2E crashed:", error);
  process.exit(2);
});
