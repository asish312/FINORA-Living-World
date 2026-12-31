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
    finoraLog_('INFO', 'doGet', reqId, 'FINORA v1.0.0 GET request received.');
    const accessInfo = assertOwnerAccess_();
    if (typeof logAuthorizedAccess_ === 'function') logAuthorizedAccess_(accessInfo);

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
    const authCode = detectAuthErrorCode_(err);
    if (authCode) {
      finoraLog_('WARN', 'doGet', reqId, 'Unauthorized access redirected', { authCode: authCode });
      return buildUnauthorizedRedirectHtml_(authCode, reqId);
    }
    finoraLog_('ERROR', 'doGet', reqId, 'Failed to render FINORA web app', {
      error: safeErrorMessage_(err)
    });
    const safeMsg = typeof worldEscapeHtml_ === 'function' ? worldEscapeHtml_(safeErrorMessage_(err)) : escapeHtml_(safeErrorMessage_(err));
    return HtmlService.createHtmlOutput(
      '<!DOCTYPE html><html><body style="font-family:Inter,sans-serif;background:#070B14;color:#F1F5F9;padding:24px;">' +
      '<h2 style="font-family:Space Grotesk,sans-serif;color:#34F5C5;">FINORA — Load Error</h2>' +
      '<p>' + safeMsg + '</p>' +
      '<p style="color:#9AA8BA;font-size:12px;">Ref: ' + escapeHtml_(reqId) + '</p>' +
      '</body></html>'
    )
      .setTitle('FINORA — Error')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
  }
}

function escapeHtml_(value) {
  return typeof worldEscapeHtml_ === 'function'
    ? worldEscapeHtml_(value)
    : String(value === null || value === undefined ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function detectAuthErrorCode_(err) {
  if (!err) return '';
  if (err.authCode && /^FN-AUTH-0[1-5]$/.test(String(err.authCode))) {
    return String(err.authCode);
  }
  const msg = String(err.message || err);
  const match = /\[(FN-AUTH-0[1-5])\]/.exec(msg);
  if (match) return match[1];
  if (/cannot open this world/i.test(msg)) return 'FN-AUTH-05';
  if (err.isAuthError === true) return 'FN-AUTH-04';
  return '';
}

function resolveUnauthorizedRedirectUrl_() {
  const fallback = 'https://finora.hello-ishavipanda.workers.dev/';
  const candidate = typeof getUnauthRedirectUrl_ === 'function' ? String(getUnauthRedirectUrl_() || '').trim() : fallback;
  return /^https:\/\/[^\s"'<>`]+$/i.test(candidate) ? candidate : fallback;
}

function buildUnauthorizedRedirectHtml_(authCode, reqId) {
  const redirectUrl = resolveUnauthorizedRedirectUrl_();
  const hints = {
    'FN-AUTH-01': 'Access policy is temporarily unavailable or invalid.',
    'FN-AUTH-02': 'Your signed-in Google account could not be verified.',
    'FN-AUTH-03': 'This Google account does not have access to this private FINORA ledger.',
    'FN-AUTH-04': 'This private FINORA ledger is restricted to its owner.',
    'FN-AUTH-05': 'This Google account does not have access to this world.'
  };
  return worldUnauthorizedPage_({
    appName: 'FINORA',
    hint: hints[authCode] || hints['FN-AUTH-04'],
    code: authCode || 'FN-AUTH-04',
    reqId: reqId || '',
    redirectUrl: redirectUrl,
    accent: '#34F5C5',
    buttonLabel: 'Open public FINORA demo'
  });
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
