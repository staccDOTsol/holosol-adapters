"""Unit tests for CrewAI BaseTool and AutoGen (v0.4 + AG2/v0.2) adapters."""

from __future__ import annotations

import base64
import json
import unittest
from typing import Any, Callable, Dict, List, Optional

from holosol_a2a import (
    HolosolA2AClient,
    HolosolAutoGenToolkit,
    HttpResponse,
    get_autogen_tools,
    get_crewai_tools,
)
from tests.test_discovery_and_catalog import sample_agent_card_payload


def _make_mock_transport(require_session_for_paid: bool = True):
    state: Dict[str, Any] = {"urls": []}
    card = sample_agent_card_payload()

    def transport(
        method: str, url: str, headers: Dict[str, str], body: Optional[bytes], timeout: float
    ) -> HttpResponse:
        state["urls"].append(url)
        if url.endswith("/.well-known/agent-card.json"):
            return HttpResponse(200, {"Content-Type": "application/json"}, json.dumps(card).encode())
        if url.endswith("/.well-known/x402.json"):
            return HttpResponse(
                200,
                {"Content-Type": "application/json"},
                json.dumps({"x402Version": 2, "resources": ["https://holosol.xyz/rpc"], "accepts": [{}]}).encode(),
            )
        if url == "https://holosol.xyz/x402/claim":
            req = json.loads(body.decode("utf-8")) if body else {}
            return HttpResponse(
                200,
                {"Content-Type": "application/json", "X-Holosol-Credits-Remaining": "10000"},
                json.dumps(
                    {
                        "token": "tok_shared_crew",
                        "chain": req.get("chain"),
                        "creditsGranted": 10000,
                        "usdCredited": 0.5,
                    }
                ).encode(),
            )

        req = json.loads(body.decode("utf-8")) if body else {}
        rpc_method = req.get("method")
        if require_session_for_paid and "/s/tok_shared_crew" not in url and rpc_method not in ("getVersion", "eth_chainId"):
            challenge = {
                "x402Version": 2,
                "error": "PAYMENT-SIGNATURE or /x402/claim session required",
                "accepts": [{"scheme": "exact", "network": "eip155:4663", "amount": "100"}],
            }
            hdr = base64.b64encode(json.dumps(challenge).encode()).decode("ascii")
            return HttpResponse(402, {"PAYMENT-REQUIRED": hdr}, json.dumps(challenge).encode())

        return HttpResponse(
            200,
            {"Content-Type": "application/json", "X-Holosol-Credits-Remaining": "9998"},
            json.dumps({"jsonrpc": "2.0", "id": req.get("id", 1), "result": {"method": rpc_method, "ok": True}}).encode(),
        )

    return transport, state


class _MockAG2Agent:
    """Minimal mock mimicking AutoGen v0.2 / AG2 register_for_llm & register_for_execution."""

    def __init__(self) -> None:
        self.llm_registered: Dict[str, Dict[str, Any]] = {}
        self.exec_registered: Dict[str, Callable[..., Any]] = {}

    def register_for_llm(self, *, name: str, description: str):
        def decorator(fn: Callable[..., Any]) -> Callable[..., Any]:
            self.llm_registered[name] = {"description": description, "fn": fn}
            return fn

        return decorator

    def register_for_execution(self, *, name: str):
        def decorator(fn: Callable[..., Any]) -> Callable[..., Any]:
            self.exec_registered[name] = fn
            return fn

        return decorator


