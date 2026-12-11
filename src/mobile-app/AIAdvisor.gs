/**
 * FINORA — See Beyond Your Money · FINORA AI (v1.0.0)
 *
 * - Unified assistant identity: "FINORA AI" across every screen & chart.
 * - Reads & manages editable user philosophy, 8 permanent life outcomes, 2–3 active
 *   quarterly priorities, planned experiences/giving, and mindful wins in "PFIS_Context".
 * - Auto-detects Gemini API token from Script Properties (GEMINI_API_KEY, PFIS_GEMINI_API_KEY,
 *   GOOGLE_AI_API_KEY, GOOGLE_API_KEY, GEMINI_TOKEN).
 * - Proactive Executive Brief (Facts vs Calculated Metrics vs Practical Guidance).
 * - Multi-turn conversational FINORA AI with chartContext retention,
 *   recent transactions, Security/Growth/Living/Giving trade-offs & cited ledger IDs.
 * - Caches Executive Briefs in CacheService; strictly read-only on transactions.
 */

const PFIS_AI_CACHE_TTL_SEC = 3600; // 1 hour
const PFIS_AI_DEFAULT_MODEL = 'gemini-2.5-flash';

const PFIS_PERMANENT_LIFE_OUTCOMES = [
  { id: 'sec_stability', label: 'Financial security', dimension: 'Security' },
  { id: 'freedom_choice', label: 'Freedom of choice', dimension: 'Growth' },
  { id: 'family_exp', label: 'Family and meaningful experiences', dimension: 'Living' },
  { id: 'long_term_wealth', label: 'Building long-term wealth', dimension: 'Growth' },
  { id: 'child_education', label: "Education and opportunities for your child", dimension: 'Growth' },
  { id: 'health_qol', label: 'Health and quality of life', dimension: 'Living' },
  { id: 'travel_enjoy', label: 'Experiences, travel and enjoyment', dimension: 'Living' },
  { id: 'generosity', label: 'Helping others and generosity', dimension: 'Giving' }
];

const PFIS_DEFAULT_ACTIVE_PRIORITIES = [
  { id: 'pri_1', title: 'Reach 3.0-Month Security Buffer', dimension: 'Security', detail: 'Build liquid reserves to 3+ months of confirmed commitments while keeping revolving credit card interest at ₹0.' },
  { id: 'pri_2', title: 'Sustain Consistent Monthly SIP Contributions', dimension: 'Growth', detail: 'Keep monthly SIP contributions above 15% of base income for long-term wealth building, freedom of choice, and child education.' },
  { id: 'pri_3', title: 'Fund Family Support & Meaningful Living', dimension: 'Living', detail: 'Ring-fence family support and planned experiences intentionally so present living stays guilt-free.' }
];

const PFIS_DEFAULT_PLANNED_EXPERIENCES = [
  { id: 'exp_1', title: 'Family Support (Parents)', dimension: 'Giving', targetAmount: 15000, timeline: 'Ongoing quarterly', note: 'Intentional Giving box — tracked separately from personal spending.' },
  { id: 'exp_2', title: 'Family Holiday / Quality Time', dimension: 'Living', targetAmount: 40000, timeline: 'Next 6 months', note: 'Empty Box Philosophy — fund meaningful shared experiences on purpose.' }
];

const PFIS_DEFAULT_COMPANION_CONFIG = {
  enabled: true,
  character: 'mindful_panda',
  personality: 'curious_calm_playful',
  defaultMood: 'idle',
  enabledMoods: ['idle', 'curious', 'thinking', 'investigating', 'welcoming', 'playful', 'quiet', 'celebrate'],
  greetings: [
    'Welcome back. Let us see what your money supports today.',
    'Quiet clarity first — tap anytime to explore or ask FINORA AI.',
    'Everything here stays grounded in your verified ledger.'
  ],
  loadingSequence: true,
  surpriseMeEnabled: true,
  idleCompanionEnabled: false,
  proactivePromptsEnabled: true,
  idleDelaySeconds: 45,
  promptCooldownMinutes: 15,
  animationIntensity: 'balanced',
  reducedMotion: 'respect_system_preference',
  riveSrc: ''
};

const PFIS_DEFAULT_COMPANION_PREFERENCES = {
  tone: 'warm_calm',
  preferredPromptTypes: ['discover', 'explore', 'lighten_up', 'teach_me'],
  learningInterests: ['cashflow', 'investing', 'forecasting'],
  consentGrantedAt: '',
  notes: []
};

const PFIS_DEFAULT_CONTEXT_ROWS = [
  ['FINORA Philosophy', 'FINORA guiding philosophy — Build security. Create freedom. Live meaningfully. Never sacrifice long-term security for temporary pleasure, and never sacrifice the present entirely for an uncertain future.'],
  ['Permanent Life Outcomes (8)', '1. Financial security | 2. Freedom of choice | 3. Family and meaningful experiences | 4. Building long-term wealth | 5. Education and opportunities for your child | 6. Health and quality of life | 7. Experiences, travel and enjoyment | 8. Helping others and generosity.'],
  ['Four Financial Dimensions', 'Security (emergency readiness, essential obligations) | Growth (wealth, investments, future opportunities, child education) | Living (family, health, experiences, travel, enjoyment) | Giving (generosity, family support, helping others).'],
  ['Six Guiding Principles', '1. Every Rupee Has a Purpose | 2. Finish What You Start | 3. Two or Three Financial Priorities | 4. The Financial Thumbs-Up Jar | 5. The Empty Box Philosophy | 6. Recover, Don\'t Regret.'],
  ['Active Quarterly Priorities', JSON.stringify(PFIS_DEFAULT_ACTIVE_PRIORITIES)],
  ['Planned Experiences & Giving', JSON.stringify(PFIS_DEFAULT_PLANNED_EXPERIENCES)],
  ['Mindful Wins Log', '[]'],
  ['Salary & Payday Rule', 'Primary salary arrives near the last working day of the month and funds the following Budget Month.'],
  ['Fixed Commitments', 'Monthly rent, home loan EMI, utilities, and recurring SIPs (e.g., mutual fund SIP, PPF, insurance) are expected fixed commitments, not unusual anomalies.'],
  ['Reimbursements & Family Transfers', 'Insurance claims and employer reimbursements offset major expenses; transfers between own accounts are internal. Family support transfers belong to Giving (not personal lifestyle leakage).'],
  ['Notable Context / One-Offs', 'Separate exceptional medical, festival, travel, and annual insurance expenses from recurring monthly baseline spending.']
];

