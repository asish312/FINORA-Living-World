// Run with Playwright against a Pages URL or a locally served demo directory.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const url = process.argv[2] || 'https://asish312.github.io/FINORA-Living-World/';
const out = process.argv[3];
if (out) await mkdir(out, { recursive: true });
const browser = await chromium.launch();
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 390 ? 844 : 920 },
      timezoneId: 'Asia/Kolkata'
    });
    const failures = [];
    page.on('pageerror', error => failures.push(error.message));
    page.on('response', response => {
      if (response.url().startsWith(url) && response.status() >= 400)
        failures.push(response.url() + ' ' + response.status());
    });
    async function capture(name) {
      await page.evaluate(() => document.fonts.ready);
      if (out && width === 1440) {
        // Let the entrance transitions and animated charts settle.
        await page.waitForTimeout(name === 'overview' ? 5200 : 1800);
        await page.screenshot({ path: out + '/' + name + '.jpg', quality: 92 });
      }
      console.log(width, name, (await page.locator('body').innerText()).slice(0, 220));
    }
    try {
      const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
      assert.equal(response.status(), 200);
      await page.waitForFunction(() => typeof state !== 'undefined' && state.bootstrap?.transactions?.length > 0);
      // Fresh demo visitors start on Horizon. Exercise both presentations and the return path.
      const horizon = page.locator('.horizon-stage');
      await horizon.waitFor({ state: 'visible' });
      assert.ok((await horizon.locator('.horizon-headline').innerText()).trim());
      await capture('overview');
      // Inspect the form without saving anything to the read-only demo.
      const add = page.locator(width===1440 ? '.workspace-desktop-add' : '#btnFab');
      await add.click();
      await page.locator('#cAmount').waitFor({state:'visible'});
      assert.equal(await page.locator('#cNotes').isVisible(),false);
      await page.locator('#entryDetails summary').click();
      await page.locator('#cNotes').waitFor({state:'visible'});
      await page.locator('#btnCloseSheet').click();
      for(const [toggle,target] of [['.finora-scope-toggle','#periodSelect'],['.finora-more-toggle','#btnReport']]){
        await page.locator(toggle).click();
        await page.locator(target).waitFor({state:'visible'});
        await page.locator(toggle).click();
      }
      assert.ok(await page.locator('.app-frame').evaluate(el=>el.classList.contains('sidebar-collapsed')));
      await horizon.locator('.hz-money.hz-spend').waitFor({state:'visible'});
      await horizon.locator('#hzCommand').click();
      const answer=page.locator('.hz-answer');
      await answer.waitFor({ state:'visible' });
      const prompt=await answer.locator('strong').innerText();
      if(width===390) assert.equal(await page.evaluate(()=>document.activeElement.id),'cmd-result-hz-next');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Control+k');
      await answer.waitFor({ state:'visible' });
      assert.equal(await answer.locator('strong').innerText(),prompt);
      assert.equal(await page.evaluate(()=>document.activeElement.id),'cmdPaletteInput');
      await page.keyboard.press('Escape');
      await horizon.locator('.hz-money.hz-spend').click();
      await page.locator('#sheetBackdrop').getByText(/Why This Number.*Net Consumption/i).first().waitFor();
      await page.locator('#btnCloseSheet').click();

      await page.locator('.horizon-footer-bar').getByRole('button', { name: 'Classic Overview', exact: true }).click();
      await page.locator('#workspaceOverviewExtras').waitFor({ state: 'attached' });
      await page.locator('[data-card-key="home_flow_journey"]').waitFor({ state: 'visible' });
      await capture('classic');
      await page.locator('#mainView').getByRole('button', { name: '← Horizon', exact: true }).click();
      await horizon.waitFor({ state: 'visible' });
      for (const [tab, selector] of [['analytics', '#workspaceAnalyticsGrid'], ['ledger', '#ledgerListContainer']]) {
        await page.locator('button[data-tab="' + tab + '"]:visible').first().click();
        await page.locator(selector).waitFor({ state: 'attached' });
        await capture(tab);
      }
      if (width === 1440) {
        for (const [hash, tab] of [['insights', 'analytics'], ['transactions', 'ledger']]) {
          await page.goto('about:blank');
          await page.goto(url + '#' + hash, { waitUntil: 'domcontentloaded' });
          await page.waitForFunction(key => typeof state !== 'undefined' && state.tab === key && !!state.bootstrap, tab);
        }
      }
      assert.deepEqual(failures, []);
    } catch (error) {
      console.error(failures, (await page.locator('body').innerText()).slice(0, 600));
      throw error;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
