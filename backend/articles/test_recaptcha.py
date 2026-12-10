"""Formulário de Contato: reCAPTCHA v3 e limitação de envios. Respostas do Google SIMULADAS; nada sai da máquina."""
import io
import json
import tempfile
from datetime import timedelta
from unittest import mock
from urllib.error import HTTPError, URLError

from django.conf import settings
from django.core.cache import caches
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from . import recaptcha
from .models import ContactMessage

URL = "/api/contact/"
FIELDS = {"name": "Visitante", "email": "visitante@example.com", "subject": "Assunto", "message": "Mensagem", "privacy_consent": True}
LOGGER = "articles.recaptcha"


def google(**changes):
    data = {"success": True, "score": 0.9, "action": "contact_submit", "hostname": "localhost", "challenge_ts": timezone.now().strftime("%Y-%m-%dT%H:%M:%SZ")}
    data.update(changes)
    return data


class ContactBase(APITestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        cache_settings = {**settings.CACHES, "ratelimit": {**settings.CACHES["ratelimit"], "LOCATION": folder.name}}
        override = override_settings(CACHES=cache_settings)
        override.enable()
        self.addCleanup(override.disable)
        caches["ratelimit"].clear()
        # rede bloqueada em todos os testes: qualquer chamada não simulada falha
        network = mock.patch.object(recaptcha, "urlopen", side_effect=AssertionError("chamada real ao Google"))
        self.urlopen = network.start()
        self.addCleanup(network.stop)
        self.token = 0

    def send(self, ip="203.0.113.7", token="novo", **changes):
        if token == "novo":
            self.token += 1
            token = f"token-{self.token}"
        payload = {**FIELDS, **changes}
        if token is not None:
            payload["recaptcha_token"] = token
        return self.client.post(URL, payload, format="json", HTTP_X_REAL_IP=ip)


@override_settings(RECAPTCHA_ENABLED=True, RECAPTCHA_SECRET_KEY="segredo-de-teste", RECAPTCHA_ALLOWED_HOSTNAMES=["localhost"], RECAPTCHA_MIN_SCORE=0.5)
class RecaptchaTests(ContactBase):
    def check(self, response_or_error, status, reason=None):
        behaviour = {"side_effect": response_or_error} if isinstance(response_or_error, BaseException) else {"return_value": response_or_error}
        with mock.patch.object(recaptcha, "_siteverify", **behaviour):
            if status == 201:
                response = self.send()
            else:
                with self.assertLogs(LOGGER, "WARNING") as logs:
                    response = self.send()
                self.assertIn(reason, logs.output[0])
                self.assertNotIn("segredo-de-teste", logs.output[0])
                self.assertNotIn("token-", logs.output[0])
                self.assertNotIn(FIELDS["email"], logs.output[0])
        self.assertEqual(response.status_code, status, response.content)
        self.assertEqual(ContactMessage.objects.count(), 1 if status == 201 else 0)
        return response

    def test_valid_submission_is_saved(self):
        self.check(google(score=0.5), 201)

    def test_low_score(self):
        response = self.check(google(score=0.3), 400, "pontuação")
        self.assertNotIn("0.3", response.content.decode())

    def test_missing_or_odd_score(self):
        self.check(google(score=None), 400, "pontuação")

    def test_invalid_token(self):
        self.check({"success": False, "error-codes": ["invalid-input-response"]}, 400, "inválido")

    def test_expired_or_duplicate_according_to_google(self):
        self.check({"success": False, "error-codes": ["timeout-or-duplicate"]}, 400, "expirado")

    def test_old_challenge_timestamp(self):
        old = (timezone.now() - timedelta(minutes=10)).strftime("%Y-%m-%dT%H:%M:%SZ")
        self.check(google(challenge_ts=old), 400, "validade")

    def test_wrong_hostname(self):
        self.check(google(hostname="localhost.invasor.example"), 400, "hostname")

    def test_wrong_action(self):
        self.check(google(action="login"), 400, "ação")

    def test_success_with_error_codes_is_refused(self):
        self.check(google(**{"error-codes": ["bad-request"]}), 400, "inválido")

    def test_timeout(self):
        self.check(TimeoutError(), 503, "indisponível")

    def test_provider_down(self):
        self.check(URLError("sem rede"), 503, "indisponível")

    def test_provider_http_error(self):
        self.check(HTTPError(recaptcha.VERIFY_URL, 500, "erro", {}, None), 503, "indisponível")

    def test_unreadable_answer(self):
        self.check(json.JSONDecodeError("x", "<html>", 0), 503, "indisponível")

    def test_over_quota_fail_open_is_refused(self):
        self.check(google(**{"error-codes": ["Over free quota."]}), 503, "cota")

    def test_over_quota_message_in_any_field_is_refused(self):
        self.check(google(warning="Over free quota."), 503, "cota")

    def test_secret_refused_by_google(self):
        self.check({"success": False, "error-codes": ["invalid-input-secret"]}, 503, "chave secreta")

    def test_missing_token_never_calls_google(self):
        for token in (None, "", "   ", "x" * 5000, ["lista"]):
            caches["ratelimit"].clear()
            with self.assertLogs(LOGGER, "WARNING"):
                self.assertEqual(self.send(token=token).status_code, 400)
        self.urlopen.assert_not_called()
        self.assertEqual(ContactMessage.objects.count(), 0)

    def test_client_score_is_ignored(self):
        with mock.patch.object(recaptcha, "_siteverify", return_value=google(score=0.1)), self.assertLogs(LOGGER, "WARNING"):
            self.assertEqual(self.send(score=0.9, success=True).status_code, 400)

    def test_token_cannot_be_replayed(self):
        with mock.patch.object(recaptcha, "_siteverify", return_value=google()) as verify:
            self.assertEqual(self.send(token="mesmo").status_code, 201)
            with self.assertLogs(LOGGER, "WARNING"):
                self.assertEqual(self.send(token="mesmo").status_code, 400)
        self.assertEqual(verify.call_count, 1)
        self.assertEqual(ContactMessage.objects.count(), 1)

    def test_invalid_fields_never_call_google(self):
        self.assertEqual(self.send(email="sem-arroba").status_code, 400)
        self.assertEqual(self.send(message="   ").status_code, 400)
        self.urlopen.assert_not_called()

    def test_missing_credential_or_hostnames_fail_closed(self):
        for change in ({"RECAPTCHA_SECRET_KEY": ""}, {"RECAPTCHA_ALLOWED_HOSTNAMES": []}):
            with override_settings(**change), self.assertLogs(LOGGER, "WARNING"):
                self.assertEqual(self.send().status_code, 503)
        self.urlopen.assert_not_called()
        self.assertEqual(ContactMessage.objects.count(), 0)

    def test_request_sent_to_google_has_only_secret_and_token(self):
        self.urlopen.side_effect = None
        self.urlopen.return_value = io.BytesIO(json.dumps(google()).encode())
        self.assertEqual(self.send(token="abc").status_code, 201)
        args, kwargs = self.urlopen.call_args
        self.assertEqual(args[0], "https://www.google.com/recaptcha/api/siteverify")
        self.assertEqual(kwargs["data"], b"secret=segredo-de-teste&response=abc")
        self.assertEqual(kwargs["timeout"], settings.RECAPTCHA_TIMEOUT)


class ContactRateLimitTests(ContactBase):
    def test_burst_limit_per_address(self):
        statuses = [self.send(token=None).status_code for _ in range(6)]
        self.assertEqual(statuses, [201] * 5 + [429])
        self.assertEqual(self.send(token=None, ip="198.51.100.20").status_code, 201)

    def test_forwarded_header_does_not_escape_the_limit(self):
        for index in range(5):
            self.client.post(URL, FIELDS, format="json", HTTP_X_REAL_IP="203.0.113.7", HTTP_X_FORWARDED_FOR=f"10.0.0.{index}")
        response = self.client.post(URL, FIELDS, format="json", HTTP_X_REAL_IP="203.0.113.7", HTTP_X_FORWARDED_FOR="10.0.0.99")
        self.assertEqual(response.status_code, 429)

    @override_settings(RECAPTCHA_ENABLED=True, RECAPTCHA_SECRET_KEY="segredo-de-teste", RECAPTCHA_ALLOWED_HOSTNAMES=["localhost"])
    def test_blocked_requests_never_reach_google(self):
        with mock.patch.object(recaptcha, "_siteverify", return_value=google()) as verify:
            for _ in range(8):
                self.send()
        self.assertEqual(verify.call_count, 5)

    @override_settings(RECAPTCHA_ENABLED=False)
    def test_disabled_keeps_current_behaviour(self):
        self.assertEqual(self.send(token=None).status_code, 201)
        self.urlopen.assert_not_called()