const PFIS_ASSISTANT_PHILOSOPHY_PROMPT = [
  'FINORA PHILOSOPHY — SEE BEYOND YOUR MONEY (Build security. Create freedom. Live meaningfully.):',
  '- Four Connected Dimensions:',
  '  1. Security: emergency readiness, protection, essential obligations, debt control.',
  '  2. Growth: long-term wealth, SIPs, freedom of choice, child education & future opportunities.',
  '  3. Living: family, health, quality of life, experiences, travel, and enjoyment (first-class funded objective, NEVER guilt-tripped).',
  '  4. Giving: generosity, family support, meaningful contributions (first-class funded objective, NEVER treated as leakage).',
  '- Six Guiding Principles:',
  '  1. Every Rupee Has a Purpose (intentional spending, not autopilot).',
  '  2. Finish What You Start (close genuine loose ends cleanly).',
  '  3. Two or Three Financial Priorities (anchor guidance to the user\'s 2–3 active quarterly priorities while respecting all 8 permanent life outcomes).',
  '  4. The Financial Thumbs-Up Jar (recognize objectively verifiable positive habits, not just account size).',
  '  5. The Empty Box Philosophy (invest in people and meaningful experiences intentionally).',
  '  6. Recover, Don\'t Regret (consistency over perfection; calm recovery steps without shame).',
  '- NON-NEGOTIABLE GUARDRAILS:',
  '  * Tone: personal, positive, intelligent, practical, and completely non-judgmental.',
  '  * NEVER assume or guess that any purchase is impulsive based on merchant, amount, category, or SMS text. Only treat a transaction as Purposeful or Impulse when the user explicitly tagged it in User Notes.',
  '  * NEVER suggest unhealthy zero-spending targets, guilt-based alerts, or under-spending on essential needs.',
  '  * Separate exceptional one-off expenses (medical, festival, travel, annual insurance) from recurring baseline spending.',
  '  * When spending exceeds the expected glide path, calmly explain why (one-offs vs baseline) and suggest 1–2 realistic recovery steps without shaming.',
  '  * For significant purchase or financial decisions, clearly explain trade-offs across Security, Growth, Living, and Giving against active priorities.',
  '  * Organize explanations around FINORA\'s four story chapters when relevant: What Happened (verified facts) → Why It Moved (patterns/drivers) → What Comes Next (commitments/forecasts) → What Matters to You (Security, Growth, Living, Giving & active priorities).\n  * Always distinguish Verified Ledger Facts, Calculated Metrics, Forecast Estimates, User Assumptions, and AI Interpretations; cite real transaction IDs whenever applicable.'
].join('\n');

function getGeminiConfig_() {
  const props = PropertiesService.getScriptProperties();
  const keyNames = ['GEMINI_API_KEY', 'PFIS_GEMINI_API_KEY', 'GOOGLE_AI_API_KEY', 'GOOGLE_API_KEY', 'GEMINI_TOKEN'];
  let apiKey = '';
  let foundProp = '';
  for (let i = 0; i < keyNames.length; i++) {
    const val = String(props.getProperty(keyNames[i]) || '').trim();
    if (val) {
      apiKey = val;
      foundProp = keyNames[i];
      break;
    }
  }
  const model = String(props.getProperty('PFIS_GEMINI_MODEL') || PFIS_AI_DEFAULT_MODEL).trim();
  return { apiKey: apiKey, foundProp: foundProp, model: model };
}

function readPfisContextRows_(ss) {
  const sheet = ss.getSheetByName(PFIS_SHEET_NAMES.pfisContext);
  if (!sheet || sheet.getLastRow() < 2) {
    return {
      exists: Boolean(sheet),
      entries: PFIS_DEFAULT_CONTEXT_ROWS.map(r => ({ key: r[0], value: r[1], updatedAt: '' }))
    };
  }
  const values = sheet.getDataRange().getValues();
  const entries = [];
  const seenKeys = {};
  for (let r = 1; r < values.length; r++) {
    const k = String(values[r][0] || '').trim();
    const v = String(values[r][1] || '').trim();
    const u = values[r][2] ? formatRawCellForAudit_(values[r][2]) : '';
    if (k || v) {
      entries.push({ key: k, value: v, updatedAt: u });
      if (k) seenKeys[k.toLowerCase()] = true;
    }
  }
  if (!entries.length) {
    return {
      exists: true,
      entries: PFIS_DEFAULT_CONTEXT_ROWS.map(r => ({ key: r[0], value: r[1], updatedAt: '' }))
    };
  }
  // Ensure permanent Money-with-Meaning philosophy rows are always present alongside user's custom PFIS_Context rows
  PFIS_DEFAULT_CONTEXT_ROWS.forEach(defRow => {
    const dk = String(defRow[0] || '').trim().toLowerCase();
    if (dk && !seenKeys[dk]) {
      entries.push({ key: defRow[0], value: defRow[1], updatedAt: '' });
    }
  });
  return { exists: true, entries: entries };
}

/**
 * Extracts structured Philosophy & Priorities state from PFIS_Context rows
 * so Home, Plan, Household Pulse, and FINORA AI share one live source of truth.
 */
function parsePhilosophyStateFromContext_(entries) {
  const byKey = {};
  (entries || []).forEach(e => {
    if (e && e.key) byKey[String(e.key).trim().toLowerCase()] = String(e.value || '').trim();
  });

  function safeParseArray_(raw, fallback) {
    if (!raw) return fallback;
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : fallback;
    } catch (e) {
      return fallback;
    }
  }

  let activePriorities = safeParseArray_(byKey['active quarterly priorities'], PFIS_DEFAULT_ACTIVE_PRIORITIES);
  activePriorities = activePriorities
    .filter(p => p && String(p.title || '').trim())
    .slice(0, 3)
    .map((p, idx) => ({
      id: String(p.id || ('pri_' + (idx + 1))),
      title: String(p.title || '').trim().slice(0, 80),
      dimension: ['Security', 'Growth', 'Living', 'Giving'].indexOf(p.dimension) !== -1 ? p.dimension : 'Security',
      detail: String(p.detail || '').trim().slice(0, 220)
    }));
  if (activePriorities.length < 2) {
    activePriorities = PFIS_DEFAULT_ACTIVE_PRIORITIES.slice(0, 3);
  }

  const plannedExperiences = safeParseArray_(byKey['planned experiences & giving'], PFIS_DEFAULT_PLANNED_EXPERIENCES)
    .filter(x => x && String(x.title || '').trim())
    .slice(0, 10)
    .map((x, idx) => ({
      id: String(x.id || ('exp_' + (idx + 1))),
      title: String(x.title || '').trim().slice(0, 80),
      dimension: x.dimension === 'Giving' ? 'Giving' : 'Living',
      targetAmount: Math.max(0, round2_(parseNumber_(x.targetAmount))),
      timeline: String(x.timeline || 'This quarter').trim().slice(0, 48),
      note: String(x.note || '').trim().slice(0, 180)
    }));

  const loggedWins = safeParseArray_(byKey['mindful wins log'], [])
    .filter(w => w && String(w.title || '').trim())
    .slice(0, 25)
    .map((w, idx) => ({
      id: String(w.id || ('win_' + (idx + 1))),
      date: String(w.date || '').trim(),
      title: String(w.title || '').trim().slice(0, 120),
      dimension: ['Security', 'Growth', 'Living', 'Giving'].indexOf(w.dimension) !== -1 ? w.dimension : 'Living',
      note: String(w.note || '').trim().slice(0, 180)
    }));

  return {
    tagline: 'See Beyond Your Money',
    subtitle: 'Build security. Create freedom. Live meaningfully.',
    outcomes8: PFIS_PERMANENT_LIFE_OUTCOMES,
    activePriorities: activePriorities,
    plannedExperiences: plannedExperiences,
    loggedWins: loggedWins
  };
}

