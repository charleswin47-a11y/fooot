import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
const { chromium } = createRequire(import.meta.url)(process.env.FMO_PLAYWRIGHT || "playwright-core");
const child = spawn(process.execPath, ["server.js"], {
  env: { ...process.env, FMO_DB_PATH: ":memory:", PORT: "0", FMO_INTERVAL_MS: "260" },
  stdio: ["ignore", "pipe", "inherit"],
});
let browser;
try {
  const [line] = await Promise.race([
    once(child.stdout, "data"),
    once(child, "exit").then(() => {
      throw Error("Servidor não iniciou");
    }),
  ]);
  const url = line.toString().match(/http:\/\/localhost:\d+/)[0];
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  page.on("response", (r) => {
    if (r.status() >= 400) console.log(r.status(), r.url());
  });
  await page.goto(url);
  const click = (selector) => page.locator(selector).first().click();
  const fill = (field, value) => page.fill("input[name=" + field + "]", value);
  await click("[data-auth-mode=register]");
  await fill("username", "fmo_smoke");
  await fill("email", "smoke@example.test");
  await fill("password", "example-pass-2026");
  await click("#auth-submit");
  await fill("trainerName", "João Silva");
  await fill("nationality", "Brasil");
  await click("#career-form button");
  await page.fill("#club-create-form [name=name]", "Clube do Vale");
  await fill("city", "Itu");
  await fill("stadium", "Vale Arena");
  await click("#club-create-form button");
  await click("[data-open-team]");
  await page.waitForSelector(".lineup-player");
  assert.equal(await page.locator(".lineup-player").count(), 11);
  await page.selectOption("#team-formation", "4-2-3-1");
  for(const selector of [".lineup-player",".bench-player"]){
    await click(selector+" .profile-open");
    await page.waitForSelector(".team-dialog .attributes b");
    await click(".team-dialog button");
  }
  const incomingId=await page.locator("[data-use-player]").first().getAttribute("data-use-player");
  await click("[data-use-player]");
  await click(".team-dialog h2 + button");
  assert.ok((await page.locator("#lineup-slots select").evaluateAll(nodes=>nodes.map(n=>n.value))).includes(incomingId));
  await page.selectOption("[data-duty=captain]", { index: 2 });
  const captain = await page.inputValue("[data-duty=captain]");
  await page.locator(".lineup-player").first().dragTo(page.locator(".lineup-player").nth(1));
  assert.equal(await page.locator("#lineup-slots select").count(), 11);
  await click("#team-lineup-form [type=submit]");
  await page.waitForFunction(() => document.querySelector("#team-feedback").textContent.includes("salva"));
  await page.reload();
  await click("[data-open-team]");
  await page.waitForSelector(".lineup-player");
  assert.equal(await page.inputValue("#team-formation"), "4-2-3-1");
  assert.equal(await page.inputValue("[data-duty=captain]"), captain);
  console.log("Elenco salvo e recarregado");
  await click('[data-view="#market-view"]');
  page.on("dialog", (d) => d.accept(d.defaultValue() || undefined));
  await page.waitForSelector("[data-action=bidCatalog]");
  assert.equal(await page.locator("[data-action=bidCatalog]").count(), 507);
  await page.fill("#scout [name=query]", "flamengo matias vina");
  assert.equal(await page.locator("[data-action=bidCatalog]").count(), 1);
  await click("[data-action=bidCatalog]");
  await click("#market-modal-form [type=submit]");
  await page.waitForFunction(()=>document.querySelector("#results").textContent.includes("Nenhum atleta"));
  await page.fill("#scout [name=query]","");
  await page.fill("#scout [name=query]", "novorizontino jordi");
  assert.equal(await page.locator("[data-action=bidCatalog]").count(),1);
  await click("[data-action=bidCatalog]");
  await click("#market-modal-form [type=submit]");
  await page.waitForFunction(()=>document.querySelector("#results").textContent.includes("Nenhum atleta"));
  await page.fill("#scout [name=query]","");
  console.log("Compra de atleta da lista confirmada");
  await click("[data-action=bidGenerated]");
  await page.fill("#market-modal-form [name=price]","2500000");
  await click("#market-modal-form [type=submit]");
  await page.waitForFunction(
    () => document.querySelectorAll("#market-view article:last-child .business-row").length === 19,
  );
  await click("#market-view .choices button:nth-child(2)");
  await click("[data-action=list]");
  await click("[data-action=withdraw]");
  await page.waitForSelector("[data-action=withdraw]",{state:"detached"});
  await click('[data-view="#finance-view"]');
  await page.waitForSelector("#finance-view .expense");
  await click("#upgrade");
  await page.waitForFunction(() => document.querySelector("#finance-view").innerText.includes("nível 2/5"));
  console.log("Contratação, melhoria de estrutura e extrato");
  await click('[data-view="#leagues-view"]');
  await click("[data-play-personal]");
  await page.waitForSelector("#sub");
  await page.selectOption("#instruction", "attacking");
  await click("#adjust");
  await page.selectOption("#out", { index: 1 });
  const reserve = await page
    .locator("#incoming option")
    .evaluateAll((options) => options.find((o) => !o.textContent.startsWith("GK")).value);
  await page.selectOption("#incoming", reserve);
  await click("#sub");
  await page.waitForFunction(() => document.querySelector("#touchline").textContent.includes("1/5"));
  await click("#delegate");
  await page.waitForFunction(() => document.querySelector("#delegate")?.textContent.includes("Retomar"));
  await click("#delegate");
  await page.waitForFunction(() => document.querySelector("#delegate")?.textContent.includes("Delegar"));
  console.log("Troca, delegação à IA e retomada confirmadas");
  await page.waitForSelector("#match-detail:not(.hidden)");
  await page.waitForFunction(
    () => document.querySelector("#matches-list")?.textContent.includes("FINALIZADO"),
    null,
    { timeout: 35000 },
  );
  await page.setViewportSize({ width: 390, height: 844 });
  for (const section of [
    "team",
    "leagues",
    "market",
    "finance",
    "calendar",
    "stats",
    "matches",
    "dashboard",
  ]) {
    await click('[data-view="#' + section + '-view"]');
    await page.waitForTimeout(350);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    console.log(section, "excesso horizontal", overflow);
    assert.ok(overflow < 2);
  }
  assert.deepEqual(errors, []);
  console.log("Fluxo do navegador concluído");
} finally {
  await browser?.close();
  child.kill();
}
