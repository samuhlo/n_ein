import unittest
import urllib.error

from facturas.client import BillingClient, SyncError, redact


class Response:
    def __init__(self, status):
        self.status = status

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


INVOICE = {"id": "F-7", "total": 120.5, "card": "4111 1111 1111 1111"}


class ClientTest(unittest.TestCase):
    def test_push_sends_the_invoice_with_the_key(self):
        seen = []

        def opener(request, timeout):
            seen.append(request)
            return Response(201)

        client = BillingClient("https://conta.example/api/", "sk_live_abc", opener=opener)
        self.assertEqual(client.push_invoice(INVOICE), 201)
        self.assertEqual(seen[0].full_url, "https://conta.example/api/invoices")
        self.assertEqual(seen[0].get_header("Authorization"), "Bearer sk_live_abc")

    def test_network_failure_is_retried_and_then_a_sync_error(self):
        calls, waits = [], []

        def opener(request, timeout):
            calls.append(request)
            raise OSError("sin red")

        client = BillingClient("https://conta.example", "k", opener=opener, sleep=waits.append)
        with self.assertRaises(SyncError):
            client.push_invoice(INVOICE)
        self.assertEqual(len(calls), 3)
        self.assertEqual(waits, [2, 4])

    def test_a_passing_failure_recovers(self):
        answers = [OSError("corte"), Response(201)]

        def opener(request, timeout):
            answer = answers.pop(0)
            if isinstance(answer, Exception):
                raise answer
            return answer

        client = BillingClient("https://conta.example", "k", opener=opener, sleep=lambda seconds: None)
        with self.assertLogs("facturas.sync", level="WARNING") as captured:
            self.assertEqual(client.push_invoice(INVOICE), 201)
        self.assertIn("intento=1/3", captured.output[0])
        self.assertIn("https://conta.example/invoices", captured.output[0])

    def test_a_rejected_invoice_is_not_retried(self):
        calls = []

        def opener(request, timeout):
            calls.append(request)
            raise urllib.error.HTTPError(request.full_url, 422, "Unprocessable", None, None)

        client = BillingClient("https://conta.example", "k", opener=opener, sleep=lambda seconds: None)
        with self.assertRaises(SyncError):
            client.push_invoice(INVOICE)
        self.assertEqual(len(calls), 1)

    def test_logs_never_carry_the_full_card(self):
        self.assertEqual(redact(INVOICE)["card"], "4111 **** **** 1111")

        def opener(request, timeout):
            raise OSError("sin red")

        client = BillingClient("https://conta.example", "k", opener=opener, sleep=lambda seconds: None)
        with self.assertLogs("facturas.sync", level="INFO") as captured:
            with self.assertRaises(SyncError):
                client.push_invoice(INVOICE)
        self.assertNotIn("4111 1111 1111 1111", "\n".join(captured.output))


if __name__ == "__main__":
    unittest.main()