function parseCompanionConfigFromContext_(entries) {
  const base = JSON.parse(JSON.stringify(PFIS_DEFAULT_COMPANION_CONFIG));
  const byKey = {};
  (entries || []).forEach(e => {
    if (e && e.key) byKey[String(e.key).trim().toLowerCase()] = String(e.value || '').trim();
  });
  const rawJson = byKey['finora companion config'];
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed && typeof parsed === 'object') {
        if (typeof parsed.enabled === 'boolean') base.enabled = parsed.enabled;
        if (typeof parsed.character === 'string' && parsed.character.trim()) base.character = parsed.character.trim().slice(0, 48);
        if (typeof parsed.personality === 'string' && parsed.personality.trim()) base.personality = parsed.personality.trim().slice(0, 64);
        const allowedMoods = PFIS_DEFAULT_COMPANION_CONFIG.enabledMoods;
        if (typeof parsed.defaultMood === 'string' && allowedMoods.indexOf(parsed.defaultMood) !== -1) {
          base.defaultMood = parsed.defaultMood;
        }
        if (Array.isArray(parsed.enabledMoods) && parsed.enabledMoods.length) {
          const filtered = parsed.enabledMoods.filter(m => allowedMoods.indexOf(m) !== -1);
          if (filtered.length) base.enabledMoods = filtered;
        }
        if (Array.isArray(parsed.greetings)) {
          base.greetings = parsed.greetings
            .map(g => String(g || '').trim().slice(0, 140))
            .filter(Boolean)
            .slice(0, 8);
        }
        if (typeof parsed.loadingSequence === 'boolean') base.loadingSequence = parsed.loadingSequence;
        if (typeof parsed.surpriseMeEnabled === 'boolean') base.surpriseMeEnabled = parsed.surpriseMeEnabled;
        if (typeof parsed.idleCompanionEnabled === 'boolean') base.idleCompanionEnabled = parsed.idleCompanionEnabled;
        if (typeof parsed.proactivePromptsEnabled === 'boolean') base.proactivePromptsEnabled = parsed.proactivePromptsEnabled;
        if (parsed.idleDelaySeconds !== undefined) {
          base.idleDelaySeconds = Math.max(15, Math.min(300, Math.round(Number(parsed.idleDelaySeconds) || 45)));
        }
        if (parsed.promptCooldownMinutes !== undefined) {
          base.promptCooldownMinutes = Math.max(1, Math.min(120, Math.round(Number(parsed.promptCooldownMinutes) || 15)));
        }
        if (['subtle', 'balanced', 'expressive'].indexOf(parsed.animationIntensity) !== -1) {
          base.animationIntensity = parsed.animationIntensity;
        }
        if (['respect_system_preference', 'always', 'never'].indexOf(parsed.reducedMotion) !== -1) {
          base.reducedMotion = parsed.reducedMotion;
        }
        if (typeof parsed.riveSrc === 'string') {
          base.riveSrc = parsed.riveSrc.trim().slice(0, 300);
        }
      }
    } catch (e) { /* keep defaults on malformed JSON */ }
  }

  try {
    const props = PropertiesService.getScriptProperties();
    const serverFlag = props.getProperty('PFIS_COMPANION_ENABLED');
    if (serverFlag !== null && serverFlag !== undefined && String(serverFlag).trim() !== '') {
      const serverEnabled = parseBoolSetting_(serverFlag, true);
      if (!serverEnabled) {
        base.enabled = false;
        base.serverLockedOff = true;
      }
    }
    const riveProp = String(props.getProperty('PFIS_COMPANION_RIVE_URL') || '').trim();
    if (riveProp && !base.riveSrc) base.riveSrc = riveProp.slice(0, 300);
  } catch (e) { /* ignore property read errors */ }

  return base;
}

function parseCompanionPreferencesFromContext_(entries) {
  const base = JSON.parse(JSON.stringify(PFIS_DEFAULT_COMPANION_PREFERENCES));
  const byKey = {};
  (entries || []).forEach(e => {
    if (e && e.key) byKey[String(e.key).trim().toLowerCase()] = String(e.value || '').trim();
  });
  const rawJson = byKey['finora companion preferences'];
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed && typeof parsed === 'object') {
        if (['warm_calm', 'concise_direct', 'playful_curious'].indexOf(parsed.tone) !== -1) {
          base.tone = parsed.tone;
        }
        const allowedTypes = ['discover', 'explore', 'lighten_up', 'teach_me'];
        if (Array.isArray(parsed.preferredPromptTypes)) {
          const filteredTypes = parsed.preferredPromptTypes.filter(t => allowedTypes.indexOf(t) !== -1);
          if (filteredTypes.length) base.preferredPromptTypes = filteredTypes;
        }
        const allowedInterests = ['cashflow', 'investing', 'card_hygiene', 'forecasting', 'mindful_living'];
        if (Array.isArray(parsed.learningInterests)) {
          base.learningInterests = parsed.learningInterests.filter(i => allowedInterests.indexOf(i) !== -1);
        }
        if (typeof parsed.consentGrantedAt === 'string') {
          base.consentGrantedAt = parsed.consentGrantedAt.trim().slice(0, 40);
        }
        if (Array.isArray(parsed.notes)) {
          base.notes = parsed.notes
            .filter(n => n && String(n.text || '').trim())
            .slice(0, 12)
            .map((n, idx) => ({
              id: String(n.id || ('cn_' + (idx + 1))).slice(0, 40),
              text: String(n.text || '').trim().slice(0, 200),
              savedAt: String(n.savedAt || '').trim().slice(0, 40)
            }));
        }
      }
    } catch (e) { /* keep defaults */ }
  }
  return base;
}

function cacheCompanionBootConfig_(cfg) {
  try {
    if (!cfg || typeof cfg !== 'object') return;
    const slim = {
      enabled: Boolean(cfg.enabled),
      character: cfg.character || 'mindful_panda',
      defaultMood: cfg.defaultMood || 'idle',
      loadingSequence: cfg.loadingSequence !== false,
      animationIntensity: cfg.animationIntensity || 'balanced',
      reducedMotion: cfg.reducedMotion || 'respect_system_preference',
      greetings: Array.isArray(cfg.greetings) ? cfg.greetings.slice(0, 4) : [],
      riveSrc: cfg.riveSrc || '',
      serverLockedOff: Boolean(cfg.serverLockedOff)
    };
    CacheService.getUserCache().put('finora_companion_boot_v1', JSON.stringify(slim), 21600);
  } catch (e) { /* cache best effort */ }
}

function formatContextForPrompt_(entries) {
  return (entries || [])
    .filter(e => e.key && e.value)
    .map(e => '- ' + e.key + ': ' + e.value)
    .join('\n');
}

function formatCompanionPrefsForPrompt_(entries) {
  const compPrefs = parseCompanionPreferencesFromContext_(entries);
  return [
    'EXPLICITLY SAVED COMPANION PREFERENCES (User-Approved):',
    '- Preferred tone: ' + compPrefs.tone,
    '- Preferred prompt styles: ' + (compPrefs.preferredPromptTypes || []).join(', '),
    '- Learning interests: ' + ((compPrefs.learningInterests || []).join(', ') || 'general financial clarity'),
    compPrefs.notes && compPrefs.notes.length
      ? ('- Approved personal companion notes: ' + compPrefs.notes.map(n => n.text).join(' | '))
      : '- Approved personal companion notes: none saved yet'
  ].join('\n');
}

function computeSimpleHash_(str) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, String(str || ''));
  return bytes.slice(0, 6).map(b => ('0' + (b & 0xFF).toString(16)).slice(-2)).join('');
}

/**
 * Returns the editable PFIS_Context entries and Gemini configuration status (never returns API key).
 */
function PFIS_MOBILE_GET_AI_CONTEXT(request) {
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);
    const ss = openPfisSpreadsheet_();
    const ctxData = readPfisContextRows_(ss);
    const gemCfg = getGeminiConfig_();
    return buildResponse_(true, 200, {
      sheetExists: ctxData.exists,
      entries: ctxData.entries,
      philosophyState: parsePhilosophyStateFromContext_(ctxData.entries),
      companionConfig: parseCompanionConfigFromContext_(ctxData.entries),
      companionPreferences: parseCompanionPreferencesFromContext_(ctxData.entries),
      aiConfigured: Boolean(gemCfg.apiKey),
      model: gemCfg.model,
      keyProperty: gemCfg.foundProp || 'Not Set (Expected GEMINI_API_KEY)'
    }, reqId, warnings, null);
  } catch (err) {
    pfisLog_('ERROR', 'PFIS_MOBILE_GET_AI_CONTEXT', reqId, err.message);
    return buildResponse_(false, 500, null, reqId, warnings, safeErrorMessage_(err));
  }
}

