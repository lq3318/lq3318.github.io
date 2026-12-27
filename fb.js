/* مؤشري: منصة الخطة التشغيلية — ربط المنصة بـ Firebase (تسجيل الدخول، قاعدة البيانات، التنزيل)
   البيانات في مساحة مستقلة داخل قاعدة بيانات الجمعية: plan/main/... ولا تختلط ببيانات الأوقاف */
(function () {
  'use strict';
  var CONF = {
    apiKey: 'AIzaSyAic1Fp1TTVlvU5rrbaocx_yKcjzpzAhgU',
    authDomain: 'waqf-laith.firebaseapp.com',
    projectId: 'waqf-laith',
    storageBucket: 'waqf-laith.firebasestorage.app',
    messagingSenderId: '197387676988',
    appId: '1:197387676988:web:3c69906f9ff8dd12f68239'
  };
  /* مدراء النظام (المالكون) — يجب أن تطابق القائمة نفسها في firestore.rules */
  var OWNERS = ['adartalwqaf@gmail.com', 'it.lq3318@gmail.com'];

  if (!window.firebase) { document.write('<p style="font:16px sans-serif;padding:24px;direction:rtl">تعذر تحميل خدمات المنصة — تحقق من الاتصال ثم أعد تحميل الصفحة.</p>'); return; }
  firebase.initializeApp(CONF);
  var auth = firebase.auth(), fs = firebase.firestore();
  try { fs.settings({ ignoreUndefinedProperties: true }); } catch (e) {}
  try { auth.languageCode = 'ar'; } catch (e) {}

  /* ---------- Firestore لا يقبل مصفوفة داخل مصفوفة: نغلّفها عند الحفظ ونفكّها عند القراءة ---------- */
  function enc(v) {
    if (Array.isArray(v)) return v.map(function (x) { return Array.isArray(x) ? { __na: enc(x) } : enc(x); });
    if (v && typeof v === 'object') { var o = {}; for (var k in v) if (Object.prototype.hasOwnProperty.call(v, k) && v[k] !== undefined) o[k] = enc(v[k]); return o; }
    return v;
  }
  function dec(v) {
    if (Array.isArray(v)) return v.map(dec);
    if (v && typeof v === 'object') {
      var ks = Object.keys(v);
      if (ks.length === 1 && ks[0] === '__na') return dec(v.__na);
      var o = {}; for (var i = 0; i < ks.length; i++) o[ks[i]] = dec(v[ks[i]]); return o;
    }
    return v;
  }
  function plain(d) { return enc(JSON.parse(JSON.stringify(d === undefined ? null : d))); }
  function wrapDoc(s) { return { id: s.id, exists: s.exists, data: function () { var d = s.data(); return d ? dec(d) : undefined; }, metadata: s.metadata }; }
  function wrapRef(ref) {
    return {
      id: ref.id,
      set: function (d, o) { return o ? ref.set(plain(d), o) : ref.set(plain(d)); },
      update: function (d) { return ref.update(plain(d)); },
      delete: function () { return ref.delete(); },
      get: function () { return ref.get().then(wrapDoc); },
      onSnapshot: function (cb, err) { return ref.onSnapshot(function (s) { cb(wrapDoc(s)); }, err); }
    };
  }
  function wrapCol(col) {
    return {
      doc: function (id) { return wrapRef(id ? col.doc(id) : col.doc()); },
      where: function (f, op, v) { return wrapCol(col.where(f, op, v)); },
      onSnapshot: function (cb, err) { return col.onSnapshot(function (s) { cb({ docs: s.docs.map(wrapDoc), size: s.size, empty: s.empty, metadata: s.metadata }); }, err); },
      get: function () { return col.get().then(function (s) { return { docs: s.docs.map(wrapDoc), size: s.size, empty: s.empty }; }); }
    };
  }
  var DB = { collection: function (c) { return wrapCol(fs.collection('plan/main/' + c)); }, doc: function (p) { return wrapRef(fs.doc('plan/main/' + p)); } };

  var cur = null;
  function em() { return String((cur && cur.email) || '').trim().toLowerCase(); }
  function isOwner() { return !!cur && cur.emailVerified && OWNERS.indexOf(em()) >= 0; }
  var USER = {
    id: function () { return Promise.resolve(cur ? cur.uid : null); },
    can: function () { return Promise.resolve(!!cur); },
    isOwner: function () { return Promise.resolve(isOwner()); },
    canEdit: function () { return Promise.resolve(isOwner()); },
    me: function () { return Promise.resolve(cur ? { id: cur.uid, name: cur.displayName || em().split('@')[0], email: em() } : null); }
  };
  var MIME = { csv: 'text/csv;charset=utf-8', pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', txt: 'text/plain;charset=utf-8' };
  /* الآيفون: التنزيل المباشر لا يعمل جيدًا في التطبيق المثبت، فتُفتح نافذة المشاركة (حفظ في الملفات، طباعة، واتساب) */
  var IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  function declined() { var e = new Error('declined'); e.code = 'declined'; return e; }
  function shareFile(f) {
    return navigator.share({ files: [f] }).then(function () { return { saved: true }; }, function (e) {
      if (e && e.name === 'AbortError') throw declined();
      if (!e || e.name !== 'NotAllowedError') throw e;
      return new Promise(function (ok, no) {                 // انتهت مهلة الضغطة أثناء التجهيز: زر جديد يفتح المشاركة
        var d = document.createElement('dialog'), done = 0; d.className = 'shr'; d.style.padding = '18px';
        d.innerHTML = '<h2>الملف جاهز</h2><p class="mut" style="margin:6px 0 16px"></p><div style="display:flex;gap:8px"><button class="btn pri" data-y>حفظ أو إرسال</button><button class="btn" data-n>إغلاق</button></div>';
        d.querySelector('p').textContent = f.name; document.body.appendChild(d);
        d.addEventListener('close', function () { d.remove(); if (!done) no(declined()); });
        d.querySelector('[data-n]').onclick = function () { d.close(); };
        d.querySelector('[data-y]').onclick = function () { navigator.share({ files: [f] }).then(function () { done = 1; ok({ saved: true }); d.close(); }, function () {}); };
        d.showModal();
      });
    });
  }
  var DL = {
    save: function (o) {
      return new Promise(function (ok, no) {
        try {
          var name = String(o.filename || 'file'), ext = (name.split('.').pop() || '').toLowerCase(), type = o.type || MIME[ext] || 'application/octet-stream';
          var blob = o.data instanceof Blob ? o.data : new Blob([o.data], { type: type });
          if (IOS && navigator.canShare) { var f = new File([blob], name, { type: type }); if (navigator.canShare({ files: [f] })) return shareFile(f).then(ok, no); }
          var u = URL.createObjectURL(blob), a = document.createElement('a');
          a.href = u; a.download = name; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
          setTimeout(function () { URL.revokeObjectURL(u); }, 60000); ok({ saved: true });
        } catch (e) { no(e); }
      });
    }
  };
  /* خدمة جوجل للجمعية: رفع الشواهد إلى Drive وحالة التذكير بالبريد. تُفعَّل وحدها بعد تحديث الخدمة */
  var DRIVE_URL = 'https://script.google.com/macros/s/AKfycbxhjzJ2chzEdSpHiwFJmUO9URXs4ON8uC6q_D-s4IXumYyzt7bmIOjftMLQ9xxvsAWlXw/exec';
  function drive(body) {
    return cur.getIdToken().then(function (t) { body.token = t; body.app = 'plan'; return fetch(DRIVE_URL, { method: 'POST', body: JSON.stringify(body) }); })
      .then(function (r) { return r.json(); }).then(function (j) { if (!j || j.error) throw new Error(j && j.error === 'bad_type' ? 'نوع الملف غير مدعوم. المسموح: صور وPDF ووورد وإكسل وباوربوينت' : j && j.error === 'not_yours' ? 'هذا المؤشر أو المهمة ليس ضمن صلاحيتك' : j && j.error === 'bad_size' ? 'الملف أكبر من 16 ميجابايت' : 'تعذر رفع الملف. أعد المحاولة أو أضف رابطًا.'); return j; });
  }
  function b64(blob) { return new Promise(function (ok, no) { var r = new FileReader(); r.onload = function () { ok(String(r.result).split(',')[1] || ''); }; r.onerror = function () { no(r.error); }; r.readAsDataURL(blob); }); }
  var XT = {pdf:'application/pdf',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',heic:'image/heic',doc:'application/msword',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xls:'application/vnd.ms-excel',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',ppt:'application/vnd.ms-powerpoint',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation'};
  var ASSETS = {
    upload: function (blob, to) {
      var type = XT[(blob.name || '').split('.').pop().toLowerCase()] || blob.type || '';
      if (blob.size > 16 * 1024 * 1024) return Promise.reject(new Error('الملف أكبر من 16 ميجابايت'));
      return b64(blob).then(function (d) { return drive({ action: 'upload', name: blob.name || 'شاهد', type: type, data: d, kpi: to && to.kpi, task: to && to.task, label: to && to.label }); });
    }
  };
  /* رسائل الدخول باسم الجمعية؛ وحتى تُنشر الخدمة تُستخدم رسائل Firebase */
  function svc(body) { return fetch(DRIVE_URL, { method: 'POST', body: JSON.stringify(body) }).then(function (r) { return r.json(); }).then(function (j) { if (!j || j.error) throw new Error('svc'); }); }
  function mailReset(e) { return DRIVE_URL ? svc({ action: 'link', email: e }) : auth.sendPasswordResetEmail(e); }
  function mailVerify(u) { return DRIVE_URL ? u.getIdToken().then(function (t) { return svc({ action: 'verify', token: t }); }) : u.sendEmailVerification(); }
  function service() { if (!DRIVE_URL) return Promise.resolve(null); return drive({ action: 'ping' }).then(function (j) { window.PLAN_FB.mail = !!j.mail; return j.v >= 3 ? ASSETS : null; }).catch(function () { return null; }); }

  /* ---------- شاشة الدخول ---------- */
  var css = '#fbl{position:fixed;inset:0;z-index:9999;background:#eef5f4;display:flex;align-items:center;justify-content:center;padding:18px;overflow:auto;font-family:"IBM Plex Sans Arabic",Tahoma,sans-serif;direction:rtl;color:#1d2b2a}' +
    '#fbl[hidden]{display:none}#fbl .c{background:#fff;border:1px solid #d6e3e1;border-radius:16px;box-shadow:0 8px 30px rgba(15,94,89,.08);width:100%;max-width:400px;padding:26px 24px}' +
    '#fbl .hd{text-align:center;margin-bottom:18px}#fbl .hd img{width:64px;height:64px;object-fit:contain}#fbl h1{margin:8px 0 2px;font-size:22px}#fbl .hd p{margin:0;color:#5b6f6c;font-size:14px}' +
    '#fbl label{display:block;font-size:14px;margin:12px 0 5px;color:#33504c}#fbl input{width:100%;box-sizing:border-box;font:inherit;font-size:16px;padding:11px 12px;border:1px solid #c9d8d5;border-radius:10px;background:#fff;color:inherit}' +
    '#fbl input:focus{outline:2px solid #0f766e;outline-offset:1px;border-color:#0f766e}#fbl .b{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:46px;margin-top:14px;font:inherit;font-size:16px;font-weight:600;border-radius:10px;border:1px solid #0f766e;background:#0f766e;color:#fff;cursor:pointer}' +
    '#fbl .b.g{background:#fff;color:#1d2b2a;border-color:#c9d8d5}#fbl .b:disabled{opacity:.6;cursor:wait}#fbl .or{display:flex;align-items:center;gap:10px;color:#7b8f8c;font-size:13px;margin:16px 0 2px}#fbl .or:before,#fbl .or:after{content:"";flex:1;border-top:1px solid #d6e3e1}' +
    '#fbl .lk{display:flex;justify-content:space-between;gap:10px;margin-top:14px;font-size:14px}#fbl a{color:#0f766e;cursor:pointer;text-decoration:underline}#fbl .er{margin:12px 0 0;color:#b42318;font-size:14px;min-height:1em}#fbl .ok{margin:12px 0 0;color:#0f766e;font-size:14px}#fbl .nt{font-size:14px;color:#33504c;line-height:1.7}' +
    '#fbl .pw{position:relative}#fbl .pw input{padding-left:78px}#fbl .eye{position:absolute;left:6px;top:50%;transform:translateY(-50%);min-height:36px;padding:0 10px;border:0;border-radius:8px;background:#eef5f4;color:#0f766e;font:inherit;font-size:14px;font-weight:600;cursor:pointer}' +
    '#fbl .rm{display:flex;align-items:center;gap:8px;margin:12px 0 0;font-size:14px;color:#33504c;cursor:pointer}#fbl .rm input{width:20px;height:20px;margin:0;accent-color:#0f766e}' +
    '#fbl .hd img.lg{width:172px;height:172px;border-radius:38px;box-shadow:0 8px 22px rgba(11,103,100,.22)}#fbl .vh{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}#fbl .hd p{margin-top:12px}#fbl .org{display:flex;align-items:center;justify-content:center;gap:8px;margin-top:18px;padding-top:14px;border-top:1px solid #e0e8e7;font-size:14px;color:#33504c}#fbl .org img{width:30px;height:30px;object-fit:contain}' +
    '#fbl .x{float:left;margin:-10px -8px 0 0;border:0;background:none;font-size:26px;line-height:1;color:#5b6f6c;cursor:pointer;padding:6px 10px}';
  function el(h) { var d = document.createElement('div'); d.innerHTML = h; return d.firstElementChild; }
  var root = null;
  function shell(inner) {
    if (!root) {
      var s = document.createElement('style'); s.textContent = css; document.head.appendChild(s);
      root = el('<div id="fbl" role="dialog" aria-modal="true" aria-label="الدخول إلى المنصة"></div>');
      document.body.appendChild(root);
    }
    root.hidden = false;
    root.innerHTML = '<div class="c"><div class="hd"><img class="lg" src="brand/muashiri-full.png" alt="مؤشري، جمعية تحفيظ القرآن الكريم بالليث"><h1 class="vh">مؤشري</h1><p>متابعة الخطة التشغيلية ومؤشراتها</p></div>' + inner + '<div class="org"><span>جمعية تحفيظ القرآن الكريم بالليث</span></div></div>';
  }
  function $(q) { return root.querySelector(q); }
  function pwField(id, label, ac) {
    return '<label for="' + id + '">' + label + '</label><div class="pw"><input id="' + id + '" name="' + (ac === 'current-password' ? 'password' : 'new-password') + '" type="password" dir="ltr" autocomplete="' + ac + '" required minlength="8"><button type="button" class="eye" data-for="' + id + '" aria-label="إظهار كلمة المرور">إظهار</button></div>';
  }
  function wireEyes() {
    var bs = root.querySelectorAll('.eye');
    for (var i = 0; i < bs.length; i++) bs[i].onclick = function () {
      var inp = root.querySelector('#' + this.getAttribute('data-for')), show = inp.type === 'password';
      inp.type = show ? 'text' : 'password'; this.textContent = show ? 'إخفاء' : 'إظهار';
      this.setAttribute('aria-label', show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
    };
  }
  function remember() { try { return localStorage.getItem('plan_remember') !== '0'; } catch (e) { return true; } }
  function setRemember(on) {
    try { localStorage.setItem('plan_remember', on ? '1' : '0'); } catch (e) {}
    try { auth.setPersistence(on ? firebase.auth.Auth.Persistence.LOCAL : firebase.auth.Auth.Persistence.SESSION).catch(function () {}); } catch (e) {}
  }
  var ERR = {
    'auth/invalid-credential': 'البريد أو كلمة المرور غير صحيحة. إن كنت تدخل سابقًا بحساب جوجل فاضغط «نسيت كلمة المرور؟» لتعيين كلمة مرور.', 'auth/wrong-password': 'كلمة المرور غير صحيحة.', 'auth/user-not-found': 'لا يوجد حساب بهذا البريد. اضغط «إنشاء حساب جديد».',
    'auth/invalid-email': 'البريد الإلكتروني غير صحيح.', 'auth/email-already-in-use': 'هذا البريد له حساب مسبقًا — ادخل به، أو اضغط «نسيت كلمة المرور».', 'auth/weak-password': 'كلمة المرور قصيرة — 8 أحرف على الأقل.',
    'auth/too-many-requests': 'محاولات كثيرة — انتظر قليلًا ثم أعد المحاولة.', 'auth/network-request-failed': 'تعذر الاتصال بالإنترنت — تحقق من الشبكة.', 'auth/popup-closed-by-user': 'أُغلقت نافذة Google قبل إكمال الدخول.',
    'auth/cancelled-popup-request': 'أُغلقت نافذة Google قبل إكمال الدخول.', 'auth/unauthorized-domain': 'هذا الرابط غير مسموح به في إعدادات المنصة بعد — أبلغ مدير النظام.', 'auth/operation-not-allowed': 'طريقة الدخول هذه غير مفعّلة — أبلغ مدير النظام.',
    'auth/account-exists-with-different-credential': 'هذا البريد مسجّل بطريقة دخول أخرى — جرّب الدخول بالبريد وكلمة المرور.',
    'auth/requires-recent-login': 'لأمان حسابك: سجّل الخروج، ثم ادخل من جديد، وأعد المحاولة مباشرة.',
    'auth/credential-already-in-use': 'هذا البريد مرتبط بحساب آخر في المنصة.'
  };
  function msg(e) { return ERR[e && e.code] || 'تعذر الدخول — أعد المحاولة.'; }
  function busy(on) { var b = root.querySelectorAll('button'); for (var i = 0; i < b.length; i++) b[i].disabled = on; }
  function err(t) { var e = $('.er'); if (e) { e.textContent = t || ''; e.className = 'er'; } }
  function note(t) { var e = $('.er'); if (e) { e.textContent = t; e.className = 'ok'; } }

  function showLogin(mode) {
    var up = mode === 'up';
    shell('<form id="ff" novalidate>' +
      (up ? '<label for="fn">الاسم الكامل</label><input id="fn" autocomplete="name" required>' : '') +
      '<label for="fe">البريد الإلكتروني</label><input id="fe" name="username" type="email" dir="ltr" autocomplete="username" required>' +
      pwField('fp', 'كلمة المرور', up ? 'new-password' : 'current-password') +
      '<label class="rm"><input type="checkbox" id="frm"' + (remember() ? ' checked' : '') + '> تذكّرني على هذا الجهاز</label>' +
      '<button type="submit" class="b" id="fs">' + (up ? 'إنشاء الحساب' : 'دخول') + '</button></form>' +
      '<div class="lk">' + (up ? '<a id="fm">لدي حساب — الدخول</a><span></span>' : (DRIVE_URL ? '' : '<a id="fm">إنشاء حساب جديد</a>') + '<a id="fr">' + (DRIVE_URL ? 'أول دخول، أو نسيت كلمة المرور؟' : 'نسيت كلمة المرور؟') + '</a>') + '</div><p class="er" role="alert"></p>');
    wireEyes();
    setRemember(remember());
    $('#frm').onchange = function () { setRemember(this.checked); };
    if ($('#fm')) $('#fm').onclick = function () { showLogin(up ? 'in' : 'up'); };
    if ($('#fr')) $('#fr').onclick = function () {
      var e = $('#fe').value.trim(); if (!e) return err('اكتب بريدك الإلكتروني أولًا، ثم اضغط «نسيت كلمة المرور؟».');
      busy(true); mailReset(e).then(function () { busy(false); note(DRIVE_URL ? 'إن كان بريدك مضافًا في المنصة فستصلك رسالة من الجمعية خلال دقيقة. إن لم تصلك فتأكد من مدير النظام.' : 'أرسلنا إلى بريدك رابطًا لتعيين كلمة مرور جديدة. إن لم تجده فابحث في الرسائل غير المرغوب فيها.'); }).catch(function (x) { busy(false); err(msg(x)); });
    };
    $('#ff').onsubmit = function (ev) {
      ev.preventDefault(); err('');
      var e = $('#fe').value.trim(), pw = $('#fp').value, n = up ? $('#fn').value.trim() : '';
      if (up && n.length < 3) return err('اكتب اسمك الكامل.');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return err('البريد الإلكتروني غير صحيح.');
      if (pw.length < 8) return err('كلمة المرور 8 أحرف على الأقل.');
      busy(true);
      var go = up ? auth.createUserWithEmailAndPassword(e, pw).then(function (c) { return c.user.updateProfile({ displayName: n }).then(function () { return mailVerify(c.user); }).then(function () { showVerify(c.user); }); })
        : auth.signInWithEmailAndPassword(e, pw);
      go.catch(function (x) { busy(false); err(msg(x)); });
    };
  }
  function showVerify(u) {
    shell('<p class="nt">أرسلنا رابط تفعيل إلى بريدك <b dir="ltr">' + String(u.email).replace(/[<>&"]/g, '') + '</b>.<br>افتح الرسالة واضغط الرابط، ثم ارجع هنا واضغط «فعّلت بريدي». إن لم تجدها فابحث في مجلد الرسائل غير المرغوب فيها.</p>' +
      '<button type="button" class="b" id="fv">فعّلت بريدي — متابعة</button><button type="button" class="b g" id="fx">إعادة إرسال رسالة التفعيل</button>' +
      '<div class="lk"><a id="fo">الخروج والدخول بحساب آخر</a><span></span></div><p class="er" role="alert"></p>');
    $('#fv').onclick = function () {
      busy(true); err('');
      u.reload().then(function () { if (!auth.currentUser.emailVerified) { busy(false); return err('لم يُفعَّل البريد بعد — اضغط الرابط في الرسالة أولًا.'); } return auth.currentUser.getIdToken(true).then(function () { proceed(auth.currentUser); }); })
        .catch(function (x) { busy(false); err(msg(x)); });
    };
    $('#fx').onclick = function () { busy(true); mailVerify(u).then(function () { busy(false); note('أُعيد إرسال رسالة التفعيل.'); }).catch(function (x) { busy(false); err(msg(x)); }); };
    $('#fo').onclick = function () { auth.signOut(); };
  }

  /* ---------- تعيين كلمة مرور للدخول بالبريد مباشرة ---------- */
  function passwordDialog() {
    var u = auth.currentUser; if (!u) return;
    var has = (u.providerData || []).some(function (p) { return p && p.providerId === 'password'; });
    shell('<button type="button" class="x" id="fc" aria-label="إغلاق">×</button><p class="nt">' + (has ? 'غيّر كلمة المرور التي تدخل بها المنصة ببريدك' : 'عيّن كلمة مرور لتدخل المنصة مباشرة ببريدك') + ' <b dir="ltr">' + String(u.email).replace(/[<>&"]/g, '') + '</b>' + (has ? '' : '') + '.</p>' +
      '<form id="pf" novalidate>' + pwField('p1', 'كلمة المرور الجديدة', 'new-password') + pwField('p2', 'أعد كتابة كلمة المرور', 'new-password') +
      '<button type="submit" class="b" id="ps">حفظ كلمة المرور</button></form><p class="er" role="alert"></p>');
    wireEyes();
    $('#fc').onclick = function () { root.hidden = true; };
    $('#pf').onsubmit = function (ev) {
      ev.preventDefault(); err('');
      var a = $('#p1').value, b = $('#p2').value;
      if (a.length < 8) return err('كلمة المرور 8 أحرف على الأقل.');
      if (a !== b) return err('كلمتا المرور غير متطابقتين.');
      busy(true);
      var go = has ? u.updatePassword(a) : u.linkWithCredential(firebase.auth.EmailAuthProvider.credential(u.email, a)).catch(function (e) { if (e && e.code === 'auth/provider-already-linked') return u.updatePassword(a); throw e; });
      go.then(function () { busy(false); var f = $('#pf'); if (f) f.remove(); note('تم. من الآن تستطيع الدخول ببريدك وكلمة المرور هذه مباشرة.'); setTimeout(function () { root.hidden = true; }, 3500); })
        .catch(function (x) { busy(false); err(msg(x)); });
    };
  }

  /* ---------- الروابط الواردة من رسائل الجمعية ---------- */
  var Q = new URLSearchParams(location.search), LINK = /^[rv]$/.test(Q.get('m') || '') && Q.get('c') ? { m: Q.get('m'), c: Q.get('c') } : null;
  if (LINK) history.replaceState(null, '', location.pathname);
  function linkDone() { LINK = null; auth.currentUser ? (auth.currentUser.emailVerified ? proceed(auth.currentUser) : showVerify(auth.currentUser)) : showLogin('in'); }
  function linkBad() { shell('<p class="nt">انتهت صلاحية هذا الرابط أو استُخدم من قبل. اطلب رابطًا جديدًا من صفحة الدخول.</p><button type="button" class="b" id="lb">صفحة الدخول</button>'); $('#lb').onclick = linkDone; }
  function showLink() {
    if (LINK.m === 'v') {
      shell('<p class="nt">اضغط لتأكيد بريدك.</p><button type="button" class="b" id="lv">تأكيد البريد</button><p class="er" role="alert"></p>');
      $('#lv').onclick = function () { busy(true); auth.applyActionCode(LINK.c).then(function () { return auth.currentUser && auth.currentUser.reload().then(function () { return auth.currentUser.getIdToken(true); }); }).then(linkDone).catch(linkBad); };
      return;
    }
    shell('<p class="nt">لحظة من فضلك…</p>');
    auth.verifyPasswordResetCode(LINK.c).then(function (email) {
      shell('<p class="nt">عيّن كلمة المرور لحساب <b dir="ltr">' + String(email).replace(/[<>&"]/g, '') + '</b></p><form id="lf" novalidate>' + pwField('l1', 'كلمة المرور', 'new-password') + pwField('l2', 'أعد كتابتها', 'new-password') + '<button type="submit" class="b">حفظ ودخول</button></form><p class="er" role="alert"></p>');
      wireEyes();
      $('#lf').onsubmit = function (ev) {
        ev.preventDefault(); err(''); var a = $('#l1').value;
        if (a.length < 8) return err('كلمة المرور 8 أحرف على الأقل.');
        if (a !== $('#l2').value) return err('كلمتا المرور غير متطابقتين.');
        busy(true);
        auth.confirmPasswordReset(LINK.c, a).then(function () { return auth.signInWithEmailAndPassword(email, a).then(linkDone, linkDone); })
          .catch(function (x) { if (x && (x.code === 'auth/expired-action-code' || x.code === 'auth/invalid-action-code')) return linkBad(); busy(false); err(msg(x)); });
      };
    }).catch(linkBad);
  }

  /* ---------- جاهزية الدخول ---------- */
  var resolveReady, ready = new Promise(function (r) { resolveReady = r; }), started = false;
  function proceed(u) {
    if (started) return; started = true; cur = u;
    if (root) root.hidden = true;
    resolveReady(u);
  }
  auth.getRedirectResult().catch(function (e) { if (root) err(msg(e)); });
  auth.onAuthStateChanged(function (u) {
    if (started) { if (!u || (cur && u.uid !== cur.uid)) location.reload(); return; }
    if (LINK) { if (!LINK.on) { LINK.on = 1; showLink(); } return; }
    if (!u) return showLogin('in');
    if (!u.emailVerified) return showVerify(u);
    proceed(u);
  });
  function whenDom(f) { if (document.body) f(); else document.addEventListener('DOMContentLoaded', f); }
  whenDom(function () { if (!started && !auth.currentUser) setTimeout(function () { if (!started && !auth.currentUser && !root) showLogin('in'); }, 1500); });

  /* ---------- تنبيه بوجود تحديث جديد للمنصة ---------- */
  function go(v) { location.replace(location.pathname + '?v=' + encodeURIComponent(v || Date.now()) + location.hash); }
  function hardReload() {
    fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { go(j && j.v); }).catch(function () { go(); });
  }
  var updShown = false, lastChk = 0;
  function checkUpdate() {
    if (updShown || !window.PLAN_VER || Date.now() - lastChk < 60000) return; lastChk = Date.now();
    fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.v || j.v === window.PLAN_VER || updShown) return; updShown = true;
      /* تحديث تلقائي إذا لم يكن المستخدم يكتب في نموذج؛ ومرة واحدة لكل إصدار حتى لا يتكرر التحميل */
      var dlg = document.getElementById('dlg'), tried = '';
      try { tried = sessionStorage.getItem('plan_upd') || ''; } catch (e) { tried = j.v; }
      if (tried !== j.v && !(dlg && dlg.open) && !(root && !root.hidden)) { try { sessionStorage.setItem('plan_upd', j.v); } catch (e) {} return go(j.v); }
      var st = document.createElement('style');
      st.textContent = '#fbu{position:fixed;z-index:9998;left:50%;top:12px;transform:translateX(-50%);display:flex;align-items:center;gap:12px;flex-wrap:wrap;justify-content:center;max-width:calc(100% - 24px);background:#0f5e59;color:#fff;padding:10px 14px;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.18);font:15px "IBM Plex Sans Arabic",Tahoma,sans-serif;direction:rtl}#fbu button{font:inherit;font-weight:600;border:0;border-radius:8px;padding:8px 14px;background:#D99B4C;color:#1d2b2a;cursor:pointer}#fbu .n{background:none;color:#cfe7e4;padding:8px 6px}';
      document.head.appendChild(st);
      var d = document.createElement('div'); d.id = 'fbu'; d.setAttribute('role', 'status');
      d.innerHTML = '<span>يتوفر تحديث جديد للمنصة</span><button type="button" id="fbu1">تحديث الآن</button><button type="button" class="n" id="fbu2">لاحقًا</button>';
      document.body.appendChild(d);
      d.querySelector('#fbu1').onclick = function () { go(j.v); };
      d.querySelector('#fbu2').onclick = function () { d.remove(); };
    }).catch(function () {});
  }
  setTimeout(checkUpdate, 3000);
  setInterval(checkUpdate, 5 * 60000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) checkUpdate(); });
  window.addEventListener('focus', checkUpdate);

  window.PLAN_FB = { signOut: function () { return auth.signOut(); }, passwordDialog: passwordDialog, reload: hardReload, owners: OWNERS.slice() };
  window.claude = {
    use: function (name) {
      return ready.then(function () {
        if (name === 'db') return DB;
        if (name === 'user') return USER;
        if (name === 'downloads') return DL;
        if (name === 'assets') return service();
        return null;
      });
    }
  };
})();
