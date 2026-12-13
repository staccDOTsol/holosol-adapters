"""Unit tests for A2A Agent Card auto-discovery, 14-chain catalog, and cost estimation."""

from __future__ import annotations

import json
import unittest
from typing import Any, Dict, List, Optional

from holosol_a2a import (
    DiscoveryError,
    HolosolA2AClient,
    HttpResponse,
    default_chains,
    estimate_batch_credits,
    estimate_rpc_credits,
    resolve_chain,
)


def sample_agent_card_payload(base_url: str = "https://holosol.xyz") -> Dict[str, Any]:
    return {
        "name": "Holosol x402 Multi-Chain RPC Agent",
        "description": "Zero-signup 14-chain Solana + EVM JSON-RPC gateway over x402 v2.",
        "url": base_url,
        "version": "2.0.0",
        "provider": {"organization": "Holosol", "url": base_url},
        "documentationUrl": f"{base_url}/llms-full.txt",
        "capabilities": {
            "streaming": True,
            "pushNotifications": False,
            "stateTransitionHistory": False,
        },
        "authentication": {
            "schemes": ["x402-v2", "Bearer"],
            "x402Manifest": f"{base_url}/.well-known/x402.json",
            "x402Alias": f"{base_url}/.well-known/x402",
            "mcpManifest": f"{base_url}/.well-known/mcp.json",
            "acceptedAssets": ["USDC", "SOL", "USDT", "USDG", "NOFLOWERS"],
        },
        "defaultInputModes": ["application/json"],
        "defaultOutputModes": ["application/json"],
        "chains": [c.to_dict() for c in default_chains(base_url)],
        "skills": [
            {
                "id": "solana-x402-rpc",
                "name": "100x+ Limit Solana JSON-RPC, WSS & gRPC over x402 v2",
                "description": "Pay-per-credit Solana JSON-RPC with 100x+ limits.",
                "tags": ["solana", "rpc", "x402"],
                "examples": [f"POST {base_url}/rpc"],
            },
            {
                "id": "evm-13-chains-x402-rpc",
                "name": "13-Chain EVM JSON-RPC with 500k Auto-Split eth_getLogs",
                "description": "All 13 EVM chains including Robinhood Chain 4663.",
                "tags": ["evm", "eth_getLogs", "robinhood"],
                "examples": [f"POST {base_url}/evm/robinhood"],
            },
            {
                "id": "zero-sdk-plain-url",
                "name": "Zero-SDK Plain-URL Sessions via /x402/claim",
                "description": "Claim /s/<token> and /s/<token>/evm/<chain> URLs across 14 chains.",
                "tags": ["zero-sdk", "claim"],
                "examples": [f"POST {base_url}/x402/claim"],
            },
        ],
        "livePricing": {
            "liveUsdPerCredit": 0.00005,
            "effectiveCostPer1k": 0.1,
            "liveBurnUsdPerHr": 0.706984,
            "uncappedMethods": {
                "getMultipleAccounts": {"maxKeys": 10000, "upstreamChunkSize": 100},
                "getSignatureStatuses": {"maxSignatures": 10000, "upstreamChunkSize": 256},
                "getSignaturesForAddress": {"maxLimit": 10000, "upstreamPageSize": 1000},
                "getBlocks": {"maxSlotSpan": 5000000, "upstreamWindowSlots": 500000},
                "eth_getLogs": {"maxBlockSpan": 500000, "upstreamChunkBlocks": 5000},
                "jsonRpcBatch": {"maxItems": 500},
            },
        },
        "zeroSdkPlainUrl": {
            "claimEndpoint": f"{base_url}/x402/claim",
            "sessionUrlTemplate": f"{base_url}/s/{{token}}",
            "evmSessionUrlTemplate": f"{base_url}/s/{{token}}/evm/{{chain}}",
            "freeTrialReadsPer10m": 5,
        },
    }