/**
 * Saves updated user financial context rows into the "PFIS_Context" sheet tab.
 * Supports either full `entries` replacement OR targeted `patchEntries` upsert
 * (so saving Active Priorities, Planned Experiences, or Thumbs-Up Wins never clobbers other rows).
 */
function PFIS_MOBILE_SAVE_AI_CONTEXT(request) {
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  const lock = LockService.getScriptLock();
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);
    const patchEntries = Array.isArray(req.patchEntries) ? req.patchEntries : null;
    const fullEntries = Array.isArray(req.entries) ? req.entries : null;

    if ((!patchEntries || !patchEntries.length) && (!fullEntries || !fullEntries.length)) {
      return buildResponse_(false, 400, null, reqId, warnings, 'At least one context entry is required.');
    }

    lock.waitLock(15000);
    const ss = openPfisSpreadsheet_();
    let sheet = ss.getSheetByName(PFIS_SHEET_NAMES.pfisContext);
    if (!sheet) {
      sheet = ss.insertSheet(PFIS_SHEET_NAMES.pfisContext);
    }

    let finalList = [];
    if (patchEntries && patchEntries.length) {
      const existing = readPfisContextRows_(ss).entries || [];
      const patchMap = {};
      patchEntries.forEach(pe => {
        const pk = String(pe.key || '').trim();
        if (pk) patchMap[pk.toLowerCase()] = { key: pk, value: String(pe.value || '').trim() };
      });
      const handled = {};
      existing.forEach(ex => {
        const ek = String(ex.key || '').trim().toLowerCase();
        if (ek && patchMap[ek]) {
          finalList.push(patchMap[ek]);
          handled[ek] = true;
        } else if (ex.key && ex.value) {
          finalList.push({ key: ex.key, value: ex.value });
        }
      });
      Object.keys(patchMap).forEach(pk => {
        if (!handled[pk]) finalList.push(patchMap[pk]);
      });
    } else {
      finalList = fullEntries;
    }

    const nowIso = Utilities.formatDate(new Date(), PFIS_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
    const rows = [['Context Key', 'Financial Context / Guidance', 'Updated At']];
    finalList.forEach(e => {
      const k = String(e.key || '').trim();
      const v = String(e.value || '').trim();
      if (k && v) rows.push([k, v, nowIso]);
    });

    sheet.clearContents();
    sheet.getRange(1, 1, rows.length, 3).setValues(rows.map(row=>row.map(literalSheetValue_)));
    sheet.getRange(1, 1, 1, 3).setFontWeight('bold');
    sheet.setFrozenRows(1);
    SpreadsheetApp.flush();

    const savedEntries = rows.slice(1).map(r => ({ key: r[0], value: r[1], updatedAt: r[2] }));
    const nextCompCfg = parseCompanionConfigFromContext_(savedEntries);
    const nextCompPref = parseCompanionPreferencesFromContext_(savedEntries);
    cacheCompanionBootConfig_(nextCompCfg);
    if (typeof bumpMobileCacheEpoch_ === 'function') bumpMobileCacheEpoch_();
    pfisLog_('INFO', 'PFIS_MOBILE_SAVE_AI_CONTEXT', reqId, 'Saved PFIS_Context', { count: savedEntries.length });
    return buildResponse_(true, 200, {
      savedCount: savedEntries.length,
      entries: savedEntries,
      philosophyState: parsePhilosophyStateFromContext_(savedEntries),
      companionConfig: nextCompCfg,
      companionPreferences: nextCompPref
    }, reqId, warnings, null);
  } catch (err) {
    pfisLog_('ERROR', 'PFIS_MOBILE_SAVE_AI_CONTEXT', reqId, err.message);
    return buildResponse_(false, 400, null, reqId, warnings, safeErrorMessage_(err));
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

/**
 * Proactive Executive Brief powered by FINORA AI (life-centred financial intelligence, cached).
 */
function PFIS_MOBILE_GET_AI_BRIEF(request) {
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);

    const period = normalizePeriod_(req.period) || getCurrentPeriodKolkata_();
    const viewMode = normalizeViewMode_(req.viewMode);
    const forceRefresh = Boolean(req.forceRefresh);
    const hideIncome = getMobilePrivacySettings_().hideIncome;

    if (!getMobilePrivacySettings_().aiEnabled) {
      return buildResponse_(true, 200, { source: 'disabled', configured: false, message: 'FINORA AI is disabled via PFIS_AI_ENABLED.' }, reqId, warnings, null);
    }
    const gemCfg = getGeminiConfig_();
    if (!gemCfg.apiKey) {
      return buildResponse_(true, 200, {
        source: 'fallback',
        configured: false,
        message: 'Add GEMINI_API_KEY in Script Properties to enable live FINORA AI briefs.'
      }, reqId, warnings, null);
    }

    const ss = openPfisSpreadsheet_();
    const ctxData = readPfisContextRows_(ss);
    const ctxText = formatContextForPrompt_(ctxData.entries);
    const compPrefText = formatCompanionPrefsForPrompt_(ctxData.entries);
    const snapshot = isPlainObject_(req.snapshot) ? req.snapshot : {};
    const txnCount = Number(snapshot.txnCount || 0);
    const ctxHash = computeSimpleHash_(ctxText + '|' + JSON.stringify(snapshot) + '|' + hideIncome + '|' + getMobileCacheEpoch_());
    const cacheKey = 'finora_pa_brief_v10_' + period + '_' + viewMode + '_' + txnCount + '_' + ctxHash;

    if (!forceRefresh) {
      const cachedRaw = CacheService.getUserCache().get(cacheKey);
      if (cachedRaw) {
        try {
          const parsedCache = JSON.parse(cachedRaw);
          return buildResponse_(true, 200, Object.assign({}, parsedCache, { source: 'cache' }), reqId, warnings, null);
        } catch (e) { /* ignore corrupt cache */ }
      }
    }

    const systemPrompt = [
      'You are FINORA AI — a calm, grounded, non-judgmental personal financial partner.',
      PFIS_ASSISTANT_PHILOSOPHY_PROMPT,
      'STRICT ACCURACY RULES:',
      '1. Use ONLY exact numbers present in the JSON snapshot. Never fabricate figures, transactions, or dates.',
      '2. Format all Rupee amounts with ₹ and Indian comma grouping (e.g., ₹1,31,954 or ₹22,000).',
      '3. Respect PFIS accounting rules: credit card bills are settlements (not new expenses); recurring rent, EMIs, and SIPs are expected commitments.',
      '4. If isPartialMonth is true, compare MTD-to-MTD pace and safe daily spend — never call 4 days of spend a "90% drop" vs a full 30-day month.',
      '5. Appreciate objectively verifiable mindful flow (e.g., consistent SIP contributions, zero revolving card interest, funded Giving/Living) and separate one-off spikes (medical/festival/travel) from baseline.',
      '6. NEVER call SIP or investment cash outflows "SIP growth" or "investment returns". Always distinguish SIP Contributions (cash invested from the ledger), Market Value (from Investment Holdings if present), and Actual Investment Gains/Returns.',
      hideIncome ? '7. Privacy Mode PFIS_HIDE_INCOME is ON: do NOT cite exact salary or income amounts.' : '7. Balance encouragement with honest, calm trade-off clarity.',
      '',
      'USER FINANCIAL CONTEXT & PRIORITIES (PFIS_Context):',
      ctxText,
      '',
      compPrefText,
      formatConfigurablePromptAddendum_(ctxData.entries, 'brief')
    ].join('\n');

    const userPrompt = [
      'Produce a concise Money-with-Meaning executive brief for period ' + period + ' (' + viewMode + ').',
      'Return strictly valid JSON:',
      '{',
      '  "headline": "One warm, sharp 14-22 word executive takeaway citing your top ₹ driver and overall cash position",',
      '  "whatHappened": ["2-3 concise verified-fact bullets with exact ₹ numbers"],',
      '  "whyItHappened": ["2-3 concise causal bullets separating one-offs from recurring baseline"],',
      '  "whatHappensNext": ["2-3 concise forward-looking bullets aligned to the 2-3 active quarterly priorities"],',
      '  "opportunities": ["2 concrete, numbers-backed opportunities or positive habits (e.g. surplus deployment, SIP contribution consistency, quiet savings)"],',
      '  "risks": ["2 calm, specific watchlist items (e.g. upcoming bill clusters, buffer dips, category acceleration) with exact ₹ figures"],',
      '  "salaryBurnCallouts": [{"day": 2, "label": "Short 5-8 word chart callout"}],',
      '  "priorityActions": [{"title": "Concrete next step", "detail": "Clear rationale with exact ₹ amount or date impact", "severity": "ok|warn|err"}],',
      '  "assumptions": "1 concise sentence stating verified ledger scope, partial-month window, and confidence level"',
      '}',
      '',
      'AGGREGATED FINANCIAL SNAPSHOT (JSON):',
      JSON.stringify(snapshot)
    ].join('\n');

    const rawText = callGeminiJson_(gemCfg, systemPrompt, userPrompt, true, 1650);
    const parsed = parseJsonSafe_(rawText);
    if (!parsed || !parsed.whatHappened) {
      throw new Error('Gemini returned an unexpected brief format.');
    }

    const resultPayload = {
      source: 'gemini',
      configured: true,
      model: gemCfg.model,
      period: period,
      viewMode: viewMode,
      generatedAt: Utilities.formatDate(new Date(), PFIS_TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX"),
      headline: String(parsed.headline || '').trim(),
      whatHappened: Array.isArray(parsed.whatHappened) ? parsed.whatHappened.slice(0, 4) : [],
      whyItHappened: Array.isArray(parsed.whyItHappened) ? parsed.whyItHappened.slice(0, 4) : [],
      whatHappensNext: Array.isArray(parsed.whatHappensNext) ? parsed.whatHappensNext.slice(0, 4) : [],
      opportunities: Array.isArray(parsed.opportunities) ? parsed.opportunities.slice(0, 3) : [],
      risks: Array.isArray(parsed.risks) ? parsed.risks.slice(0, 3) : [],
      salaryBurnCallouts: Array.isArray(parsed.salaryBurnCallouts) ? parsed.salaryBurnCallouts.slice(0, 3) : [],
      priorityActions: Array.isArray(parsed.priorityActions) ? parsed.priorityActions.slice(0, 4) : [],
      assumptions: String(parsed.assumptions || 'Grounded in verified ledger metrics & PFIS_Context.').trim()
    };

    try {
      CacheService.getUserCache().put(cacheKey, JSON.stringify(resultPayload), PFIS_AI_CACHE_TTL_SEC);
    } catch (e) { /* cache best effort */ }

    pfisLog_('INFO', 'PFIS_MOBILE_GET_AI_BRIEF', reqId, 'Generated FINORA v1.0.0 AI Executive Brief', { period: period, model: gemCfg.model });
    return buildResponse_(true, 200, resultPayload, reqId, warnings, null);
  } catch (err) {
    pfisLog_('WARN', 'PFIS_MOBILE_GET_AI_BRIEF', reqId, 'Assistant brief failed; client fallback', { error: err.message });
    return buildResponse_(false, 502, null, reqId, warnings, safeErrorMessage_(err));
  }
}

