/**
 * Serves FINORA — See Beyond Your Money (v1.0.0).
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
    template.worldLinks = worldLinks_();
    template.sessionTicket = issueSessionTicket_();
    template.welcomeDisplayName = getWelcomeDisplayName_();
    template.companionBootConfig = JSON.stringify(
      typeof getCompanionBootSettingsSafe_ === 'function'
        ? getCompanionBootSettingsSafe_()
        : { enabled: true, loadingSequence: true, animationIntensity: 'balanced', reducedMotion: 'respect_system_preference' }
    ).replace(/</g, '\\u003c');

    return template
      .evaluate()
      .setTitle('FINORA — See Beyond Your Money')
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


// Only the authenticated active account is used. Never infer identity from the
// effective execution owner, which may be different from the signed-in user.
// Email aliases are not verified personal names; use a conservative nickname.
function deriveWelcomeName_(email) {
  const value = String(email || '').trim();
  const at = value.indexOf('@');
  if (at < 1 || at !== value.lastIndexOf('@') || at === value.length - 1) return '';
  const local = value.slice(0, at).split('+')[0];
  const first = local.split(/[._-]/)[0].replace(/\d+$/, '');
  if (!/^[\p{L}]{2,24}$/u.test(first)) return '';
  if (/^(admin|administrator|support|info|contact|finance|accounts|office|user|test|hello|team|mail|noreply|no|service|billing|sales|help)$/i.test(first)) return '';
  return first.charAt(0).toLocaleUpperCase() + first.slice(1).toLocaleLowerCase();
}
function getWelcomeDisplayName_() {
  try { return deriveWelcomeName_(Session.getActiveUser().getEmail()); }
  catch (e) { return ''; }
}