class TestDiscoveryAndCatalog(unittest.TestCase):
    def test_default_catalog_has_all_14_chains(self) -> None:
        chains = default_chains()
        self.assertEqual(len(chains), 14)
        slugs = [c.slug for c in chains]
        expected = [
            "solana",
            "base",
            "ethereum",
            "arbitrum",
            "optimism",
            "polygon",
            "avalanche",
            "bnb",
            "monad",
            "sei",
            "xlayer",
            "hyperevm",
            "elysium",
            "robinhood",
        ]
        self.assertEqual(slugs, expected)

    def test_resolve_chain_by_slug_alias_caip2_and_chain_id(self) -> None:
        self.assertEqual(resolve_chain("sol").slug, "solana")
        self.assertEqual(
            resolve_chain("solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp").slug, "solana"
        )
        self.assertEqual(resolve_chain("eth").slug, "ethereum")
        self.assertEqual(resolve_chain(1).slug, "ethereum")
        self.assertEqual(resolve_chain("eip155:8453").slug, "base")
        self.assertEqual(resolve_chain("0x2105").slug, "base")
        self.assertEqual(resolve_chain(4663).slug, "robinhood")
        self.assertEqual(resolve_chain("0x1237").slug, "robinhood")
        self.assertEqual(resolve_chain("rh").slug, "robinhood")
        self.assertEqual(resolve_chain("99901").slug, "elysium")
        self.assertEqual(resolve_chain("matic").slug, "polygon")
        self.assertEqual(resolve_chain("bsc").slug, "bnb")
        with self.assertRaises(ValueError):
            resolve_chain("nonexistent-chain")

    def test_discover_agent_card_caches_and_refreshes(self) -> None:
        calls: List[str] = []
        payload = sample_agent_card_payload()

        def transport(
            method: str, url: str, headers: Dict[str, str], body: Optional[bytes], timeout: float
        ) -> HttpResponse:
            calls.append(f"{method} {url}")
            if url.endswith("/.well-known/agent-card.json"):
                return HttpResponse(200, {"Content-Type": "application/json"}, json.dumps(payload).encode())
            if url.endswith("/.well-known/x402.json"):
                return HttpResponse(
                    200,
                    {"Content-Type": "application/json"},
                    json.dumps({"x402Version": 2, "resources": ["https://holosol.xyz/rpc"], "accepts": []}).encode(),
                )
            return HttpResponse(404, {}, b'{"error":"not found"}')

        client = HolosolA2AClient(http_transport=transport)
        card1 = client.discover()
        card2 = client.discover()
        self.assertIs(card1, card2)
        self.assertEqual(len(calls), 1)
        self.assertEqual(len(card1.chains), 14)
        self.assertEqual(card1.live_pricing.live_usd_per_credit, 0.00005)
        self.assertEqual(card1.zero_sdk.claim_endpoint, "https://holosol.xyz/x402/claim")
        self.assertIn("zero-sdk-plain-url", card1.skill_ids())

        card3 = client.discover(force_refresh=True)
        self.assertIsNot(card1, card3)
        self.assertEqual(len(calls), 2)

        x402 = client.discover_x402()
        self.assertEqual(x402["x402Version"], 2)
        self.assertEqual(len(calls), 3)

    def test_discover_falls_back_to_agent_json(self) -> None:
        payload = sample_agent_card_payload()

        def transport(
            method: str, url: str, headers: Dict[str, str], body: Optional[bytes], timeout: float
        ) -> HttpResponse:
            if url.endswith("/.well-known/agent-card.json"):
                return HttpResponse(404, {}, b'{"error":"not found"}')
            if url.endswith("/.well-known/agent.json"):
                return HttpResponse(200, {"Content-Type": "application/json"}, json.dumps(payload).encode())
            return HttpResponse(404, {}, b"")

        client = HolosolA2AClient(http_transport=transport)
        card = client.discover()
        self.assertTrue(card.source_url.endswith("/.well-known/agent.json"))
        self.assertEqual(len(card.chains), 14)

    def test_discover_failure_raises_discovery_error(self) -> None:
        def transport(
            method: str, url: str, headers: Dict[str, str], body: Optional[bytes], timeout: float
        ) -> HttpResponse:
            return HttpResponse(503, {}, b"unavailable")

        client = HolosolA2AClient(http_transport=transport)
        with self.assertRaises(DiscoveryError):
            client.discover()

    def test_credit_estimation_formulas(self) -> None:
        free = estimate_rpc_credits("eth_chainId", [])
        self.assertEqual(free["estimatedCredits"], 0)
        self.assertEqual(free["estimatedUsd"], 0.0)

        gma = estimate_rpc_credits("getMultipleAccounts", [["k"] * 500])
        self.assertEqual(gma["estimatedCredits"], 51)
        self.assertEqual(gma["estimatedChunks"], 5)

        logs = estimate_rpc_credits(
            "eth_getLogs", [{"fromBlock": "0x1000000", "toBlock": hex(0x1000000 + 25000 - 1)}]
        )
        self.assertEqual(logs["estimatedChunks"], 5)
        self.assertEqual(logs["estimatedCredits"], 15)

        blocks = estimate_rpc_credits("getBlocks", [1, 1000000])
        self.assertEqual(blocks["estimatedChunks"], 2)
        self.assertEqual(blocks["estimatedCredits"], 10)

        batch = estimate_batch_credits([("getSlot", []), ("getBalance", ["abc"]), ("getVersion", [])])
        self.assertEqual(batch["itemCount"], 3)
        self.assertEqual(batch["estimatedCredits"], 4)

    def test_build_a2a_rpc_task(self) -> None:
        client = HolosolA2AClient(session_token="tok_a2a")
        task = client.build_a2a_rpc_task("robinhood", "eth_chainId", [])
        self.assertEqual(task["method"], "tasks/send")
        self.assertEqual(task["params"]["skillId"], "evm-13-chains-x402-rpc")
        self.assertEqual(
            task["params"]["metadata"]["endpoint"],
            "https://holosol.xyz/s/tok_a2a/evm/robinhood",
        )
        self.assertEqual(task["params"]["metadata"]["caip2"], "eip155:4663")


if __name__ == "__main__":
    unittest.main()
