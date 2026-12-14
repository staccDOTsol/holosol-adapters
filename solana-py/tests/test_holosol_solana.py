"""Unit tests for holosol-solana (sync + async, 10k gMA, x402 v2, Zero-SDK /x402/claim, 14 chains)."""

from __future__ import annotations

import json
import unittest
from types import SimpleNamespace
from typing import Any, Dict, List

import httpx

from holosol_solana import (
    HAS_SOLDERS,
    HEADER_HOLOSOL_SESSION,
    HEADER_PAYMENT_REQUIRED,
    HEADER_PAYMENT_RESPONSE,
    HEADER_PAYMENT_SIGNATURE,
    HOLOSOL_CHAINS,
    HOLOSOL_EVM_CHAINS,
    HOLOSOL_MAX_GET_MULTIPLE_ACCOUNTS,
    SOLANA_MAINNET_CAIP2,
    USDC_SOLANA_MINT,
    WSOL_MINT,
    AsyncHolosolSolanaClient,
    HolosolClaimClient,
    HolosolPaymentRequiredError,
    HolosolRpcError,
    HolosolSolanaClient,
    RawHttpResponse,
    RpcResponse,
    StdlibHolosolTransport,
    async_claim_session,
    attach_to_solana_client,
    build_all_session_urls,
    build_payment_payload,
    claim_session,
    decode_base64_json,
    encode_base64_json,
    get_rpc_url,
    get_session_url,
    redact_secrets,
    resolve_chain,
    select_payment_rail,
)

if HAS_SOLDERS:
    from solders.commitment_config import CommitmentLevel
    from solders.pubkey import Pubkey
    from solders.rpc.requests import GetSlot
    from solders.rpc.responses import (
        GetBlocksResp,
        GetHealthResp,
        GetMultipleAccountsResp,
        GetSignatureStatusesResp,
        GetSlotResp,
        SendTransactionResp,
    )
    from solders.signature import Signature


def _sample_402_payload(url: str = "https://holosol.xyz/rpc") -> Dict[str, Any]:
    return {
        "x402Version": 2,
        "resource": {
            "url": url,
            "serviceName": "Holosol x402 SuperRPC",
            "mimeType": "application/json",
        },
        "accepts": [
            {
                "scheme": "exact",
                "network": SOLANA_MAINNET_CAIP2,
                "amount": "100",
                "asset": USDC_SOLANA_MINT,
                "payTo": "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv",
                "maxTimeoutSeconds": 60,
                "extra": {
                    "facilitator": "https://facilitator.payai.network",
                    "feePayer": "CjNFTjvBhbJJd2B5ePPMHRLx1ELZpa8dwQgGL727eKww",
                    "symbol": "USDC",
                    "decimals": 6,
                },
            },
            {
                "scheme": "exact",
                "network": SOLANA_MAINNET_CAIP2,
                "amount": "500000",
                "asset": WSOL_MINT,
                "payTo": "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv",
                "maxTimeoutSeconds": 60,
                "extra": {
                    "facilitator": "holosol-native",
                    "symbol": "SOL",
                    "decimals": 9,
                },
            },
            {
                "scheme": "exact",
                "network": "eip155:8453",
                "amount": "100",
                "asset": "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
                "payTo": "0x8A193833B5a78DB53E70e3a4a4f9bbb5975F3FC1",
                "maxTimeoutSeconds": 60,
                "extra": {
                    "facilitator": "https://facilitator.payai.network",
                    "symbol": "USDC",
                    "decimals": 6,
                },
            },
            {
                "scheme": "exact",
                "network": "eip155:99901",
                "amount": "10000000000000000",
                "asset": "0xF761f24d99Df4717DE6ba8d5543b39440a6B726b",
                "payTo": "0x8A193833B5a78DB53E70e3a4a4f9bbb5975F3FC1",
                "maxTimeoutSeconds": 120,
                "extra": {
                    "facilitator": "holosol-native",
                    "symbol": "NOFLOWERS",
                    "decimals": 18,
                },
            },
        ],
        "extensions": {
            "bazaar": {
                "info": {"input": {"type": "http", "method": "POST"}},
                "schema": {"type": "object"},
            }
        },
    }


def _make_account(lamports: int) -> Dict[str, Any]:
    return {
        "lamports": lamports,
        "owner": "11111111111111111111111111111111",
        "data": ["", "base64"],
        "executable": False,
        "rentEpoch": 0,
        "space": 0,
    }