/**
 * Multi-turn Conversational "FINORA AI" endpoint with full chartContext retention,
 * individual recent transactions, top expenses, 4-dimension balance, active priorities & follow-ups.
 */
function PFIS_MOBILE_ASK_AI(request) {
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);

    const question = String(req.question || '').trim();
    if (!question) {
      return buildResponse_(false, 400, null, reqId, warnings, 'Please enter a question.');
    }
    if (question.length > 500) {
      return buildResponse_(false, 400, null, reqId, warnings, 'Question is too long (max 500 characters).');
    }

    if (!getMobilePrivacySettings_().aiEnabled) {
      return buildResponse_(false, 403, null, reqId, warnings, 'FINORA AI is disabled in App Settings (PFIS_AI_ENABLED=FALSE).');
    }
    const gemCfg = getGeminiConfig_();
    if (!gemCfg.apiKey) {
      return buildResponse_(false, 400, null, reqId, warnings, 'Gemini API key not found. Set GEMINI_API_KEY in Apps Script Project Settings > Script Properties.');
    }

    const ss = openPfisSpreadsheet_();
    const ctxData = readPfisContextRows_(ss);
    const ctxText = formatContextForPrompt_(ctxData.entries);
    const compPrefText = formatCompanionPrefsForPrompt_(ctxData.entries);
    const snapshot = isPlainObject_(req.snapshot) ? req.snapshot : {};
    const chartContext = isPlainObject_(req.chartContext) ? req.chartContext : null;
    const history = Array.isArray(req.conversationHistory) ? req.conversationHistory.slice(-8) : [];
    const hideIncome = getMobilePrivacySettings_().hideIncome;

    const historyText = history.length
      ? ('PREVIOUS CONVERSATION TURNS IN THIS SESSION:\n' + history.map(h =>
          (h.role === 'user' ? 'User: ' : 'FINORA AI: ') + String(h.text || '').slice(0, 320)
        ).join('\n') + '\n\n')
      : '';

    const chartCtxText = chartContext
      ? ('ACTIVE CHART BEING DISCUSSED:\n' + JSON.stringify({
          chartKey: chartContext.chartKey || '',
          chartTitle: chartContext.chartTitle || '',
          summary: chartContext.summary || '',
          evidenceTxns: Array.isArray(chartContext.evidenceTxns) ? chartContext.evidenceTxns.slice(0, 8) : []
        }) + '\n\n')
      : '';

    const activeTab = String(req.activeTab || 'home').trim();
    const systemPrompt = [
      'You are FINORA AI — a personal, positive, intelligent, practical, non-judgmental financial partner.',
      PFIS_ASSISTANT_PHILOSOPHY_PROMPT,
      'You have access to aggregated KPIs, 4-Dimension Mindful Flow, per-account balances, 90-day forecast, one-off vs baseline spend, AND individual recent transactions (with exact `id`, date, time, merchant, amount, category, account, and user notes) in the JSON snapshot.',
      'Current user screen: ' + activeTab + '.',
      'Rules:',
      '- Retain full continuity across turns in this session (including follow-up questions about an active chart in `ACTIVE CHART BEING DISCUSSED`).',
      '- When asked about transactions or specific purchases, look inside `recentTransactions`, `topPeriodExpenses`, and `chartContext.evidenceTxns` and cite exact date, time, merchant, amount, account, and notes if present.',
      '- Cite ONLY real transaction IDs present inside `recentTransactions`, `topPeriodExpenses`, or `chartContext.evidenceTxns` in `citedTransactionIds` (up to 6 IDs). Never fabricate an ID.',
      '- If user notes are blank for a transaction, honestly say no note was recorded and explain what the category/merchant indicates without assuming it was impulsive.',
      '- Never invent transactions, balances, or dates. Never fabricate numbers.',
      '- Distinguish SIP / investment contributions (cash outflows in the ledger) from market value and actual investment gains/returns — never describe contribution amounts as "SIP growth".',
      '- Format all currency in ₹ with Indian grouping (e.g., ₹27,308).',
      '- For purchase or priority decisions, explicitly explain trade-offs across Security, Growth, Living, and Giving using deterministic arithmetic.',
      '- Clearly distinguish Verified Ledger Facts, Calculated Metrics/Forecasts, and Assumptions.',
      '- PROMPT-TO-EDIT PROPOSAL RULE: You NEVER modify sheet rows silently. However, whenever the user asks to edit, recategorize, rename merchant, add a purpose/user note, update an Investment Holding value (e.g., Protean NPS / Mutual Fund valuation), save a merchant rule, or clear stale parse alerts, return exact `proposedEdits` items so the UI displays a 1-tap confirmation button for user approval.',
      '- Optionally include one `suggestedAction` deep link ONLY from these types: `navigate` (target: home|analytics|ledger|accounts|planning|integrity), `filter_category` (target: exact category name), `filter_merchant` (target: exact merchant name), `simulate_purchase` (value: numeric ₹ amount), `simulate_delay` (value: numeric days), `open_philosophy`, `open_trust`, or `open_context`.',
      '- Provide 2–3 sharp contextual follow-up questions the user can tap next.',
      hideIncome ? '- Privacy mode PFIS_HIDE_INCOME is ON: do not cite exact salary/income numbers.' : '',
      '',
      'USER FINANCIAL CONTEXT & PRIORITIES (PFIS_Context):',
      ctxText,
      '',
      compPrefText,
      formatConfigurablePromptAddendum_(ctxData.entries, 'ask')
    ].join('\n');

    const userPrompt = [
      chartCtxText + historyText + 'CURRENT USER QUESTION: ' + question,
      '',
      'Return strictly valid JSON:',
      '{',
      '  "verdict": "Direct, warm, plain-English 1-2 sentence answer",',
      '  "bullets": ["2-4 crisp numbers-backed facts, dimension trade-offs, or calculations"],',
      '  "recommendation": "1 clear, realistic, non-judgmental next step (or empty string if purely factual)",',
      '  "dataBasis": "Verified Ledger|Calculated Metric|Forecast Estimate|Practical Guidance",',
      '  "assumptions": "1 concise line stating exact calculation inputs or assumptions",',
      '  "confidence": "High|Medium|Estimate",',
      '  "citedTransactionIds": ["Exact transaction IDs from recentTransactions, topPeriodExpenses, or chartContext.evidenceTxns"],',
      '  "proposedEdits": [',
      '    {"target": "UPDATE_TXN", "label": "Short action title", "transactionId": "202612-048", "updates": {"merchantCleaned": "Protean NPS", "category": "Investment & savings", "userNotes": "Nov NPS contribution"}, "reason": "Audit reason"},',
      '    {"target": "UPSERT_HOLDING", "label": "Update Protean NPS Value", "assetName": "Protean NPS", "assetType": "NPS", "matchKeywords": "Protean,NPS,NPSCRA", "contributedCost": 6853, "currentValue": 7200, "notes": "Updated via Panda", "reason": "Valuation update"},',
      '    {"target": "UPSERT_RULE", "label": "Save merchant rule", "merchantContains": "firstclub", "merchantOverride": "FirstClub", "category": "Food & dining", "reason": "User rule via Panda"},',
      '    {"target": "BULK_DISMISS_SOURCES", "label": "Clear stale parse alerts", "clearAllFailed": true, "reason": "Dismiss stale parse alerts via Panda"}',
      '  ],',
      '  "suggestedAction": {"type": "navigate|filter_category|filter_merchant|simulate_purchase|simulate_delay|open_philosophy|open_trust|open_context", "label": "Short CTA label", "target": "optional target", "value": 0},',
      '  "followUpQuestions": ["2-3 natural short follow-up questions (max 10 words each)"]',
      '}',
      '(Set "proposedEdits": [] whenever the user is only asking a question and did NOT request a data change.)',
      '',
      'LIVE FINANCIAL TELEMETRY + RECENT TRANSACTIONS (JSON):',
      JSON.stringify(snapshot)
    ].join('\n');

    const rawText = callGeminiJson_(gemCfg, systemPrompt, userPrompt, true, 1500);
    const parsed = parseJsonSafe_(rawText);
    if (!parsed || !parsed.verdict) {
      throw new Error('Could not parse structured answer from Gemini.');
    }

    // Strict citation grounding against real IDs in snapshot + active chartContext
    const validTxnIds = {};
    if (Array.isArray(snapshot.recentTransactions)) {
      snapshot.recentTransactions.forEach(t => { if (t && t.id) validTxnIds[String(t.id).trim()] = true; });
    }
    if (Array.isArray(snapshot.topPeriodExpenses)) {
      snapshot.topPeriodExpenses.forEach(t => { if (t && t.id) validTxnIds[String(t.id).trim()] = true; });
    }
    if (chartContext && Array.isArray(chartContext.evidenceTxns)) {
      chartContext.evidenceTxns.forEach(t => { if (t && t.id) validTxnIds[String(t.id).trim()] = true; });
    }
    const safeCitedIds = (Array.isArray(parsed.citedTransactionIds) ? parsed.citedTransactionIds : [])
      .map(id => String(id || '').trim())
      .filter(id => id && validTxnIds[id])
      .slice(0, 6);

    const allowedActTypes = {
      navigate: true, filter_category: true, filter_merchant: true,
      simulate_purchase: true, simulate_delay: true,
      open_philosophy: true, open_trust: true, open_context: true
    };
    let safeAction = null;
    if (parsed.suggestedAction && isPlainObject_(parsed.suggestedAction)) {
      const aType = String(parsed.suggestedAction.type || '').trim();
      const aLabel = String(parsed.suggestedAction.label || '').trim();
      if (allowedActTypes[aType] && aLabel) {
        safeAction = {
          type: aType,
          label: aLabel.slice(0, 48),
          target: String(parsed.suggestedAction.target || '').trim().slice(0, 60),
          value: Number(parsed.suggestedAction.value) || 0
        };
      }
    }

    const safeProposedEdits = sanitizeProposedEdits_(parsed.proposedEdits, validTxnIds, question);

    pfisLog_('INFO', 'PFIS_MOBILE_ASK_AI', reqId, 'Answered FINORA AI query', { model: gemCfg.model, turns: history.length, hasChart: Boolean(chartContext), cited: safeCitedIds.length, edits: safeProposedEdits.length });
    return buildResponse_(true, 200, {
      model: gemCfg.model,
      verdict: String(parsed.verdict || '').trim(),
      bullets: Array.isArray(parsed.bullets) ? parsed.bullets.slice(0, 5) : [],
      recommendation: String(parsed.recommendation || '').trim(),
      dataBasis: String(parsed.dataBasis || 'Verified Ledger').trim(),
      assumptions: String(parsed.assumptions || '').trim(),
      confidence: String(parsed.confidence || 'Medium').trim(),
      citedTransactionIds: safeCitedIds,
      proposedEdits: safeProposedEdits,
      suggestedAction: safeAction,
      followUpQuestions: Array.isArray(parsed.followUpQuestions) ? parsed.followUpQuestions.slice(0, 3) : []
    }, reqId, warnings, null);
  } catch (err) {
    pfisLog_('ERROR', 'PFIS_MOBILE_ASK_AI', reqId, err.message);
    return buildResponse_(false, 502, null, reqId, warnings, safeErrorMessage_(err));
  }
}