class TestCrewAIAndAutoGenTools(unittest.TestCase):
    def test_crewai_tools_discover_402_claim_and_shared_session_unlock(self) -> None:
        transport, state = _make_mock_transport(require_session_for_paid=True)
        client = HolosolA2AClient(http_transport=transport)
        tools = {t.name: t for t in get_crewai_tools(client=client)}

        self.assertEqual(
            set(tools.keys()),
            {
                "holosol_discover_agent_card",
                "holosol_claim_session",
                "holosol_rpc_call",
                "holosol_estimate_price",
            },
        )

        # 1. Discover Agent Card + x402 manifest
        disc = json.loads(tools["holosol_discover_agent_card"].run(include_x402_manifest=True))
        self.assertTrue(disc["ok"])
        self.assertEqual(disc["agentCard"]["chainCount"], 14)
        self.assertEqual(disc["x402"]["x402Version"], 2)

        # 2. Paid call before claim returns structured 402 guidance instead of crashing agent loop
        pre = json.loads(tools["holosol_rpc_call"].run(chain="robinhood", method="eth_blockNumber"))
        self.assertFalse(pre["ok"])
        self.assertEqual(pre["error"], "payment_required")
        self.assertEqual(pre["statusCode"], 402)
        self.assertEqual(
            pre["paymentRequired"]["zeroSdkClaimHint"]["claimEndpoint"],
            "https://holosol.xyz/x402/claim",
        )

        # 3. Claim Zero-SDK session via CrewAI claim tool
        claimed = json.loads(
            tools["holosol_claim_session"].run(chain="solana", tx_hash="5xCrewClaimSig")
        )
        self.assertTrue(claimed["ok"])
        self.assertEqual(claimed["session"]["token"], "tok_shared_crew")

        # 4. Subsequent RPC call automatically routes through /s/tok_shared_crew/evm/robinhood
        post = json.loads(
            tools["holosol_rpc_call"].run(chain="robinhood", method="eth_blockNumber", params="[]")
        )
        self.assertTrue(post["ok"])
        self.assertEqual(
            post["response"]["endpoint"],
            "https://holosol.xyz/s/tok_shared_crew/evm/robinhood",
        )
        self.assertEqual(post["response"]["authMode"], "session_url")

        # 5. Price estimator tool
        est = json.loads(
            tools["holosol_estimate_price"].run(
                method="eth_getLogs",
                params='[{"fromBlock":"0x0","toBlock":"0x270f"}]',
            )
        )
        self.assertTrue(est["ok"])
        self.assertEqual(est["estimate"]["estimatedChunks"], 2)
        self.assertEqual(est["estimate"]["estimatedCredits"], 6)
        self.assertTrue(any("/s/tok_shared_crew/evm/robinhood" in u for u in state["urls"]))

    def test_autogen_toolkit_v04_ag2_and_openai_schemas(self) -> None:
        transport, _ = _make_mock_transport(require_session_for_paid=True)
        client = HolosolA2AClient(http_transport=transport)
        toolkit = HolosolAutoGenToolkit(client=client)

        fn_tools = get_autogen_tools(client=client)
        self.assertEqual(len(fn_tools), 6)

        schemas = toolkit.as_openai_schemas()
        self.assertEqual(len(schemas), 6)
        schema_names = {s["function"]["name"] for s in schemas}
        self.assertIn("holosol_discover", schema_names)
        self.assertIn("holosol_claim_session", schema_names)
        self.assertIn("holosol_eth_get_logs", schema_names)
        self.assertIn("holosol_get_multiple_accounts", schema_names)

        # Register with mock AG2 / AutoGen v0.2 agents
        caller = _MockAG2Agent()
        executor = _MockAG2Agent()
        registered = toolkit.register_with_agents(caller, executor)
        self.assertEqual(len(registered), 6)
        self.assertEqual(set(caller.llm_registered.keys()), schema_names)
        self.assertEqual(set(executor.exec_registered.keys()), schema_names)

        # Dispatch claim + uncapped eth_get_logs + get_multiple_accounts via JSON strings
        claim_out = json.loads(
            toolkit.dispatch_tool_call(
                "holosol_claim_session",
                json.dumps({"chain": "base", "tx_hash": "0xAutoGenTx"}),
            )
        )
        self.assertTrue(claim_out["ok"])

        logs_out = json.loads(
            toolkit.dispatch_tool_call(
                "holosol_eth_get_logs",
                {"chain": "arbitrum", "from_block": 1000, "to_block": 51000},
            )
        )
        self.assertTrue(logs_out["ok"])
        self.assertEqual(
            logs_out["response"]["endpoint"],
            "https://holosol.xyz/s/tok_shared_crew/evm/arbitrum",
        )

        gma_out = json.loads(
            toolkit.dispatch_tool_call(
                "holosol_get_multiple_accounts",
                {"pubkeys": '["PubA","PubB"]'},
            )
        )
        self.assertTrue(gma_out["ok"])
        self.assertEqual(
            gma_out["response"]["endpoint"],
            "https://holosol.xyz/s/tok_shared_crew",
        )

        unknown = json.loads(toolkit.dispatch_tool_call("nonexistent_tool", {}))
        self.assertFalse(unknown["ok"])
        self.assertEqual(unknown["error"], "unknown_tool")


if __name__ == "__main__":
    unittest.main()
