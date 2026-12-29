"""يُشغَّل قبل كل رفع: يحدّث رقم الإصدار حتى تصل التعديلات إلى كل الأجهزة تلقائيًا."""
import hashlib,re,pathlib
d=pathlib.Path(__file__).parent
h=(d/'index.html').read_text()
h=re.sub(r'PLAN_VER="[^"]*"','PLAN_VER="0"',h);h=re.sub(r'\.js\?v=\w+','.js?v=0',h)
v=hashlib.sha256((h+(d/'fb.js').read_text()+(d/'app.js').read_text()+(d/'xl.js').read_text()).encode()).hexdigest()[:12]
h=h.replace('PLAN_VER="0"',f'PLAN_VER="{v}"').replace('.js?v=0','.js?v='+v)
(d/'index.html').write_text(h);(d/'version.json').write_text('{"v": "%s"}'%v);print(v)
