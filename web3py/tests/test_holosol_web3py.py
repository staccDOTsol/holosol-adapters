"""Unit and loopback integration tests for holosol_web3py (zero external deps)."""

from __future__ import annotations

import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict, List, Mapping, Tuple

from holosol_web3py import (
    DEFAULT_MAX_LOG_BLOCK_RANGE,
    HEADER_CREDITS_REMAINING,
    HEADER_HOLOSOL_SESSION,
    HEADER_PAYMENT_REQUIRED,
    HEADER_PAYMENT_RESPONSE,
    HEADER_PAYMENT_SIGNATURE,
    HEADER_TRIAL_REMAINING,
    HOLOSOL_ALL_CHAINS,
    HOLOSOL_EVM_CHAINS,
    HOLOSOL_FACILITATORS,
    SOLANA_MAINNET_CAIP2,
    USDC_SOLANA_MINT,
    ClaimError,
    HolosolHTTPProvider,
    HTTPResponse,
    PaymentBudgetError,
    PaymentRequiredError,
    all_chain_slugs,
    all_evm_chain_slugs,
    build_solana_payment_payload,
    claim_zero_sdk_session,
    decode_base64_json,
    encode_base64_json,
    get_holosol_evm_url,
    get_holosol_rpc_url,
    parse_holosol_endpoint,
    parse_payment_required,
    redact_secrets,
    resolve_chain,
    resolve_evm_chain,
    select_payment_rail,
)


def _sample_payment_required(
    amount: str = "150",
    *,
    facilitator: str = "https://facilitator.payai.network",
    fee_payer: str = HOLOSOL_FACILITATORS["payai"]["feePayer"],
    include_evm_rail: bool = True,
) -> Dict[str, Any]:
    accepts: List[Dict[str, Any]] = [
        {
            "scheme": "exact",
            "network": SOLANA_MAINNET_CAIP2,
            "amount": amount,
            "asset": USDC_SOLANA_MINT,
            "payTo": "EimgziyPcdpPeQArPdAf1FBLh8G4Mtw8payWdEaXn7cv",
            "extra": {
                "feePayer": fee_payer,
                "facilitator": facilitator,
                "symbol": "USDC",
                "decimals": 6,
            },
        }
    ]
    if include_evm_rail:
        accepts.append(
            {
                "scheme": "exact",
                "network": "eip155:8453",
                "amount": "200",
                "asset": "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
                "payTo": "0x8a193833b5a78db53e70e3a4a4f9bbb5975f3fc1",
                "extra": {"symbol": "USDC", "decimals": 6},
            }
        )
    return {
        "x402Version": 2,
        "resource": {"url": "https://holosol.xyz/evm/base", "description": "Base JSON-RPC"},
        "accepts": accepts,
        "extensions": {"bazaar": {"discoverable": True, "category": "rpc"}},
    }