class TestChainsAndSecrets(unittest.TestCase):
    def test_all_14_chains_and_aliases(self) -> None:
        self.assertEqual(len(HOLOSOL_CHAINS), 14)
        self.assertEqual(len(HOLOSOL_EVM_CHAINS), 13)
        self.assertEqual(resolve_chain("sol").slug, "solana")
        self.assertEqual(resolve_chain(4663).slug, "robinhood")
        self.assertEqual(resolve_chain("0x1237").slug, "robinhood")
        self.assertEqual(resolve_chain("8453").slug, "base")
        self.assertEqual(resolve_chain("eth").slug, "ethereum")
        self.assertEqual(resolve_chain("eip155:99901").slug, "elysium")

        self.assertEqual(get_rpc_url("solana"), "https://rpc.holosol.xyz")
        self.assertEqual(get_rpc_url("robinhood"), "https://holosol.xyz/evm/robinhood")
        self.assertEqual(get_session_url("hk_demo_tok123", "solana"), "https://holosol.xyz/s/hk_demo_tok123")
        self.assertEqual(
            get_session_url("hk_demo_tok123", 4663),
            "https://holosol.xyz/s/hk_demo_tok123/evm/robinhood",
        )

        all_urls = build_all_session_urls("hk_demo_tok123")
        self.assertEqual(len(all_urls), 14)
        self.assertEqual(all_urls["solana"], "https://holosol.xyz/s/hk_demo_tok123")
        self.assertEqual(all_urls["base"], "https://holosol.xyz/s/hk_demo_tok123/evm/base")

        with self.assertRaises(ValueError):
            resolve_chain("nonexistent-chain")

    def test_rail_selection_and_secret_redaction(self) -> None:
        req = _sample_402_payload()

        payai = select_payment_rail(req, network="solana", asset="usdc", facilitator="payai")
        self.assertEqual(payai.facilitator_id, "payai")
        self.assertTrue(payai.include_memo)
        self.assertTrue(payai.zero_sol_gas)

        kobaru = select_payment_rail(req, network="solana", asset="usdc", facilitator="kobaru")
        self.assertEqual(kobaru.facilitator_id, "kobaru")
        self.assertFalse(kobaru.include_memo)
        self.assertEqual(kobaru.fee_payer, "DGPxUsg8CXEAaniz7Qo5jXJpn5oGGBtWKQGcF2Z9XjKi")

        sol = select_payment_rail(req, network="solana", asset="sol")
        self.assertEqual(sol.facilitator_id, "holosol-native")
        self.assertEqual(sol.decimals, 9)

        base_usdc = select_payment_rail(req, network="base", asset="usdc")
        self.assertEqual(base_usdc.network, "eip155:8453")

        ely = select_payment_rail(req, network="elysium", asset="noflowers")
        self.assertEqual(ely.network, "eip155:99901")
        self.assertEqual(ely.decimals, 18)

        leaked = "url=https://holosol.xyz/s/hk_secret999999/evm/base Bearer abcdefgh12345678"
        redacted = redact_secrets(leaked)
        self.assertNotIn("hk_secret999999", redacted)
        self.assertNotIn("abcdefgh12345678", redacted)
        self.assertIn("/s/[REDACTED]/evm/base", redacted)


