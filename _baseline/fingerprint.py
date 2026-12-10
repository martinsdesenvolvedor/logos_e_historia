import hashlib, json, os, sys, django
sys.path.insert(0, os.getcwd()); os.environ.setdefault("DJANGO_SETTINGS_MODULE","config.settings"); django.setup()
from django.apps import apps
from datetime import datetime, timezone
def norm(o):
    if isinstance(o, datetime): return o.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")
    return str(o)
SKIP={"contenttypes.contenttype","auth.permission","sessions.session"}
for m in sorted(apps.get_models(), key=lambda m: m._meta.label_lower):
    if m._meta.label_lower in SKIP: continue
    data=list(m.objects.order_by("pk").values())
    cols={}
    for r in data:
        for k,v in r.items(): cols.setdefault(k,[]).append(json.dumps(v,default=norm))
    allh=hashlib.sha256(json.dumps(data,default=norm,sort_keys=True).encode()).hexdigest()[:12]
    print(f"{m._meta.label_lower:34} n={len(data):3} all={allh} "+" ".join(f"{k}:{hashlib.md5(chr(10).join(v).encode()).hexdigest()[:4]}" for k,v in sorted(cols.items())))