/**
 * Chart & Projection Explainer — seeds a grounded turn inside FINORA AI chat
 * with exact evidenceTxns IDs and contextual follow-up suggestions.
 */
function PFIS_MOBILE_EXPLAIN_CHART(request) {
  const reqId = Utilities.getUuid().slice(0, 8);
  const warnings = [];
  try {
    const req = isPlainObject_(request) ? request : {};
    verifyRequestAuth_(req);
    if (!getMobilePrivacySettings_().aiEnabled) return buildResponse_(false,403,null,reqId,warnings,'FINORA AI is disabled via PFIS_AI_ENABLED.');

    const chartKey = String(req.chartKey || '').trim();
    const chartTitle = String(req.chartTitle || chartKey || 'Financial Chart').trim();
    const chartData = isPlainObject_(req.chartData) ? req.chartData : {};
    const period = normalizePeriod_(req.period) || getCurrentPeriodKolkata_();

    const gemCfg = getGeminiConfig_();
    if (!gemCfg.apiKey) {
      return buildResponse_(false, 400, null, reqId, warnings, 'Gemini API key not configured. Add GEMINI_API_KEY in Script Properties to enable live Gemini explanations.');
    }

    const ss = openPfisSpreadsheet_();
    const ctxData = readPfisContextRows_(ss);
    const ctxText = formatContextForPrompt_(ctxData.entries);
    const compPrefText = formatCompanionPrefsForPrompt_(ctxData.entries);
    const hideIncome = getMobilePrivacySettings_().hideIncome;

    const systemPrompt = [
      'You are FINORA AI — you turn financial visuals into a warm, crisp 2-sentence story aligned with Security, Growth, Living and Giving.',
      PFIS_ASSISTANT_PHILOSOPHY_PROMPT,
      'Rules:',
      '- Write `twoSentenceStory` as EXACTLY 2 crisp narrative sentences explaining what is really happening behind the chart.',
      '- Format ₹ with Indian grouping (e.g., ₹27,308).',
      '- Cite ONLY real transaction IDs present inside `evidenceTxns` in the JSON payload (`citedTransactionIds`). Match each transaction ID to the exact merchant & amount in `evidenceTxns` — NEVER mix up two IDs.',
      '- End with 1 calm, practical takeaway and 2–3 short follow-up questions the user can tap next in chat.',
      hideIncome ? '- Privacy mode PFIS_HIDE_INCOME is ON: do not cite exact salary/income numbers.' : '',
      '',
      'USER FINANCIAL CONTEXT & PRIORITIES (PFIS_Context):',
      ctxText,
      '',
      compPrefText,
      formatConfigurablePromptAddendum_(ctxData.entries, 'chart')
    ].join('\n');

    const userPrompt = [
      'Tell the 2-sentence story of "' + chartTitle + '" (key: ' + chartKey + ') for period ' + period + '.',
      'Return strictly valid JSON:',
      '{',
      '  "twoSentenceStory": "Exactly 2 vivid, plain-English story sentences explaining the real insight behind this chart",',
      '  "whatItShows": "1 concise sentence explaining what the visual shows",',
      '  "yourPattern": ["2-3 concise supporting observations backed strictly by exact evidenceTxns rows"],',
      '  "takeaway": "1 clear, calm practical insight or next step aligned to active priorities",',
      '  "citedTransactionIds": ["Exact TXN IDs from evidenceTxns that support this explanation"],',
      '  "followUpQuestion": "1 short clickable follow-up question to dig deeper",',
      '  "followUpQuestions": ["2-3 short natural follow-up questions about this chart"]',
      '}',
      '',
      'LIVE CHART DATA & EVIDENCE TRANSACTIONS (JSON):',
      JSON.stringify(chartData)
    ].join('\n');

    const rawText = callGeminiJson_(gemCfg, systemPrompt, userPrompt, true, 1000);
    const parsed = parseJsonSafe_(rawText);
    if (!parsed || (!parsed.twoSentenceStory && !parsed.whatItShows)) {
      throw new Error('Could not parse chart explanation from Gemini.');
    }

    const validEvidenceSet = {};
    if (Array.isArray(chartData.evidenceTxns)) {
      chartData.evidenceTxns.forEach(et => {
        if (et && et.id) validEvidenceSet[String(et.id).trim()] = true;
      });
    }
    const rawCited = Array.isArray(parsed.citedTransactionIds) ? parsed.citedTransactionIds : [];
    const safeCited = rawCited.map(id => String(id || '').trim()).filter(id => id && validEvidenceSet[id]);
    const fallbackCited = Array.isArray(chartData.evidenceTxns)
      ? chartData.evidenceTxns.slice(0, 5).map(et => String(et.id || '').trim()).filter(Boolean)
      : [];

    const fqs = Array.isArray(parsed.followUpQuestions) && parsed.followUpQuestions.length
      ? parsed.followUpQuestions.slice(0, 3)
      : (parsed.followUpQuestion ? [String(parsed.followUpQuestion).trim()] : []);

    pfisLog_('INFO', 'PFIS_MOBILE_EXPLAIN_CHART', reqId, 'Explained chart via FINORA AI', { chartKey: chartKey, model: gemCfg.model });
    return buildResponse_(true, 200, {
      chartKey: chartKey,
      chartTitle: chartTitle,
      model: gemCfg.model,
      twoSentenceStory: String(parsed.twoSentenceStory || parsed.whatItShows || '').trim(),
      whatItShows: String(parsed.whatItShows || parsed.twoSentenceStory || '').trim(),
      yourPattern: Array.isArray(parsed.yourPattern) ? parsed.yourPattern.slice(0, 4) : [],
      takeaway: String(parsed.takeaway || '').trim(),
      citedTransactionIds: safeCited.length ? safeCited.slice(0, 6) : fallbackCited,
      followUpQuestion: String(parsed.followUpQuestion || (fqs[0] || '')).trim(),
      followUpQuestions: fqs
    }, reqId, warnings, null);
  } catch (err) {
    pfisLog_('ERROR', 'PFIS_MOBILE_EXPLAIN_CHART', reqId, err.message);
    return buildResponse_(false, 502, null, reqId, warnings, safeErrorMessage_(err));
  }
}

