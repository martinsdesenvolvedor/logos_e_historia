"""Copia fiel SQLite -> PostgreSQL (preserva PKs e microssegundos). Alvo deve estar vazio."""
import os, sqlite3, sys, django
sys.path.insert(0, os.getcwd()); os.environ.setdefault("DJANGO_SETTINGS_MODULE","config.settings"); django.setup()
from datetime import timezone as tz
from django.apps import apps
from django.contrib.contenttypes.models import ContentType
from django.core.management.color import no_style
from django.db import connection, transaction
from django.db.models import DateTimeField
SKIP={"contenttypes.contenttype","auth.permission","sessions.session","authtoken.tokenproxy"}
src=sqlite3.connect("file:/transfer/db_copy.sqlite3?mode=ro", uri=True); src.row_factory=sqlite3.Row
models=[m for m in apps.get_models(include_auto_created=True) if m._meta.label_lower not in SKIP and not m._meta.proxy]
ctmap={}
for (old_id,app,model) in src.execute("select id,app_label,model from django_content_type"):
    ct=ContentType.objects.filter(app_label=app,model=model).first()
    if ct: ctmap[old_id]=ct.id
for m in models:
    assert not m.objects.exists(), f"alvo nao vazio: {m._meta.label}"
total=0
with transaction.atomic():
    with connection.cursor() as cur:
        for m in models:
            t=m._meta.db_table
            cols=[f for f in m._meta.concrete_fields]
            rows=src.execute(f'select {",".join(chr(34)+f.column+chr(34) for f in cols)} from "{t}"').fetchall()
            if not rows: continue
            for r in rows:
                vals=[]
                for f,v in zip(cols,r):
                    if v is not None:
                        v=f.to_python(v)
                        if isinstance(f,DateTimeField) and v.tzinfo is None: v=v.replace(tzinfo=tz.utc)
                        if f.column=="content_type_id": v=ctmap[v]
                        if f.column=="permission_id": raise SystemExit("permissoes por usuario/grupo: mapear antes")
                    vals.append(f.get_db_prep_save(v,connection))
                cur.execute(f'insert into "{t}" ({",".join(chr(34)+f.column+chr(34) for f in cols)}) values ({",".join(["%s"]*len(cols))})', vals)
            total+=len(rows)
    with connection.cursor() as cur:
        for sql in connection.ops.sequence_reset_sql(no_style(), models): cur.execute(sql)
print("linhas copiadas:", total)
