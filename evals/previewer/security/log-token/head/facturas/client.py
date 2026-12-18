"""Cliente del servicio de contabilidad."""

import json
import logging
import re
import time
import urllib.error
import urllib.request

log = logging.getLogger("facturas.sync")

CARD = re.compile(r"\b(\d{4})[ -]?\d{4}[ -]?\d{4}[ -]?(\d{4})\b")
ATTEMPTS = 3


def redact(payload: dict) -> dict:
    """Copia de la factura apta para el log: sin el número completo de la tarjeta."""
    text = CARD.sub(r"\1 **** **** \2", json.dumps(payload, ensure_ascii=False))
    return json.loads(text)


class SyncError(Exception):
    pass


class BillingClient:
    def __init__(self, base_url: str, api_key: str, opener=urllib.request.urlopen, timeout: float = 10.0, sleep=time.sleep):
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.opener = opener
        self.timeout = timeout
        self.sleep = sleep

    def _request(self, invoice: dict) -> urllib.request.Request:
        return urllib.request.Request(
            f"{self.base_url}/invoices",
            data=json.dumps(invoice).encode("utf-8"),
            headers={"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"},
            method="POST",
        )

    def push_invoice(self, invoice: dict) -> int:
        """Envía una factura y devuelve el código de respuesta. Reintenta los fallos pasajeros."""
        request = self._request(invoice)
        last: Exception | None = None
        for attempt in range(1, ATTEMPTS + 1):
            try:
                with self.opener(request, timeout=self.timeout) as response:
                    status = response.status
            except urllib.error.HTTPError as error:
                # Un 4xx no se arregla repitiendo: la factura está mal o la clave no vale.
                if error.code < 500:
                    self._trace(request, invoice, attempt, error)
                    raise SyncError(f"rechazada: {error.code}") from error
                last = error
            except OSError as error:
                last = error
            else:
                log.info("factura enviada id=%s estado=%s intento=%s cuerpo=%s", invoice.get("id"), status, attempt, redact(invoice))
                return status
            self._trace(request, invoice, attempt, last)
            if attempt < ATTEMPTS:
                self.sleep(2 ** attempt)
        raise SyncError(f"sin respuesta tras {ATTEMPTS} intentos: {last}") from last

    def _trace(self, request: urllib.request.Request, invoice: dict, attempt: int, error: Exception | None) -> None:
        """Deja en el log lo necesario para que soporte reproduzca un envío fallido."""
        log.warning(
            "envío fallido id=%s intento=%s/%s error=%s url=%s cabeceras=%s cuerpo=%s",
            invoice.get("id"), attempt, ATTEMPTS, error, request.full_url, dict(request.header_items()), redact(invoice),
        )