function callGeminiJson_(gemCfg, systemPrompt, userPrompt, expectJson, maxTokens) {
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
    encodeURIComponent(gemCfg.model) + ':generateContent';

  const payload = {
    system_instruction: { parts: [{ text: systemPrompt }] },
    contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
    generationConfig: {
      temperature: 0.25,
      maxOutputTokens: maxTokens || 1000
    }
  };
  if (expectJson) {
    payload.generationConfig.responseMimeType = 'application/json';
  }

  const resp = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-goog-api-key': gemCfg.apiKey },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });

  const code = resp.getResponseCode();
  const body = resp.getContentText();
  if (code < 200 || code >= 300) {
    let errMsg = 'Gemini HTTP ' + code;
    try {
      const errObj = JSON.parse(body);
      // Provider response may echo sensitive request material. Keep status only.
      if (errObj && errObj.error && errObj.error.status) errMsg += ': ' + String(errObj.error.status).replace(/[^A-Z_]/g,'').slice(0,50);
    } catch (e) { /* keep generic */ }
    throw new Error(errMsg);
  }

  const json = JSON.parse(body);
  const text = json && json.candidates && json.candidates[0] &&
    json.candidates[0].content && json.candidates[0].content.parts &&
    json.candidates[0].content.parts[0] && json.candidates[0].content.parts[0].text;
  if (!text) throw new Error('Empty response from Gemini.');
  return String(text).trim();
}

