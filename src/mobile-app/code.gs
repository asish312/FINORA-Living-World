/**
 * Serves FINORA — Money with Meaning · See Beyond Your Money (v1.0.0).
 * Enforces owner authorization and issues a per-session ticket for google.script.run calls.
 *
 * Deployment requirement: Execute as "Me" | Who has access "Only myself".
 *
 * @param {Object} e - The HTTP GET event parameter.
 * @returns {GoogleAppsScript.HTML.HtmlOutput} The rendered responsive HTML page.
 */
function doGet(e) {
  const reqId = Utilities.getUuid().slice(0, 8);
  if (e && e.parameter && !e.parameter.viewMode) e.parameter.viewMode = 'budget_month';
  try {
    pfisLog_('INFO', 'doGet', reqId, 'FINORA v1.0.0 GET request received.');
    assertOwnerAccess_();

    const template = HtmlService.createTemplateFromFile('Index');
    template.sessionTicket = issueSessionTicket_();
    template.companionBootConfig = JSON.stringify(
      typeof getCompanionBootSettingsSafe_ === 'function'
        ? getCompanionBootSettingsSafe_()
        : { enabled: true, loadingSequence: true, animationIntensity: 'balanced', reducedMotion: 'respect_system_preference' }
    ).replace(/</g, '\\u003c');

    return template
      .evaluate()
      .setTitle('FINORA — Money with Meaning')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT)
      .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=5, viewport-fit=cover');
  } catch (err) {
    pfisLog_('ERROR', 'doGet', reqId, 'Failed to render FINORA web app', {
      error: safeErrorMessage_(err)
    });
    const safeMsg = String(safeErrorMessage_(err))
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    return HtmlService.createHtmlOutput(
      '<!DOCTYPE html><html><body style="font-family:Inter,sans-serif;background:#070B14;color:#F1F5F9;padding:24px;">' +
      '<h2 style="font-family:Space Grotesk,sans-serif;color:#34F5C5;">FINORA — Access or Load Error</h2>' +
      '<p>' + safeMsg + '</p>' +
      '<p style="color:#9AA8BA;font-size:12px;">Ref: ' + reqId + '</p>' +
      '</body></html>'
    )
      .setTitle('FINORA — Error')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
  }
}