class TestChainRegistry(unittest.TestCase):
    def test_all_13_evm_chains_and_solana_present(self) -> None:
        self.assertEqual(len(HOLOSOL_EVM_CHAINS), 13)
        self.assertEqual(len(HOLOSOL_ALL_CHAINS), 14)
        self.assertEqual(len(all_evm_chain_slugs()), 13)
        self.assertEqual(len(all_chain_slugs()), 14)

        expected = {
            "ethereum": (1, "0x1", "eip155:1"),
            "base": (8453, "0x2105", "eip155:8453"),
            "arbitrum": (42161, "0xa4b1", "eip155:42161"),
            "optimism": (10, "0xa", "eip155:10"),
            "polygon": (137, "0x89", "eip155:137"),
            "avalanche": (43114, "0xa86a", "eip155:43114"),
            "bnb": (56, "0x38", "eip155:56"),
            "monad": (143, "0x8f", "eip155:143"),
            "sei": (1329, "0x531", "eip155:1329"),
            "xlayer": (196, "0xc4", "eip155:196"),
            "hyperevm": (999, "0x3e7", "eip155:999"),
            "elysium": (99901, "0x1863d", "eip155:99901"),
            "robinhood": (4663, "0x1237", "eip155:4663"),
        }
        for slug, (cid, hex_id, caip2) in expected.items():
            spec = resolve_evm_chain(slug)
            self.assertEqual(spec.chain_id, cid)
            self.assertEqual(spec.chain_id_hex, hex_id)
            self.assertEqual(spec.caip2, caip2)
            self.assertEqual(get_holosol_evm_url(slug), f"https://holosol.xyz/evm/{slug}")
            self.assertEqual(
                get_holosol_evm_url(cid, session_token="hk_demo123456"),
                f"https://holosol.xyz/s/hk_demo123456/evm/{slug}",
            )
            self.assertEqual(resolve_evm_chain(hex_id).slug, slug)
            self.assertEqual(resolve_evm_chain(caip2).slug, slug)

        sol = resolve_chain("solana")
        self.assertEqual(sol.family, "solana")
        self.assertEqual(get_holosol_rpc_url("sol"), "https://rpc.holosol.xyz")
        self.assertEqual(
            get_holosol_rpc_url("solana", session_token="hk_demo123456"),
            "https://holosol.xyz/s/hk_demo123456",
        )

    def test_aliases_and_endpoint_parsing(self) -> None:
        self.assertEqual(resolve_evm_chain("eth").slug, "ethereum")
        self.assertEqual(resolve_evm_chain("arb").slug, "arbitrum")
        self.assertEqual(resolve_evm_chain("op").slug, "optimism")
        self.assertEqual(resolve_evm_chain("matic").slug, "polygon")
        self.assertEqual(resolve_evm_chain("avax").slug, "avalanche")
        self.assertEqual(resolve_evm_chain("bsc").slug, "bnb")
        self.assertEqual(resolve_evm_chain(4663).slug, "robinhood")

        spec, tok = parse_holosol_endpoint("https://holosol.xyz/s/hk_abc99999/evm/robinhood")
        self.assertIsNotNone(spec)
        assert spec is not None
        self.assertEqual(spec.slug, "robinhood")
        self.assertEqual(tok, "hk_abc99999")

        sol_spec, sol_tok = parse_holosol_endpoint("https://holosol.xyz/s/hk_abc99999")
        self.assertIsNotNone(sol_spec)
        assert sol_spec is not None
        self.assertEqual(sol_spec.slug, "solana")
        self.assertEqual(sol_tok, "hk_abc99999")

        with self.assertRaises(ValueError):
            resolve_evm_chain("not-a-real-chain")
        with self.assertRaises(ValueError):
            get_holosol_evm_url("base", session_token="../bad")


