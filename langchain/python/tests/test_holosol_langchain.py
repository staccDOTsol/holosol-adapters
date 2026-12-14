"""Unit tests for Python holosol_langchain package (zero external deps)."""

from __future__ import annotations

import asyncio
import json
import os
import sys
import unittest
from typing import Any, Callable, Dict, List, Optional, Tuple

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from holosol_langchain import (  # noqa: E402
    FtlFeedTool,
    HOLOSOL_CHAINS,
    HolosolClaimTool,
    HolosolMcpLoader,
    HolosolRpcTool,
    HolosolSessionStore,
    HttpResponse,
    build_all_session_urls,
    build_holosol_rpc_url,
    create_holosol_toolkit,
    decode_base64_json,
    encode_base64_json,
    resolve_holosol_chain,
)


def make_mock_transport(
    handler: Callable[[str, str, Dict[str, str], Optional[str]], HttpResponse],
) -> Tuple[Callable[..., HttpResponse], List[Dict[str, Any]]]:
    calls: List[Dict[str, Any]] = []

    def transport(
        method: str,
        url: str,
        headers: Dict[str, str],
        body: Optional[str],
        timeout: float = 30.0,
    ) -> HttpResponse:
        _ = timeout
        lower = {k.lower(): v for k, v in headers.items()}
        calls.append({"method": method, "url": url, "headers": lower, "body": body})
        return handler(method, url, lower, body)

    return transport, calls


class TestChainsAndSessionUrls(unittest.TestCase):
    def test_all_14_chains_and_urls(self) -> None:
        self.assertEqual(len(HOLOSOL_CHAINS), 14)
        self.assertEqual(resolve_holosol_chain("solana").rpc_path, "/rpc")
        self.assertEqual(resolve_holosol_chain(4663).slug, "robinhood")
        self.assertEqual(resolve_holosol_chain("0x1237").slug, "robinhood")
        self.assertEqual(resolve_holosol_chain("eip155:8453").slug, "base")

        self.assertEqual(
            build_holosol_rpc_url("solana", session_token="tok_py_123456"),
            "https://holosol.xyz/s/tok_py_123456",
        )
        self.assertEqual(
            build_holosol_rpc_url("robinhood", session_token="tok_py_123456"),
            "https://holosol.xyz/s/tok_py_123456/evm/robinhood",
        )

        urls = build_all_session_urls("tok_py_123456")
        self.assertEqual(len(urls), 14)
        self.assertEqual(urls["solana"], "https://holosol.xyz/s/tok_py_123456")
        self.assertEqual(urls["robinhood"], "https://holosol.xyz/s/tok_py_123456/evm/robinhood")

        with self.assertRaises(ValueError):
            resolve_holosol_chain("bad-chain")
        with self.assertRaises(ValueError):
            build_holosol_rpc_url("solana", session_token="../../escape")


