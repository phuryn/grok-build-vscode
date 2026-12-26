#!/usr/bin/env python3
"""Check Windows shim arguments, the modes' tools and the effort ceiling without starting Claude Code."""
import contextlib
import io
import os
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest import mock

import claude_agent


class BatchShimTests(unittest.TestCase):
    def build(self, binary, *, schema=None, model=None):
        args = SimpleNamespace(mcp=False, budget=None, max_turns=None, schema_text=schema)
        with mock.patch.object(claude_agent, "IS_WINDOWS", True):
            return claude_agent.build_command(binary, "consult", model, "high", None, [], args)

    def test_batch_shims_refuse_json_schema(self):
        for binary in ("claude.cmd", "claude.BAT"):
            with self.subTest(binary=binary), contextlib.redirect_stderr(io.StringIO()) as err:
                with self.assertRaises(SystemExit) as failure:
                    self.build(binary, schema='{"type": "object"}')
                self.assertEqual(failure.exception.code, 1)
                self.assertIn("install the native claude binary", err.getvalue())
                self.assertIn("drop --schema", err.getvalue())

    def test_batch_shim_checks_other_arguments(self):
        for char in '\r\n"%!^&|<>':
            with self.subTest(char=char), contextlib.redirect_stderr(io.StringIO()):
                with self.assertRaises(SystemExit):
                    self.build("claude.cmd", model=f"test{char}model")

    def test_batch_shim_version_probe_checks_binary_path(self):
        with mock.patch.object(claude_agent, "IS_WINDOWS", True), \
                mock.patch.object(subprocess, "run") as run, contextlib.redirect_stderr(io.StringIO()):
            run.return_value.stdout = "2.1.259"
            with self.assertRaises(SystemExit):
                claude_agent.claude_version("C:/100%/claude.cmd")
            run.assert_not_called()

    def test_native_schema_and_safe_batch_arguments_pass(self):
        schema = '{"type": "object"}'
        self.assertEqual(self.build("claude.exe", schema=schema)[-2:], ["--json-schema", schema])
        self.assertEqual(self.build("claude.cmd", model="sonnet")[-2:], ["--model", "sonnet"])


class EffortCeilingTests(unittest.TestCase):
    def dry_run(self, *arguments, saved=None, key=None):
        with tempfile.TemporaryDirectory() as folder, \
                mock.patch.object(sys, "argv", ["claude_agent.py", "--cwd", folder, "--dry-run", *arguments, "Hello"]), \
                mock.patch.object(claude_agent, "read_state", return_value=saved or {}), \
                mock.patch.object(claude_agent, "find_claude_bin", return_value="claude.exe"), \
                mock.patch.object(claude_agent, "claude_version", return_value=(2, 1, 355)), \
                mock.patch.dict(os.environ), \
                contextlib.redirect_stderr(io.StringIO()) as errors, \
                contextlib.redirect_stdout(io.StringIO()) as output:
            os.environ.pop("CLAUDE_CODE_EFFORT_LEVEL", None)
            os.environ.pop("ANTHROPIC_API_KEY", None)
            if key:
                os.environ["ANTHROPIC_API_KEY"] = key
            claude_agent.main()
        self.errors = errors.getvalue()
        return output.getvalue()

    def test_a_run_that_would_bill_an_api_key_says_so_without_printing_it(self):
        for key in (None, "synthetic-key"):
            with self.subTest(key=key):
                self.dry_run(key=key)
                self.assertEqual("bills that key per token" in self.errors, bool(key))
                self.assertNotIn("synthetic-key", self.errors)

    def test_only_a_builder_gets_a_shell(self):
        # dontAsk runs what the user's settings allow, so a peer with Bash could write (2026-12-25).
        for mode in ("consult", "review"):
            with self.subTest(mode=mode):
                self.assertIn("--tools Read,Grep,Glob ", self.dry_run("--mode", mode) + " ")
        self.assertNotIn("--tools", self.dry_run("--mode", "build", "--deck", "none"))

    def test_a_new_builder_waits_for_its_flight_deck(self):
        # A resume whose old session is gone starts a new builder too. A preview starts nothing.
        self.assertIn("--effort", self.dry_run("--mode", "build"))
        saved = {"session": "synthetic", "mode": "build", "effort": "high"}
        opened = {"init": {"session_id": "s-2"}, "result": None}
        for state, deck, runs in (({}, (), 0), ({}, ("--deck", "none"), 1),
                                  (saved, (), 1), (saved, ("--deck", "missing.md"), 1), (saved, ("--deck", "none"), 2)):
            with self.subTest(state=state, deck=deck), tempfile.TemporaryDirectory() as folder, \
                    mock.patch.object(sys, "argv", ["claude_agent.py", "--cwd", folder, "--mode", "build", *deck, "Hello"]), \
                    mock.patch.object(claude_agent, "read_state", return_value=state), \
                    mock.patch.object(claude_agent, "write_state", side_effect=SystemExit("started")), \
                    mock.patch.object(claude_agent, "find_claude_bin", return_value="claude.exe"), \
                    mock.patch.object(claude_agent, "claude_version", return_value=(2, 1, 355)), \
                    mock.patch.object(claude_agent, "could_not_open", return_value=True), \
                    mock.patch.object(claude_agent, "run_claude", return_value=opened) as run, \
                    contextlib.redirect_stderr(io.StringIO()) as errors:
                with self.assertRaises(SystemExit) as stopped:
                    claude_agent.main()
                self.assertEqual(run.call_count, runs)
                self.assertEqual(stopped.exception.code == "started", deck == ("--deck", "none"))
                self.assertEqual("--deck" in errors.getvalue(), deck != ("--deck", "none"))

    def test_every_mode_runs_at_xhigh_by_default(self):
        for mode in claude_agent.MODES:
            with self.subTest(mode=mode):
                self.assertIn("--effort xhigh", self.dry_run("--mode", mode, "--deck", "none"))

    def test_a_session_saved_at_max_resumes_at_xhigh(self):
        saved = {"session": "synthetic", "mode": "consult", "effort": "max"}
        output = self.dry_run(saved=saved)
        self.assertIn("--resume synthetic", output)
        self.assertIn("--effort xhigh", output)

    def test_max_in_the_environment_never_reaches_a_run(self):
        for level, kept in (("max", None), ("high", "high")):
            with self.subTest(level=level), \
                    mock.patch.object(claude_agent, "run_claude", side_effect=SystemExit(0)) as run, \
                    mock.patch.object(claude_agent, "read_state", return_value={}), \
                    mock.patch.object(claude_agent, "find_claude_bin", return_value="claude.exe"), \
                    mock.patch.object(claude_agent, "claude_version", return_value=(2, 1, 355)), \
                    mock.patch.object(sys, "argv", ["claude_agent.py", "--mode", "build", "--deck", "none", "Hello"]), \
                    mock.patch.dict(os.environ, {"CLAUDE_CODE_EFFORT_LEVEL": level}), \
                    contextlib.redirect_stderr(io.StringIO()):
                with self.assertRaises(SystemExit):
                    claude_agent.main()
                self.assertEqual(run.call_args.args[3].get("CLAUDE_CODE_EFFORT_LEVEL"), kept)

    def test_max_is_refused(self):
        with self.assertRaises(SystemExit) as failure:
            self.dry_run("--effort", "max")
        self.assertEqual(failure.exception.code, 2)


if __name__ == "__main__":
    unittest.main()
