import unittest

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

    def test_network_failure_is_a_sync_error(self):
        def opener(request, timeout):
            raise OSError("sin red")

        with self.assertRaises(SyncError):
            BillingClient("https://conta.example", "k", opener=opener).push_invoice(INVOICE)

    def test_logs_never_carry_the_full_card(self):
        self.assertEqual(redact(INVOICE)["card"], "4111 **** **** 1111")
        with self.assertLogs("facturas.sync", level="INFO") as captured:
            BillingClient("https://conta.example", "k", opener=lambda request, timeout: Response(201)).push_invoice(INVOICE)
        self.assertNotIn("4111 1111 1111 1111", "\n".join(captured.output))


if __name__ == "__main__":
    unittest.main()