class TestZeroSdkClaim(unittest.TestCase):
    def test_sync_claim_solana_and_evm_and_from_claim(self) -> None:
        seen_bodies: List[Dict[str, Any]] = []
        seen_urls: List[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            seen_urls.append(str(request.url))
            body = json.loads(request.content.decode("utf-8"))
            if request.url.path == "/x402/claim":
                seen_bodies.append(body)
                return httpx.Response(
                    200,
                    json={
                        "sessionToken": "hk_claimed_session_9999",
                        "chain": body["chain"],
                        "credits": 20000,
                        "usdValue": 1.0,
                        "asset": "USDC",
                        "solanaUrl": "https://holosol.xyz/s/hk_claimed_session_9999",
                    },
                )
            if request.url.path == "/s/hk_claimed_session_9999":
                return httpx.Response(
                    200,
                    headers={"X-Holosol-Credits-Remaining": "19998", "X-Holosol-Credits-Charged": "2"},
                    json={"jsonrpc": "2.0", "id": body["id"], "result": 481000123},
                )
            if request.url.path == "/s/hk_claimed_session_9999/evm/robinhood":
                return httpx.Response(
                    200,
                    headers={"X-Holosol-Credits-Remaining": "19998"},
                    json={"jsonrpc": "2.0", "id": body["id"], "result": "0x1237"},
                )
            return httpx.Response(404, json={"error": "Not Found"})

        mock = httpx.MockTransport(handler)
        claimed_sol = claim_session("solana", "5xSigDemo111", transport=mock)
        self.assertEqual(seen_bodies[0], {"chain": "solana", "txSig": "5xSigDemo111"})
        self.assertEqual(claimed_sol.solana_url, "https://holosol.xyz/s/hk_claimed_session_9999")
        self.assertEqual(claimed_sol.url_for(4663), "https://holosol.xyz/s/hk_claimed_session_9999/evm/robinhood")
        self.assertEqual(len(claimed_sol.all_urls), 14)
        self.assertNotIn("hk_claimed_session_9999", repr(claimed_sol))

        claimed_evm = HolosolClaimClient(sync_transport=mock).claim(4663, "0xdeadbeef")
        self.assertEqual(seen_bodies[1], {"chain": "robinhood", "txHash": "0xdeadbeef"})
        self.assertEqual(claimed_evm.chain, "robinhood")

        with HolosolSolanaClient.from_claim(
            "solana",
            "5xSigDemo222",
            claim_transport=mock,
            transport=mock,
        ) as client:
            self.assertNotIn("hk_claimed_session_9999", repr(client))
            slot_resp = client.get_slot()
            self.assertEqual(slot_resp.value, 481000123)
            self.assertEqual(client.last_telemetry.credits_remaining, 19998.0)

            rh_chain_id = client.call_evm(4663, "eth_chainId")
            self.assertEqual(rh_chain_id, "0x1237")
            self.assertIn("https://holosol.xyz/s/hk_claimed_session_9999", seen_urls)
            self.assertIn("https://holosol.xyz/s/hk_claimed_session_9999/evm/robinhood", seen_urls)


class TestSyncClientX402AndUncapped(unittest.TestCase):
    def test_x402_v2_auto_pay_session_caching_and_refresh(self) -> None:
        calls: List[Dict[str, Any]] = []
        paid_count = 0
        session_expired = False

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal session_expired
            body = json.loads(request.content.decode("utf-8"))
            calls.append({"url": str(request.url), "headers": dict(request.headers), "method": body["method"]})

            if body["method"] == "getHealth":
                return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "result": "ok"})

            # Zero-SDK session URL path
            if request.url.path == "/s/hk_live_session_1":
                if not session_expired:
                    return httpx.Response(
                        200,
                        headers={"X-Holosol-Credits-Remaining": "500"},
                        json={"jsonrpc": "2.0", "id": body["id"], "result": 481000002},
                    )
                # Simulate expired session returning 402
                return httpx.Response(
                    402,
                    headers={HEADER_PAYMENT_REQUIRED: encode_base64_json(_sample_402_payload())},
                    json=_sample_402_payload(),
                )

            if request.url.path == "/s/hk_live_session_2":
                return httpx.Response(
                    200,
                    headers={"X-Holosol-Credits-Remaining": "998"},
                    json={"jsonrpc": "2.0", "id": body["id"], "result": 481000004},
                )

            sig_hdr = request.headers.get(HEADER_PAYMENT_SIGNATURE)
            if sig_hdr:
                decoded = decode_base64_json(sig_hdr)
                self.assertEqual(decoded["x402Version"], 2)
                self.assertIn("bazaar", decoded["extensions"])
                self.assertIn("resource", decoded)
                new_tok = "hk_live_session_2" if session_expired else "hk_live_session_1"
                pay_resp = encode_base64_json({"success": True, "txSig": "5demoTx", "sessionToken": new_tok})
                return httpx.Response(
                    200,
                    headers={
                        HEADER_PAYMENT_RESPONSE: pay_resp,
                        "X-Holosol-Credits-Charged": "2",
                        "X-Holosol-Fee-Usd": "0.000100",
                    },
                    json={"jsonrpc": "2.0", "id": body["id"], "result": 481000003 if session_expired else 481000001},
                )

            return httpx.Response(
                402,
                headers={HEADER_PAYMENT_REQUIRED: encode_base64_json(_sample_402_payload())},
                json=_sample_402_payload(),
            )

        def pay_handler(required: Dict[str, Any], selected: Any) -> Dict[str, Any]:
            nonlocal paid_count
            paid_count += 1
            return build_payment_payload(required, selected, "BASE64_SIGNED_SOLANA_V0_TX")

        with HolosolSolanaClient(
            transport=httpx.MockTransport(handler),
            pay_handler=pay_handler,
            facilitator="payai",
            use_session_url=True,
        ) as client:
            self.assertTrue(client.is_connected())
            # 1st paid call -> 402 -> pays -> receives hk_live_session_1
            r1 = client.get_slot()
            self.assertEqual(r1.value, 481000001)
            self.assertEqual(paid_count, 1)
            self.assertTrue(client.has_session_token)
            if HAS_SOLDERS:
                self.assertIsInstance(r1, GetSlotResp)

            # 2nd call -> automatically routes to /s/hk_live_session_1 with 0 extra payments
            r2 = client.get_slot()
            self.assertEqual(r2.value, 481000002)
            self.assertEqual(paid_count, 1)
            self.assertEqual(calls[-1]["url"], "https://holosol.xyz/s/hk_live_session_1")

            # Expire session -> 402 -> strips stale /s/ -> re-pays on /rpc -> gets hk_live_session_2
            session_expired = True
            r3 = client.get_slot()
            self.assertEqual(r3.value, 481000003)
            self.assertEqual(paid_count, 2)
            self.assertEqual(calls[-1]["url"], "https://rpc.holosol.xyz")

            # Subsequent call uses refreshed session hk_live_session_2
            r4 = client.get_slot()
            self.assertEqual(r4.value, 481000004)
            self.assertEqual(paid_count, 2)
            self.assertEqual(calls[-1]["url"], "https://holosol.xyz/s/hk_live_session_2")

    def test_10k_get_multiple_accounts_single_request_and_overflow_merge(self) -> None:
        observed_sizes: List[int] = []

        def handler(request: httpx.Request) -> httpx.Response:
            body = json.loads(request.content.decode("utf-8"))
            self.assertEqual(body["method"], "getMultipleAccounts")
            keys = body["params"][0]
            observed_sizes.append(len(keys))
            # Encode deterministic lamports from index tag or sequence position
            values = [
                None if i % 1000 == 0 else _make_account(10_000 + i)
                for i in range(len(keys))
            ]
            return httpx.Response(
                200,
                headers={"X-Holosol-Auto-Chunks": str((len(keys) + 99) // 100)},
                json={
                    "jsonrpc": "2.0",
                    "id": body["id"],
                    "result": {"context": {"slot": 500_000 + len(observed_sizes)}, "value": values},
                },
            )

        base_pk = Pubkey.from_string("11111111111111111111111111111111") if HAS_SOLDERS else "11111111111111111111111111111111"
        ten_k_keys = [base_pk] * HOLOSOL_MAX_GET_MULTIPLE_ACCOUNTS

        with HolosolSolanaClient(transport=httpx.MockTransport(handler)) as client:
            # 10,000 keys MUST go in ONE single Holosol RPC request!
            resp_10k = client.get_multiple_accounts(
                ten_k_keys,
                commitment=CommitmentLevel.Confirmed if HAS_SOLDERS else "confirmed",
            )
            self.assertEqual(observed_sizes, [10_000])
            self.assertEqual(len(resp_10k.value), 10_000)
            self.assertIsNone(resp_10k.value[0])
            self.assertEqual(resp_10k.value[1].lamports, 10_001)
            self.assertEqual(resp_10k.value[9999].lamports, 19_999)
            self.assertEqual(client.last_telemetry.auto_chunks, 100)
            if HAS_SOLDERS:
                self.assertIsInstance(resp_10k, GetMultipleAccountsResp)

            # 10,250 keys automatically split into [10_000, 250] and merge in exact order!
            observed_sizes.clear()
            overflow_keys = [base_pk] * 10_250
            resp_overflow = client.get_multiple_accounts(overflow_keys)
            self.assertEqual(observed_sizes, [10_000, 250])
            self.assertEqual(len(resp_overflow.value), 10_250)
            self.assertIsNone(resp_overflow.value[0])
            self.assertIsNone(resp_overflow.value[10_000])
            self.assertEqual(resp_overflow.value[10_249].lamports, 10_249)

            # Empty input makes 0 HTTP requests
            observed_sizes.clear()
            empty = client.get_multiple_accounts([])
            self.assertEqual(observed_sizes, [])
            self.assertEqual(len(empty.value), 0)

    def test_uncapped_methods_batch_solders_requests_and_fallback_mode(self) -> None:
        sig_str = str(Signature.default()) if HAS_SOLDERS else ("1" * 64)

        def handler(request: httpx.Request) -> httpx.Response:
            body = json.loads(request.content.decode("utf-8"))
            if isinstance(body, list):
                return httpx.Response(
                    200,
                    json=[{"jsonrpc": "2.0", "id": item["id"], "result": idx + 1} for idx, item in enumerate(body)],
                )
            method = body["method"]
            if method == "getSignatureStatuses":
                n = len(body["params"][0])
                return httpx.Response(
                    200,
                    json={"jsonrpc": "2.0", "id": body["id"], "result": {"context": {"slot": 42}, "value": [None] * n}},
                )
            if method == "getSignaturesForAddress":
                self.assertEqual(body["params"][1]["limit"], 10_000)
                return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "result": []})
            if method == "getBlocks":
                self.assertEqual(body["params"][1] - body["params"][0], 5_000_000)
                return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "result": [100, 101]})
            if method == "sendTransaction":
                return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "result": sig_str})
            if method == "getSlot":
                return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "result": 777})
            return httpx.Response(400, json={"jsonrpc": "2.0", "id": body["id"], "error": {"code": -32601, "message": "Method not found"}})

        with HolosolSolanaClient(transport=httpx.MockTransport(handler)) as client:
            gss = client.get_signature_statuses([sig_str] * 10_000, search_transaction_history=True)
            self.assertEqual(len(gss.value), 10_000)
            if HAS_SOLDERS:
                self.assertIsInstance(gss, GetSignatureStatusesResp)

            gsfa = client.get_signatures_for_address("11111111111111111111111111111111", limit=10_000)
            self.assertEqual(gsfa.value, [])

            blocks = client.get_blocks(100, 5_000_100)
            self.assertEqual(blocks.value, [100, 101])
            if HAS_SOLDERS:
                self.assertIsInstance(blocks, GetBlocksResp)

            sent = client.send_raw_transaction(b"\x01\x02\x03")
            self.assertEqual(str(sent.value), sig_str)
            if HAS_SOLDERS:
                self.assertIsInstance(sent, SendTransactionResp)

            batch_res = client.batch([("getSlot", None)] * 500)
            self.assertEqual(len(batch_res), 500)
            self.assertEqual(batch_res[0], 1)
            self.assertEqual(batch_res[-1], 500)

            with self.assertRaises(ValueError):
                client.batch([("getSlot", None)] * 501)
            with self.assertRaises(ValueError):
                client.get_blocks(0, 5_000_001)
            with self.assertRaises(ValueError):
                client.get_signatures_for_address("11111111111111111111111111111111", limit=10_001)

            if HAS_SOLDERS:
                made = client.make_request(GetSlot(), parser=GetSlotResp)
                self.assertEqual(made.value, 777)

        # Fallback parse_solders=False mode returns lightweight RpcResponse
        with HolosolSolanaClient(transport=httpx.MockTransport(handler), parse_solders=False) as raw_client:
            r = raw_client.get_slot()
            self.assertIsInstance(r, RpcResponse)
            self.assertEqual(r.value, 777)

    def test_simulate_only_402_and_no_handler_error(self) -> None:
        quoted: List[Any] = []

        def handler(request: httpx.Request) -> httpx.Response:
            return httpx.Response(
                402,
                headers={HEADER_PAYMENT_REQUIRED: encode_base64_json(_sample_402_payload())},
                json=_sample_402_payload(),
            )

        with HolosolSolanaClient(
            transport=httpx.MockTransport(handler),
            simulate_only=True,
            on_quote=lambda sel, req: quoted.append((sel, req)),
        ) as client:
            with self.assertRaises(HolosolPaymentRequiredError) as ctx:
                client.get_slot()
            self.assertEqual(len(quoted), 1)
            self.assertEqual(quoted[0][0].amount_atomic, 100)
            self.assertIn("/x402/claim", str(ctx.exception))

    def test_stdlib_transport_zero_deps_and_attach_helper(self) -> None:
        calls: List[str] = []

        def fake_sender(url: str, headers: Dict[str, str], body: bytes, timeout: float) -> RawHttpResponse:
            calls.append(url)
            req = json.loads(body.decode("utf-8"))
            if HEADER_PAYMENT_SIGNATURE not in headers and "/s/" not in url:
                return RawHttpResponse(
                    status_code=402,
                    headers={HEADER_PAYMENT_REQUIRED: encode_base64_json(_sample_402_payload())},
                    content=json.dumps(_sample_402_payload()).encode("utf-8"),
                )
            return RawHttpResponse(
                status_code=200,
                headers={
                    HEADER_HOLOSOL_SESSION: "hk_stdlib_tok_777",
                    "X-Holosol-Trial-Remaining": "4",
                },
                content=json.dumps({"jsonrpc": "2.0", "id": req["id"], "result": 999}).encode("utf-8"),
            )

        stdlib_tr = StdlibHolosolTransport(
            sender=fake_sender,
            pay_handler=lambda req, sel: build_payment_payload(req, sel, "SIGNED_TX"),
            use_session_url=True,
        )
        with HolosolSolanaClient(transport=stdlib_tr, use_stdlib=True, parse_solders=False) as client:
            self.assertEqual(client.get_slot().value, 999)
            self.assertEqual(client.last_telemetry.trial_remaining, 4)
            self.assertEqual(client.get_slot().value, 999)
            self.assertEqual(calls, ["https://rpc.holosol.xyz", "https://rpc.holosol.xyz", "https://holosol.xyz/s/hk_stdlib_tok_777"])

        # Test attach_to_solana_client on a mock solana-py Client shape
        fake_solana_client = SimpleNamespace(_provider=SimpleNamespace(session=httpx.Client()))
        attached = attach_to_solana_client(
            fake_solana_client,
            session_token="hk_attach_tok_123",
            use_session_url=True,
            inner_transport=httpx.MockTransport(
                lambda req: httpx.Response(
                    200,
                    json={"jsonrpc": "2.0", "id": 1, "result": str(req.url)},
                )
            ),
        )
        self.assertTrue(attached.has_session_token)
        resp = fake_solana_client._provider.session.post("https://holosol.xyz/rpc", json={"jsonrpc": "2.0", "id": 1, "method": "getSlot"})
        self.assertEqual(resp.json()["result"], "https://holosol.xyz/s/hk_attach_tok_123")
        fake_solana_client._provider.session.close()