class TestX402Protocol(unittest.TestCase):
    def test_payment_required_parsing_and_facilitator_pinning(self) -> None:
        req = _sample_payment_required(amount="50")
        b64 = encode_base64_json(req)
        parsed = parse_payment_required({HEADER_PAYMENT_REQUIRED: b64})
        self.assertEqual(parsed["x402Version"], 2)

        # PayAI enforces minMicroUsdc=100 and supportsMemo=True
        payai = select_payment_rail(parsed, facilitator="payai")
        self.assertEqual(payai.facilitator_id, "payai")
        self.assertEqual(payai.amount_atomic, 100)
        self.assertTrue(payai.include_memo)
        self.assertTrue(payai.zero_sol_gas)
        self.assertEqual(payai.fee_payer, HOLOSOL_FACILITATORS["payai"]["feePayer"])

        # Kobaru supportsMemo=False
        kobaru = select_payment_rail(parsed, facilitator="kobaru")
        self.assertEqual(kobaru.facilitator_id, "kobaru")
        self.assertFalse(kobaru.include_memo)
        self.assertEqual(kobaru.fee_payer, HOLOSOL_FACILITATORS["kobaru"]["feePayer"])

        # Ultravioleta supportsMemo=True
        uv = select_payment_rail(parsed, facilitator="ultravioleta")
        self.assertEqual(uv.facilitator_id, "ultravioleta")
        self.assertTrue(uv.include_memo)

        # EVM exact rail selection
        evm = select_payment_rail(parsed, network="eip155:8453", asset="usdc")
        self.assertEqual(evm.network, "eip155:8453")
        self.assertEqual(evm.amount_atomic, 200)

        # Budget guard
        with self.assertRaises(PaymentBudgetError):
            select_payment_rail(parsed, facilitator="payai", max_amount=99)

    def test_402_retry_bazaar_echo_session_reuse_and_reauth(self) -> None:
        calls: List[Tuple[str, Dict[str, str], Dict[str, Any]]] = []
        pay_calls = 0

        def fake_transport(
            method: str,
            url: str,
            headers: Mapping[str, str],
            body: bytes,
            timeout: float,
        ) -> HTTPResponse:
            req_json = json.loads(body.decode("utf-8"))
            hdrs = {k.lower(): v for k, v in headers.items()}
            calls.append((url, hdrs, req_json))

            if req_json["method"] == "eth_chainId":
                return HTTPResponse(
                    200,
                    {"Content-Type": "application/json"},
                    json.dumps({"jsonrpc": "2.0", "id": req_json["id"], "result": "0x2105"}).encode(),
                )

            # Call 2: initial unpaid request -> 402
            # Call 3: retry with PAYMENT-SIGNATURE -> 200 + session token #1
            # Call 4: cached session #1 reused -> 200
            # Call 5: session #1 expired -> 402
            # Call 6: re-paid with PAYMENT-SIGNATURE -> 200 + session token #2
            if HEADER_PAYMENT_SIGNATURE.lower() in hdrs:
                sig_payload = decode_base64_json(hdrs[HEADER_PAYMENT_SIGNATURE.lower()])
                self.assertEqual(sig_payload["x402Version"], 2)
                self.assertIn("bazaar", sig_payload.get("extensions", {}))
                self.assertIn("resource", sig_payload)
                tok = "hk_session_token_one" if len(calls) <= 3 else "hk_session_token_two"
                pay_resp = encode_base64_json({"txSig": "5fakeSig", "sessionToken": tok})
                return HTTPResponse(
                    200,
                    {
                        "Content-Type": "application/json",
                        HEADER_PAYMENT_RESPONSE: pay_resp,
                        HEADER_HOLOSOL_SESSION: tok,
                        HEADER_CREDITS_REMAINING: "498.5",
                    },
                    json.dumps({"jsonrpc": "2.0", "id": req_json["id"], "result": "0x12345"}).encode(),
                )

            if "/s/hk_session_token_one/" in url and len(calls) == 4:
                return HTTPResponse(
                    200,
                    {"Content-Type": "application/json", HEADER_CREDITS_REMAINING: "497.5"},
                    json.dumps({"jsonrpc": "2.0", "id": req_json["id"], "result": "0x12346"}).encode(),
                )

            # Return 402
            req_obj = _sample_payment_required(amount="120")
            return HTTPResponse(
                402,
                {
                    "Content-Type": "application/json",
                    HEADER_PAYMENT_REQUIRED: encode_base64_json(req_obj),
                },
                json.dumps(req_obj).encode(),
            )

        def pay_handler(required: Dict[str, Any], selected: Any) -> Dict[str, Any]:
            nonlocal pay_calls
            pay_calls += 1
            # Deliberately omit extensions/resource to verify provider auto-echoes Bazaar
            return {
                "x402Version": 2,
                "accepted": selected.accepted,
                "payload": {"transaction": "AQIDBA=="},
            }

        provider = HolosolHTTPProvider(
            "base",
            pay_handler=pay_handler,
            facilitator="payai",
            http_transport=fake_transport,
        )

        # 1. Free probe succeeds
        self.assertTrue(provider.is_connected())
        # 2. First paid call triggers 402 -> pay_handler -> 200 + caches session #1
        r1 = provider.make_request("eth_blockNumber", [])
        self.assertEqual(r1["result"], "0x12345")
        self.assertTrue(provider.has_session_token)
        self.assertEqual(provider.last_credits_remaining, 498.5)
        self.assertEqual(pay_calls, 1)

        # 3. Second call uses Zero-SDK session URL directly with 0 new payment
        r2 = provider.make_request("eth_blockNumber", [])
        self.assertEqual(r2["result"], "0x12346")
        self.assertIn("/s/hk_session_token_one/evm/base", calls[3][0])
        self.assertEqual(pay_calls, 1)

        # 4. Expired session gets 402 -> drops back to /evm/base -> re-pays -> gets session #2
        r3 = provider.make_request("eth_blockNumber", [])
        self.assertEqual(r3["result"], "0x12345")
        self.assertEqual(pay_calls, 2)
        self.assertEqual(calls[5][0], "https://holosol.xyz/evm/base")
        self.assertEqual(provider.endpoint_uri, "https://holosol.xyz/s/hk_session_token_two/evm/base")

    def test_simulate_only_captures_quote_without_paying(self) -> None:
        quotes = []

        def fake_402(method: str, url: str, headers: Mapping[str, str], body: bytes, timeout: float) -> HTTPResponse:
            req_obj = _sample_payment_required(amount="300")
            return HTTPResponse(
                402,
                {HEADER_PAYMENT_REQUIRED: encode_base64_json(req_obj)},
                b"{}",
            )

        provider = HolosolHTTPProvider(
            "base",
            simulate_only=True,
            on_quote=lambda sel, req: quotes.append((sel, req)),
            http_transport=fake_402,
        )
        with self.assertRaises(PaymentRequiredError) as ctx:
            provider.make_request("eth_blockNumber", [])
        self.assertEqual(len(quotes), 1)
        self.assertIsNotNone(ctx.exception.selected)
        assert ctx.exception.selected is not None
        self.assertEqual(ctx.exception.selected.amount_atomic, 300)
        self.assertIsNotNone(provider.last_quote)