class TestHolosolRpcTool(unittest.TestCase):
    def test_free_probe_and_trial_header(self) -> None:
        transport, calls = make_mock_transport(
            lambda _m, _u, _h, _b: HttpResponse(
                status=200,
                headers={"content-type": "application/json", "x-holosol-trial-remaining": "3"},
                body=json.dumps({"jsonrpc": "2.0", "id": 1, "result": "0x2105"}),
            )
        )
        tool = HolosolRpcTool(http_transport=transport)
        res = json.loads(tool.invoke({"chain": "base", "method": "eth_chainId"}))
        self.assertTrue(res["ok"])
        self.assertEqual(res["result"], "0x2105")
        self.assertEqual(res["trialRemaining"], 3)
        self.assertEqual(calls[0]["url"], "https://holosol.xyz/evm/base")

    def test_402_without_signer_returns_quote_and_zerosdk_guide(self) -> None:
        req = {
            "x402Version": 2,
            "accepts": [
                {
                    "scheme": "exact",
                    "network": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
                    "amount": "100",
                    "asset": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
                    "payTo": "GpbdS3gc7c78u9GdYehUiSnTQEoF52wsdXrpXTWa2dXK",
                }
            ],
        }
        transport, _ = make_mock_transport(
            lambda _m, _u, _h, _b: HttpResponse(
                status=402,
                headers={"payment-required": encode_base64_json(req)},
                body=json.dumps({"error": "Payment required"}),
            )
        )
        tool = HolosolRpcTool(http_transport=transport)
        res = json.loads(
            tool.invoke({"chain": "solana", "method": "getMultipleAccounts", "params": [["11111111111111111111111111111111"]]})
        )
        self.assertFalse(res["ok"])
        self.assertEqual(res["status"], 402)
        self.assertEqual(res["authMode"], "payment-required")
        self.assertEqual(res["paymentRequired"]["accepts"][0]["amount"], "100")
        self.assertEqual(res["zeroSdkGuide"]["claimEndpoint"], "https://holosol.xyz/x402/claim")

    def test_x402_autopay_and_session_reuse_sync_and_async(self) -> None:
        req = {
            "x402Version": 2,
            "accepts": [
                {
                    "scheme": "exact",
                    "network": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
                    "amount": "100",
                    "asset": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
                    "payTo": "GpbdS3gc7c78u9GdYehUiSnTQEoF52wsdXrpXTWa2dXK",
                }
            ],
        }

        def handler(_m: str, url: str, headers: Dict[str, str], _b: Optional[str]) -> HttpResponse:
            if "/s/py_sess_123456" in url:
                return HttpResponse(
                    status=200,
                    headers={"x-holosol-credits-remaining": "998"},
                    body=json.dumps({"jsonrpc": "2.0", "id": 1, "result": "0x1237"}),
                )
            if "payment-signature" not in headers:
                return HttpResponse(
                    status=402,
                    headers={"payment-required": encode_base64_json(req)},
                    body=json.dumps({"error": "402"}),
                )
            sig_obj = decode_base64_json(headers["payment-signature"])
            self.assertEqual(sig_obj["x402Version"], 2)
            return HttpResponse(
                status=200,
                headers={
                    "payment-response": encode_base64_json({"settled": True}),
                    "x-holosol-session": "py_sess_123456",
                    "x-holosol-credits-remaining": "1000",
                },
                body=json.dumps({"jsonrpc": "2.0", "id": 1, "result": 480900999}),
            )

        transport, calls = make_mock_transport(handler)
        store = HolosolSessionStore()
        tool = HolosolRpcTool(
            session_store=store,
            http_transport=transport,
            payment_signer=lambda _r, ctx: {
                "x402Version": 2,
                "network": ctx["selected_accept"]["network"],
                "payload": {"sig": "mock_py_sig"},
            },
        )

        first = json.loads(tool.invoke({"chain": "solana", "method": "getSlot"}))
        self.assertTrue(first["ok"])
        self.assertEqual(first["authMode"], "x402-v2")
        self.assertEqual(first["sessionToken"], "py_sess_123456")
        self.assertEqual(store.get_token(), "py_sess_123456")

        second = json.loads(
            asyncio.run(tool.ainvoke({"chain": "robinhood", "method": "eth_chainId"}))
        )
        self.assertTrue(second["ok"])
        self.assertEqual(second["authMode"], "zero-sdk-session")
        self.assertEqual(second["endpoint"], "https://holosol.xyz/s/py_sess_123456/evm/robinhood")
        self.assertEqual(second["creditsRemaining"], 998)
        self.assertEqual(len(calls), 3)

    def test_to_langchain_tool_adapter(self) -> None:
        class FakeStructuredTool:
            @classmethod
            def from_function(cls, **kwargs: Any) -> Dict[str, Any]:
                return kwargs

        tool = HolosolRpcTool()
        adapted = tool.to_langchain_tool(structured_tool_cls=FakeStructuredTool)
        self.assertEqual(adapted["name"], "holosol_rpc")
        self.assertTrue(callable(adapted["func"]))
        self.assertTrue(callable(adapted["coroutine"]))
        self.assertEqual(tool.to_openai_tool()["function"]["name"], "holosol_rpc")


