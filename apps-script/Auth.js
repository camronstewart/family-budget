/**
 * Family Budget — Google ID token auth and opaque sessions.
 * Secrets stay in Script Properties: ALLOWLIST, OAUTH_CLIENT_ID, SESSION_PEPPER, SESSIONS.
 */

var SESSION_TTL_MS = 90 * 24 * 3600 * 1000;

function makeError_(code, message) {
  var err = new Error(message);
  err.budgetCode = code;
  return err;
}

function getPepper_() {
  var p = PropertiesService.getScriptProperties().getProperty('SESSION_PEPPER');
  if (!p) throw makeError_('CONFIG', 'SESSION_PEPPER is not set');
  return p;
}

function sha256Hex_(text) {
  var raw = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8);
  return raw.map(function (b) {
    var v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

function hashToken_(token) {
  return sha256Hex_(String(token) + getPepper_());
}

function loadSessions_() {
  var raw = PropertiesService.getScriptProperties().getProperty('SESSIONS');
  if (!raw) return [];
  try { return JSON.parse(raw); } catch (e) { return []; }
}

function saveSessions_(list) {
  PropertiesService.getScriptProperties().setProperty('SESSIONS', JSON.stringify(list));
}

function getAllowlist_() {
  var raw = PropertiesService.getScriptProperties().getProperty('ALLOWLIST') || '';
  return raw.split(',').map(function (e) { return e.trim().toLowerCase(); }).filter(Boolean);
}

function verifySession_(token) {
  if (!token) return null;
  var hash = hashToken_(token);
  var sessions = loadSessions_();
  var now = Date.now();
  var matched = null;
  var kept = [];
  var changed = false;
  for (var i = 0; i < sessions.length; i++) {
    var s = sessions[i];
    if (s.expires_at && s.expires_at < now) { changed = true; continue; }
    if (!matched && s.hash === hash) {
      matched = s;
      s.expires_at = now + SESSION_TTL_MS;
      changed = true;
    }
    kept.push(s);
  }
  if (changed) saveSessions_(kept);
  return matched;
}

function handleAuthGoogle_(req) {
  var clientId = PropertiesService.getScriptProperties().getProperty('OAUTH_CLIENT_ID');
  if (!clientId) throw makeError_('CONFIG', 'OAUTH_CLIENT_ID is not set');
  if (!req.id_token) throw makeError_('VALIDATION', 'id_token required');
  var resp = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(req.id_token), { muteHttpExceptions: true });
  if (resp.getResponseCode() !== 200) throw makeError_('AUTH', 'Token verification failed');
  var info = JSON.parse(resp.getContentText());
  var email = String(info.email || '').toLowerCase();
  var allow = getAllowlist_();
  if (info.aud !== clientId || String(info.email_verified) !== 'true' || allow.indexOf(email) === -1) {
    throw makeError_('AUTH', 'Not authorized');
  }
  var token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  var sessions = loadSessions_();
  sessions.push({
    hash: hashToken_(token),
    email: email,
    label: String(req.device_label || 'Device'),
    expires_at: Date.now() + SESSION_TTL_MS
  });
  saveSessions_(sessions);
  return { session: token };
}

function handleAuthLogout_(req) {
  if (!req.session) return { logged_out: true };
  var hash = hashToken_(req.session);
  saveSessions_(loadSessions_().filter(function (s) { return s.hash !== hash; }));
  return { logged_out: true };
}
