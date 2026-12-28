"""Offline regression tests for the newcomer reader driver."""

import argparse
from contextlib import redirect_stderr
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import tempfile
import time
import unittest
from unittest.mock import patch

import newcomer_check as driver


class NewcomerPassTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        self.journey = self.root / "journey.json"
        self.persona = self.root / "persona.txt"
        self.persona.write_text("You are a new member who wants to reserve a seat.", encoding="utf-8")
        self.terms = self.root / "terms.txt"
        self.terms.write_text("Reservation\nWaitlist", encoding="utf-8")
        (self.root / "screen.png").write_bytes(b"stub image")
        (self.root / "detail.png").write_bytes(b"stub detail")
        self.out = self.root / "output"
        self.calls = []
        codex_home = self.root / "codex-home"  # never the maintainer's own Codex config
        codex_home.mkdir()
        environment = patch.dict("os.environ", {"CODEX_HOME": str(codex_home)})
        environment.start()
        self.addCleanup(environment.stop)

    def write_journey(self, count):
        screens = [{"action": f"You opened screen {number}.", "screenshots": "screen.png", "tiled": True}
                   for number in range(1, count + 1)]
        self.journey.write_text(json.dumps(screens), encoding="utf-8")

    def options(self, agent="codex", objections=None):
        return argparse.Namespace(journey=self.journey, persona=self.persona, terms=self.terms,
                                  objections=objections,
                                  out=self.out, agent=agent, model="test-model", effort="medium")

    def fake_codex(self, command, *, cwd, input, **kwargs):
        images = [Path(command[index + 1]) for index, flag in enumerate(command) if flag == "-i"]
        self.assertTrue(all(image.is_file() for image in images))
        self.assertEqual(list(cwd.iterdir()), [])
        self.assertFalse(any((parent / ".git").exists() for parent in cwd.parents))
        self.calls.append((command, cwd, input))
        answer = Path(command[command.index("-o") + 1])
        answer.write_text(f"Answer {len(self.calls)}", encoding="utf-8")
        events = [{"type": "thread.started", "thread_id": "fake-thread"}] if len(self.calls) == 1 else []
        events.append({"type": "turn.completed"})
        stdout = "\n".join(json.dumps(event) for event in events)
        return subprocess.CompletedProcess(command, 0, stdout, "")

    def metadata(self):
        return json.loads((self.out / "run.json").read_text(encoding="utf-8"))

    def test_journey_parses_path_or_ordered_paths_relative_to_manifest(self):
        self.journey.write_text(json.dumps([
            {"action": " You opened a page. ", "screenshots": "screen.png"},
            {"action": "You opened settings.", "screenshots": ["detail.png", "screen.png"], "tiled": True},
        ]), encoding="utf-8")
        first, second = driver.load_journey(self.journey)
        self.assertEqual(first, driver.Screen("You opened a page.", [self.root / "screen.png"], False))
        self.assertEqual(second.screenshots, [self.root / "detail.png", self.root / "screen.png"])
        self.assertTrue(second.tiled)

    def test_invalid_journey_gives_screen_number(self):
        self.journey.write_text('[{"action": "Opened the list.", "screenshots": []}]', encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Screen 1 requires a screenshot"):
            driver.load_journey(self.journey)

    def test_codex_cap_first_turn_resumes_and_closing_prompt(self):
        self.write_journey(32)
        driver.run_pass(self.options(), "codex", self.fake_codex)
        self.assertEqual(len(self.calls), 32)  # 30 screens, the closing turn, the last turn
        first, reader, first_prompt = self.calls[0]
        self.assertEqual(first[:6], ["codex", "exec", "-s", "read-only", "-C", str(reader)])
        for flag in ("--skip-git-repo-check", "--ignore-user-config", "--ignore-rules", "web_search=disabled"):
            self.assertIn(flag, first)
        self.assertEqual(first[first.index("memories") - 1], "--disable")
        self.assertIn("test-model", first)
        self.assertIn("model_reasoning_effort=medium", first)
        self.assertIn("--json", first)
        self.assertIn("-i", first)
        self.assertIn("wants to reserve a seat", first_prompt)
        self.assertIn("control | what pressing it does | confidence 0-100 | can it be undone", first_prompt)
        self.assertNotIn("Waitlist", first_prompt)
        for command, cwd, prompt in self.calls[1:]:
            self.assertEqual(command[:5], ["codex", "exec", "resume", "-c", 'sandbox_mode="read-only"'])
            self.assertEqual(command[command.index("-m") + 1], "test-model")
            self.assertIn("model_reasoning_effort=medium", command)
            self.assertIn("--json", command)
            self.assertNotIn("-s", command)
            self.assertIn("--ignore-user-config", command)
            self.assertEqual(command[-3:], ["--", "fake-thread", "-"])
            self.assertEqual(cwd, reader)
        self.assertIn("You opened screen 30.", self.calls[-3][2])
        self.assertIn("Reservation\nWaitlist", self.calls[-1][2])
        for command, _, _ in self.calls[-2:]:
            self.assertNotIn("-i", command)
        self.assertEqual(self.metadata()["session_id"], "fake-thread")
        self.assertEqual(len(self.metadata()["seconds_per_turn"]), 32)
        self.assertEqual(self.metadata()["screens_not_walked"], [
            {"screen": 31, "action": "You opened screen 31."},
            {"screen": 32, "action": "You opened screen 32."},
        ])
        transcript = (self.out / "transcript.md").read_text(encoding="utf-8")
        self.assertIn("## Screen 30 of 30\n\nYou opened screen 30.\n\nAnswer 30", transcript)
        self.assertIn("Answer 32", transcript)

    def test_screen_questions_and_predictions(self):
        self.write_journey(2)
        driver.run_pass(self.options(), "codex", self.fake_codex)
        first, second, closing, last = (prompt for _, _, prompt in self.calls)
        for prompt in (first, second):
            text = " ".join(prompt.split())
            self.assertIn('Do "you", "your" or "the team" refer to the product\'s example or your own work?', text)
            self.assertIn("Quote any sentence where you can't tell.", text)
            self.assertIn("what would you want to open, create, change or undo here?", text)
            self.assertIn("ledger of terms learned so far and the screen that taught each", text)
            self.assertIn("word or number this screen assumes you know but no earlier screen explained", text)
            self.assertIn("anything it assumes you did earlier but didn't", text)
            self.assertTrue(text.endswith("After you press the control you named in 2, what do you expect "
                                          "the next screen to show and ask of you?"))
        self.assertIn("From screen 2 on, did this screen match what you expected after the action above? Use last turn's predictions where they apply.", " ".join(second.split()))
        self.assertEqual(closing, driver.CLOSING_QUESTIONS)
        self.assertEqual(last, f"{driver.TERMS_QUESTION}\nReservation\nWaitlist")
        text = " ".join(closing.split())
        self.assertIn("What would still stop you or make you hesitate?", text)
        self.assertIn("by your own measure of success", text)
        self.assertIn("If these screens only help you decide, can you decide now, and what do you decide?", text)
        self.assertNotIn("Would you continue", text)

    def test_objections_come_only_in_a_last_turn(self):
        self.write_journey(2)
        objections = self.root / "objections.txt"
        objections.write_text("Can I cancel the seat?\nWhat does it cost?", encoding="utf-8")
        driver.run_pass(self.options(objections=objections), "codex", self.fake_codex)
        prompts = [prompt for _, _, prompt in self.calls]
        self.assertEqual(len(prompts), 4)  # two screens, the closing turn, the last turn
        for prompt in prompts[:3]:
            self.assertNotIn("cancel the seat", prompt)
            self.assertNotIn("Waitlist", prompt)
        self.assertEqual(prompts[3], f"{driver.OBJECTIONS_QUESTIONS}\n\nCan I cancel the seat?\nWhat does it cost?"
                                     f"\n\n{driver.TERMS_QUESTION}\nReservation\nWaitlist")
        self.assertNotIn("-i", self.calls[3][0])
        transcript = (self.out / "transcript.md").read_text(encoding="utf-8")
        self.assertLess(transcript.index("## Closing turn"), transcript.index("## Last turn"))
        self.assertIn("Answer 4", transcript)

    def test_the_readers_images_stay_for_the_scorer(self):
        self.journey.write_text(json.dumps([
            {"action": "You opened a page.", "screenshots": ["screen.png", "detail.png"], "tiled": True},
            {"action": "You opened settings.", "screenshots": "detail.png", "tiled": True},
        ]), encoding="utf-8")
        driver.run_pass(self.options(), "codex", self.fake_codex)
        kept = sorted((self.out / "tiles").iterdir())
        self.assertEqual([path.name for path in kept],
                         ["screen-01-tile-01.png", "screen-01-tile-02.png", "screen-02-tile-01.png"])
        self.assertEqual([path.read_bytes() for path in kept], [b"stub image", b"stub detail", b"stub detail"])

    def test_a_failed_turn_leaves_no_images_for_the_scorer(self):
        self.write_journey(1)

        def failing(command, **kwargs):
            return subprocess.CompletedProcess(command, 0, json.dumps({"type": "turn.failed"}), "")

        with self.assertRaisesRegex(ValueError, "Turn 1"):
            driver.run_pass(self.options(), "codex", failing)
        self.assertFalse((self.out / "tiles").exists())

    def test_empty_objections_are_refused_before_any_turn(self):
        self.write_journey(1)
        objections = self.root / "objections.txt"
        objections.write_text(" \n", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "objections file"):
            driver.run_pass(self.options(objections=objections), "codex", self.fake_codex)
        self.assertEqual(self.calls, [])

    @unittest.skipUnless(importlib.util.find_spec("PIL"), "Pillow is not installed")
    def test_tiles_keep_width_and_overlap_in_order(self):
        from PIL import Image

        image = Image.new("RGB", (1280, 2500))
        image.paste((50, 0, 0), (0, 1120, 1280, 1200))
        image.paste((0, 50, 0), (0, 2240, 1280, 2320))
        source = self.root / "capture.png"
        image.save(source)
        files = driver.tile_image(source, self.root, "capture-tile")
        self.assertEqual([path.name for path in files], [
            "capture-tile-01.png", "capture-tile-02.png", "capture-tile-03.png",
        ])
        with Image.open(files[0]) as first, Image.open(files[1]) as second, Image.open(files[2]) as third:
            self.assertEqual([tile.size for tile in (first, second, third)], [(1280, 1200), (1280, 1200), (1280, 260)])
            self.assertEqual(first.getpixel((0, 1120)), second.getpixel((0, 0)))
            self.assertEqual(second.getpixel((0, 1120)), third.getpixel((0, 0)))

    def test_failed_turn_exits_and_keeps_completed_turns(self):
        self.write_journey(3)

        def fail_on_resume(command, **kwargs):
            if "resume" in command:
                return subprocess.CompletedProcess(command, 2, "", "reader unavailable")
            return self.fake_codex(command, **kwargs)

        argv = ["--agent", "codex", "--model", "test-model", "--journey", str(self.journey),
                "--persona", str(self.persona), "--terms", str(self.terms), "--out", str(self.out)]
        stderr = io.StringIO()
        with patch.object(driver, "find_binary", return_value="codex"), \
             patch.object(driver.subprocess, "run", side_effect=fail_on_resume), redirect_stderr(stderr):
            self.assertEqual(driver.main(argv), 1)
        self.assertIn("reader unavailable", stderr.getvalue())
        self.assertEqual(self.metadata()["failed_turn"], 2)
        self.assertEqual(self.metadata()["session_id"], "fake-thread")
        self.assertEqual(len(self.metadata()["seconds_per_turn"]), 2)
        self.assertTrue((self.out / "turn-01.md").is_file())
        self.assertFalse((self.out / "turn-03.md").exists())
        transcript = (self.out / "transcript.md").read_text(encoding="utf-8")
        self.assertIn("Answer 1", transcript)
        self.assertIn("Turn failed", transcript)

    def test_codex_turn_failed_with_exit_zero_stops_the_pass(self):
        self.write_journey(3)

        def failed_turn(command, **kwargs):
            result = self.fake_codex(command, **kwargs)
            if len(self.calls) == 2:
                result.stdout = json.dumps({"type": "turn.failed", "error": {"message": "quota"}})
            return result

        with self.assertRaisesRegex(ValueError, "Turn 2"):
            driver.run_pass(self.options(), "codex", failed_turn)
        self.assertEqual(self.metadata()["failed_turn"], 2)
        self.assertEqual(len(self.calls), 2)

    def test_codex_new_thread_on_resume_stops_the_pass(self):
        self.write_journey(2)

        def new_thread(command, **kwargs):
            result = self.fake_codex(command, **kwargs)
            if len(self.calls) == 2:
                result.stdout = "\n".join(json.dumps(event) for event in (
                    {"type": "thread.started", "thread_id": "other-thread"}, {"type": "turn.completed"}))
            return result

        with self.assertRaisesRegex(ValueError, "instead of resuming"):
            driver.run_pass(self.options(), "codex", new_thread)

    def test_claude_refused_read_stops_the_pass(self):
        self.write_journey(2)

        def refused(command, **kwargs):
            self.calls.append(command)
            stdout = json.dumps({"session_id": "fake-session", "result": "I could not see the image.",
                                 "is_error": False, "permission_denials": [{"tool_name": "Read"}]})
            return subprocess.CompletedProcess(command, 0, stdout, "")

        with self.assertRaisesRegex(ValueError, "refused a tool call"):
            driver.run_pass(self.options("claude"), "claude", refused)
        self.assertFalse((self.out / "turn-01.md").exists())

    @unittest.skipUnless(importlib.util.find_spec("tomllib"), "tomllib needs Python 3.11")
    def test_windows_sandbox_parses_toml(self):
        parse = driver.parse_windows_sandbox
        self.assertEqual(parse('[windows]\nsandbox = "elevated"  # set by setup\n'), "elevated")
        self.assertEqual(parse('windows . sandbox = "unelevated"\n[other]\nx = 1\n'), "unelevated")
        example = 'instructions = """\n[windows]\nsandbox = "unelevated"\n"""\n[windows]\nsandbox = "elevated"\n'
        self.assertEqual(parse(example), "elevated")
        quotes = 'note = \'Use """ for docstrings.\'\n' + "".join(
            f"[projects.'C:\\\\Users\\\\dev\\\\src\\\\p{n}']\ntrust_level = \"trusted\"\n" for n in range(5))
        started = time.monotonic()
        self.assertIsNone(parse(quotes))
        self.assertLess(time.monotonic() - started, 1)
        self.assertIsNone(parse('[tools]\nsandbox = "elevated"\n'))
        with self.assertRaisesRegex(ValueError, "not valid TOML"):
            parse('windows.sandbox = "elevated"\n[windows]\nsandbox = "unelevated"\n')

    def test_windows_sandbox_config_with_bom(self):
        config = Path(driver.os.environ["CODEX_HOME"]) / "config.toml"
        config.write_bytes('\ufeff[windows]\nsandbox = "unelevated"\n'.encode("utf-8"))
        self.assertEqual(driver.windows_sandbox(windows=True), "unelevated")

    def test_windows_sandbox_flag_wins(self):
        self.write_journey(1)
        options = self.options()
        options.windows_sandbox = "unelevated"
        driver.run_pass(options, "codex", self.fake_codex)
        self.assertIn('windows.sandbox="unelevated"', self.calls[0][0])

    def test_terms_are_required(self):
        self.write_journey(1)
        with redirect_stderr(io.StringIO()), self.assertRaises(SystemExit):
            driver.main(["--agent", "codex", "--model", "m", "--journey", str(self.journey),
                         "--persona", str(self.persona), "--out", str(self.out)])
        self.terms.write_text("  ", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "terms file"):
            driver.run_pass(self.options(), "codex", self.fake_codex)

    def test_max_effort_is_refused(self):
        with redirect_stderr(io.StringIO()) as errors, self.assertRaises(SystemExit) as failure:
            driver.main(["--agent", "claude", "--model", "m", "--effort", "max", "--journey", str(self.journey),
                         "--persona", str(self.persona), "--terms", str(self.terms), "--out", str(self.out)])
        self.assertEqual(failure.exception.code, 2)
        self.assertIn("invalid choice: 'max'", errors.getvalue())

    def test_claude_resumes_with_current_tiles_only_and_read_tool(self):
        self.write_journey(2)

        def fake_claude(command, *, cwd, input, **kwargs):
            self.calls.append((command, cwd, input))
            children = list(cwd.rglob("*.png"))
            if len(self.calls) > 2:
                self.assertEqual(children, [])
            else:
                self.assertEqual(len(children), 1)
                self.assertIn(str(children[0]), input)
            self.assertIn("--safe-mode", command)
            self.assertIn("--restricted", command)
            self.assertIn("--strict-mcp-config", command)
            self.assertEqual(command[command.index("--tools") + 1], "Read")
            stdout = json.dumps({"session_id": "fake-session", "result": "Answer", "is_error": False})
            return subprocess.CompletedProcess(command, 0, stdout, "")

        driver.run_pass(self.options("claude"), "claude", fake_claude)
        self.assertNotIn("--resume", self.calls[0][0])
        self.assertEqual(self.calls[1][0][-2:], ["--resume", "fake-session"])
        self.assertEqual(self.metadata()["session_id"], "fake-session")


if __name__ == "__main__":
    unittest.main()