class TestHolosolClaimTool(unittest.TestCase):
    def test_claim_solana_and_evm_plus_replay_rejection(self) -> None:
        store = HolosolSessionStore()
        seen: set[str] = set()

        def handler(_m: str, url: str, _h: Dict[str, str], body: Optional[str]) -> HttpResponse:
            self.assertEqual(url, "https://holosol.xyz/x402/claim")
            payload = json.loads(body or "{}")
            tx_id = payload.get("txSig") or payload.get("txHash")
            if tx_id in seen:
                return HttpResponse(status=409, headers={}, body=json.dumps({"error": "Replay rejected"}))
            seen.add(tx_id)
            return HttpResponse(
                status=200,
                headers={"content-type": "application/json"},
                body=json.dumps({"token": "py_claim_tok_7890", "credits": 20000, "usdValue": 1.0}),
            )

        transport, _ = make_mock_transport(handler)
        claim = HolosolClaimTool(session_store=store, http_transport=transport)

        sol_sig = "5xJ9kM2pQ8rT3vW6yZ1aB4cD7eF9gH2jK5mN8pQ1rS4tU7vW9xY"
        r1 = json.loads(claim.invoke({"chain": "solana", "tx_sig": sol_sig}))
        self.assertTrue(r1["ok"])
        self.assertEqual(r1["rpcUrl"], "https://holosol.xyz/s/py_claim_tok_7890")
        self.assertEqual(len(r1["evmUrls"]), 13)
        self.assertEqual(store.get_token(), "py_claim_tok_7890")

        r2 = json.loads(claim.invoke({"chain": "solana", "txSig": sol_sig}))
        self.assertFalse(r2["ok"])
        self.assertEqual(r2["status"], 409)

        evm_hash = "0x" + "cd" * 32
        r3 = json.loads(claim.invoke({"chain": "4663", "tx_hash": evm_hash}))
        self.assertTrue(r3["ok"])
        self.assertEqual(r3["chain"], "robinhood")

        with self.assertRaises(ValueError):
            claim.invoke({"chain": "base", "tx_hash": "0xshort"})
        with self.assertRaises(ValueError):
            claim.invoke({"chain": "solana", "tx_sig": "invalid!"})


class TestHolosolMcpLoader(unittest.TestCase):
    def test_initialize_list_sse_and_call_tool(self) -> None:
        def handler(method: str, url: str, headers: Dict[str, str], body: Optional[str]) -> HttpResponse:
            if method == "GET" and url.endswith("/.well-known/mcp.json"):
                return HttpResponse(status=200, headers={}, body=json.dumps({"name": "holosol-x402"}))
            rpc = json.loads(body or "{}")
            if rpc["method"] == "initialize":
                return HttpResponse(
                    status=200,
                    headers={"content-type": "application/json", "mcp-session-id": "py-mcp-1"},
                    body=json.dumps(
                        {
                            "jsonrpc": "2.0",
                            "id": rpc["id"],
                            "result": {"serverInfo": {"name": "holosol-x402", "version": "2.0.0"}},
                        }
                    ),
                )
            if rpc["method"] == "tools/list":
                self.assertEqual(headers.get("mcp-session-id"), "py-mcp-1")
                sse = "event: message\ndata: " + json.dumps(
                    {
                        "jsonrpc": "2.0",
                        "id": rpc["id"],
                        "result": {
                            "tools": [
                                {"name": "holosol_chains", "description": "14 chains"},
                                {"name": "holosol_quote", "description": "Live quote"},
                            ]
                        },
                    }
                ) + "\n\n"
                return HttpResponse(status=200, headers={"content-type": "text/event-stream"}, body=sse)
            if rpc["method"] == "tools/call":
                return HttpResponse(
                    status=200,
                    headers={"content-type": "application/json"},
                    body=json.dumps(
                        {
                            "jsonrpc": "2.0",
                            "id": rpc["id"],
                            "result": {
                                "content": [
                                    {
                                        "type": "text",
                                        "text": json.dumps({"quoted": rpc["params"]["arguments"]["method"]}),
                                    }
                                ]
                            },
                        }
                    ),
                )
            return HttpResponse(status=500, headers={}, body="unexpected")

        transport, _ = make_mock_transport(handler)
        loader = HolosolMcpLoader(http_transport=transport)
        self.assertEqual(loader.fetch_manifest()["name"], "holosol-x402")

        tools = asyncio.run(loader.aload_tools(filter_names=["holosol_quote"]))
        self.assertEqual(len(tools), 1)
        out = json.loads(tools[0].invoke({"method": "getMultipleAccounts"}))
        self.assertEqual(out["quoted"], "getMultipleAccounts")


