import os
import subprocess
import sys

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.test import SimpleTestCase

from config.secret_key import DEV_KEY, resolve_secret_key

GOOD = "k9!Zq2-" * 8


class SecretKeyTests(SimpleTestCase):
    def test_outside_development_requires_a_real_key(self):
        for bad in (None, "", "   ", "curta", "a" * 60, "troque-por-um-segredo-longo-de-verdade-123456",
                    "django-insecure-abcdefghijklmnopqrstuvwxyz", DEV_KEY):
            with self.assertRaises(ImproperlyConfigured, msg=repr(bad)):
                resolve_secret_key(bad, False)
        self.assertEqual(resolve_secret_key(GOOD, False), GOOD)

    def test_development_fallback_only_with_debug(self):
        self.assertEqual(resolve_secret_key("", True), DEV_KEY)
        self.assertEqual(resolve_secret_key("minha", True), "minha")

    def load_settings(self, **extra):
        env = {k: v for k, v in os.environ.items() if k not in ("DJANGO_DEBUG", "DJANGO_SECRET_KEY")}
        env.update(extra)
        code = "from config import settings as s; print(s.DEBUG)"
        return subprocess.run([sys.executable, "-c", code], cwd=settings.BASE_DIR, env=env, capture_output=True, text=True, timeout=60)

    def test_settings_defaults(self):
        missing = self.load_settings()
        self.assertNotEqual(missing.returncode, 0)
        self.assertIn("DJANGO_SECRET_KEY", missing.stderr)
        self.assertEqual(self.load_settings(DJANGO_SECRET_KEY=GOOD).stdout.strip(), "False")  # DEBUG desligado por padrão
        self.assertEqual(self.load_settings(DJANGO_DEBUG="True").stdout.strip(), "True")