class TestZeroSdkClaim(unittest.TestCase):
    def test_claim_from_solana_and_evm_chains(self) -> None:
        seen_bodies: List[Dict[str, Any]] = []

        def fake_claim_transport(
            method: str,
            url: str,
            headers: Mapping[str, str],
            body: bytes,
            timeout: float,
        ) -> HTTPResponse:
            self.assertEqual(method, "POST")
            self.assertEqual(url, "https://holosol.xyz/x402/claim")
            payload = json.loads(body.decode("utf-8"))
            seen_bodies.append(payload)
            if payload.get("txSig") == "already_claimed":
                return HTTPResponse(409, {}, json.dumps({"error": "Transaction already claimed"}).encode())
            return HTTPResponse(
                200,
                {"Content-Type": "application/json"},
                json.dumps(
                    {
                        "sessionToken": "hk_claimed_token_777",
                        "credits": 20000,
                        "usdValue": 1.0,
                        "asset": "USDC",
                    }
                ).encode(),
            )

        sol_claim = claim_zero_sdk_session("solana", "5sigDemoSolana", http_transport=fake_claim_transport)
        self.assertEqual(seen_bodies[0], {"chain": "solana", "txSig": "5sigDemoSolana"})
        self.assertEqual(sol_claim.solana_url, "https://holosol.xyz/s/hk_claimed_token_777")
        self.assertEqual(sol_claim.evm_url("robinhood"), "https://holosol.xyz/s/hk_claimed_token_777/evm/robinhood")
        self.assertEqual(len(sol_claim.all_evm_urls()), 13)
        self.assertEqual(sol_claim.credits, 20000.0)
        self.assertNotIn("hk_claimed_token_777", repr(sol_claim))

        # Claim on Base, query Robinhood
        provider = HolosolHTTPProvider.from_claim(
            4663,
            "0x1111222233334444555566667777888899990000aaaabbbbccccddddeeeeffff",
            claim_chain="base",
            http_transport=fake_claim_transport,
        )
        self.assertEqual(seen_bodies[1]["chain"], "base")
        self.assertIn("txHash", seen_bodies[1])
        self.assertEqual(provider.endpoint_uri, "https://holosol.xyz/s/hk_claimed_token_777/evm/robinhood")
        self.assertNotIn("hk_claimed_token_777", repr(provider))

        # Replay 409 raises ClaimError
        with self.assertRaises(ClaimError) as ctx:
            claim_zero_sdk_session("solana", "already_claimed", http_transport=fake_claim_transport)
        self.assertEqual(ctx.exception.status_code, 409)


