import os
import tempfile
from pathlib import Path
import dj_database_url
from .secret_key import resolve_secret_key
BASE_DIR=Path(__file__).resolve().parent.parent

DEBUG=os.getenv("DJANGO_DEBUG","False").strip().lower()=="true"
SECRET_KEY=resolve_secret_key(os.getenv("DJANGO_SECRET_KEY"),DEBUG)
ALLOWED_HOSTS=[x.strip() for x in os.getenv("DJANGO_ALLOWED_HOSTS","localhost,127.0.0.1").split(",") if x.strip()]
INSTALLED_APPS=["django.contrib.admin","django.contrib.auth","django.contrib.contenttypes","django.contrib.sessions","django.contrib.messages","django.contrib.staticfiles","django.contrib.postgres","corsheaders","rest_framework","rest_framework.authtoken","django_filters","articles"]
MIDDLEWARE=["django.middleware.security.SecurityMiddleware","whitenoise.middleware.WhiteNoiseMiddleware","corsheaders.middleware.CorsMiddleware","django.contrib.sessions.middleware.SessionMiddleware","django.middleware.common.CommonMiddleware","django.middleware.csrf.CsrfViewMiddleware","django.contrib.auth.middleware.AuthenticationMiddleware","django.contrib.messages.middleware.MessageMiddleware","django.middleware.clickjacking.XFrameOptionsMiddleware"]
ROOT_URLCONF="config.urls"
TEMPLATES=[{"BACKEND":"django.template.backends.django.DjangoTemplates","DIRS":[],"APP_DIRS":True,"OPTIONS":{"context_processors":["django.template.context_processors.request","django.contrib.auth.context_processors.auth","django.contrib.messages.context_processors.messages"]}}]
WSGI_APPLICATION="config.wsgi.application"
DATABASES={"default":dj_database_url.config(default=f"sqlite:///{BASE_DIR/'db.sqlite3'}",conn_max_age=600)}
AUTH_PASSWORD_VALIDATORS=[{"NAME":f"django.contrib.auth.password_validation.{x}"} for x in ["UserAttributeSimilarityValidator","MinimumLengthValidator","CommonPasswordValidator","NumericPasswordValidator"]]
LANGUAGE_CODE="pt-br"; TIME_ZONE="America/Sao_Paulo"; USE_I18N=True; USE_TZ=True
STATIC_URL="/static/"; STATIC_ROOT=BASE_DIR/"staticfiles"; MEDIA_URL="/media/"; MEDIA_ROOT=BASE_DIR/"media"
DEFAULT_AUTO_FIELD="django.db.models.BigAutoField"
CORS_ALLOWED_ORIGINS=[x.strip() for x in os.getenv("DJANGO_CORS_ALLOWED_ORIGINS","http://localhost:5173").split(",") if x.strip()]
REST_FRAMEWORK={"DEFAULT_FILTER_BACKENDS":["django_filters.rest_framework.DjangoFilterBackend","rest_framework.filters.SearchFilter","articles.pagination.StableOrderingFilter"],"DEFAULT_AUTHENTICATION_CLASSES":["articles.user_sessions.UserSessionAuthentication"],"DEFAULT_PAGINATION_CLASS":"articles.pagination.PublicPagination","PAGE_SIZE":12,"DEFAULT_THROTTLE_RATES":{"admin":os.getenv("ADMIN_API_RATE","3000/hour"),"admin_upload":os.getenv("ADMIN_UPLOAD_RATE","60/hour"),"search":os.getenv("SEARCH_RATE","120/min"),"ad_serve":os.getenv("AD_SERVE_RATE","300/min"),"ad_event":os.getenv("AD_EVENT_RATE","120/min"),"contact_burst":os.getenv("CONTACT_RATE_BURST","5/min"),"contact":os.getenv("CONTACT_RATE","20/hour")}}
FRONTEND_URL=os.getenv("FRONTEND_URL","http://localhost:5173")
DEFAULT_FROM_EMAIL=os.getenv("DEFAULT_FROM_EMAIL","Logos & História <nao-responda@localhost>")
EMAIL_BACKEND=os.getenv("EMAIL_BACKEND","django.core.mail.backends.console.EmailBackend")
EMAIL_HOST=os.getenv("EMAIL_HOST",""); EMAIL_PORT=int(os.getenv("EMAIL_PORT","587")); EMAIL_HOST_USER=os.getenv("EMAIL_HOST_USER",""); EMAIL_HOST_PASSWORD=os.getenv("EMAIL_HOST_PASSWORD",""); EMAIL_USE_TLS=os.getenv("EMAIL_USE_TLS","True").lower()=="true"
SECURE_PROXY_SSL_HEADER=("HTTP_X_FORWARDED_PROTO","https"); SESSION_COOKIE_SECURE=not DEBUG; CSRF_COOKIE_SECURE=not DEBUG; SECURE_HSTS_SECONDS=31536000 if not DEBUG else 0; SECURE_CONTENT_TYPE_NOSNIFF=True; X_FRAME_OPTIONS="DENY"
# reCAPTCHA v3 do formulário de Contato (desligado por padrão). A chave secreta vem só do ambiente, nunca do código.
RECAPTCHA_ENABLED=os.getenv("RECAPTCHA_ENABLED","false").strip().lower()=="true"
RECAPTCHA_SECRET_KEY=os.getenv("RECAPTCHA_SECRET_KEY","").strip()
RECAPTCHA_MIN_SCORE=float(os.getenv("RECAPTCHA_MIN_SCORE","0.5"))
RECAPTCHA_EXPECTED_ACTION=os.getenv("RECAPTCHA_EXPECTED_ACTION","contact_submit")
RECAPTCHA_ALLOWED_HOSTNAMES=[x.strip().lower() for x in os.getenv("RECAPTCHA_ALLOWED_HOSTNAMES","").split(",") if x.strip()]
RECAPTCHA_TIMEOUT=float(os.getenv("RECAPTCHA_TIMEOUT_SECONDS","5"))
# "ratelimit" em arquivos: contagem compartilhada entre os processos do gunicorn, sem serviço novo nem tabela
CACHES={"default":{"BACKEND":"django.core.cache.backends.locmem.LocMemCache"},"ratelimit":{"BACKEND":"django.core.cache.backends.filebased.FileBasedCache","LOCATION":os.getenv("RATE_LIMIT_DIR",os.path.join(tempfile.gettempdir(),"logos_ratelimit")),"OPTIONS":{"MAX_ENTRIES":5000}}}
# Segurança administrativa (configurável por variáveis de ambiente)
LOGIN_MAX_FAILURES=int(os.getenv("LOGIN_MAX_FAILURES","5"))
LOGIN_FAILURE_WINDOW=int(os.getenv("LOGIN_FAILURE_WINDOW_SECONDS","900"))
ADMIN_SESSION_MAX_AGE=int(os.getenv("ADMIN_SESSION_MAX_AGE_SECONDS","28800"))
ADMIN_SESSION_IDLE_TIMEOUT=int(os.getenv("ADMIN_SESSION_IDLE_SECONDS","1800"))
# Sessões dos usuários do portal (uma por dispositivo): inatividade e validade máxima, validadas no servidor
USER_SESSION_IDLE_TIMEOUT=int(os.getenv("USER_SESSION_IDLE_SECONDS",str(14*24*3600)))
USER_SESSION_MAX_AGE=int(os.getenv("USER_SESSION_MAX_AGE_SECONDS",str(60*24*3600)))
USER_SESSION_COOKIE_NAME=os.getenv("USER_SESSION_COOKIE_NAME","logos_session")
USER_SESSION_COOKIE_SECURE=SESSION_COOKIE_SECURE
# Envio de imagens
MEDIA_UPLOAD_MAX_BYTES=int(os.getenv("MEDIA_UPLOAD_MAX_BYTES",str(10*1024*1024)))
MEDIA_UPLOAD_MAX_SIDE=int(os.getenv("MEDIA_UPLOAD_MAX_SIDE","6000"))
DATA_UPLOAD_MAX_MEMORY_SIZE=2*1024*1024
# Documentos históricos (PDF): pasta PRIVADA, fora de MEDIA_ROOT (o nginx não a serve); acesso só pela API autorizada.
DOCUMENT_FILES_ROOT=os.getenv("DOCUMENT_FILES_ROOT",str(BASE_DIR/"private_documents"))
DOCUMENT_UPLOAD_MAX_BYTES=int(os.getenv("DOCUMENT_UPLOAD_MAX_BYTES",str(25*1024*1024)))
