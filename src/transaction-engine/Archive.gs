/**
 * FINORA — Hardened Weekly Archive Utility (Archive.gs)
 *
 * Moves explicitly rejected / duplicate-rejected transactions from `Transaction Log`
 * into `Rejected & Archive Log` ONLY after a 7-day human-review cooldown.
 *
 * SAFETY INVARIANTS
 * - Uses Script Property `SPREADSHEET_ID` (never relies on active-spreadsheet context).
 * - Acquires `LockService.getScriptLock()` for up to 30s before any read/write.
 * - Matches rejected rows using BOTH `Validation Flag` (REJECTED / DUPLICATE_REJECTED)
 *   AND `Review Status` (/^rejected/i), catching rows like `VALID | Rejected - Duplicate`.
 * - Requires non-empty `Reviewed By` and a valid `Reviewed At` timestamp >= 7 days old.
 * - Idempotent: never duplicates an existing Transaction ID in `Rejected & Archive Log`,
 *   and refuses to overwrite a mismatched archive record (`ARCHIVE_ID_COLLISION`).
 * - Flags linked `Source Log` rows (`Archived Flag = TRUE`, `Parse Status = REJECTED`
 *   except `SUPERSEDED`) so TransactionEngine never resurrects archived duplicates on replay.
 * - Populates `Archived At` (col AR / header match) and writes idempotent `Change Log` rows.
 * - Clears the active `Transaction Log` row ONLY after archive + source flag + Change Log succeed.
 *
 * USAGE
 * 1. Run `archiveRejectedTransactionsDryRun()` from the Apps Script editor and inspect logs.
 * 2. Run `archiveRejectedTransactions()` manually once satisfied.
 * 3. Optional: run `installWeeklyArchiveTrigger()` to schedule Sunday 02:00 IST.
 */

var FINORA_ARCHIVE_COOLDOWN_DAYS = 7;
var FINORA_ARCHIVE_TIME_ZONE = 'Asia/Kolkata';
var FINORA_ARCHIVE_SHEETS = Object.freeze({
  transactions: 'Transaction Log',
  archive: 'Rejected & Archive Log',
  sources: 'Source Log',
  changes: 'Change Log'
});

function archiveRejectedTransactionsDryRun() {
  return finoraRunWeeklyArchive_({ dryRun: true });
}

function archiveRejectedTransactions() {
  return finoraRunWeeklyArchive_({ dryRun: false });
}

function installWeeklyArchiveTrigger() {
  const effective = String((typeof Session !== 'undefined' && Session.getEffectiveUser && Session.getEffectiveUser().getEmail()) || '').trim().toLowerCase();
  const active = String((typeof Session !== 'undefined' && Session.getActiveUser && Session.getActiveUser().getEmail()) || '').trim().toLowerCase();
  if (!effective || !active || active !== effective) {
    throw new Error('Unauthorized: run installWeeklyArchiveTrigger from the Apps Script editor as the script owner.');
  }
  const handler = 'archiveRejectedTransactions';
  const existing = ScriptApp.getProjectTriggers().filter(function (t) {
    return t.getHandlerFunction() === handler;
  });
  if (existing.length) {
    Logger.log('Weekly trigger already installed for ' + handler + ' (' + existing.length + ' trigger(s)).');
    return { installed: false, existingCount: existing.length };
  }
  ScriptApp.newTrigger(handler)
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.SUNDAY)
    .atHour(2)
    .inTimezone(FINORA_ARCHIVE_TIME_ZONE)
    .create();
  Logger.log('Installed weekly trigger for ' + handler + ' (Sunday 02:00 ' + FINORA_ARCHIVE_TIME_ZONE + ').');
  return { installed: true, existingCount: 0 };
}