class TestEthGetLogsAutoChunk(unittest.TestCase):
    def test_single_call_at_exact_500k_boundary(self) -> None:
        rpc_calls: List[Dict[str, Any]] = []

        def fake_transport(method: str, url: str, headers: Mapping[str, str], body: bytes, timeout: float) -> HTTPResponse:
            req = json.loads(body.decode("utf-8"))
            rpc_calls.append(req)
            return HTTPResponse(
                200,
                {},
                json.dumps(
                    {
                        "jsonrpc": "2.0",
                        "id": req["id"],
                        "result": [{"blockNumber": "0xf4240", "transactionIndex": "0x0", "logIndex": "0x0"}],
                    }
                ).encode(),
            )

        provider = HolosolHTTPProvider("base", http_transport=fake_transport)
        self.assertEqual(provider.max_log_block_range, DEFAULT_MAX_LOG_BLOCK_RANGE)
        # Exactly 500,000 inclusive blocks: 1,000,000 .. 1,499,999
        resp = provider.make_request(
            "eth_getLogs",
            [{"fromBlock": 1_000_000, "toBlock": 1_499_999, "address": "0x0000000000000000000000000000000000000001"}],
        )
        self.assertEqual(len(rpc_calls), 1)
        self.assertEqual(rpc_calls[0]["params"][0]["fromBlock"], hex(1_000_000))
        self.assertEqual(rpc_calls[0]["params"][0]["toBlock"], hex(1_499_999))
        self.assertEqual(len(resp["result"]), 1)

    def test_multi_chunk_over_500k_and_sorted_merge(self) -> None:
        seen_ranges: List[Tuple[int, int]] = []

        def fake_transport(method: str, url: str, headers: Mapping[str, str], body: bytes, timeout: float) -> HTTPResponse:
            req = json.loads(body.decode("utf-8"))
            flt = req["params"][0]
            fb = int(flt["fromBlock"], 16)
            tb = int(flt["toBlock"], 16)
            seen_ranges.append((fb, tb))
            # Return two logs per chunk (deliberately unsorted inside chunk 2 to test sort)
            logs = [
                {"blockNumber": hex(tb), "transactionIndex": "0x1", "logIndex": "0x2", "data": f"end-{tb}"},
                {"blockNumber": hex(fb), "transactionIndex": "0x0", "logIndex": "0x0", "data": f"start-{fb}"},
            ]
            return HTTPResponse(
                200,
                {},
                json.dumps({"jsonrpc": "2.0", "id": req["id"], "result": logs}).encode(),
            )

        provider = HolosolHTTPProvider("ethereum", http_transport=fake_transport)
        resp = provider.make_request(
            "eth_getLogs",
            [{"fromBlock": "0x0", "toBlock": hex(1_249_999), "topics": ["0xddf252ad"]}],
        )
        self.assertEqual(
            seen_ranges,
            [
                (0, 499_999),
                (500_000, 999_999),
                (1_000_000, 1_249_999),
            ],
        )
        results = resp["result"]
        self.assertEqual(len(results), 6)
        block_nums = [int(item["blockNumber"], 16) for item in results]
        self.assertEqual(block_nums, sorted(block_nums))

    def test_earliest_to_latest_tag_resolution_and_blockhash_passthrough(self) -> None:
        methods_called: List[str] = []

        def fake_transport(method: str, url: str, headers: Mapping[str, str], body: bytes, timeout: float) -> HTTPResponse:
            req = json.loads(body.decode("utf-8"))
            methods_called.append(req["method"])
            if req["method"] == "eth_blockNumber":
                return HTTPResponse(
                    200,
                    {},
                    json.dumps({"jsonrpc": "2.0", "id": req["id"], "result": hex(1_050_000)}).encode(),
                )
            return HTTPResponse(
                200,
                {},
                json.dumps({"jsonrpc": "2.0", "id": req["id"], "result": []}).encode(),
            )

        provider = HolosolHTTPProvider("polygon", http_transport=fake_transport)
        # earliest..latest resolves eth_blockNumber (1,050,000) -> 3 chunks (0..499999, 500000..999999, 1000000..1050000)
        provider.make_request("eth_getLogs", [{"fromBlock": "earliest", "toBlock": "latest"}])
        self.assertEqual(methods_called, ["eth_blockNumber", "eth_getLogs", "eth_getLogs", "eth_getLogs"])

        # latest..latest skips eth_blockNumber
        methods_called.clear()
        provider.make_request("eth_getLogs", [{"fromBlock": "latest", "toBlock": "latest"}])
        self.assertEqual(methods_called, ["eth_getLogs"])

        # blockHash passes straight through
        methods_called.clear()
        provider.make_request("eth_getLogs", [{"blockHash": "0x" + "ab" * 32}])
        self.assertEqual(methods_called, ["eth_getLogs"])

        # Inverted range returns [] with 0 RPC calls
        methods_called.clear()
        empty_resp = provider.make_request("eth_getLogs", [{"fromBlock": 500, "toBlock": 100}])
        self.assertEqual(empty_resp["result"], [])
        self.assertEqual(methods_called, [])

    def test_adaptive_bisection_on_range_error(self) -> None:
        attempted: List[Tuple[int, int]] = []

        def fake_transport(method: str, url: str, headers: Mapping[str, str], body: bytes, timeout: float) -> HTTPResponse:
            req = json.loads(body.decode("utf-8"))
            flt = req["params"][0]
            fb = int(flt["fromBlock"], 16)
            tb = int(flt["toBlock"], 16)
            attempted.append((fb, tb))
            if (tb - fb + 1) > 250:
                return HTTPResponse(
                    200,
                    {},
                    json.dumps(
                        {
                            "jsonrpc": "2.0",
                            "id": req["id"],
                            "error": {"code": -32005, "message": "Log response size exceeded"},
                        }
                    ).encode(),
                )
            return HTTPResponse(
                200,
                {},
                json.dumps(
                    {
                        "jsonrpc": "2.0",
                        "id": req["id"],
                        "result": [{"blockNumber": hex(fb), "transactionIndex": "0x0", "logIndex": "0x0"}],
                    }
                ).encode(),
            )

        provider = HolosolHTTPProvider("arbitrum", http_transport=fake_transport, adaptive_log_split=True)
        logs = provider.get_logs_chunked({"fromBlock": 1, "toBlock": 1000})
        self.assertEqual(len(logs), 4)
        self.assertGreater(len(attempted), 4)


