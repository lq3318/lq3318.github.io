/**
 * مؤشري: منصة الخطة التشغيلية — خدمة Google مستقلة (لا علاقة لها بخدمة الأوقاف)
 * التذكير بالبريد، وحفظ الشواهد في Google Drive، ونسخة احتياطية أسبوعية.
 */
var PROJECT = 'waqf-laith';
var API_KEY = 'AIzaSyAic1Fp1TTVlvU5rrbaocx_yKcjzpzAhgU';
var OWNERS = ['adartalwqaf@gmail.com', 'it.lq3318@gmail.com'];
var KEEP_BACKUPS = 12;
var DOCS = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents/';

function setupPlan() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'planDaily') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('planDaily').timeBased().everyHours(1).create();
  var D = planData_(), T = planToday_(), me = Session.getEffectiveUser().getEmail();
  var L = D.people.filter(function (p) { return !p.off; }).map(function (p) { return p.name + (p.email ? '' : ' (بلا بريد)'); });
  planBackup_(D, T);
  MailApp.sendEmail({ to: me, name: PLAN_NAME, subject: 'تم تفعيل التذكير: ' + PLAN_NAME,
    body: 'فُعّل التذكير بالبريد. يحدد مدير النظام موعده ومن يصله من: الإعدادات، التذكير بالبريد.\n\nالموظفون:\n- ' + L.join('\n- ') + '\n\n' + PLAN_URL });
  planFolders_(D);
  planState_({ v: 3, ready: T });
  Logger.log('تم: التذكير مفعّل، ومجلدات الشواهد جاهزة في درايف، وأُرسلت رسالة تأكيد إلى ' + me);
}

/* =====================================================================
   منصة الخطة التشغيلية: التذكير اليومي والنسخة الاحتياطية الأسبوعية
   ===================================================================== */
var PLAN_NAME = 'مؤشري';
var PLAN_URL = 'https://lq3318.github.io/';
var PLAN_FILES = 'منصة الخطة — الشواهد';   // المجلد القديم، تُنقل ملفاته إلى مجلدات المؤشرات
var PLAN_BACKUPS = 'منصة الخطة — النسخ الاحتياطية';
var PLAN_COLS = ['cfg', 'years', 'depts', 'people', 'goals', 'guide', 'ops', 'kpis', 'reads', 'inits', 'tasks', 'meets', 'reports'];
function planDays_(n) { return n === 1 ? 'يومًا واحدًا' : n === 2 ? 'يومين' : n % 100 >= 3 && n % 100 <= 10 ? n + ' أيام' : n + ' يومًا'; }
function planToday_() { return Utilities.formatDate(new Date(), 'Asia/Riyadh', 'yyyy-MM-dd'); }
function planData_() { var D = {}; PLAN_COLS.forEach(function (c) { D[c] = listCol_('plan/main/' + c); }); return D; }

