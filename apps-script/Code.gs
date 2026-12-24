/**
 * منصة الخطة التشغيلية — خدمة Google مستقلة (لا علاقة لها بخدمة الأوقاف)
 * التذكير بالبريد، وحفظ الشواهد في Google Drive، ونسخة احتياطية أسبوعية.
 */
var PROJECT = 'waqf-laith';
var API_KEY = 'AIzaSyAic1Fp1TTVlvU5rrbaocx_yKcjzpzAhgU';
var OWNERS = ['adartalwqaf@gmail.com'];
var KEEP_BACKUPS = 12;
var DOCS = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents/';

function setupPlan() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'planDaily') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('planDaily').timeBased().everyDays(1).atHour(7).create();
  var D = planData_(), T = planToday_(), me = Session.getEffectiveUser().getEmail();
  var L = D.people.filter(function (p) { return !p.off; }).map(function (p) { return p.name + (p.email ? '' : ' (بلا بريد)'); });
  planBackup_(D, T);
  MailApp.sendEmail({ to: me, name: PLAN_NAME, subject: 'تم تفعيل التذكير — ' + PLAN_NAME,
    body: 'فُعّل التذكير بالبريد، ويُرسل صباح أيام العمل لمن لديه ما يستحق التذكير.\n\nالموظفون:\n- ' + L.join('\n- ') + '\n\nيصل التذكير لمن أُضيف بريده في الإعدادات.\n\n' + PLAN_URL });
  Logger.log('تم: التذكير مفعّل، ووصلتك رسالة تأكيد على بريد الجمعية.');
}

/* =====================================================================
   منصة الخطة التشغيلية: التذكير اليومي والنسخة الاحتياطية الأسبوعية
   ===================================================================== */
var PLAN_NAME = 'منصة الخطة التشغيلية';
var PLAN_URL = 'https://lq3318.github.io/';
var PLAN_FILES = 'منصة الخطة — الشواهد';
var PLAN_BACKUPS = 'منصة الخطة — النسخ الاحتياطية';
var PLAN_COLS = ['cfg', 'years', 'depts', 'people', 'goals', 'guide', 'ops', 'kpis', 'reads', 'inits', 'tasks', 'meets'];
function planDays_(n) { return n === 1 ? 'يومًا واحدًا' : n === 2 ? 'يومين' : n % 100 >= 3 && n % 100 <= 10 ? n + ' أيام' : n + ' يومًا'; }
function planToday_() { return Utilities.formatDate(new Date(), 'Asia/Riyadh', 'yyyy-MM-dd'); }
function planData_() { var D = {}; PLAN_COLS.forEach(function (c) { D[c] = listCol_('plan/main/' + c); }); return D; }

function planDaily() {
  var T = planToday_(), D = planData_(), dow = pd_(T).getDay();
  if (dow === 4) try { planBackup_(D, T); } catch (e) { Logger.log('النسخة الاحتياطية: ' + e); }
  planMails_(D, T).forEach(function (m) {
    try { MailApp.sendEmail({ to: m.to, subject: m.subject, body: m.body, name: PLAN_NAME }); } catch (e) { Logger.log(m.to + ': ' + e); }
  });
}
function planBackup_(D, T) {
  var o = { type: 'plan-backup', v: 1, at: T }; PLAN_COLS.forEach(function (c) { o[c] = D[c]; });
  var name = 'نسخة احتياطية - منصة الخطة - ' + T + '.json', f = folder_(PLAN_BACKUPS);
  var blob = Utilities.newBlob(JSON.stringify(o), 'application/json', name);
  f.createFile(blob.copyBlob().setName(name));
  var old = [], it = f.getFiles(); while (it.hasNext()) old.push(it.next());
  old.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
  old.slice(KEEP_BACKUPS).forEach(function (x) { x.setTrashed(true); });
}