function finoraRunWeeklyArchive_(options) {
  const dryRun = !(options && options.dryRun === false);
  const now = (options && options.now instanceof Date) ? options.now : new Date();
  const cooldownDays = (options && typeof options.cooldownDays === 'number' && options.cooldownDays >= 0)
    ? options.cooldownDays
    : FINORA_ARCHIVE_COOLDOWN_DAYS;
  const cooldownMs = cooldownDays * 24 * 60 * 60 * 1000;
  const requestId = 'ARCHIVE-' + Utilities.getUuid();

  const props = PropertiesService.getScriptProperties();
  const spreadsheetId = String(props.getProperty('SPREADSHEET_ID') || '').trim();
  if (!spreadsheetId) {
    throw new Error('Missing required Script Property: SPREADSHEET_ID');
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    const busy = { success: false, status: 'BUSY', dryRun: dryRun, message: 'Could not acquire script lock within 30s.' };
    Logger.log(JSON.stringify(busy));
    return busy;
  }

  try {
    const ss = SpreadsheetApp.openById(spreadsheetId);
    const txSheet = ss.getSheetByName(FINORA_ARCHIVE_SHEETS.transactions);
    const archSheet = ss.getSheetByName(FINORA_ARCHIVE_SHEETS.archive);
    const srcSheet = ss.getSheetByName(FINORA_ARCHIVE_SHEETS.sources);
    const chgSheet = ss.getSheetByName(FINORA_ARCHIVE_SHEETS.changes);
    if (!txSheet || !archSheet || !srcSheet || !chgSheet) {
      throw new Error('Missing one or more required sheets: Transaction Log, Rejected & Archive Log, Source Log, Change Log.');
    }

    const txWidth = Math.max(29, txSheet.getLastColumn());
    const txHeaders = txSheet.getRange(1, 1, 1, txWidth).getDisplayValues()[0];
    const txHeaderIdx = finoraArchiveHeaderIndex_(txHeaders);
    const cId = finoraArchiveFindCol_(txHeaderIdx, ['transactionid'], 0);
    const cFlag = finoraArchiveFindCol_(txHeaderIdx, ['validationflag'], 26);
    const cRevStatus = finoraArchiveFindCol_(txHeaderIdx, ['reviewstatus'], 19);
    const cRevBy = finoraArchiveFindCol_(txHeaderIdx, ['reviewedby'], 21);
    const cRevAt = finoraArchiveFindCol_(txHeaderIdx, ['reviewedat'], 22);

    const archWidth = Math.max(txWidth, archSheet.getLastColumn());
    if (!dryRun && archSheet.getMaxColumns() < archWidth) {
      archSheet.insertColumnsAfter(archSheet.getMaxColumns(), archWidth - archSheet.getMaxColumns());
    }
    const archHeaders = archSheet.getRange(1, 1, 1, archWidth).getDisplayValues()[0];
    const archHeaderIdx = finoraArchiveHeaderIndex_(archHeaders);
    const cArchId = finoraArchiveFindCol_(archHeaderIdx, ['transactionid'], 0);
    const cArchFlag = finoraArchiveFindCol_(archHeaderIdx, ['validationflag'], 26);
    const cArchRevStatus = finoraArchiveFindCol_(archHeaderIdx, ['reviewstatus'], 19);
    const cArchivedAt = archHeaderIdx.archivedat !== undefined ? archHeaderIdx.archivedat : -1;

    // Validate core A:AC header alignment before touching anything.
    const coreMismatch = [];
    for (let i = 0; i < 29; i++) {
      if (finoraArchiveHeaderToken_(txHeaders[i]) !== finoraArchiveHeaderToken_(archHeaders[i])) {
        coreMismatch.push('Col ' + (i + 1) + ': ' + txHeaders[i] + ' vs ' + archHeaders[i]);
      }
    }
    if (coreMismatch.length) {
      throw new Error('Archive core A:AC schema mismatch: ' + coreMismatch.join('; '));
    }

    const txRows = txSheet.getLastRow() > 1
      ? txSheet.getRange(2, 1, txSheet.getLastRow() - 1, txWidth).getValues()
      : [];
    const archRows = archSheet.getLastRow() > 1
      ? archSheet.getRange(2, 1, archSheet.getLastRow() - 1, archWidth).getValues()
      : [];
    const archById = Object.create(null);
    archRows.forEach(function (r, idx) {
      const id = String(r[cArchId] || '').trim();
      if (id) archById[id] = { rowNum: idx + 2, row: r };
    });

    const eligible = [];
    const heldCooldown = [];
    const heldMissingAudit = [];
    const collisions = [];

    txRows.forEach(function (row, idx) {
      const txnId = String(row[cId] || '').trim();
      if (!txnId) return;
      const flag = String(row[cFlag] || '').trim().toUpperCase();
      const revStatus = String(row[cRevStatus] || '').trim();
      const isRejected = flag === 'REJECTED' || flag === 'DUPLICATE_REJECTED' || /^rejected/i.test(revStatus);
      if (!isRejected) return;

      const revBy = String(row[cRevBy] || '').trim();
      const revAt = finoraArchiveParseDate_(row[cRevAt]);
      if (!revBy || !revAt) {
        heldMissingAudit.push({ transactionId: txnId, rowNum: idx + 2, reviewStatus: revStatus, validationFlag: flag, missingReviewedBy: !revBy, missingReviewedAt: !revAt });
        return;
      }

      const ageMs = now.getTime() - revAt.getTime();
      if (ageMs < cooldownMs) {
        heldCooldown.push({ transactionId: txnId, rowNum: idx + 2, ageDays: Math.floor(ageMs / 86400000), reviewedAt: revAt.toISOString(), reviewedBy: revBy });
        return;
      }

      const existingArch = archById[txnId];
      if (existingArch) {
        const archFlag = String(existingArch.row[cArchFlag] || '').trim().toUpperCase();
        const archRev = String(existingArch.row[cArchRevStatus] || '').trim();
        const archIsRejected = archFlag === 'REJECTED' || archFlag === 'DUPLICATE_REJECTED' || /^rejected/i.test(archRev);
        if (!archIsRejected) {
          collisions.push({ transactionId: txnId, rowNum: idx + 2, archiveRow: existingArch.rowNum, archiveFlag: archFlag, archiveStatus: archRev });
          return;
        }
      }

      eligible.push({
        transactionId: txnId,
        rowNum: idx + 2,
        row: row,
        flag: flag,
        revStatus: revStatus,
        revBy: revBy,
        revAt: revAt,
        alreadyArchived: !!existingArch,
        archiveRow: existingArch ? existingArch.rowNum : -1
      });
    });

    const summary = {
      success: true,
      dryRun: dryRun,
      requestId: requestId,
      cooldownDays: cooldownDays,
      scannedRows: txRows.length,
      eligibleCount: eligible.length,
      eligibleIds: eligible.map(function (e) { return e.transactionId; }),
      heldCooldownCount: heldCooldown.length,
      heldCooldown: heldCooldown,
      heldMissingAuditCount: heldMissingAudit.length,
      heldMissingAudit: heldMissingAudit,
      collisionCount: collisions.length,
      collisions: collisions,
      archivedCount: 0,
      sourcesFlaggedCount: 0,
      clearedRowsCount: 0
    };

    if (dryRun || !eligible.length) {
      Logger.log('FINORA_ARCHIVE_REPORT ' + JSON.stringify(summary, null, 2));
      return summary;
    }

    // Load Source Log & Change Log once.
    const srcWidth = Math.max(22, srcSheet.getLastColumn());
    const srcHeaders = srcSheet.getRange(1, 1, 1, srcWidth).getDisplayValues()[0];
    const srcIdx = finoraArchiveHeaderIndex_(srcHeaders);
    const cSrcId = finoraArchiveFindCol_(srcIdx, ['sourceid'], 0);
    const cSrcStatus = finoraArchiveFindCol_(srcIdx, ['parsestatus'], 8);
    const cSrcLinked = finoraArchiveFindCol_(srcIdx, ['linkedtxnid'], 15);
    const cSrcArch = finoraArchiveFindCol_(srcIdx, ['archivedflag'], 18);
    const cSrcNotes = finoraArchiveFindCol_(srcIdx, ['notes'], 19);
    const srcRows = srcSheet.getLastRow() > 1
      ? srcSheet.getRange(2, 1, srcSheet.getLastRow() - 1, srcWidth).getValues()
      : [];

    const existingChangeIds = Object.create(null);
    if (chgSheet.getLastRow() > 1) {
      chgSheet.getRange(2, 1, chgSheet.getLastRow() - 1, 1).getValues().forEach(function (r) {
        const id = String(r[0] || '').trim();
        if (id) existingChangeIds[id] = true;
      });
    }

    const nowIso = Utilities.formatDate(now, FINORA_ARCHIVE_TIME_ZONE, "yyyy-MM-dd'T'HH:mm:ssXXX");
    const changeRowsToAppend = [];

    function queueChange_(eventKey, txnId, targetTable, field, oldVal, newVal, reason) {
      const chgId = 'CHG-' + finoraArchiveHash_(eventKey).substring(0, 16);
      if (existingChangeIds[chgId]) return;
      existingChangeIds[chgId] = true;
      changeRowsToAppend.push([
        chgId, txnId, nowIso, targetTable, 'system_archive',
        field, String(oldVal || ''), String(newVal || ''), reason, requestId
      ]);
    }

    // Track next append row in archive sheet.
    let nextArchRow = archSheet.getLastRow() + 1;

    eligible.forEach(function (item) {
      // 1. Copy to Rejected & Archive Log (idempotent: skip write if already present & rejected).
      let targetArchRow = item.archiveRow;
      if (!item.alreadyArchived) {
        const outRow = new Array(archWidth).fill('');
        for (let col = 0; col < txWidth; col++) {
          const hToken = finoraArchiveHeaderToken_(txHeaders[col]);
          const destCol = (hToken && archHeaderIdx[hToken] !== undefined) ? archHeaderIdx[hToken] : col;
          if (destCol >= 0 && destCol < archWidth) outRow[destCol] = item.row[col];
        }
        if (cArchivedAt >= 0 && cArchivedAt < archWidth && !String(outRow[cArchivedAt] || '').trim()) {
          outRow[cArchivedAt] = nowIso;
        }
        targetArchRow = nextArchRow++;
        archSheet.getRange(targetArchRow, 1, 1, archWidth).setValues([outRow.map(finoraArchiveLiteral_)]);
        summary.archivedCount++;
      }

      // 2. Flag linked Source Log rows (except SUPERSEDED) so replay cannot resurrect the row.
      srcRows.forEach(function (sRow, sIdx) {
        if (String(sRow[cSrcLinked] || '').trim() !== item.transactionId) return;
        const curStatus = String(sRow[cSrcStatus] || '').trim().toUpperCase();
        if (curStatus === 'SUPERSEDED') return;
        const alreadyArch = finoraArchiveTruthy_(sRow[cSrcArch]);
        if (curStatus === 'REJECTED' && alreadyArch) return;

        const srcRowNum = sIdx + 2;
        const srcId = String(sRow[cSrcId] || '').trim();
        const marker = 'WEEKLY_ARCHIVE:' + item.transactionId;
        const oldNotes = String(sRow[cSrcNotes] || '');
        const nextNotes = oldNotes.indexOf(marker) >= 0 ? oldNotes : (oldNotes ? oldNotes + ' | ' : '') + marker + ' at ' + nowIso;

        srcSheet.getRange(srcRowNum, cSrcStatus + 1).setValue('REJECTED');
        srcSheet.getRange(srcRowNum, cSrcArch + 1).setValue(true);
        srcSheet.getRange(srcRowNum, cSrcNotes + 1).setValue(finoraArchiveLiteral_(nextNotes));
        sRow[cSrcStatus] = 'REJECTED';
        sRow[cSrcArch] = true;
        sRow[cSrcNotes] = nextNotes;
        summary.sourcesFlaggedCount++;

        queueChange_(
          'weekly-archive-source:' + item.transactionId + ':' + srcId,
          item.transactionId, FINORA_ARCHIVE_SHEETS.sources, 'Archived Flag / Parse Status',
          alreadyArch + ' / ' + curStatus, 'true / REJECTED',
          'Weekly archive flagged source for rejected transaction ' + item.transactionId + '.'
        );
      });

      // 3. Queue idempotent Change Log audit row.
      queueChange_(
        'weekly-archive-tx:' + item.transactionId,
        item.transactionId, FINORA_ARCHIVE_SHEETS.archive, 'Archive Location',
        FINORA_ARCHIVE_SHEETS.transactions, FINORA_ARCHIVE_SHEETS.archive,
        'Weekly archive moved rejected transaction after ' + cooldownDays + '-day cooldown (reviewed by ' + item.revBy + ' on ' + item.revAt.toISOString() + ').'
      );
    });

    if (changeRowsToAppend.length) {
      const startChgRow = chgSheet.getLastRow() + 1;
      chgSheet.getRange(startChgRow, 1, changeRowsToAppend.length, 10)
        .setValues(changeRowsToAppend.map(function (r) { return r.map(finoraArchiveLiteral_); }));
    }

    // 4. Clear active rows ONLY after archive copy, source flagging, and Change Log flush succeed.
    SpreadsheetApp.flush();
    eligible.forEach(function (item) {
      txSheet.getRange(item.rowNum, 1, 1, txWidth).clearContent();
      summary.clearedRowsCount++;
    });
    SpreadsheetApp.flush();

    Logger.log('FINORA_ARCHIVE_REPORT ' + JSON.stringify(summary, null, 2));
    return summary;
  } finally {
    lock.releaseLock();
  }
}