class TestBatchAndRedaction(unittest.TestCase):
    def test_batch_auto_chunks_at_500(self) -> None:
        batch_sizes: List[int] = []

        def fake_transport(method: str, url: str, headers: Mapping[str, str], body: bytes, timeout: float) -> HTTPResponse:
            arr = json.loads(body.decode("utf-8"))
            batch_sizes.append(len(arr))
            out = [{"jsonrpc": "2.0", "id": item["id"], "result": "0x1"} for item in arr]
            return HTTPResponse(200, {}, json.dumps(out).encode())

        provider = HolosolHTTPProvider("base", http_transport=fake_transport)
        calls = [("eth_chainId", []) for _ in range(502)]
        res = provider.make_batch_request(calls)
        self.assertEqual(batch_sizes, [500, 2])
        self.assertEqual(len(res), 502)

    def test_secret_redaction(self) -> None:
        raw = (
            "GET https://holosol.xyz/s/hk_supersecret999/evm/base "
            "Authorization: Bearer tok_secret12345 "
            "X-Holosol-Session: wst_anotherSecret123 "
            "key=0x" + "ab" * 32
        )
        scrubbed = redact_secrets(raw)
        self.assertNotIn("hk_supersecret999", scrubbed)
        self.assertNotIn("tok_secret12345", scrubbed)
        self.assertNotIn("wst_anotherSecret123", scrubbed)
        self.assertNotIn("ab" * 32, scrubbed)