/* فترات القياس (نفس حساب المنصة) */
function planPeriods_(f, y) {
  var n = { monthly: 12, quarter: 4, third: 3, half: 2, year: 1 }[f] || 12, len = 12 / n;
  var pre = { quarter: 'Q', third: 'T', half: 'H', year: 'Y' }[f], out = [];
  for (var i = 0; i < n; i++) { var e = (i + 1) * len; out.push({ k: y + '-' + (pre ? pre + (i + 1) : pad_(i + 1)), e: ymd_(new Date(y, e, 0)) }); }
  return out;
}
/* ما الذي يستحق التذكير اليوم؟ لا تُرسل رسالة لمن لا جديد لديه، ويوم الأحد ملخص الأسبوع */
function planMails_(D, T) {
  var c = D.cfg.filter(function (x) { return x.id === 'main'; })[0] || {}, dow = pd_(T).getDay();
  var off = c.weekend || [5, 6]; if (off.indexOf(dow) >= 0) return [];
  var remind = +c.remind || 0, grace = +c.grace || 0, esc = +c.esc || 0, sunday = dow === 0;
  var hz = dow === 4 ? 3 : 1, back = sunday ? 3 : 1;   // الخميس يشمل نهاية الأسبوع، والأحد يستدركها
  var by = {}; ['people', 'depts', 'kpis', 'ops', 'years'].forEach(function (k) { by[k] = {}; D[k].forEach(function (x) { by[k][x.id] = x; }); });
  var box = {}; D.people.forEach(function (p) { box[p.id] = { late: [], due: [], reads: [], appr: [], ret: [], team: [], go: false }; });
  var put = function (id, sec, txt, go) { if (!box[id]) return; box[id][sec].push(txt); if (go) box[id].go = true; };
  var boss = function (dept, owner) { var m = (by.depts[dept] || {}).managerId; if (m && m !== owner && by.people[m]) return m; var x = D.people.filter(function (p) { return p.role === 'exec' && !p.off; })[0]; return x && x.id !== owner ? x.id : ''; };
  var nm = function (id) { return (by.people[id] || {}).name || 'بلا مسؤول'; };
  var team = function (dept, owner, days, txt) { if (days < esc) return; var b = boss(dept, owner); if (b) put(b, 'team', txt + '، ' + nm(owner), days - esc < back); };
  D.tasks.forEach(function (t) {
    if (t.rec) {
      if (!t.start || t.start > T || (t.due && t.due < T)) return;
      var wk = addD_(T, -dow), key = t.rec === 'daily' ? T : t.rec === 'weekly' ? wk : T.slice(0, 7);
      if ((t.log || {})[key]) return;
      put(t.ownerId, 'due', t.title + ' (' + { daily: 'اليوم', weekly: 'هذا الأسبوع', monthly: 'هذا الشهر' }[t.rec] + ')', t.rec === 'weekly' && dow === 4); return;
    }
    if (t.done || !t.due) return; var d = dd_(T, t.due);
    if (d < 0) { put(t.ownerId, 'late', t.title + ' (متأخرة ' + planDays_(-d) + ')', -d <= back); team(t.deptId, t.ownerId, -d, 'مهمة: ' + t.title + ' (متأخرة ' + planDays_(-d) + ')'); }
    else if (d <= (sunday ? 7 : hz)) put(t.ownerId, 'due', t.title + ' (' + (d === 0 ? 'اليوم' : dmy_(t.due)) + ')', d <= hz);
  });
  D.kpis.forEach(function (k) {
    var y = by.years[String(k.year)]; if (!y || y.state !== 'approved') return;
    var dept = (by.ops[k.opId] || {}).deptId, P = planPeriods_(k.freq, +k.year);
    for (var i = 0; i < P.length; i++) {
      var p = P[i]; if (p.e < (y.from || k.year + '-01-01')) continue;
      var r = D.reads.filter(function (x) { return x.kpiId === k.id && x.period === p.k; })[0];
      if (r && (r.status === 'submitted' || r.status === 'approved')) continue;
      var open = addD_(p.e, -remind); if (open > T) break;
      if (r && r.status === 'returned') break;
      var lim = addD_(p.e, grace), n = dd_(T, lim), late = n < 0, own = by.people[k.ownerId] ? k.ownerId : '', mg = (by.depts[dept] || {}).managerId;
      var txt = k.name + (late ? ' (متأخرة ' + planDays_(-n) + ')' : ' (آخر موعد ' + dmy_(lim) + ')');
      var go = dd_(open, T) < back || (n >= 0 && n <= hz) || (late && -n <= back);
      if (own) put(own, 'reads', txt, go); if (mg && mg !== own) put(mg, 'reads', txt, go);
      if (late) team('', mg || own, -n, 'قراءة: ' + txt);
      break;
    }
  });
  D.reads.forEach(function (r) {
    var k = by.kpis[r.kpiId]; if (!k) return; var h = (r.hist || [])[(r.hist || []).length - 1] || {}, fresh = dd_(h.at || r.at || T, T) <= back;
    if (r.status === 'submitted') D.people.forEach(function (p) { if (p.role === 'quality') put(p.id, 'appr', k.name, fresh); });
    if (r.status === 'returned') { var mg = (by.depts[(by.ops[k.opId] || {}).deptId] || {}).managerId; [k.ownerId, mg].filter(function (x, i, a) { return x && a.indexOf(x) === i; }).forEach(function (x) { put(x, 'ret', k.name + (r.review ? ': ' + r.review : ''), fresh); }); }
  });
  var S = [['late', 'متأخر'], ['due', 'مطلوب'], ['reads', 'قراءات مؤشرات مستحقة'], ['ret', 'قراءات معادة للتصحيح'], ['appr', 'قراءات بانتظار اعتمادك'], ['team', 'تأخر يحتاج متابعتك']], out = [];
  D.people.forEach(function (p) {
    var b = box[p.id], to = p.email || (p.id === c.adminId ? OWNERS[0] : ''); if (!to || p.off) return;
    var n = 0, body = []; S.forEach(function (s) { var L = b[s[0]]; if (!L.length) return; n += L.length; body.push(s[1] + ' (' + L.length + '):\n' + L.slice(0, 15).map(function (x) { return '- ' + x; }).join('\n') + (L.length > 15 ? '\n- وغيرها ' + (L.length - 15) : '')); });
    if (!n || !(b.go || sunday)) return;
    out.push({ to: to, subject: (sunday ? 'ملخص الأسبوع' : 'تذكير') + ': الخطة التشغيلية، ' + dmy_(T), body: p.name + '\n\n' + body.join('\n\n') + '\n\nافتح «مهامي»: ' + PLAN_URL + '#mine\n\nرسالة آلية من ' + PLAN_NAME });
  });
  return out;
}