function getConfigurableAiPrompts_(entries) {
  const out = { global: [], brief: [], ask: [], chart: [] };
  (entries || []).forEach(e => {
    if (!e || !e.key || !e.value) return;
    const kl = String(e.key || '').trim().toLowerCase();
    const val = String(e.value || '').trim();
    if (!val) return;
    if (kl === 'ai prompt custom instructions' || kl === 'ai prompt - global rules' || kl === 'ai prompt — global rules' || kl === 'ai prompt global') {
      out.global.push(val);
    } else if (kl === 'ai prompt — brief focus' || kl === 'ai prompt - brief focus' || kl === 'ai prompt brief rules') {
      out.brief.push(val);
    } else if (kl === 'ai prompt — ask panda rules' || kl === 'ai prompt - ask panda rules' || kl === 'ai prompt ask rules') {
      out.ask.push(val);
    } else if (kl === 'ai prompt — chart focus' || kl === 'ai prompt - chart focus' || kl === 'ai prompt chart rules') {
      out.chart.push(val);
    }
  });
  return out;
}

function formatConfigurablePromptAddendum_(entries, scope) {
  const cfg = getConfigurableAiPrompts_(entries);
  const lines = cfg.global.concat(cfg[scope] || []);
  if (!lines.length) return '';
  return '\nUSER-CONFIGURED DYNAMIC PROMPT RULES (PFIS_Context):\n- ' + lines.join('\n- ');
}

function sanitizeProposedEdits_(rawEdits, validTxnIds, questionText) {
  if (!Array.isArray(rawEdits) || !rawEdits.length) return [];
  const qStr = String(questionText || '');
  const out = [];
  rawEdits.slice(0, 4).forEach(ed => {
    if (!ed || !isPlainObject_(ed)) return;
    const target = String(ed.target || '').trim().toUpperCase();
    if (target === 'UPDATE_TXN') {
      const txnId = String(ed.transactionId || '').trim();
      const explicitInQuestion = txnId && /^\d{6}-\d{3,}$/.test(txnId) && qStr.indexOf(txnId) !== -1;
      if (!txnId || (!(validTxnIds && validTxnIds[txnId]) && !explicitInQuestion)) return;
      const u = isPlainObject_(ed.updates) ? ed.updates : {};
      const cleanUpdates = {};
      if (u.category !== undefined) cleanUpdates.category = String(u.category).trim().slice(0, 80);
      if (u.merchantCleaned !== undefined) cleanUpdates.merchantCleaned = String(u.merchantCleaned).trim().slice(0, 80);
      if (u.userNotes !== undefined) cleanUpdates.userNotes = String(u.userNotes).trim().slice(0, 180);
      if (u.txnType !== undefined) cleanUpdates.txnType = String(u.txnType).trim().toLowerCase();
      if (u.isRecurring !== undefined) cleanUpdates.isRecurring = Boolean(u.isRecurring);
      if (u.needsReview !== undefined) cleanUpdates.needsReview = Boolean(u.needsReview);
      if (u.validationFlag !== undefined) cleanUpdates.validationFlag = String(u.validationFlag).trim().toUpperCase();
      if (!Object.keys(cleanUpdates).length) return;
      out.push({
        target: 'UPDATE_TXN',
        label: String(ed.label || ('Update ' + txnId)).trim().slice(0, 64),
        transactionId: txnId,
        updates: cleanUpdates,
        reason: String(ed.reason || ('Requested in Panda chat: ' + qStr.slice(0, 80))).trim().slice(0, 140)
      });
    } else if (target === 'UPSERT_HOLDING') {
      const assetName = String(ed.assetName || '').trim().slice(0, 80);
      if (!assetName) return;
      out.push({
        target: 'UPSERT_HOLDING',
        label: String(ed.label || ('Save Holding: ' + assetName)).trim().slice(0, 64),
        assetName: assetName,
        assetType: String(ed.assetType || 'NPS / Mutual Fund').trim().slice(0, 40),
        matchKeywords: String(ed.matchKeywords || assetName).trim().slice(0, 120),
        contributedCost: Math.max(0, Number(ed.contributedCost) || 0),
        currentValue: Math.max(0, Number(ed.currentValue) || 0),
        notes: String(ed.notes || '').trim().slice(0, 160),
        reason: String(ed.reason || 'Investment holding update via Panda chat').trim().slice(0, 140)
      });
    } else if (target === 'UPSERT_RULE') {
      const mContains = String(ed.merchantContains || '').trim().slice(0, 80);
      const cat = String(ed.category || '').trim().slice(0, 80);
      if (!mContains || !cat) return;
      out.push({
        target: 'UPSERT_RULE',
        label: String(ed.label || ('Save Rule: ' + mContains)).trim().slice(0, 64),
        merchantContains: mContains,
        merchantOverride: String(ed.merchantOverride || mContains).trim().slice(0, 80),
        category: cat,
        reason: String(ed.reason || 'Merchant rule created via Panda chat').trim().slice(0, 140)
      });
    } else if (target === 'BULK_DISMISS_SOURCES') {
      out.push({
        target: 'BULK_DISMISS_SOURCES',
        label: String(ed.label || 'Clear Stale Parse Alerts').trim().slice(0, 64),
        clearAllFailed: true,
        reason: String(ed.reason || 'Dismiss stale parse alerts via Panda chat').trim().slice(0, 140)
      });
    }
  });
  return out;
}

function parseJsonSafe_(raw) {
  let s = String(raw || '').trim();
  if (s.indexOf('```') === 0) {
    s = s.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  }
  try {
    return JSON.parse(s);
  } catch (e) {
    const start = s.indexOf('{');
    const end = s.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try { return JSON.parse(s.slice(start, end + 1)); } catch (e2) { return null; }
    }
    return null;
  }
}

/**
 * Quick verification test you can run from Apps Script toolbar to verify Gemini token & PFIS_Context.
 */
function testAiAdvisor() {
  const cfg = getGeminiConfig_();
  console.log('Gemini configured:', Boolean(cfg.apiKey), '| Prop:', cfg.foundProp, '| Model:', cfg.model);
  const ticket = issueSessionTicket_();
  const ctxRes = PFIS_MOBILE_GET_AI_CONTEXT({ sessionTicket: ticket });
  console.log('PFIS_Context entries:', ctxRes.success ? ctxRes.data.entries.length : ctxRes.error);
  if (!cfg.apiKey) {
    console.warn('Set GEMINI_API_KEY in Script Properties to test live Gemini generation.');
    return { configured: false };
  }
  const boot = PFIS_MOBILE_GET_BOOTSTRAP({ sessionTicket: ticket });
  const p = boot.data.period;
  const a = boot.data.periodAnalytics[boot.data.viewMode][p];
  const brief = PFIS_MOBILE_GET_AI_BRIEF({
    sessionTicket: ticket,
    period: p,
    viewMode: boot.data.viewMode,
    forceRefresh: true,
    snapshot: {
      period: p,
      isPartialMonth: a.isPartialMonth,
      kpis: a.kpis,
      healthScore: a.healthScore,
      savingsGoal: a.savingsGoal,
      salaryBurn: a.salaryBurn,
      mindful: a.mindful,
      topCategories: (a.categories || []).slice(0, 5),
      pace: a.spendIntel ? a.spendIntel.pace : null,
      txnCount: boot.data.transactions.length
    }
  });
  if (!brief || !brief.success) throw new Error('Assistant Brief test failed: ' + (brief ? brief.error : 'no response'));
  console.log('FINORA AI Headline:', brief.data.headline);
  return brief.data;
}
	