class TestLoopbackStdlibHTTPIntegration(unittest.TestCase):
    """End-to-end test using real stdlib urllib.request against a local 127.0.0.1 HTTP server."""

    def test_real_urllib_claim_session_and_402_flows(self) -> None:
        state: Dict[str, Any] = {"credits": 100.0, "log_chunks": []}

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
                return

            def do_POST(self) -> None:  # noqa: N802
                length = int(self.headers.get("Content-Length", "0"))
                raw_body = self.rfile.read(length)
                data = json.loads(raw_body.decode("utf-8"))

                if self.path == "/x402/claim":
                    resp = json.dumps({"sessionToken": "hk_loopback_tok", "credits": 100}).encode()
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.end_headers()
                    self.wfile.write(resp)
                    return

                if self.path == "/s/hk_loopback_tok/evm/base":
                    if data["method"] == "eth_chainId":
                        resp = json.dumps({"jsonrpc": "2.0", "id": data["id"], "result": "0x2105"}).encode()
                    elif data["method"] == "eth_getLogs":
                        flt = data["params"][0]
                        state["log_chunks"].append((int(flt["fromBlock"], 16), int(flt["toBlock"], 16)))
                        state["credits"] -= 3.0
                        resp = json.dumps(
                            {
                                "jsonrpc": "2.0",
                                "id": data["id"],
                                "result": [
                                    {
                                        "blockNumber": flt["fromBlock"],
                                        "transactionIndex": "0x0",
                                        "logIndex": "0x0",
                                    }
                                ],
                            }
                        ).encode()
                    else:
                        resp = json.dumps({"jsonrpc": "2.0", "id": data["id"], "result": "0x1"}).encode()
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.send_header(HEADER_CREDITS_REMAINING, str(state["credits"]))
                    self.end_headers()
                    self.wfile.write(resp)
                    return

                if self.path == "/evm/optimism":
                    if data["method"] == "eth_chainId":
                        resp = json.dumps({"jsonrpc": "2.0", "id": data["id"], "result": "0xa"}).encode()
                        self.send_response(200)
                        self.send_header("Content-Type", "application/json")
                        self.send_header(HEADER_TRIAL_REMAINING, "4")
                        self.end_headers()
                        self.wfile.write(resp)
                        return
                    sig = self.headers.get(HEADER_PAYMENT_SIGNATURE)
                    if not sig:
                        req_obj = _sample_payment_required(amount="100")
                        self.send_response(402)
                        self.send_header("Content-Type", "application/json")
                        self.send_header(HEADER_PAYMENT_REQUIRED, encode_base64_json(req_obj))
                        self.end_headers()
                        self.wfile.write(json.dumps(req_obj).encode())
                        return
                    pay_resp = encode_base64_json({"txSig": "5liveMock", "sessionToken": "hk_op_sess_1"})
                    resp = json.dumps({"jsonrpc": "2.0", "id": data["id"], "result": "0x999"}).encode()
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.send_header(HEADER_PAYMENT_RESPONSE, pay_resp)
                    self.send_header(HEADER_HOLOSOL_SESSION, "hk_op_sess_1")
                    self.end_headers()
                    self.wfile.write(resp)
                    return

                self.send_response(404)
                self.end_headers()

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        port = server.server_address[1]
        base_url = f"http://127.0.0.1:{port}"
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            # 1. Zero-SDK /x402/claim -> /s/<token>/evm/base + 1.1M eth_getLogs auto-chunk over real HTTP
            p_claim = HolosolHTTPProvider.from_claim("base", "5mockSolanaSig", claim_chain="solana", base_url=base_url)
            self.assertTrue(p_claim.is_connected())
            logs_resp = p_claim.make_request("eth_getLogs", [{"fromBlock": 0, "toBlock": 1_099_999}])
            self.assertEqual(len(logs_resp["result"]), 3)
            self.assertEqual(
                state["log_chunks"],
                [(0, 499_999), (500_000, 999_999), (1_000_000, 1_099_999)],
            )
            self.assertEqual(p_claim.last_credits_remaining, 91.0)

            # 2. x402 v2 402 -> PAYMENT-SIGNATURE -> 200 over real HTTP
            p_x402 = HolosolHTTPProvider(
                "optimism",
                base_url=base_url,
                pay_handler=lambda req, sel: build_solana_payment_payload(req, sel.accepted, "AQIDBA=="),
            )
            self.assertTrue(p_x402.is_connected())
            self.assertEqual(p_x402.last_trial_remaining, 4)
            blk = p_x402.make_request("eth_blockNumber", [])
            self.assertEqual(blk["result"], "0x999")
            self.assertTrue(p_x402.has_session_token)
            self.assertEqual(p_x402.last_payment_response["txSig"], "5liveMock")
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2.0)


