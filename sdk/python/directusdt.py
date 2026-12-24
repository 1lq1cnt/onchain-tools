"""DirectUSDT minimal Python SDK (zero dependencies, stdlib urllib only).
Works cleanly with aiogram 3, python-telegram-bot, FastAPI, Flask, and cron jobs.
"""
import hashlib
import hmac
import json
import urllib.request


class DirectUSDT:
    def __init__(self, api_key: str, base_url: str):
        self.api_key = api_key
        self.base_url = base_url.rstrip("/")

    def _req(self, method: str, path: str, body: dict | None = None) -> dict:
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(
            f"{self.base_url}{path}",
            data=data,
            headers={
                "Authorization": f"Bearer {self.api_key}",
                "Content-Type": "application/json",
            },
            method=method,
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def create_invoice(
        self,
        amount_usdt: float,
        order_id: str = "",
        title: str = "Order Payment",
        return_url: str = "",
    ) -> dict:
        return self._req(
            "POST",
            "/v1/invoices",
            {
                "amountUsdt": amount_usdt,
                "orderId": order_id,
                "title": title,
                "returnUrl": return_url,
            },
        )

    def get_invoice(self, invoice_id: str) -> dict:
        return self._req("GET", f"/v1/invoices/{invoice_id}")

    def verify_invoice(self, invoice_id: str) -> dict:
        return self._req("POST", f"/v1/invoices/{invoice_id}/verify", {})


def verify_webhook_signature(secret: str, header_value: str, raw_body: bytes) -> bool:
    """Verify X-DirectUSDT-Signature: t=<unix>,v1=<hmac_sha256_hex>."""
    parts = dict(item.split("=", 1) for item in header_value.split(",") if "=" in item)
    ts = parts.get("t")
    sig = parts.get("v1")
    if not ts or not sig:
        return False
    signed_payload = f"{ts}.".encode("utf-8") + raw_body
    expected = hmac.new(secret.encode("utf-8"), signed_payload, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, sig)