function doPost(e) {
  var out;
  try {
    var q = JSON.parse(e.postData.contents), u = planVerify_(q.token);
    if (q.action === 'upload') out = upload_(q, u, PLAN_FILES);
    else if (q.action === 'ping') out = { ok: true, plan: true, mail: ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'planDaily'; }) };
    else throw new Error('bad_action');
  } catch (err) { out = { error: String(err && err.message || err) }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
function upload_(q, u, dir) {
  var type = String(q.type || '');
  if (!/^(application\/pdf|image\/)/.test(type)) throw new Error('bad_type');
  var bytes = Utilities.base64Decode(String(q.data || ''));
  if (!bytes.length || bytes.length > 16 * 1024 * 1024) throw new Error('bad_size');
  var name = String(q.name || 'ملف').replace(/[\\\/:*?"<>|]+/g, '-').slice(0, 120);
  var file = folder_(dir).createFile(Utilities.newBlob(bytes, type, name));
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  file.setDescription('جمعية تحفيظ القرآن الكريم بالليث');
  return { id: file.getId(), url: 'https://drive.google.com/file/d/' + file.getId() + '/view', sizeBytes: bytes.length, contentType: type };
}
function planVerify_(token) {
  var u = signed_(token);
  if (OWNERS.indexOf(u.email) >= 0) return u;
  var a = getDoc_('plan/main/access', u.email);
  if (a && a.off !== true && a.role !== 'viewer') return u;
  throw new Error('not_staff');
}
function signed_(token) {
  if (!token) throw new Error('no_token');
  var r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + API_KEY, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: token }), muteHttpExceptions: true
  });
  var j = JSON.parse(r.getContentText() || '{}');
  var u = j.users && j.users[0];
  if (!u || !u.email || u.emailVerified !== true) throw new Error('not_signed_in');
  var email = String(u.email).toLowerCase();
  return { email: email, uid: u.localId };
}
function headers_() { return { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }; }
function getDoc_(col, id) {
  var r = UrlFetchApp.fetch(DOCS + col + '/' + encodeURIComponent(id), { headers: headers_(), muteHttpExceptions: true });
  if (r.getResponseCode() === 404) return null;
  if (r.getResponseCode() !== 200) throw new Error('db_' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 200));
  return fromFields_(JSON.parse(r.getContentText()).fields || {});
}
function listCol_(col) {
  var out = [], tok = '';
  do {
    var r = UrlFetchApp.fetch(DOCS + col + '?pageSize=300' + (tok ? '&pageToken=' + encodeURIComponent(tok) : ''), { headers: headers_(), muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) throw new Error('db_' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 200));
    var j = JSON.parse(r.getContentText());
    (j.documents || []).forEach(function (d) {
      var o = fromFields_(d.fields || {});
      o.id = decodeURIComponent(d.name.split('/').pop());
      out.push(o);
    });
    tok = j.nextPageToken || '';
  } while (tok);
  return out;
}
function fromFields_(f) { var o = {}; Object.keys(f).forEach(function (k) { o[k] = val_(f[k]); }); return unwrap_(o); }
function val_(v) {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(val_);
  if ('mapValue' in v) return fromFields_(v.mapValue.fields || {});
  if ('referenceValue' in v) return v.referenceValue;
  if ('geoPointValue' in v) return v.geoPointValue;
  if ('bytesValue' in v) return v.bytesValue;
  return null;
}
function unwrap_(v) {
  if (Array.isArray(v)) return v.map(unwrap_);
  if (v && typeof v === 'object') {
    var ks = Object.keys(v);
    if (ks.length === 1 && ks[0] === '__na') return unwrap_(v.__na);
    var o = {}; ks.forEach(function (k) { o[k] = unwrap_(v[k]); }); return o;
  }
  return v;
}
function folder_(name) {
  var it = DriveApp.getFoldersByName(name);
  return it.hasNext() ? it.next() : DriveApp.createFolder(name);
}
function pad_(n) { return (n < 10 ? '0' : '') + n; }
function ymd_(d) { return d.getFullYear() + '-' + pad_(d.getMonth() + 1) + '-' + pad_(d.getDate()); }
function pd_(s) { var a = String(s).split('-').map(Number); return new Date(a[0], (a[1] || 1) - 1, a[2] || 1); }
function addD_(s, n) { var d = pd_(s); d.setDate(d.getDate() + n); return ymd_(d); }
function dd_(a, b) { return Math.round((pd_(b) - pd_(a)) / 864e5); }
function isD_(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || ''); }
function dmy_(s) { return isD_(s) ? s.slice(8) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : ''; }