class TestFtlFeedToolAndLangGraphNode(unittest.TestCase):
    def test_ftl_actions_and_langgraph_tool_node(self) -> None:
        def handler(_m: str, url: str, _h: Dict[str, str], _b: Optional[str]) -> HttpResponse:
            if url.endswith("/x402/claim"):
                return HttpResponse(status=200, headers={}, body=json.dumps({"token": "lg_py_999999", "credits": 4200}))
            if url == "https://holosol.xyz/s/lg_py_999999":
                return HttpResponse(status=200, headers={}, body=json.dumps({"jsonrpc": "2.0", "id": 1, "result": 999}))
            if "/api/feed" in url:
                return HttpResponse(status=200, headers={}, body=json.dumps([{"venue": "pumpfun"}]))
            if "/api/composer/learn/" in url:
                return HttpResponse(status=200, headers={}, body=json.dumps({"learned": True}))
            return HttpResponse(status=404, headers={}, body="{}")

        transport, calls = make_mock_transport(handler)
        toolkit = create_holosol_toolkit(http_transport=transport)

        s1 = toolkit.tool_node(
            {
                "messages": [
                    {
                        "role": "assistant",
                        "tool_calls": [
                            {
                                "id": "c1",
                                "name": "holosol_claim_session",
                                "args": {"chain": "solana", "tx_sig": "5xJ9kM2pQ8rT3vW6yZ1aB4cD7eF9gH2jK5mN8pQ1rS4tU7vW9xY"},
                            }
                        ],
                    }
                ]
            }
        )
        self.assertEqual(json.loads(s1["messages"][0]["content"])["token"], "lg_py_999999")

        s2 = toolkit.tool_node(
            {
                "messages": [
                    {
                        "role": "assistant",
                        "tool_calls": [
                            {"id": "c2", "name": "holosol_rpc", "args": {"chain": "solana", "method": "getSlot"}},
                            {"id": "c3", "name": "ftl_feed", "args": {"action": "feed", "venue": "pumpfun", "limit": 500}},
                            {
                                "id": "c4",
                                "name": "ftl_feed",
                                "args": {"action": "composer_learn", "program": "ETZVHjJsKTN6xdByfuEmaNmxmYDzpp8LmiTzpNqX4AnQ"},
                            },
                            {"id": "c5", "name": "missing_tool", "args": {}},
                        ],
                    }
                ]
            }
        )

        self.assertEqual(json.loads(s2["messages"][0]["content"])["authMode"], "zero-sdk-session")
        self.assertEqual(json.loads(s2["messages"][1]["content"])["data"][0]["venue"], "pumpfun")
        self.assertIn("limit=200", calls[2]["url"])
        self.assertTrue(json.loads(s2["messages"][2]["content"])["data"]["learned"])
        self.assertFalse(json.loads(s2["messages"][3]["content"])["ok"])

        ftl = FtlFeedTool(http_transport=transport)
        with self.assertRaises(ValueError):
            ftl.invoke({"action": "feed", "venue": "<script>alert(1)</script>"})
        with self.assertRaises(ValueError):
            ftl.invoke({"action": "composer_learn", "program": "../bad"})

    def test_toolkit_deduplicates_colliding_mcp_tools(self) -> None:
        def handler(_m: str, _u: str, _h: Dict[str, str], body: Optional[str]) -> HttpResponse:
            rpc = json.loads(body or "{}")
            if rpc["method"] == "initialize":
                return HttpResponse(status=200, headers={}, body=json.dumps({"jsonrpc": "2.0", "id": rpc["id"], "result": {}}))
            return HttpResponse(
                status=200,
                headers={},
                body=json.dumps(
                    {
                        "jsonrpc": "2.0",
                        "id": rpc["id"],
                        "result": {
                            "tools": [
                                {"name": "holosol_claim_session", "description": "remote duplicate"},
                                {"name": "holosol_chains", "description": "14 chains"},
                            ]
                        },
                    }
                ),
            )

        transport, _ = make_mock_transport(handler)
        toolkit = create_holosol_toolkit(http_transport=transport, include_mcp_tools=True)
        names = [t.name for t in toolkit.tools]
        self.assertEqual(names.count("holosol_claim_session"), 1)
        self.assertIn("holosol_chains", names)
        self.assertEqual(len(toolkit.mcp_tools), 1)