class TestV020DefaultsAndTrialFallback(unittest.TestCase):
    def test_defaults_lazy_402_trial_and_zero_import_calls(self) -> None:
        import importlib
        import os
        import urllib.request
        from unittest import mock

        from holosol_web3py import (
            HOLOSOL_AI_API_BASE,
            HOLOSOL_FALLBACK_SOLANA_RPC_URL,
            HOLOSOL_SOLANA_RPC_URL,
            HOLOSOL_TRIAL_KEY_URL,
            __version__,
            chains as chains_mod,
            resolve_solana_rpc_url,
        )

        self.assertEqual(__version__, "0.1.1")
        self.assertEqual(HOLOSOL_SOLANA_RPC_URL, "https://rpc.holosol.xyz")
        self.assertEqual(HOLOSOL_FALLBACK_SOLANA_RPC_URL, "https://api.mainnet-beta.solana.com")
        self.assertEqual(HOLOSOL_TRIAL_KEY_URL, "https://holosol.xyz/api/trial-key")
        self.assertEqual(HOLOSOL_AI_API_BASE, "https://aichat.fyi/v1")

        with mock.patch.object(urllib.request, "urlopen", side_effect=AssertionError("network call on import")):
            importlib.reload(chains_mod)
            with mock.patch.dict(os.environ, {}, clear=False):
                os.environ.pop("SOLANA_RPC_URL", None)
                os.environ.pop("HOLOSOL_API_KEY", None)
                self.assertEqual(resolve_solana_rpc_url(), "https://rpc.holosol.xyz")

        with mock.patch.dict(os.environ, {"HOLOSOL_API_KEY": "hs_web3_key"}, clear=False):
            os.environ.pop("SOLANA_RPC_URL", None)
            self.assertEqual(resolve_solana_rpc_url(), "https://holosol.xyz/s/hs_web3_key")

        seen: List[str] = []

        def fake_transport(method: str, url: str, headers: Mapping[str, str], body: bytes, timeout: float) -> HTTPResponse:
            seen.append(url)
            if url == HOLOSOL_TRIAL_KEY_URL:
                return HTTPResponse(200, {}, json.dumps({"ok": True, "trialKey": "hs_trial_w3", "sessionUrl": "https://holosol.xyz/s/hs_trial_w3"}).encode())
            if url == "https://holosol.xyz/s/hs_trial_w3":
                return HTTPResponse(200, {}, b'{"jsonrpc":"2.0","id":1,"result":481270777}')
            return HTTPResponse(402, {HEADER_PAYMENT_REQUIRED: encode_base64_json(_sample_payment_required())}, b"{}")

        prov = HolosolHTTPProvider("solana", http_transport=fake_transport)
        self.assertEqual(prov.make_request("getSlot", [])["result"], 481270777)
        self.assertEqual(seen, ["https://rpc.holosol.xyz", HOLOSOL_TRIAL_KEY_URL, "https://holosol.xyz/s/hs_trial_w3"])

        seen_fb: List[str] = []

        def fb_transport(method: str, url: str, headers: Mapping[str, str], body: bytes, timeout: float) -> HTTPResponse:
            seen_fb.append(url)
            if url == HOLOSOL_TRIAL_KEY_URL:
                return HTTPResponse(503, {}, b"{}")
            if url == HOLOSOL_FALLBACK_SOLANA_RPC_URL:
                return HTTPResponse(200, {}, b'{"jsonrpc":"2.0","id":1,"result":481270888}')
            return HTTPResponse(402, {HEADER_PAYMENT_REQUIRED: encode_base64_json(_sample_payment_required())}, b"{}")

        from holosol_web3py import provider as prov_mod

        prov_mod._reset_sticky_fallback()
        prov2 = HolosolHTTPProvider("solana", http_transport=fb_transport)
        self.assertEqual(prov2.make_request("getSlot", [])["result"], 481270888)
        self.assertEqual(seen_fb, ["https://rpc.holosol.xyz", HOLOSOL_TRIAL_KEY_URL, HOLOSOL_FALLBACK_SOLANA_RPC_URL])
        self.assertTrue(prov_mod.is_sticky_public_fallback_active())
        seen_fb.clear()
        self.assertEqual(prov2.make_request("getSlot", [])["result"], 481270888)
        self.assertEqual(prov2.make_request("getSlot", [])["result"], 481270888)
        self.assertEqual(seen_fb, [HOLOSOL_FALLBACK_SOLANA_RPC_URL, HOLOSOL_FALLBACK_SOLANA_RPC_URL])
        prov_mod._reset_sticky_fallback()


if __name__ == "__main__":
    unittest.main()