function finoraArchiveHeaderToken_(value) {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function finoraArchiveHeaderIndex_(headers) {
  const idx = Object.create(null);
  headers.forEach(function (h, i) {
    const token = finoraArchiveHeaderToken_(h);
    if (token && idx[token] === undefined) idx[token] = i;
  });
  return idx;
}

function finoraArchiveFindCol_(idx, tokens, fallback) {
  for (let i = 0; i < tokens.length; i++) {
    if (idx[tokens[i]] !== undefined) return idx[tokens[i]];
  }
  return fallback;
}

function finoraArchiveTruthy_(val) {
  if (val === true) return true;
  if (val === false || val === null || val === undefined) return false;
  return ['TRUE', 'YES', 'Y', '1'].indexOf(String(val).trim().toUpperCase()) >= 0;
}

function finoraArchiveLiteral_(val) {
  return typeof val === 'string' && /^\s*=/.test(val) ? "'" + val : val;
}

function finoraArchiveParseDate_(value) {
  if (value instanceof Date && !isNaN(value.getTime())) return value;
  if (typeof value === 'number' && isFinite(value) && value > 20000 && value < 80000) {
    const d = new Date((value - 25569) * 86400 * 1000);
    return isNaN(d.getTime()) ? null : d;
  }
  const s = String(value || '').trim();
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (n > 20000 && n < 80000) {
      const d = new Date((n - 25569) * 86400 * 1000);
      return isNaN(d.getTime()) ? null : d;
    }
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

function finoraArchiveHash_(input) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(input || ''), Utilities.Charset.UTF_8);
  return bytes.map(function (b) {
    return ('0' + (b & 0xff).toString(16)).slice(-2);
  }).join('');
}
