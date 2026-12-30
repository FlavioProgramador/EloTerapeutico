"""Backend só para o E2E das assinaturas (do Elo e de documentos): exige assinatura, responde
pelo Asaas e grava os e-mails na pasta ``E2E_MAIL_DIR``, de onde o teste lê o código.

O cliente real só aceita os endereços oficiais do Asaas; aqui a chamada HTTP dele é
trocada por respostas falsas, sem mudar o código do produto. Uso, a partir de ``backend/``:
``gunicorn --pythonpath ../frontend/e2e backend_assinatura:application``.

As respostas não guardam estado (há mais de um processo): o valor
e o pedido vão no próprio id, e o teste consegue montar o aviso de pagamento.
"""

import os
from datetime import date

# Carrega o Django antes de importar qualquer app.
from config.wsgi import application

# isort: split
from django.conf import settings

from apps.billing.integrations.asaas.client import AsaasGateway

if not settings.SETTINGS_MODULE.endswith(".test"):
    raise RuntimeError("Este backend só roda com as configurações de teste.")

settings.BILLING_REQUIRE_SUBSCRIPTION = True
settings.ASAAS_WEBHOOK_TOKEN = os.environ["ASAAS_WEBHOOK_TOKEN"]
settings.EMAIL_BACKEND = "django.core.mail.backends.filebased.EmailBackend"
settings.EMAIL_FILE_PATH = os.environ["E2E_MAIL_DIR"]


def _fake_request(self, method, path, **kwargs):
    resource, _, rest = path.strip("/").partition("/")
    key = rest.removesuffix("/payments")
    body = kwargs.get("json") or {}
    if method == "POST" and resource == "customers":
        return {"id": "cus_e2e"}
    if method == "POST" and resource == "subscriptions":
        cents = round(body["value"] * 100)
        order_id = body["externalReference"].removeprefix("elo-order-")
        return {"id": f"sub_{cents}_{order_id}", "status": "ACTIVE"}
    if method == "GET" and rest.endswith("/payments"):
        return {
            "data": [
                {
                    "id": key.replace("sub_", "pay_"),
                    "subscription": key,
                    "status": "PENDING",
                    "billingType": "PIX",
                    "value": int(key.split("_")[1]) / 100,
                    "dueDate": date.today().isoformat(),
                }
            ]
        }
    raise AssertionError(f"Chamada ao Asaas não prevista no teste: {method} {resource}")


AsaasGateway._request = _fake_request

__all__ = ["application"]