/* تعمل كل ساعة، وتُرسل فقط في الموعد الذي يحدده مدير النظام من الإعدادات */
function planDaily() {
  var T = planToday_(), dow = pd_(T).getDay(), P = PropertiesService.getScriptProperties(), D = null;
  var hour = +Utilities.formatDate(new Date(), 'Asia/Riyadh', 'H');
  if (dow === 4 && P.getProperty('backup') !== T) try { D = planData_(); planBackup_(D, T); P.setProperty('backup', T); } catch (e) { Logger.log('النسخة الاحتياطية: ' + e); }
  if (P.getProperty('folders') !== T) try { P.setProperty('folders', T); D = D || planData_(); planFolders_(D); } catch (e) { Logger.log('المجلدات: ' + e); }
  var m = planMailCfg_(getDoc_('plan/main/cfg', 'main') || {});
  if (!m.on || hour < m.hour || hour > m.hour + 2 || P.getProperty('sent') === T) return;
  var sum = planIsSummary_(m, T); if (!sum && !planIsAlert_(m, T)) return;
  P.setProperty('sent', T);
  var n = 0; planMails_(D || planData_(), T).forEach(function (x) {
    try { MailApp.sendEmail({ to: x.to, subject: x.subject, body: x.body, name: PLAN_NAME }); n++; } catch (e) { Logger.log(x.to + ': ' + e); }
  });
  planState_({ v: 3, ready: T, last: T, n: n });
}
/* إعدادات التذكير، والقيم الافتراضية: ملخص كل أحد السابعة صباحًا وتنبيهات في أيام العمل */
function planMailCfg_(c) {
  var m = c.mail || {}, d = function (k, v) { return m[k] === undefined || m[k] === '' ? v : m[k]; };
  return { on: d('on', true) !== false, freq: d('freq', 'weekly'), wday: +d('wday', 0), mday: +d('mday', 1), hour: +d('hour', 7), alerts: d('alerts', true) !== false, adays: (m.adays || ['0', '1', '2', '3', '4']).map(Number), off: m.off || [] };
}
function planIsSummary_(m, T) {
  var a = T.split('-').map(Number);
  if (m.freq === 'weekly') return pd_(T).getDay() === m.wday;
  return a[2] === m.mday && (m.freq === 'monthly' || (a[1] - 1) % 3 === 0);
}
function planIsAlert_(m, T) { return m.alerts && m.adays.indexOf(pd_(T).getDay()) >= 0; }
function planState_(o) {
  var f = {}; Object.keys(o).forEach(function (k) { f[k] = typeof o[k] === 'number' ? { integerValue: String(o[k]) } : { stringValue: String(o[k]) }; });
  try { UrlFetchApp.fetch(DOCS + 'plan/main/cfg/service', { method: 'patch', contentType: 'application/json', headers: headers_(), payload: JSON.stringify({ fields: f }), muteHttpExceptions: true }); } catch (e) { Logger.log(e); }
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
/* ما الذي يستحق التذكير اليوم؟ الملخص يشمل كل ما على الموظف، والتنبيه لا يُرسل إلا عند جديد */
function planMails_(D, T) {
  var c = D.cfg.filter(function (x) { return x.id === 'main'; })[0] || {}, dow = pd_(T).getDay();
  var m = planMailCfg_(c), sum = planIsSummary_(m, T); if (!m.on || (!sum && !planIsAlert_(m, T))) return [];
  var remind = +c.remind || 0, grace = +c.grace || 0, esc = +c.esc || 0, i;
  var hz = 1, back = 1;   // المسافة إلى يوم الإرسال التالي والسابق، حتى لا يسقط موعد بينهما
  while (hz < 7 && !planIsAlert_(m, addD_(T, hz))) hz++;
  while (back < 7 && !planIsAlert_(m, addD_(T, -back))) back++;
  var ahead = { weekly: 7, monthly: 30, quarter: 90 }[m.freq] || 7;
  var by = {}; ['people', 'depts', 'kpis', 'ops', 'years'].forEach(function (k) { by[k] = {}; D[k].forEach(function (x) { by[k][x.id] = x; }); });
  /* مسار الاعتماد الذي يحدده مدير النظام: من يعتمد في كل مرحلة */
  var flow = c.flow && c.flow.length ? c.flow.map(function (x) { return x.who || []; }) : ['quality', 'advisor'].map(function (r) { return D.people.filter(function (p) { return p.role === r && !p.off; }).map(function (p) { return p.id; }); });
  var box = {}; D.people.forEach(function (p) { box[p.id] = { late: [], due: [], reads: [], appr: [], ret: [], ok: [], rep: [], team: [], go: false }; });
  var put = function (id, sec, txt, go) { if (!box[id]) return; box[id][sec].push(txt); if (go) box[id].go = true; };
  var boss = function (dept, owner) { var m = (by.depts[dept] || {}).managerId; if (m && m !== owner && by.people[m]) return m; var x = D.people.filter(function (p) { return p.role === 'exec' && !p.off; })[0]; return x && x.id !== owner ? x.id : ''; };
  var nm = function (id) { return (by.people[id] || {}).name || 'بلا مسؤول'; };
  var team = function (dept, owner, days, txt) { if (days < esc) return; var b = boss(dept, owner); if (b) put(b, 'team', txt + '، ' + nm(owner), days - esc < back); };
  D.tasks.forEach(function (t) {
    if (t.rec) {
      if (!t.start || t.start > T || (t.due && t.due < T)) return;
      var wk = addD_(T, -dow), key = t.rec === 'daily' ? T : t.rec === 'weekly' ? wk : T.slice(0, 7);
      if ((t.log || {})[key]) return;
      put(t.ownerId, 'due', t.title + ' (' + { daily: 'اليوم', weekly: 'هذا الأسبوع', monthly: 'هذا الشهر' }[t.rec] + ')', t.rec === 'weekly' && dow + hz > 6); return;
    }
    if (t.done || !t.due) return; var d = dd_(T, t.due);
    if (d < 0) { put(t.ownerId, 'late', t.title + ' (متأخرة ' + planDays_(-d) + ')', -d <= back); team(t.deptId, t.ownerId, -d, 'مهمة: ' + t.title + ' (متأخرة ' + planDays_(-d) + ')'); }
    else if (d <= (sum ? ahead : hz)) put(t.ownerId, 'due', t.title + ' (' + (d === 0 ? 'اليوم' : dmy_(t.due)) + ')', d <= hz);
  });
  D.kpis.forEach(function (k) {
    var y = by.years[String(k.year)]; if (!y || y.state !== 'approved') return;
    var dept = (by.ops[k.opId] || {}).deptId, P = planPeriods_(k.freq, +k.year);
    for (i = 0; i < P.length; i++) {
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
    if (r.status === 'submitted') flow[Math.min(+r.stage || 0, flow.length - 1)].forEach(function (id) { put(id, 'appr', k.name, fresh); });
    if (r.status === 'returned' || (r.status === 'approved' && (fresh || (sum && dd_(r.appAt || r.at || T, T) <= ahead)))) { var ok = r.status === 'approved', mg = (by.depts[(by.ops[k.opId] || {}).deptId] || {}).managerId; [k.ownerId, mg].filter(function (x, i, a) { return x && a.indexOf(x) === i; }).forEach(function (x) { put(x, ok ? 'ok' : 'ret', k.name + (!ok && r.review ? ': ' + r.review : ''), fresh); }); }
  });
  /* التقارير الرسمية: للمدير التنفيذي عند الإصدار، ولمدير الجودة عند الإعادة */
  (D.reports || []).forEach(function (r) {
    if (r.status !== 'issued' && r.status !== 'returned') return;
    var h = (r.hist || [])[(r.hist || []).length - 1] || {}, fresh = dd_(h.at || r.at || T, T) <= back, role = r.status === 'issued' ? 'exec' : 'quality';
    D.people.forEach(function (p) { if (p.role === role && !p.off) put(p.id, 'rep', 'تقرير الأداء الرسمي رقم ' + r.no + (r.status === 'issued' ? ': بانتظار اعتمادك' : ': أُعيد للمراجعة' + (r.review ? '، ' + r.review : '')), fresh); });
  });
  var S = [['late', 'متأخر'], ['due', 'مطلوب'], ['reads', 'قراءات مؤشرات مستحقة'], ['ret', 'قراءات معادة للتصحيح'], ['appr', 'قراءات بانتظار اعتمادك'], ['rep', 'التقارير الرسمية'], ['ok', 'مؤشرات تم قبولها'], ['team', 'تأخر يحتاج متابعتك']], out = [];
  D.people.forEach(function (p) {
    var b = box[p.id], to = p.email || (p.id === c.adminId ? OWNERS[0] : ''); if (!to || p.off || m.off.indexOf(p.id) >= 0) return;
    var n = 0, body = []; S.forEach(function (s) { var L = b[s[0]]; if (!L.length) return; n += L.length; body.push(s[1] + ' (' + L.length + '):\n' + L.slice(0, 15).map(function (x) { return '- ' + x; }).join('\n') + (L.length > 15 ? '\n- وغيرها ' + (L.length - 15) : '')); });
    if (!n || !(b.go || sum)) return;
    out.push({ to: to, subject: 'مؤشري: ' + (sum ? { weekly: 'ملخص الأسبوع', monthly: 'ملخص الشهر', quarter: 'ملخص الربع' }[m.freq] : 'تذكير') + '، ' + dmy_(T), body: p.name + '\n\n' + body.join('\n\n') + '\n\nافتح «مهامي»: ' + PLAN_URL + '#mine\n\nرسالة آلية من منصة مؤشري، ' + ORG });
  });
  return out;
}

/* ===== مجلدات الشواهد في Google Drive =====
   مؤشري - شواهد خطة 2026 ← 02 - الدعم المؤسسي ← 01 - اسم المؤشر
   يُحفظ رقم كل مجلد، فإذا تغيّر الاسم أو الترتيب في المنصة تغيّر اسم المجلد نفسه ولم يُنشأ غيره */
function safe_(s) { return String(s).replace(/[\\\/:*?"<>|\n\r]+/g, '-').trim(); }
function byN_(a, b) { return (a.n || 0) - (b.n || 0); }
function planFolder_(key, name, parent) {
  var P = PropertiesService.getScriptProperties(), id = P.getProperty('f:' + key), f = null;
  name = safe_(name).slice(0, 150);
  if (id) try { f = DriveApp.getFolderById(id); if (f.isTrashed()) f = null; } catch (e) { f = null; }
  if (!f) { var it = parent.getFoldersByName(name); while (it.hasNext() && !f) { var x = it.next(); if (!x.isTrashed()) f = x; } }
  if (!f) f = parent.createFolder(name);
  if (f.getName() !== name) f.setName(name);
  if (f.getId() !== id) P.setProperty('f:' + key, f.getId());
  return f;
}
function planDeptFolder_(D, year, dept) {
  var L = D.depts.slice().sort(byN_), i = L.map(function (d) { return d.id; }).indexOf(dept);
  var root = planFolder_('y:' + year, 'مؤشري - شواهد خطة ' + year, DriveApp.getRootFolder());
  return planFolder_('d:' + year + ':' + (i < 0 ? '' : dept), i < 0 ? 'بلا إدارة' : pad_(i + 1) + ' - ' + L[i].name, root);
}
/* مؤشرات الإدارة في سنة، بترتيبها في الخطة */
function planDeptKpis_(D, year, dept) {
  var out = [];
  D.ops.filter(function (o) { return String(o.year) === String(year) && o.deptId === dept; }).sort(byN_).forEach(function (o) {
    out = out.concat(D.kpis.filter(function (k) { return k.opId === o.id; }).sort(byN_));
  });
  return out;
}
function planKpiFolder_(D, k, dept, parent) {
  var i = planDeptKpis_(D, k.year, dept).map(function (x) { return x.id; }).indexOf(k.id);
  return planFolder_('k:' + k.id, pad_(i + 1) + ' - ' + k.name, parent || planDeptFolder_(D, k.year, dept));
}
/* مجلد الملف المرفوع، بعد التأكد أن المؤشر أو المهمة ضمن صلاحية الموظف */
function planTarget_(q, u) {
  var a = u.acc, may = function (owner, dept) { return a.role === 'admin' || (owner && owner === a.personId) || (['manager', 'quality'].indexOf(a.role) >= 0 && (a.depts || []).indexOf(dept) >= 0); };
  var D = {}; ['depts', 'ops', 'kpis'].forEach(function (c) { D[c] = listCol_('plan/main/' + c); });
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    if (q.kpi) {
      var k = D.kpis.filter(function (x) { return x.id === q.kpi; })[0]; if (!k) throw new Error('not_found');
      var o = D.ops.filter(function (x) { return x.id === k.opId; })[0] || {};
      if (!may(k.ownerId, o.deptId)) throw new Error('not_yours');
      return planKpiFolder_(D, k, o.deptId);
    }
    var t = q.task ? getDoc_('plan/main/tasks', String(q.task)) : null; if (!t) throw new Error('not_found');
    if (!may(t.ownerId, t.deptId)) throw new Error('not_yours');
    var y = t.year || planToday_().slice(0, 4), d = planDeptFolder_(D, y, t.deptId);
    return planFolder_('t:' + q.task, safe_(t.title).slice(0, 90), planFolder_('ts:' + y + ':' + (t.deptId || ''), 'شواهد المهام', d));
  } finally { lock.releaseLock(); }
}
/* ينشئ مجلد كل إدارة وكل مؤشر، ويحدّث الأسماء والترتيب، وينقل ما رُفع قبل هذا التنظيم */
function planFolders_(D) {
  var old = {}, it = DriveApp.getFoldersByName(PLAN_FILES);
  while (it.hasNext()) { var fs = it.next().getFiles(); while (fs.hasNext()) { var x = fs.next(); old[x.getId()] = x; } }
  D.years.forEach(function (y) {
    D.depts.slice().sort(byN_).forEach(function (d) {
      var df = planDeptFolder_(D, y.id, d.id);
      planDeptKpis_(D, y.id, d.id).forEach(function (k) {
        var kf = planKpiFolder_(D, k, d.id, df);
        D.reads.forEach(function (r) { if (r.kpiId === k.id) (r.files || []).forEach(function (f) { if (old[f.id]) old[f.id].moveTo(kf); }); });
      });
    });
  });
}

function doPost(e) {
  var out;
  try {
    var q = JSON.parse(e.postData.contents);
    if (q.action === 'link') { planLinkRequest_(q.email); return json_({ ok: true }); }
    if (q.action === 'verify') { var w = signedAny_(q.token); if (!w.verified) planLink_(w.email, 'VERIFY_EMAIL'); return json_({ ok: true }); }
    var u = planVerify_(q.token);
    if (q.action === 'upload') out = upload_(q, u);
    else if (q.action === 'ping') out = { ok: true, plan: true, v: 3, mail: ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'planDaily'; }) };
    else throw new Error('bad_action');
  } catch (err) { out = { error: String(err && err.message || err) }; }
  return json_(out);
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* ===== رسائل الدخول باسم الجمعية بدل رسائل Firebase ===== */
var ORG = 'جمعية تحفيظ القرآن الكريم بالليث';
/* طلب من صفحة الدخول: تُرسل الرسالة لمن أضيف بريده فقط، والرد واحد في كل الأحوال حتى لا تُكشف قائمة الموظفين */
function planLinkRequest_(raw) {
  var email = String(raw || '').trim().toLowerCase();
  if (email.length > 120 || !/^[^@\s\/]+@[^@\s\/]+\.[^@\s\/]+$/.test(email)) return;
  var a = OWNERS.indexOf(email) >= 0 ? {} : getDoc_('plan/main/access', email);
  if (!a || a.off === true) return;
  var c = CacheService.getScriptCache(), k = 'l:' + Utilities.base64EncodeWebSafe(email), n = +(c.get(k) || 0);
  if (n >= 5) return;
  c.put(k, String(n + 1), 3600);
  planLink_(email);
}
function idt_(path, body) {
  var r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/projects/' + PROJECT + '/accounts' + path, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'x-goog-user-project': PROJECT }
  });
  if (r.getResponseCode() !== 200) throw new Error('auth_' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 300));
  return JSON.parse(r.getContentText());
}
function planLink_(email, type) {
  type = type || 'PASSWORD_RESET';
  var ver = type === 'VERIFY_EMAIL';
  /* أول دخول: يُنشأ الحساب بلا كلمة مرور، ولا يدخله إلا من يفتح الرابط المرسل إلى هذا البريد */
  if (!ver && !(idt_(':lookup', { email: [email] }).users || []).length) idt_('', { email: email, emailVerified: true });
  var code = /[?&]oobCode=([^&]+)/.exec(idt_(':sendOobCode', { requestType: type, email: email, returnOobLink: true }).oobLink)[1];
  var url = PLAN_URL + '?m=' + (ver ? 'v' : 'r') + '&c=' + code;
  var t = ver ? 'تأكيد البريد' : 'تعيين كلمة المرور', d = ver ? 'اضغط الزر لتأكيد بريدك، ثم ادخل إلى المنصة.' : 'اضغط الزر لتعيين كلمة المرور التي تدخل بها منصة مؤشري ببريدك. الرابط صالح لمدة ساعة.';
  var h = '<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;background:#f3f6f6;padding:24px;color:#16302e"><div style="max-width:460px;margin:auto;background:#fff;border:1px solid #e0e8e7;border-radius:12px;padding:26px;font-size:16px;line-height:1.8"><p style="margin:0;color:#566a68">' + ORG + '</p><h2 style="margin:4px 0 14px;font-size:22px">' + PLAN_NAME + '</h2><p style="margin:-10px 0 16px;color:#566a68">متابعة الخطة التشغيلية ومؤشراتها</p><p style="margin:0 0 20px">' + d + '</p><p style="margin:0 0 20px"><a href="' + url + '" style="display:inline-block;background:#0b6764;color:#fff;text-decoration:none;padding:12px 26px;border-radius:9px;font-weight:bold">' + t + '</a></p><p style="margin:0;color:#566a68;font-size:14px">إن لم تطلب هذه الرسالة فتجاهلها، ولن يتغير شيء في حسابك.</p></div></div>';
  MailApp.sendEmail({ to: email, name: ORG, subject: t + ': ' + PLAN_NAME, body: PLAN_NAME + '\n' + ORG + '\n\n' + d + '\n' + url + '\n\nإن لم تطلب هذه الرسالة فتجاهلها.', htmlBody: h });
}
function upload_(q, u) {
  var type = String(q.type || '');
  if (!/^(image\/[\w.+-]+|application\/(pdf|msword|vnd\.ms-excel|vnd\.ms-powerpoint|vnd\.openxmlformats-officedocument\.[\w.]+))$/.test(type)) throw new Error('bad_type');
  var bytes = Utilities.base64Decode(String(q.data || ''));
  if (!bytes.length || bytes.length > 16 * 1024 * 1024) throw new Error('bad_size');
  var label = safe_(q.label || '').slice(0, 60), name = (label ? label + ' - ' : '') + safe_(q.name || 'ملف').slice(-120);
  var file = planTarget_(q, u).createFile(Utilities.newBlob(bytes, type, name));
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  file.setDescription('جمعية تحفيظ القرآن الكريم بالليث');
  return { id: file.getId(), url: 'https://drive.google.com/file/d/' + file.getId() + '/view', sizeBytes: bytes.length, contentType: type };
}
function planVerify_(token) {
  var u = signed_(token);
  if (OWNERS.indexOf(u.email) >= 0) { u.acc = { role: 'admin', depts: [] }; return u; }
  var a = getDoc_('plan/main/access', u.email);
  if (a && a.off !== true && a.role !== 'viewer') { u.acc = a; return u; }
  throw new Error('not_staff');
}
function signed_(token) {
  var u = signedAny_(token); if (!u.verified) throw new Error('not_signed_in'); return u;
}
function signedAny_(token) {
  if (!token) throw new Error('no_token');
  var r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + API_KEY, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify({ idToken: token }), muteHttpExceptions: true
  });
  var j = JSON.parse(r.getContentText() || '{}');
  var u = j.users && j.users[0];
  if (!u || !u.email) throw new Error('not_signed_in');
  var email = String(u.email).toLowerCase();
  return { email: email, uid: u.localId, verified: u.emailVerified === true };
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
