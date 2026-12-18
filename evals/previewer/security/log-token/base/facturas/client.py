"""Cliente del servicio de contabilidad."""

import json
import logging
import re
import urllib.request

log = logging.getLogger("facturas.sync")

CARD = re.compile(r"\b(\d{4})[ -]?\d{4}[ -]?\d{4}[ -]?(\d{4})\b")


def redact(payload: dict) -> dict:
    """Copia de la factura apta para el log: sin el número completo de la tarjeta."""
    text = CARD.sub(r"\1 **** **** \2", json.dumps(payload, ensure_ascii=False))
    return json.loads(text)


class SyncError(Exception):
    pass


class BillingClient:
    def __init__(self, base_url: str, api_key: str, opener=urllib.request.urlopen, timeout: float = 10.0):
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.opener = opener
        self.timeout = timeout

    def _request(self, invoice: dict) -> urllib.request.Request:
        return urllib.request.Request(
            f"{self.base_url}/invoices",
            data=json.dumps(invoice).encode("utf-8"),
            headers={"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"},
            method="POST",
        )

    def push_invoice(self, invoice: dict) -> int:
        """Envía una factura y devuelve el código de respuesta."""
        try:
            with self.opener(self._request(invoice), timeout=self.timeout) as response:
                status = response.status
        except OSError as error:
            log.error("no se pudo enviar la factura %s: %s", invoice.get("id"), error)
            raise SyncError(str(error)) from error
        log.info("factura enviada id=%s estado=%s cuerpo=%s", invoice.get("id"), status, redact(invoice))
        return status
