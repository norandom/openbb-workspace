import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import test from "node:test";
import { build } from "esbuild";

const require = createRequire(import.meta.url);
const { chromium } = require(
  resolve(process.env.QOPENBB_PLAYWRIGHT_PACKAGE, "index.js"),
);
const monitor = resolve(import.meta.dirname, "../../../src/components/Widgets/Monitor");

async function watchlist(page) {
  const bundle = await build({
    bundle: true,
    write: false,
    jsx: "automatic",
    stdin: {
      resolveDir: monitor,
      loader: "tsx",
      contents: `
        import { createRoot } from "react-dom/client";
        import { Watchlist } from "./Tables";
        const rows = ["SPY", "XLK", "XLE"].map(id => ({
          id, group: "Funds", unit: "USD", previous: "—", window: "—",
          name: "Example long sector fund name with exchange, share class and price basis"
        }));
        window.choices = [];
        createRoot(document.getElementById("panel")).render(
          <Watchlist rows={rows} selected="SPY" onSelect={id => window.choices.push(id)} />
        );
      `,
    },
  });
  await page.setContent(
    '<main class="monitor-grid"><div></div><div class="monitor-surface"><section id="panel" data-area="monitor"></section></div></main>',
  );
  for (const file of ["surface.css", "tables.css"]) {
    await page.addStyleTag({ path: resolve(monitor, file) });
  }
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
}

test("a long instrument name keeps the row button under the pointer until release", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 480, height: 840 } });
    await watchlist(page);
    const target = page.getByRole("button", { name: "XLK" });
    await target.click();
    assert.deepEqual(await page.evaluate(() => window.choices), ["XLK"]);
    const next = page.getByRole("button", { name: "XLE" });
    await next.hover();
    await page.mouse.down();
    await page.mouse.move(455, 20);
    await page.mouse.up();
    assert.deepEqual(await page.evaluate(() => window.choices), ["XLK"]);
    const before = await next.boundingBox();
    await page.keyboard.press("Shift+Tab");
    assert.ok(await target.evaluate((node) => node.matches(":focus-visible")));
    assert.deepEqual(await next.boundingBox(), before);
    assert.ok(
      await target.evaluate((node) => {
        const row = node.closest("tr");
        const name = row.querySelector("td > span");
        return (
          name.offsetHeight > row.offsetHeight && name.scrollWidth <= name.clientWidth
        );
      }),
    );
    await page.keyboard.press("Enter");
    assert.deepEqual(await page.evaluate(() => window.choices), ["XLK", "XLK"]);
    await next.click();
    assert.deepEqual(await page.evaluate(() => window.choices), ["XLK", "XLK", "XLE"]);
  } finally {
    await browser.close();
  }
});
