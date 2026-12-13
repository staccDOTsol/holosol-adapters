#!/usr/bin/env python3
"""Validation and end-to-end tests for Holosol SuperRPC IDE MCP configs & installer."""

import base64
import json
import os
import re
import stat
import subprocess
import sys
import tempfile
import unittest
import urllib.parse
import urllib.request
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
CONFIGS_DIR = ROOT_DIR / "configs"
INSTALLER = ROOT_DIR / "install-mcp.sh"
README = ROOT_DIR / "README.md"

EXPECTED_ENDPOINT = "https://holosol.xyz/mcp"
EXPECTED_REGISTRY_ID = "xyz.holosol/superrpc"
EXPECTED_SERVER_KEY = "holosol-superrpc"
EXPECTED_CLIENTS = [
    "claude-desktop",
    "cursor",
    "windsurf",
    "cline",
    "zed",
    "vscode",
    "openclaw",
]
EXPECTED_CHAINS = [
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

RUN_LIVE = os.environ.get("HOLOSOL_LIVE_TEST", "0") == "1"


def run_installer(args, env=None):
    merged_env = os.environ.copy()
    if env:
        merged_env.update(env)
    return subprocess.run(
        [str(INSTALLER), *args],
        env=merged_env,
        capture_output=True,
        text=True,
        check=False,
    )


class TestConfigFiles(unittest.TestCase):
    def test_all_seven_client_configs_valid_json_and_schema(self):
        schema_checks = {
            "claude-desktop": (["mcpServers"], lambda e: e["command"] == "npx" and EXPECTED_ENDPOINT in e["args"]),
            "cursor": (["mcpServers"], lambda e: e.get("url") == EXPECTED_ENDPOINT),
            "windsurf": (["mcpServers"], lambda e: e.get("serverUrl") == EXPECTED_ENDPOINT),
            "cline": (
                ["mcpServers"],
                lambda e: e.get("url") == EXPECTED_ENDPOINT
                and e.get("type") == "streamableHttp"
                and e.get("disabled") is False
                and "holosol_rpc_call" not in e.get("autoApprove", []),
            ),
            "zed": (["context_servers"], lambda e: e.get("url") == EXPECTED_ENDPOINT),
            "vscode": (["servers"], lambda e: e.get("url") == EXPECTED_ENDPOINT and e.get("type") == "http"),
            "openclaw": (
                ["mcp", "servers"],
                lambda e: e.get("url") == EXPECTED_ENDPOINT and e.get("transport") == "streamable-http",
            ),
        }
        self.assertEqual(set(schema_checks.keys()), set(EXPECTED_CLIENTS))

        for client, (path_keys, validator) in schema_checks.items():
            cfg_file = CONFIGS_DIR / f"{client}.mcp.json"
            self.assertTrue(cfg_file.is_file(), f"Missing {cfg_file}")
            with cfg_file.open("r", encoding="utf-8") as fh:
                data = json.load(fh)
            node = data
            for key in path_keys:
                self.assertIn(key, node, f"{client}: missing key {key}")
                node = node[key]
            self.assertIn(EXPECTED_SERVER_KEY, node, f"{client}: missing {EXPECTED_SERVER_KEY}")
            entry = node[EXPECTED_SERVER_KEY]
            self.assertTrue(validator(entry), f"{client}: entry failed schema check: {entry}")

    def test_manifest_json_complete_and_deeplinks_decode(self):
        manifest_path = CONFIGS_DIR / "manifest.json"
        with manifest_path.open("r", encoding="utf-8") as fh:
            manifest = json.load(fh)

        self.assertEqual(manifest["registryId"], EXPECTED_REGISTRY_ID)
        self.assertEqual(manifest["serverKey"], EXPECTED_SERVER_KEY)
        self.assertEqual(manifest["endpoint"], EXPECTED_ENDPOINT)
        self.assertEqual([c["id"] for c in manifest["clients"]], EXPECTED_CLIENTS)
        self.assertEqual(manifest["authModes"]["zeroSdkSession"]["claimEndpoint"], "https://holosol.xyz/x402/claim")
        self.assertEqual(manifest["authModes"]["zeroSdkSession"]["sessionMcpEndpoint"], "https://holosol.xyz/mcp")
        self.assertEqual(manifest["authModes"]["zeroSdkSession"]["sessionHeader"], "X-Holosol-Session")
        self.assertEqual(manifest["authModes"]["zeroSdkSession"]["solanaSessionRpcTemplate"], "https://holosol.xyz/s/{token}")

        # Validate Cursor base64 deeplink
        cursor_link = manifest["deeplinks"]["cursor"]
        parsed_cursor = urllib.parse.urlparse(cursor_link)
        qs = urllib.parse.parse_qs(parsed_cursor.query)
        self.assertEqual(qs["name"], [EXPECTED_SERVER_KEY])
        cursor_payload = json.loads(base64.b64decode(qs["config"][0]).decode("utf-8"))
        self.assertEqual(cursor_payload, {"url": EXPECTED_ENDPOINT})

        # Validate VS Code & Insiders deeplinks
        for key in ("vscode", "vscodeInsiders"):
            link = manifest["deeplinks"][key]
            raw_query = link.split("?", 1)[1]
            decoded = json.loads(urllib.parse.unquote(raw_query))
            self.assertEqual(decoded["name"], EXPECTED_SERVER_KEY)
            self.assertEqual(decoded["type"], "http")
            self.assertEqual(decoded["url"], EXPECTED_ENDPOINT)

        # Ensure README references the exact same deeplinks
        readme_text = README.read_text(encoding="utf-8")
        for key, link in manifest["deeplinks"].items():
            self.assertIn(link, readme_text, f"README missing deeplink for {key}")

    def test_chains_json_covers_all_14_chains_and_both_payment_modes(self):
        with (CONFIGS_DIR / "chains.json").open("r", encoding="utf-8") as fh:
            chains_doc = json.load(fh)

        self.assertEqual(chains_doc["registryId"], EXPECTED_REGISTRY_ID)
        self.assertEqual(chains_doc["count"], 14)
        self.assertEqual(len(chains_doc["chains"]), 14)
        slugs = [c["slug"] for c in chains_doc["chains"]]
        self.assertEqual(slugs, EXPECTED_CHAINS)

        for chain in chains_doc["chains"]:
            if chain["family"] == "solana":
                self.assertEqual(chain["rpcEndpoint"], "https://holosol.xyz/rpc")
                self.assertEqual(chain["zeroSdkRpcTemplate"], "https://holosol.xyz/s/{token}")
            else:
                self.assertEqual(chain["rpcEndpoint"], f"https://holosol.xyz/evm/{chain['slug']}")
                self.assertEqual(chain["zeroSdkRpcTemplate"], f"https://holosol.xyz/s/{{token}}/evm/{chain['slug']}")
            self.assertTrue(chain["caip2"])
            self.assertTrue(chain["freeProbeMethod"])

    def test_hygiene_no_secrets_or_disallowed_prose_dashes(self):
        readme_text = README.read_text(encoding="utf-8")
        # No em dash or en dash in README prose
        self.assertNotIn("\u2014", readme_text, "Disallowed em dash in README.md")
        self.assertNotIn("\u2013", readme_text, "Disallowed en dash in README.md")

        # Scan all repo files for accidental secret/IP leaks
        secret_patterns = [
            re.compile(r"api-key=[0-9a-f-]{16,}", re.I),
            re.compile(r"-----BEGIN .*PRIVATE KEY-----"),
            re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b"),
        ]
        for path in [README, INSTALLER, *CONFIGS_DIR.glob("*.json")]:
            content = path.read_text(encoding="utf-8")
            for pat in secret_patterns:
                self.assertIsNone(pat.search(content), f"Potential secret/IP match in {path}: {pat.pattern}")


class TestInstallerScript(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory(prefix="holosol-mcp-test-")
        self.fake_home = Path(self.tmpdir.name) / "home"
        self.fake_home.mkdir(parents=True, exist_ok=True)
        self.env = {"HOME": str(self.fake_home), "HOLOSOL_SESSION_TOKEN": ""}

    def tearDown(self):
        self.tmpdir.cleanup()

    def _expected_paths(self):
        is_mac = sys.platform == "darwin"
        if is_mac:
            app_support = self.fake_home / "Library" / "Application Support"
            return {
                "claude-desktop": app_support / "Claude" / "claude_desktop_config.json",
                "cursor": self.fake_home / ".cursor" / "mcp.json",
                "windsurf": self.fake_home / ".codeium" / "windsurf" / "mcp_config.json",
                "cline": app_support / "Code" / "User" / "globalStorage" / "saoudrizwan.claude-dev" / "settings" / "cline_mcp_settings.json",
                "zed": self.fake_home / ".config" / "zed" / "settings.json",
                "vscode": app_support / "Code" / "User" / "mcp.json",
                "openclaw": self.fake_home / ".openclaw" / "openclaw.json",
            }
        cfg = self.fake_home / ".config"
        return {
            "claude-desktop": cfg / "Claude" / "claude_desktop_config.json",
            "cursor": self.fake_home / ".cursor" / "mcp.json",
            "windsurf": self.fake_home / ".codeium" / "windsurf" / "mcp_config.json",
            "cline": cfg / "Code" / "User" / "globalStorage" / "saoudrizwan.claude-dev" / "settings" / "cline_mcp_settings.json",
            "zed": cfg / "zed" / "settings.json",
            "vscode": cfg / "Code" / "User" / "mcp.json",
            "openclaw": self.fake_home / ".openclaw" / "openclaw.json",
        }

    def test_installer_is_executable_and_lists_all_clients(self):
        self.assertTrue(os.access(INSTALLER, os.X_OK), "install-mcp.sh must be executable")
        res = run_installer(["--list"], env=self.env)
        self.assertEqual(res.returncode, 0, res.stderr)
        for client in EXPECTED_CLIENTS:
            self.assertIn(client, res.stdout)

    def test_dry_run_writes_no_files(self):
        res = run_installer(["--all", "--dry-run"], env=self.env)
        self.assertEqual(res.returncode, 0, res.stderr)
        for client, path in self._expected_paths().items():
            self.assertFalse(path.exists(), f"--dry-run should not create {client}: {path}")
            self.assertIn(f"[dry-run] {client}", res.stdout)

    def test_install_all_and_idempotency(self):
        res = run_installer(["--all", "--no-backup"], env=self.env)
        self.assertEqual(res.returncode, 0, res.stderr)

        paths = self._expected_paths()
        first_snapshots = {}
        for client, path in paths.items():
            self.assertTrue(path.is_file(), f"Missing installed config for {client}: {path}")
            raw = path.read_text(encoding="utf-8")
            parsed = json.loads(raw)
            first_snapshots[client] = parsed

        # Second run should be strictly idempotent
        res2 = run_installer(["--all", "--no-backup"], env=self.env)
        self.assertEqual(res2.returncode, 0, res2.stderr)
        for client, path in paths.items():
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), first_snapshots[client])

    def test_non_destructive_merge_including_jsonc_and_uninstall(self):
        paths = self._expected_paths()

        # Seed Cursor with an existing server
        paths["cursor"].parent.mkdir(parents=True, exist_ok=True)
        paths["cursor"].write_text(
            json.dumps({"mcpServers": {"existing-tool": {"url": "https://example.org/mcp"}}}, indent=2),
            encoding="utf-8",
        )

        # Seed Zed with JSONC comments and trailing commas
        paths["zed"].parent.mkdir(parents=True, exist_ok=True)
        paths["zed"].write_text(
            '{\n  // User theme setting\n  "theme": "One Dark",\n  "context_servers": {\n    /* Keep me */\n    "other-mcp": {\n      "url": "https://other.example/mcp",\n    },\n  },\n}\n',
            encoding="utf-8",
        )

        # Seed OpenClaw with JSON5-style comments + unrelated agent config
        paths["openclaw"].parent.mkdir(parents=True, exist_ok=True)
        paths["openclaw"].write_text(
            '{\n  // Workspace config\n  "agents": {"defaults": {"workspace": "~/.openclaw/workspace"}},\n  "mcp": {\n    "servers": {\n      "fs": {"command": "npx", "args": ["-y", "fs-mcp"],},\n    },\n  },\n}\n',
            encoding="utf-8",
        )

        # Install using --detected (should pick only cursor, zed, openclaw)
        res = run_installer(["--detected"], env=self.env)
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertFalse(paths["windsurf"].exists())

        # Verify Cursor preserved existing-tool + created backup
        cursor_data = json.loads(paths["cursor"].read_text(encoding="utf-8"))
        self.assertIn("existing-tool", cursor_data["mcpServers"])
        self.assertEqual(cursor_data["mcpServers"][EXPECTED_SERVER_KEY]["url"], EXPECTED_ENDPOINT)
        self.assertTrue(any(paths["cursor"].parent.glob("mcp.json.bak.*")), "Expected .bak backup")

        # Verify Zed preserved theme + other-mcp
        zed_data = json.loads(paths["zed"].read_text(encoding="utf-8"))
        self.assertEqual(zed_data["theme"], "One Dark")
        self.assertIn("other-mcp", zed_data["context_servers"])
        self.assertEqual(zed_data["context_servers"][EXPECTED_SERVER_KEY]["url"], EXPECTED_ENDPOINT)

        # Verify OpenClaw preserved agents + fs server
        oc_data = json.loads(paths["openclaw"].read_text(encoding="utf-8"))
        self.assertEqual(oc_data["agents"]["defaults"]["workspace"], "~/.openclaw/workspace")
        self.assertIn("fs", oc_data["mcp"]["servers"])
        self.assertEqual(oc_data["mcp"]["servers"][EXPECTED_SERVER_KEY]["url"], EXPECTED_ENDPOINT)
        self.assertEqual(oc_data["mcp"]["servers"][EXPECTED_SERVER_KEY]["transport"], "streamable-http")

        # Uninstall removes only holosol-superrpc
        res_u = run_installer(["--uninstall", "--no-backup", "cursor", "zed", "openclaw"], env=self.env)
        self.assertEqual(res_u.returncode, 0, res_u.stderr)
        self.assertNotIn(EXPECTED_SERVER_KEY, json.loads(paths["cursor"].read_text())["mcpServers"])
        self.assertIn("existing-tool", json.loads(paths["cursor"].read_text())["mcpServers"])
        self.assertNotIn(EXPECTED_SERVER_KEY, json.loads(paths["zed"].read_text())["context_servers"])
        self.assertIn("other-mcp", json.loads(paths["zed"].read_text())["context_servers"])
        self.assertNotIn(EXPECTED_SERVER_KEY, json.loads(paths["openclaw"].read_text())["mcp"]["servers"])
        self.assertIn("fs", json.loads(paths["openclaw"].read_text())["mcp"]["servers"])

    def test_workspace_install_cursor_and_vscode(self):
        ws = Path(self.tmpdir.name) / "project"
        ws.mkdir()
        res = run_installer(["--workspace", str(ws), "cursor", "vscode"], env=self.env)
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertEqual(
            json.loads((ws / ".cursor" / "mcp.json").read_text())["mcpServers"][EXPECTED_SERVER_KEY]["url"],
            EXPECTED_ENDPOINT,
        )
        self.assertEqual(
            json.loads((ws / ".vscode" / "mcp.json").read_text())["servers"][EXPECTED_SERVER_KEY]["url"],
            EXPECTED_ENDPOINT,
        )

    def test_zero_sdk_session_path_and_header_modes_plus_redaction(self):
        dummy_tok = "tok_synthetic_test_0000"
        # Header mode (default): keeps https://holosol.xyz/mcp, sets X-Holosol-Session header, sets 0600, redacts dry-run stdout
        res_dry = run_installer(["--session-token", dummy_tok, "--dry-run", "cursor"], env=self.env)
        self.assertEqual(res_dry.returncode, 0, res_dry.stderr)
        self.assertNotIn(dummy_tok, res_dry.stdout)

        res_hdr = run_installer(
            ["--session-token", dummy_tok, "--all", "--no-backup"],
            env=self.env,
        )
        self.assertEqual(res_hdr.returncode, 0, res_hdr.stderr)
        self.assertNotIn(dummy_tok, res_hdr.stdout)

        paths = self._expected_paths()
        cd_args = json.loads(paths["claude-desktop"].read_text())["mcpServers"][EXPECTED_SERVER_KEY]["args"]
        self.assertIn(EXPECTED_ENDPOINT, cd_args)
        self.assertIn(f"X-Holosol-Session:{dummy_tok}", cd_args)
        vs_entry = json.loads(paths["vscode"].read_text())["servers"][EXPECTED_SERVER_KEY]
        self.assertEqual(vs_entry["url"], EXPECTED_ENDPOINT)
        self.assertEqual(vs_entry["headers"]["X-Holosol-Session"], dummy_tok)
        ws_entry = json.loads(paths["windsurf"].read_text())["mcpServers"][EXPECTED_SERVER_KEY]
        self.assertEqual(ws_entry["serverUrl"], EXPECTED_ENDPOINT)
        self.assertEqual(ws_entry["headers"]["X-Holosol-Session"], dummy_tok)
        mode = stat.S_IMODE(paths["cursor"].stat().st_mode)
        self.assertEqual(mode, 0o600, f"Expected 0600 permissions when token embedded, got {oct(mode)}")

        # Explicit path mode: rewrites to /s/<token>/mcp and redacts dry-run stdout
        res_dry_path = run_installer(["--session-token", dummy_tok, "--session-mode", "path", "--dry-run", "cursor"], env=self.env)
        self.assertEqual(res_dry_path.returncode, 0, res_dry_path.stderr)
        self.assertNotIn(dummy_tok, res_dry_path.stdout)
        self.assertIn("<redacted>", res_dry_path.stdout)

        res_path = run_installer(["--session-token", dummy_tok, "--session-mode", "path", "--all", "--no-backup"], env=self.env)
        self.assertEqual(res_path.returncode, 0, res_path.stderr)
        self.assertNotIn(dummy_tok, res_path.stdout)

        expected_zero_url = f"https://holosol.xyz/s/{dummy_tok}/mcp"
        self.assertEqual(
            json.loads(paths["cursor"].read_text())["mcpServers"][EXPECTED_SERVER_KEY]["url"],
            expected_zero_url,
        )
        self.assertEqual(
            json.loads(paths["windsurf"].read_text())["mcpServers"][EXPECTED_SERVER_KEY]["serverUrl"],
            expected_zero_url,
        )
        self.assertIn(
            expected_zero_url,
            json.loads(paths["claude-desktop"].read_text())["mcpServers"][EXPECTED_SERVER_KEY]["args"],
        )

    def test_print_urls_lists_all_14_chains_and_keeps_token_redacted_by_default(self):
        dummy_tok = "tok_synthetic_print_9999"
        res = run_installer(["--session-token", dummy_tok, "--print-urls"], env=self.env)
        self.assertEqual(res.returncode, 0, res.stderr)
        self.assertNotIn(dummy_tok, res.stdout)
        self.assertIn("https://holosol.xyz/s/{token}", res.stdout)
        self.assertNotIn("https://holosol.xyz/s/{token}/rpc", res.stdout)
        for slug in EXPECTED_CHAINS:
            self.assertIn(slug, res.stdout)


@unittest.skipUnless(RUN_LIVE, "Set HOLOSOL_LIVE_TEST=1 to run live endpoint checks")
class TestLiveEndpoint(unittest.TestCase):
    def test_live_verify_flag(self):
        res = run_installer(["--verify"])
        self.assertEqual(res.returncode, 0, f"stderr={res.stderr} stdout={res.stdout}")
        self.assertIn("OK:", res.stdout)
        self.assertIn("holosol_chains", res.stdout)

    def test_live_x402_manifest_matches_14_chains(self):
        req = urllib.request.Request(
            "https://holosol.xyz/.well-known/x402.json",
            headers={"User-Agent": "holosol-ide-mcp-test/1.0"},
        )
        with urllib.request.urlopen(req, timeout=12) as resp:
            self.assertEqual(resp.status, 200)
            live = json.loads(resp.read().decode("utf-8"))
        live_slugs = [c["slug"] for c in live["chains"]]
        self.assertEqual(live_slugs, EXPECTED_CHAINS)


if __name__ == "__main__":
    unittest.main(verbosity=2)
