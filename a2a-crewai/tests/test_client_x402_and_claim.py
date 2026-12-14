"""Unit tests for Zero-SDK /x402/claim, /s/<token> routing, x402 v2 auto-pay, and uncapped helpers."""

from __future__ import annotations

import base64
import json
import unittest
from typing import Any, Dict, List, Optional

from holosol_a2a import (
    ClaimError,
    HolosolA2AClient,
    HolosolRpcError,
    HttpResponse,
    PaymentRequiredError,
    decode_x402_header,
    default_chains,
    encode_x402_header,
)


def _b64_json(obj: Dict[str, Any]) -> str:
    return base64.b64encode(json.dumps(obj, separators=(",", ":")).encode("utf-8")).decode("ascii")


class TestClientX402AndClaim(unittest.TestCase):
    def test_claim_session_solana_and_universal_14_chain_routing(self) -> None:
        seen_requests: List[Dict[str, Any]] = []

        def transport(
            method: str, url: str, headers: Dict[str, str], body: Optional[bytes], timeout: float
        ) -> HttpResponse:
            parsed = json.loads(body.decode("utf-8")) if body else None
            seen_requests.append({"method": method, "url": url, "headers": headers, "body": parsed})

            if url == "https://holosol.xyz/x402/claim":
                return HttpResponse(
                    200,
                    {"Content-Type": "application/json", "X-Holosol-Credits-Remaining": "20000"},
                    json.dumps(
                        {
                            "token": "hs_tok_abc123",
                            "solanaUrl": "https://holosol.xyz/s/hs_tok_abc123",
                            "creditsGranted": 20000,
                            "usdCredited": 1.0,
                            "asset": "USDC",
                        }
                    ).encode(),
                )
            if "/s/hs_tok_abc123" in url:
                return HttpResponse(
                    200,
                    {
                        "Content-Type": "application/json",
                        "X-Holosol-Credits-Remaining": "19998",
                        "X-Holosol-Credits-Charged": "2",
                    },
                    json.dumps({"jsonrpc": "2.0", "id": 1, "result": "ok"}).encode(),
                )
            return HttpResponse(404, {}, b'{"error":"unexpected url"}')

        client = HolosolA2AClient(http_transport=transport)
        claim = client.claim_session("solana", "5xSigSolanaMainnetTest")
        self.assertEqual(claim.token, "hs_tok_abc123")
        self.assertEqual(claim.solana_url, "https://holosol.xyz/s/hs_tok_abc123")
        self.assertEqual(claim.url_for_chain("base"), "https://holosol.xyz/s/hs_tok_abc123/evm/base")
        self.assertEqual(
            claim.url_for_chain("robinhood"),
            "https://holosol.xyz/s/hs_tok_abc123/evm/robinhood",
        )
        self.assertEqual(len(claim.evm_urls), 13)
        self.assertEqual(client.session_token, "hs_tok_abc123")

        # Verify exact payload sent to /x402/claim for Solana
        self.assertEqual(
            seen_requests[0]["body"],
            {"chain": "solana", "txSig": "5xSigSolanaMainnetTest"},
        )

        # Verify routing across ALL 14 chains uses the plain Zero-SDK URL
        for chain in default_chains():
            resp = client.rpc_call(chain.slug, chain.free_probe_method, [])
            self.assertEqual(resp.auth_mode, "session_url")
            self.assertEqual(resp.result, "ok")
            self.assertEqual(resp.credits_remaining, 19998.0)
            expected_url = (
                "https://holosol.xyz/s/hs_tok_abc123"
                if chain.slug == "solana"
                else f"https://holosol.xyz/s/hs_tok_abc123/evm/{chain.slug}"
            )
            self.assertEqual(resp.endpoint, expected_url)

    def test_claim_session_evm_uses_tx_hash_field(self) -> None:
        captured: Dict[str, Any] = {}

        def transport(
            method: str, url: str, headers: Dict[str, str], body: Optional[bytes], timeout: float
        ) -> HttpResponse:
            captured["url"] = url
            captured["body"] = json.loads(body.decode("utf-8")) if body else None
            return HttpResponse(
                200,
                {"Content-Type": "application/json"},
                json.dumps(
                    {
                        "sessionToken": "hs_evm_4663",
                        "credits": 50000,
                        "asset": "USDG",
                    }
                ).encode(),
            )

        client = HolosolA2AClient(http_transport=transport)
        res = client.claim_session("4663", "0xdeadbeef1234")
        self.assertEqual(captured["url"], "https://holosol.xyz/x402/claim")
        self.assertEqual(captured["body"], {"chain": "robinhood", "txHash": "0xdeadbeef1234"})
        self.assertEqual(res.token, "hs_evm_4663")
        self.assertEqual(res.asset, "USDG")

    def test_claim_replay_error_raises_claim_error(self) -> None:
        def transport(
            method: str, url: str, headers: Dict[str, str], body: Optional[bytes], timeout: float
        ) -> HttpResponse:
            return HttpResponse(409, {}, b'{"error":"tx already claimed"}')

        client = HolosolA2AClient(http_transport=transport)
        with self.assertRaises(ClaimError) as ctx:
            client.claim_session("base", "0xreplayed")
        self.assertEqual(ctx.exception.status_code, 409)

    def test_bearer_auth_mode_when_plain_url_disabled(self) -> None:
        seen_headers: Dict[str, str] = {}
        seen_url: str = ""

        def transport(
            method: str, url: str, headers: Dict[str, str], body: Optional[bytes], timeout: float
        ) -> HttpResponse:
            nonlocal seen_url
            seen_url = url
            seen_headers.update(headers)
            return HttpResponse(
                200,
                {"Content-Type": "application/json"},
                b'{"jsonrpc":"2.0","id":1,"result":"0x2105"}',
            )

        client = HolosolA2AClient(
            session_token="bearer_tok_1",
            prefer_plain_session_url=False,
            http_transport=transport,
        )
        resp = client.rpc_call("base", "eth_chainId", [])
        self.assertEqual(seen_url, "https://holosol.xyz/evm/base")
        self.assertEqual(seen_headers.get("Authorization"), "Bearer bearer_tok_1")
        self.assertEqual(resp.auth_mode, "bearer")

    def test_x402_v2_402_challenge_auto_sign_and_session_capture(self) -> None:
        attempts: List[Dict[str, Any]] = []
        challenge_obj = {
            "x402Version": 2,
            "error": "PAYMENT-SIGNATURE header or funded session token required",
            "resource": {"url": "https://holosol.xyz/rpc", "mimeType": "application/json"},
            "accepts": [
                {
                    "scheme": "exact",
                    "network": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
                    "amount": "100",
                    "asset": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
                    "payTo": "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv",
                }
            ],
            "extensions": {
                "dynamicPricing": {"liveUsdPerCredit": 0.00005, "creditsRequired": 2, "feePerCallUsd": 0.0001}
            },
        }
        payment_resp_obj = {
            "txSignature": "5xSettledSig",
            "creditsCharged": 2,
            "sessionToken": "hs_reusable_999",
        }

        def transport(
            method: str, url: str, headers: Dict[str, str], body: Optional[bytes], timeout: float
        ) -> HttpResponse:
            attempts.append({"url": url, "headers": dict(headers)})
            if "PAYMENT-SIGNATURE" not in headers:
                return HttpResponse(
                    402,
                    {
                        "Content-Type": "application/json",
                        "PAYMENT-REQUIRED": _b64_json(challenge_obj),
                        "X-Holosol-Credits-Required": "2",
                        "X-Holosol-Fee-Usd": "0.000100000",
                    },
                    json.dumps(challenge_obj).encode(),
                )
            return HttpResponse(
                200,
                {
                    "Content-Type": "application/json",
                    "PAYMENT-RESPONSE": _b64_json(payment_resp_obj),
                    "X-Holosol-Credits-Charged": "2",
                },
                b'{"jsonrpc":"2.0","id":1,"result":481000123}',
            )

        signer_calls = 0

        def signer(details: Any, ctx: Dict[str, Any]) -> Dict[str, Any]:
            nonlocal signer_calls
            signer_calls += 1
            self.assertEqual(details.x402_version, 2)
            self.assertEqual(details.credits_required, 2.0)
            self.assertEqual(ctx["method"], "getSlot")
            return {"x402Version": 2, "scheme": "exact", "payload": {"tx": "signed_mock"}}

        client = HolosolA2AClient(payment_signer=signer, http_transport=transport)
        resp = client.rpc_call("solana", "getSlot", [])
        self.assertEqual(signer_calls, 1)
        self.assertEqual(len(attempts), 2)
        self.assertEqual(resp.auth_mode, "x402_v2")
        self.assertEqual(resp.result, 481000123)
        self.assertEqual(resp.payment_response, payment_resp_obj)
        self.assertEqual(resp.session_token_received, "hs_reusable_999")
        # Auto-cached reusable session token unlocks /s/<token> on subsequent calls
        self.assertEqual(client.session_token, "hs_reusable_999")
        self.assertEqual(client.resolve_rpc_url("solana"), "https://holosol.xyz/s/hs_reusable_999")

        # Verify PAYMENT-SIGNATURE header round-trip decoding
        sent_sig = attempts[1]["headers"]["PAYMENT-SIGNATURE"]
        self.assertEqual(decode_x402_header(sent_sig)["scheme"], "exact")
        self.assertEqual(encode_x402_header("raw-sig"), "raw-sig")

    def test_402_without_signer_raises_structured_payment_required_error(self) -> None:
        challenge_obj = {
            "x402Version": 2,
            "error": "PAYMENT-SIGNATURE required",
            "accepts": [{"scheme": "exact", "network": "eip155:8453", "amount": "100"}],
        }

        def transport(
            method: str, url: str, headers: Dict[str, str], body: Optional[bytes], timeout: float
        ) -> HttpResponse:
            return HttpResponse(
                402,
                {"PAYMENT-REQUIRED": _b64_json(challenge_obj), "X-Holosol-Credits-Required": "3"},
                json.dumps(challenge_obj).encode(),
            )

        client = HolosolA2AClient(http_transport=transport)
        with self.assertRaises(PaymentRequiredError) as ctx:
            client.rpc_call("base", "eth_blockNumber", [])
        details = ctx.exception.details
        self.assertEqual(details.x402_version, 2)
        self.assertEqual(details.credits_required, 3.0)
        self.assertEqual(details.zero_sdk_claim_hint["claimEndpoint"], "https://holosol.xyz/x402/claim")
        self.assertEqual(details.zero_sdk_claim_hint["examplePayload"], {"chain": "base", "txHash": "0x..."})

    def test_free_trial_headers_and_uncapped_helpers(self) -> None:
        seen_bodies: List[Any] = []

        def transport(
            method: str, url: str, headers: Dict[str, str], body: Optional[bytes], timeout: float
        ) -> HttpResponse:
            parsed = json.loads(body.decode("utf-8")) if body else None
            seen_bodies.append(parsed)
            if isinstance(parsed, list):
                return HttpResponse(
                    200,
                    {"Content-Type": "application/json"},
                    json.dumps([{"jsonrpc": "2.0", "id": item["id"], "result": i} for i, item in enumerate(parsed)]).encode(),
                )
            return HttpResponse(
                200,
                {
                    "Content-Type": "application/json",
                    "X-Holosol-Trial-Remaining": "4",
                    "X-Holosol-Auto-Chunks": "5",
                },
                json.dumps({"jsonrpc": "2.0", "id": parsed["id"], "result": ["item"]}).encode(),
            )

        client = HolosolA2AClient(http_transport=transport)

        gma = client.get_multiple_accounts(["Pubkey1", "Pubkey2"], commitment="confirmed")
        self.assertEqual(gma.trial_remaining, 4)
        self.assertEqual(gma.auto_chunks, 5)
        self.assertEqual(client.last_trial_remaining, 4)
        self.assertEqual(seen_bodies[-1]["method"], "getMultipleAccounts")

        logs = client.eth_get_logs("base", 1000000, 1025000, address="0xabc")
        self.assertEqual(logs.chain, "base")
        self.assertEqual(seen_bodies[-1]["params"][0]["fromBlock"], hex(1000000))
        self.assertEqual(seen_bodies[-1]["params"][0]["toBlock"], hex(1025000))

        batch = client.rpc_batch("solana", [("getSlot", []), ("getBlockHeight", [])])
        self.assertEqual(len(batch.result), 2)

        # Validate uncapped limit guards
        with self.assertRaises(ValueError):
            client.get_multiple_accounts(["k"] * 10001)
        with self.assertRaises(ValueError):
            client.eth_get_logs("base", 0, 500001)
        with self.assertRaises(ValueError):
            client.eth_get_logs("solana", 0, 100)
        with self.assertRaises(ValueError):
            client.get_blocks(10, 5)
        with self.assertRaises(ValueError):
            client.rpc_batch("solana", [("getSlot", [])] * 501)

    def test_jsonrpc_error_raises_holosol_rpc_error(self) -> None:
        def transport(
            method: str, url: str, headers: Dict[str, str], body: Optional[bytes], timeout: float
        ) -> HttpResponse:
            return HttpResponse(
                200,
                {"Content-Type": "application/json"},
                b'{"jsonrpc":"2.0","id":1,"error":{"code":-32601,"message":"Method not found"}}',
            )

        client = HolosolA2AClient(http_transport=transport)
        with self.assertRaises(HolosolRpcError) as ctx:
            client.rpc_call("solana", "badMethod", [])
        self.assertEqual(ctx.exception.code, -32601)

    def test_v020_defaults_lazy_402_trial_and_mainnet_fallback(self) -> None:
        import importlib
        import os
        import urllib.request
        from unittest import mock

        from holosol_a2a import (
            DEFAULT_AI_API_BASE,
            DEFAULT_SOLANA_RPC_URL,
            FALLBACK_SOLANA_RPC_URL,
            HOLOSOL_TRIAL_KEY_URL,
            __version__,
            catalog as catalog_mod,
            resolve_solana_rpc_url,
        )

        self.assertEqual(__version__, "0.1.1")
        self.assertEqual(DEFAULT_SOLANA_RPC_URL, "https://rpc.holosol.xyz")
        self.assertEqual(FALLBACK_SOLANA_RPC_URL, "https://api.mainnet-beta.solana.com")
        self.assertEqual(HOLOSOL_TRIAL_KEY_URL, "https://holosol.xyz/api/trial-key")
        self.assertEqual(DEFAULT_AI_API_BASE, "https://aichat.fyi/v1")

        with mock.patch.object(urllib.request, "urlopen", side_effect=AssertionError("network call on import")):
            importlib.reload(catalog_mod)
            with mock.patch.dict(os.environ, {}, clear=False):
                os.environ.pop("SOLANA_RPC_URL", None)
                os.environ.pop("HOLOSOL_API_KEY", None)
                self.assertEqual(resolve_solana_rpc_url(), "https://rpc.holosol.xyz")

        seen: List[str] = []

        def trial_transport(method: str, url: str, headers: Dict[str, str], body: Optional[bytes], timeout: float) -> HttpResponse:
            seen.append(url)
            if url == HOLOSOL_TRIAL_KEY_URL:
                return HttpResponse(200, {}, json.dumps({"ok": True, "trialKey": "hs_trial_a2a", "sessionUrl": "https://holosol.xyz/s/hs_trial_a2a"}).encode())
            if url == "https://holosol.xyz/s/hs_trial_a2a":
                return HttpResponse(200, {}, b'{"jsonrpc":"2.0","id":1,"result":481270901}')
            return HttpResponse(402, {}, b'{"x402Version":2,"accepts":[]}')

        c1 = HolosolA2AClient(http_transport=trial_transport)
        self.assertEqual(c1.rpc_call("solana", "getSlot", []).result, 481270901)
        self.assertEqual(seen, ["https://rpc.holosol.xyz", HOLOSOL_TRIAL_KEY_URL, "https://holosol.xyz/s/hs_trial_a2a"])

        seen_fb: List[str] = []

        def fb_transport(method: str, url: str, headers: Dict[str, str], body: Optional[bytes], timeout: float) -> HttpResponse:
            seen_fb.append(url)
            if url == HOLOSOL_TRIAL_KEY_URL:
                return HttpResponse(503, {}, b"{}")
            if url == FALLBACK_SOLANA_RPC_URL:
                return HttpResponse(200, {}, b'{"jsonrpc":"2.0","id":1,"result":481270902}')
            return HttpResponse(402, {}, b'{"x402Version":2,"accepts":[]}')

        from holosol_a2a import client as client_mod

        client_mod._reset_sticky_fallback()
        c2 = HolosolA2AClient(http_transport=fb_transport)
        self.assertEqual(c2.rpc_call("solana", "getSlot", []).result, 481270902)
        self.assertEqual(seen_fb, ["https://rpc.holosol.xyz", HOLOSOL_TRIAL_KEY_URL, FALLBACK_SOLANA_RPC_URL])
        self.assertTrue(client_mod.is_sticky_public_fallback_active())
        seen_fb.clear()
        self.assertEqual(c2.rpc_call("solana", "getSlot", []).result, 481270902)
        self.assertEqual(c2.rpc_call("solana", "getSlot", []).result, 481270902)
        self.assertEqual(seen_fb, [FALLBACK_SOLANA_RPC_URL, FALLBACK_SOLANA_RPC_URL])
        client_mod._reset_sticky_fallback()


if __name__ == "__main__":
    unittest.main()
