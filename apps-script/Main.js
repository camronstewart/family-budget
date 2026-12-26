/**
 * Family Budget API — web app entrypoints.
 */

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return jsonResponse_({
    ok: true,
    service: 'family-budget-api',
    version: 4,
    status: 'ready',
    time: new Date().toISOString()
  });
}

function doPost(e) {
  var bodyText = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
  var req;
  try {
    req = JSON.parse(bodyText);
  } catch (err) {
    return jsonResponse_({ ok: false, error: { code: 'VALIDATION', message: 'Invalid JSON body' } });
  }
  return jsonResponse_(dispatchApiRequest_(req));
}

function dispatchApiRequest_(req) {
  var lock = LockService.getScriptLock();
  try {
    var action = String(req.action || '');
    if (!action) throw makeError_('VALIDATION', 'action is required');

    if (action === 'auth.google') {
      return { ok: true, data: handleAuthGoogle_(req) };
    }

    var session = verifySession_(req.session);
    if (!session) throw makeError_('AUTH', 'Invalid or expired session');

    if (action === 'auth.logout') {
      return { ok: true, data: handleAuthLogout_(req) };
    }

    if (!lock.tryLock(10000)) throw makeError_('LOCKED', 'Server busy; please retry');
    try {
      var store = createSheetStore_(getBudgetSpreadsheet_());
      var data = BudgetHandlers.dispatch(store, action, req);
      return { ok: true, data: data };
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    var code = err && err.budgetCode ? err.budgetCode : 'ERROR';
    return { ok: false, error: { code: code, message: String(err && err.message ? err.message : err) } };
  }
}