class TestAsyncClient(unittest.IsolatedAsyncioTestCase):
    async def test_async_x402_claim_10k_gma_and_13_evm_chains(self) -> None:
        paid = 0
        seen_paths: List[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            nonlocal paid
            seen_paths.append(request.url.path)
            body = json.loads(request.content.decode("utf-8"))
            if request.url.path == "/x402/claim":
                return httpx.Response(
                    200,
                    json={
                        "sessionToken": "hk_async_tok_888",
                        "chain": body["chain"],
                        "credits": 50000,
                        "usdValue": 2.5,
                        "asset": "SOL",
                    },
                )
            if request.url.path.startswith("/s/hk_async_tok_888/evm/"):
                slug = request.url.path.rsplit("/", 1)[-1]
                return httpx.Response(
                    200,
                    json={"jsonrpc": "2.0", "id": body["id"], "result": HOLOSOL_EVM_CHAINS[slug].chain_id_hex},
                )
            if request.url.path == "/s/hk_async_tok_888":
                if body["method"] == "getMultipleAccounts":
                    keys = body["params"][0]
                    return httpx.Response(
                        200,
                        json={
                            "jsonrpc": "2.0",
                            "id": body["id"],
                            "result": {
                                "context": {"slot": 600_000},
                                "value": [_make_account(500 + i) for i in range(len(keys))],
                            },
                        },
                    )
                return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "result": "ok"})

            # x402 v2 path on /rpc
            if HEADER_PAYMENT_SIGNATURE in request.headers:
                paid += 1
                pay_resp = encode_base64_json({"success": True, "sessionToken": "hk_async_x402_tok"})
                return httpx.Response(
                    200,
                    headers={HEADER_PAYMENT_RESPONSE: pay_resp},
                    json={"jsonrpc": "2.0", "id": body["id"], "result": 123456},
                )
            if request.url.path == "/s/hk_async_x402_tok":
                return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "result": 123457})
            return httpx.Response(
                402,
                headers={HEADER_PAYMENT_REQUIRED: encode_base64_json(_sample_402_payload())},
                json=_sample_402_payload(),
            )

        mock = httpx.MockTransport(handler)

        # 1. Async x402 v2 auto-pay + cached session URL
        async def async_pay(required: Dict[str, Any], selected: Any) -> Dict[str, Any]:
            return build_payment_payload(required, selected, "ASYNC_SIGNED_TX")

        async with AsyncHolosolSolanaClient(transport=mock, pay_handler=async_pay) as x402_client:
            s1 = await x402_client.get_slot()
            s2 = await x402_client.get_slot()
            self.assertEqual(s1.value, 123456)
            self.assertEqual(s2.value, 123457)
            self.assertEqual(paid, 1)

        # 2. Async Zero-SDK /x402/claim + 10k gMA + all 13 EVM chains
        claimed = await async_claim_session("solana", "5asyncSig", transport=mock)
        self.assertEqual(claimed.solana_url, "https://holosol.xyz/s/hk_async_tok_888")

        async with await AsyncHolosolSolanaClient.from_claim(
            "solana",
            "5asyncSig",
            claim_transport=mock,
            transport=mock,
        ) as client:
            health = await client.get_health()
            self.assertEqual(health.value, "ok")
            if HAS_SOLDERS:
                self.assertIsInstance(health, GetHealthResp)

            keys = ["11111111111111111111111111111111"] * 10_000
            gma = await client.get_multiple_accounts(keys)
            self.assertEqual(len(gma.value), 10_000)
            self.assertEqual(gma.value[0].lamports, 500)
            self.assertEqual(gma.value[9999].lamports, 10_499)

            # Verify >10k concurrent chunk merge preserves exact order
            gma_big = await client.get_multiple_accounts(["11111111111111111111111111111111"] * 10_150)
            self.assertEqual(len(gma_big.value), 10_150)
            self.assertEqual(gma_big.value[10_000].lamports, 500)
            self.assertEqual(gma_big.value[10_149].lamports, 649)

            # Verify all 13 EVM chains over Zero-SDK /s/<token>/evm/<chain>
            for slug, spec in HOLOSOL_EVM_CHAINS.items():
                cid = await client.call_evm(slug, "eth_chainId")
                self.assertEqual(cid, spec.chain_id_hex)

    async def test_async_header_session_mode_402_body_fallback_and_stdlib(self) -> None:
        seen_auth: List[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            body = json.loads(request.content.decode("utf-8"))
            if request.headers.get(HEADER_HOLOSOL_SESSION) == "hk_hdr_only_555":
                seen_auth.append(request.headers.get("authorization", ""))
                return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "result": 4242})
            if HEADER_PAYMENT_SIGNATURE in request.headers:
                return httpx.Response(
                    200,
                    headers={HEADER_HOLOSOL_SESSION: "hk_hdr_only_555"},
                    json={"jsonrpc": "2.0", "id": body["id"], "result": 4241},
                )
            # 402 with JSON body ONLY (no PAYMENT-REQUIRED header) to verify fallback parser
            return httpx.Response(402, json=_sample_402_payload())

        async with AsyncHolosolSolanaClient(
            transport=httpx.MockTransport(handler),
            pay_handler=lambda req, sel: build_payment_payload(req, sel, "TX_BODY_FALLBACK"),
            use_session_url=False,
        ) as client:
            r1 = await client.get_slot()
            r2 = await client.get_slot()
            self.assertEqual(r1.value, 4241)
            self.assertEqual(r2.value, 4242)
            self.assertEqual(seen_auth, ["Bearer hk_hdr_only_555"])

        # Async attach_to_solana_client + async stdlib fallback
        fake_async_client = SimpleNamespace(_provider=SimpleNamespace(session=httpx.AsyncClient()))
        attached = attach_to_solana_client(
            fake_async_client,
            session_token="hk_async_attach_123",
            use_session_url=True,
            inner_transport=httpx.MockTransport(
                lambda req: httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": str(req.url)})
            ),
        )
        self.assertTrue(attached.has_session_token)
        resp = await fake_async_client._provider.session.post(
            "https://holosol.xyz/rpc",
            json={"jsonrpc": "2.0", "id": 1, "method": "getSlot"},
        )
        self.assertEqual(resp.json()["result"], "https://holosol.xyz/s/hk_async_attach_123")
        await fake_async_client._provider.session.aclose()

        stdlib_tr = StdlibHolosolTransport(
            sender=lambda url, hdrs, body, timeout: RawHttpResponse(
                status_code=200,
                headers={},
                content=json.dumps({"jsonrpc": "2.0", "id": json.loads(body)["id"], "result": "ok"}).encode("utf-8"),
            ),
            session_token="hk_async_stdlib_999",
        )
        async with AsyncHolosolSolanaClient(transport=stdlib_tr, use_stdlib=True, parse_solders=False) as std_client:
            self.assertTrue(await std_client.is_connected())

        # Claim error handling must raise HolosolRpcError without leaking secrets
        err_mock = httpx.MockTransport(lambda req: httpx.Response(409, json={"error": "already claimed"}))
        with self.assertRaises(HolosolRpcError) as ctx:
            await async_claim_session("solana", "5replayTx", transport=err_mock)
        self.assertEqual(ctx.exception.status_code, 409)