class TestV020DefaultsAndTrialFallback(unittest.TestCase):
    def test_defaults_lazy_402_trial_and_mainnet_fallback(self) -> None:
        import importlib
        import urllib.request
        from unittest import mock

        from holosol_langchain import (
            DEFAULT_AI_API_BASE,
            DEFAULT_SOLANA_RPC_URL,
            FALLBACK_SOLANA_RPC_URL,
            HOLOSOL_TRIAL_KEY_URL,
            __version__,
            build_holosol_rpc_url,
            chains as chains_mod,
            execute_holosol_rpc,
            resolve_solana_rpc_url,
        )

        self.assertEqual(__version__, "0.1.1")
        self.assertEqual(DEFAULT_SOLANA_RPC_URL, "https://rpc.holosol.xyz")
        self.assertEqual(FALLBACK_SOLANA_RPC_URL, "https://api.mainnet-beta.solana.com")
        self.assertEqual(HOLOSOL_TRIAL_KEY_URL, "https://holosol.xyz/api/trial-key")
        self.assertEqual(DEFAULT_AI_API_BASE, "https://aichat.fyi/v1")
        self.assertEqual(build_holosol_rpc_url("solana"), "https://rpc.holosol.xyz")

        with mock.patch.object(urllib.request, "urlopen", side_effect=AssertionError("network call on import")):
            importlib.reload(chains_mod)
            with mock.patch.dict(os.environ, {}, clear=False):
                os.environ.pop("SOLANA_RPC_URL", None)
                os.environ.pop("HOLOSOL_API_KEY", None)
                self.assertEqual(resolve_solana_rpc_url(), "https://rpc.holosol.xyz")

        seen: List[str] = []

        def trial_handler(_m: str, url: str, _h: Dict[str, str], _b: Optional[str]) -> HttpResponse:
            seen.append(url)
            if url == HOLOSOL_TRIAL_KEY_URL:
                return HttpResponse(status=200, headers={}, body=json.dumps({"ok": True, "trialKey": "hs_trial_lg1", "sessionUrl": "https://holosol.xyz/s/hs_trial_lg1"}))
            if url == "https://holosol.xyz/s/hs_trial_lg1":
                return HttpResponse(status=200, headers={}, body=json.dumps({"jsonrpc": "2.0", "id": 1, "result": 481270955}))
            return HttpResponse(status=402, headers={}, body=json.dumps({"error": "Payment required"}))

        tr1, _ = make_mock_transport(trial_handler)
        r1 = execute_holosol_rpc("getSlot", http_transport=tr1)
        self.assertTrue(r1["ok"])
        self.assertEqual(r1["result"], 481270955)
        self.assertEqual(r1["authMode"], "trial-key")
        self.assertEqual(seen, ["https://rpc.holosol.xyz", HOLOSOL_TRIAL_KEY_URL, "https://holosol.xyz/s/hs_trial_lg1"])

        seen_fb: List[str] = []

        def fb_handler(_m: str, url: str, _h: Dict[str, str], _b: Optional[str]) -> HttpResponse:
            seen_fb.append(url)
            if url == HOLOSOL_TRIAL_KEY_URL:
                return HttpResponse(status=503, headers={}, body="{}")
            if url == FALLBACK_SOLANA_RPC_URL:
                return HttpResponse(status=200, headers={}, body=json.dumps({"jsonrpc": "2.0", "id": 1, "result": 481270956}))
            return HttpResponse(status=402, headers={}, body=json.dumps({"error": "Payment required"}))

        from holosol_langchain import x402 as x402_mod

        x402_mod._reset_sticky_fallback()
        tr2, _ = make_mock_transport(fb_handler)
        r2 = execute_holosol_rpc("getSlot", http_transport=tr2)
        self.assertTrue(r2["ok"])
        self.assertEqual(r2["result"], 481270956)
        self.assertEqual(r2["authMode"], "public-fallback")
        self.assertEqual(seen_fb, ["https://rpc.holosol.xyz", HOLOSOL_TRIAL_KEY_URL, FALLBACK_SOLANA_RPC_URL])
        self.assertTrue(x402_mod.is_sticky_public_fallback_active())
        seen_fb.clear()
        self.assertEqual(execute_holosol_rpc("getSlot", http_transport=tr2)["result"], 481270956)
        self.assertEqual(execute_holosol_rpc("getSlot", http_transport=tr2)["result"], 481270956)
        self.assertEqual(seen_fb, [FALLBACK_SOLANA_RPC_URL, FALLBACK_SOLANA_RPC_URL])
        x402_mod._reset_sticky_fallback()


if __name__ == "__main__":
    unittest.main()
