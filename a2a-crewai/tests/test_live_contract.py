"""Optional live contract smoke tests against https://holosol.xyz (enable with HOLOSOL_LIVE_TESTS=1)."""

from __future__ import annotations

import os
import unittest

from holosol_a2a import HolosolA2AClient, PaymentRequiredError


@unittest.skipUnless(
    os.environ.get("HOLOSOL_LIVE_TESTS") == "1",
    "Set HOLOSOL_LIVE_TESTS=1 to run live network contract tests against holosol.xyz",
)
class TestLiveHolosolContract(unittest.TestCase):
    def test_live_agent_card_discovery_and_free_probes(self) -> None:
        client = HolosolA2AClient(timeout=15.0)
        card = client.discover(force_refresh=True)
        self.assertEqual(len(card.chains), 14)
        self.assertTrue(card.authentication.x402_manifest)

        # Free probes on Solana + Robinhood 4663 + Base
        sol = client.probe_chain("solana")
        self.assertIn("solana-core", sol.result)
        rh = client.probe_chain("robinhood")
        self.assertEqual(str(rh.result).lower(), "0x1237")
        base = client.probe_chain("base")
        self.assertEqual(str(base.result).lower(), "0x2105")

    def test_live_force_402_parses_x402_v2_header(self) -> None:
        client = HolosolA2AClient(timeout=15.0)
        with self.assertRaises(PaymentRequiredError) as ctx:
            client.rpc_call("solana", "getSlot", [], force_402=True)
        self.assertEqual(ctx.exception.details.x402_version, 2)
        self.assertGreater(len(ctx.exception.details.accepts), 0)


if __name__ == "__main__":
    unittest.main()