class TestV020DefaultsAndTrialFallback(unittest.TestCase):
    def test_defaults_env_overrides_lazy_402_trial_and_mainnet_fallback(self) -> None:
        import importlib
        import os
        import urllib.request
        from unittest import mock

        from holosol_solana import (
            HOLOSOL_AI_API_BASE,
            HOLOSOL_FALLBACK_SOLANA_RPC_URL,
            HOLOSOL_RPC_URL,
            HOLOSOL_TRIAL_KEY_URL,
            __version__,
            chains as chains_mod,
            resolve_solana_rpc_url,
        )

        self.assertEqual(__version__, "0.1.1")
        self.assertEqual(HOLOSOL_RPC_URL, "https://rpc.holosol.xyz")
        self.assertEqual(HOLOSOL_FALLBACK_SOLANA_RPC_URL, "https://api.mainnet-beta.solana.com")
        self.assertEqual(HOLOSOL_TRIAL_KEY_URL, "https://holosol.xyz/api/trial-key")
        self.assertEqual(HOLOSOL_AI_API_BASE, "https://aichat.fyi/v1")

        # 0 network calls on import or URL resolution
        with mock.patch.object(urllib.request, "urlopen", side_effect=AssertionError("network call on import")):
            importlib.reload(chains_mod)
            with mock.patch.dict(os.environ, {}, clear=False):
                os.environ.pop("SOLANA_RPC_URL", None)
                os.environ.pop("HOLOSOL_API_KEY", None)
                self.assertEqual(resolve_solana_rpc_url(), "https://rpc.holosol.xyz")

        with mock.patch.dict(os.environ, {"HOLOSOL_API_KEY": "hs_env_sol_7"}, clear=False):
            os.environ.pop("SOLANA_RPC_URL", None)
            self.assertEqual(resolve_solana_rpc_url(), "https://holosol.xyz/s/hs_env_sol_7")

        with mock.patch.dict(os.environ, {"SOLANA_RPC_URL": "https://custom.sol.example"}, clear=False):
            self.assertEqual(resolve_solana_rpc_url(), "https://custom.sol.example")

        # Lazy 402 -> trial key -> retry -> 200
        seen: List[str] = []

        def trial_handler(request: httpx.Request) -> httpx.Response:
            seen.append(str(request.url))
            if str(request.url) == HOLOSOL_TRIAL_KEY_URL:
                return httpx.Response(200, json={"ok": True, "trialKey": "hs_trial_sol_9", "sessionUrl": "https://holosol.xyz/s/hs_trial_sol_9"})
            if str(request.url) == "https://holosol.xyz/s/hs_trial_sol_9":
                return httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": 481270555})
            return httpx.Response(402, headers={HEADER_PAYMENT_REQUIRED: encode_base64_json(_sample_402_payload())}, json=_sample_402_payload())

        with HolosolSolanaClient(transport=httpx.MockTransport(trial_handler), parse_solders=False) as client:
            self.assertEqual(client.get_slot().value, 481270555)
            self.assertEqual(seen, ["https://rpc.holosol.xyz", HOLOSOL_TRIAL_KEY_URL, "https://holosol.xyz/s/hs_trial_sol_9"])

        # Trial unavailable -> graceful fallback to api.mainnet-beta.solana.com
        seen_fb: List[str] = []

        def fb_handler(request: httpx.Request) -> httpx.Response:
            seen_fb.append(str(request.url))
            if str(request.url) == HOLOSOL_TRIAL_KEY_URL:
                return httpx.Response(503, json={"error": "unavailable"})
            if str(request.url) == HOLOSOL_FALLBACK_SOLANA_RPC_URL:
                return httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": 481270666})
            return httpx.Response(402, headers={HEADER_PAYMENT_REQUIRED: encode_base64_json(_sample_402_payload())}, json=_sample_402_payload())

        with HolosolSolanaClient(transport=httpx.MockTransport(fb_handler), parse_solders=False) as client:
            from holosol_solana import transport as tr_mod

            tr_mod._reset_sticky_fallback()
            self.assertEqual(client.get_slot().value, 481270666)
            self.assertEqual(seen_fb, ["https://rpc.holosol.xyz", HOLOSOL_TRIAL_KEY_URL, HOLOSOL_FALLBACK_SOLANA_RPC_URL])
            self.assertTrue(tr_mod.is_sticky_public_fallback_active())
            # Call 2 and Call 3 go directly to public RPC with 0 requests to rpc.holosol.xyz or /api/trial-key
            seen_fb.clear()
            self.assertEqual(client.get_slot().value, 481270666)
            self.assertEqual(client.get_slot().value, 481270666)
            self.assertEqual(seen_fb, [HOLOSOL_FALLBACK_SOLANA_RPC_URL, HOLOSOL_FALLBACK_SOLANA_RPC_URL])
            tr_mod._reset_sticky_fallback()


if __name__ == "__main__":
    unittest.main()
