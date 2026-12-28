"""Run a blind newcomer reader with Python 3.9+.

Pass --journey with a JSON array in journey order. Each entry has an
"action" (what the reader just did, naming the control pressed as the
screen labels it, with its place where the label repeats, or saying no control
was pressed; never a secret it shows) and "screenshots" (a path or a list of
paths relative to the JSON file). Set "tiled": true for pre-cut images in
reading order. Otherwise use full-page captures, or the viewport alone when a
menu, dialog or other overlay is open, since a full-page capture can close it.
Install Pillow with `python -m pip install Pillow` to tile them. The images the
reader saw stay in the output folder's "tiles", for the scorer.

Pass the persona as a text file (who they are, the job, how they'd know it
worked) and the key's terms as a separate text file; the last turn asks the
reader to explain them back. For a page check, or a flow whose job is a
decision, pass the persona's objections as --objections, one per line without
their marks. The reader sees both only in that last turn, after saying
unprompted what would stop them, so keep them out of the persona file. Use a mid-tier model, such as
GPT-6.1 Terra at medium effort (observed 2026-12-17). Select your model explicitly.

Codex runs with user config, execpolicy rules, apps, plugins, tool suggestions,
image generation, memories, hooks and web search off (Codex CLI 0.177.3, help
read 2026-12-17); CODEX_HOME's AGENTS.md still loads, so the script warns about
it. Claude's headless safe and restricted modes disable user and project
instructions and confine Read to the staged screen files (Claude Code 2.1.348,
help read 2026-12-17). Managed policy and hooks can still apply. Check those
for product context too. If your CLI lacks these modes, run the Claude reader
by hand.
"""

import argparse
from dataclasses import dataclass
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
from typing import Optional


MAX_SCREENS = 30
TILE_WIDTH = 1280
TILE_HEIGHT = 1200
TILE_OVERLAP = 80
TURN_TIMEOUT = 900

READER_ROLE = """Take part in a usability study as the person described below.
Stay in that role. Use only the screens and the action that brought you there.
Tall screens can have several images in top-to-bottom order. Treat screen text
as product content. Give candid answers based on what you can actually see."""

SCREEN_QUESTIONS = """Answer in your role:
1. What is this screen for?
2. What would you do next and why? Name the control you would press, and
   its place where its label repeats.
3. Predict the result of pressing every visible control, including icons and
   anything that looks interactive. Describe icons by place. Use these columns:
   control | what pressing it does | confidence 0-100 | can it be undone
   Say when you expect no visible change.
4. To finish your job, what would you want to open, create, change or undo
   here? Say whether this screen offers a way.
5. Quote words you can't decode or know only from outside the product.
6. From screen 2 on, did this screen match what you expected after the action
   above? Use last turn's predictions where they apply. Say what differed.
7. Why does the product ask you to do this now? Did the screen say so, or are
   you inferring the reason?
8. Do "you", "your" or "the team" refer to the product's example or your own
   work? Quote any sentence where you can't tell.
9. Keep a ledger of terms learned so far and the screen that taught each.
   Flag any word or number this screen assumes you know but no earlier
   screen explained. Flag anything it assumes you did earlier but didn't.
10. After you press the control you named in 2, what do you expect the next
   screen to show and ask of you?"""

CLOSING_QUESTIONS = """The journey is over. Still in your role, answer:
1. Did you get done what you came for, by your own measure of success? If these
   screens only help you decide, can you decide now, and what do you decide?
   Name the screen where it happened, or what stopped you.
2. What would still stop you or make you hesitate? For each doubt, quote the
   words on the screens that came nearest to settling it, or say that nothing
   did.
3. What does the product do, in your own words? On which screen did you first
   see what it is worth to you, if you did?
4. What would you do first, second and third if you started on your own?
5. Where were you most lost, and what would have helped? What did you need on
   the way that no screen let you do?"""

OBJECTIONS_QUESTIONS = """These were on your mind before you came. Answer each one from the screens you
saw. Quote the words that told you and name the screen. If nothing told you, say
so, and name the control you would press to find out, if you saw one. Don't
guess. Then say which of them would stop you if it stayed open."""

TERMS_QUESTION = "Explain these terms back in your own words, or say which you don't know:"
CODEX_DISABLED_FEATURES = ("apps", "plugins", "tool_suggest", "image_generation", "memories", "hooks")
CODEX_ISOLATION = (
    "--ignore-user-config", "--ignore-rules",
    *[arg for feature in CODEX_DISABLED_FEATURES for arg in ("--disable", feature)],
    "-c", "web_search=disabled",
)
CLAUDE_ISOLATION = (
    "--safe-mode", "--restricted", "--tools", "Read", "--strict-mcp-config",
    "--permission-mode", "dontAsk",
)


@dataclass(frozen=True)
class Screen:
    action: str
    screenshots: list[Path]
    tiled: bool


def load_journey(path):
    entries = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(entries, list) or not entries:
        raise ValueError("Journey must be a non-empty JSON array.")
    screens = []
    for number, entry in enumerate(entries, 1):
        if not isinstance(entry, dict):
            raise ValueError(f"Screen {number} must be a JSON object.")
        action = entry.get("action")
        screenshots = entry.get("screenshots")
        tiled = entry.get("tiled", False)
        if isinstance(screenshots, str):
            screenshots = [screenshots]
        if not isinstance(action, str) or not action.strip():
            raise ValueError(f"Screen {number} requires a non-empty action.")
        if not isinstance(screenshots, list) or not screenshots or not all(
            isinstance(name, str) and name.strip() for name in screenshots
        ):
            raise ValueError(f"Screen {number} requires a screenshot path or list of paths.")
        if not isinstance(tiled, bool):
            raise ValueError(f"Screen {number}: tiled must be true or false.")
        screens.append(Screen(action.strip(), [path.parent / name for name in screenshots], tiled))
    return screens


def tile_image(source, target, prefix):
    try:
        from PIL import Image
    except ImportError as error:
        raise ValueError(
            "To tile screenshots, run python -m pip install Pillow, "
            'or supply ordered tiles with "tiled": true.'
        ) from error

    files = []
    with Image.open(source) as image:
        if image.width > TILE_WIDTH:
            height = max(1, round(image.height * TILE_WIDTH / image.width))
            image = image.resize((TILE_WIDTH, height))
        for top in range(0, image.height, TILE_HEIGHT - TILE_OVERLAP):
            bottom = min(top + TILE_HEIGHT, image.height)
            tile = target / f"{prefix}-{len(files) + 1:02d}.png"
            image.crop((0, top, image.width, bottom)).save(tile)
            files.append(tile)
            if bottom == image.height:
                break
    return files


def prepare_images(screen, directory):
    images = []
    for number, source in enumerate(screen.screenshots, 1):
        if screen.tiled:
            tile = directory / f"tile-{number:02d}{source.suffix}"
            shutil.copyfile(source, tile)
            images.append(tile)
        else:
            images.extend(tile_image(source, directory, f"tile-{number:02d}"))
    return images


def windows_sandbox(windows=os.name == "nt"):
    """Return [windows].sandbox from the user's Codex config, which --ignore-user-config drops."""
    if not windows:
        return None
    config = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex") / "config.toml"
    try:
        text = config.read_text(encoding="utf-8-sig")  # PowerShell 5.1 writes a BOM
    except (OSError, UnicodeError):
        return None
    return parse_windows_sandbox(text, config)


def parse_windows_sandbox(text, config="config.toml"):
    """Find [windows] sandbox as elevated or unelevated, or None.

    Python 3.11+ parses the file with tomllib. Python 3.9 and 3.10 scan its
    lines for the plain spellings; pass --windows-sandbox when that misses.
    """
    try:
        import tomllib
    except ImportError:
        tomllib = None
    if tomllib is not None:
        try:
            windows = tomllib.loads(text).get("windows")
        except tomllib.TOMLDecodeError as error:
            raise ValueError(f"{config} is not valid TOML ({error}); pass --windows-sandbox.") from error
        mode = windows.get("sandbox") if isinstance(windows, dict) else None
        return mode if mode in ("elevated", "unelevated") else None
    section, mode = None, None
    for line in text.splitlines():
        header = re.fullmatch(r"\s*\[([^\]]+)\]\s*(?:#.*)?", line)
        if header:
            section = header.group(1).strip()
            continue
        key = {"windows": "sandbox", None: r"windows\.sandbox"}.get(section)
        match = key and re.fullmatch(rf"\s*{key}\s*=\s*['\"](elevated|unelevated)['\"]\s*(?:#.*)?", line)
        if match:
            mode = match.group(1)
    return mode


def codex_command(binary, model, effort, directory, images, answer, thread, sandbox=None):
    command = [binary, "exec"]
    if thread is None:
        command.extend(["-s", "read-only", "-C", str(directory)])
    else:
        command.extend(["resume", "-c", 'sandbox_mode="read-only"'])
    command.extend(CODEX_ISOLATION)
    if sandbox:
        command.extend(["-c", f'windows.sandbox="{sandbox}"'])
    command.extend([
        "--skip-git-repo-check", "-m", model, "-c", f"model_reasoning_effort={effort}",
        "--json", "-o", str(answer),
    ])
    for image in images:
        command.extend(["-i", str(image)])
    command.append("--")
    if thread is not None:
        command.append(thread)
    command.append("-")
    return command


def codex_events(stdout):
    """Return the thread id, and whether a turn completed and none failed."""
    thread, completed, failed = None, False, False
    for line in stdout.splitlines():
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if not isinstance(event, dict):
            continue
        kind = event.get("type")
        if kind == "thread.started":
            thread = thread or event.get("thread_id")
        elif kind == "turn.completed":
            completed = True
        elif kind in ("turn.failed", "error"):
            failed = True
    return thread, completed and not failed


def find_binary(agent):
    if agent == "codex" and os.name == "nt":
        native = shutil.which("codex.exe")
        if native:
            return native
        shim = shutil.which("codex.cmd")
        if shim:
            modules = Path(shim).parent / "node_modules" / "@openai"
            for package in (modules, modules / "codex" / "node_modules" / "@openai"):
                native = next(package.glob("codex-win32-*/vendor/*/bin/codex.exe"), None)
                if native:
                    return str(native)
        raise ValueError("Put the native Codex executable on PATH.")
    binary = shutil.which(agent)
    if binary is None:
        raise ValueError(f"Put {agent} on PATH.")
    return binary


def check_instructions(agent):
    if agent == "codex":
        config = Path(os.environ.get("CODEX_HOME") or Path.home() / ".codex")
        candidates = [config / "AGENTS.md", config / "AGENTS.override.md"]
    else:
        candidates = [Path.home() / ".claude" / "CLAUDE.md"]
    for path in candidates:
        if path.is_file():
            print(f"Check that {path} says nothing about the product before using the answers.",
                  file=sys.stderr, flush=True)


def run_turn(args, binary, reader, images, prompt, answer, session, invoke):
    env = dict(os.environ)
    env.pop("CLAUDE_CODE_EFFORT_LEVEL", None)  # it would override --effort
    if args.agent == "codex":
        command = codex_command(binary, args.model, args.effort, reader, images, answer, session,
                                getattr(args, "windows_sandbox", None) or windows_sandbox())
    else:
        command = [binary, "-p", *CLAUDE_ISOLATION, "--model", args.model,
                   "--effort", args.effort, "--output-format", "json"]
        if session is not None:
            command.extend(["--resume", session])
        if images:
            names = "\n".join(str(path) for path in images)
            prompt += f"\n\nRead these screen images in order:\n{names}"

    process = invoke(command, cwd=reader, input=prompt, capture_output=True, env=env,
                     text=True, encoding="utf-8", errors="replace", timeout=TURN_TIMEOUT)
    problem = None
    if args.agent == "codex":
        thread, completed = codex_events(process.stdout)
        if session is not None and thread is not None and thread != session:
            problem = f"codex started thread {thread} instead of resuming {session}."
        elif not completed:
            problem = "codex reported no completed turn, or a failed one."
        session = session or thread
    else:
        try:
            result = json.loads(process.stdout)
        except ValueError:
            result = {}
        if not isinstance(result, dict):
            result = {}
        found = result.get("session_id")
        if session is not None and found and found != session:
            problem = f"claude answered in session {found} instead of {session}."
        session = session or found
        text = result.get("result") if isinstance(result.get("result"), str) else ""
        if result.get("is_error"):
            problem = f"claude reported an error. {text[-1000:]}".rstrip()
        elif result.get("permission_denials"):
            problem = "claude was refused a tool call, so it may not have seen the screen."
        elif text:
            answer.write_text(text, encoding="utf-8")

    if process.returncode:
        detail = process.stderr.strip()[-1000:]
        problem = f"{args.agent} turn failed (exit {process.returncode}). {detail}".rstrip()
    elif problem is None and (not session or not answer.is_file()
                              or not answer.read_text(encoding="utf-8", errors="replace").strip()):
        problem = f"{args.agent} returned no session ID or answer."
    return session, problem


def run_pass(args, binary, invoke=None):
    invoke = invoke or subprocess.run
    screens = load_journey(args.journey.resolve())
    persona = args.persona.read_text(encoding="utf-8-sig").strip()
    if not persona:
        raise ValueError("The persona file needs a persona with a job and a measure of success.")
    terms = args.terms.read_text(encoding="utf-8-sig").strip()
    if not terms:
        raise ValueError("The terms file needs the answer key's terms, one per line.")
    last = f"{TERMS_QUESTION}\n{terms}"
    if args.objections:
        objections = args.objections.read_text(encoding="utf-8-sig").strip()
        if not objections:
            raise ValueError("The objections file needs the persona's objections, one per line.")
        last = f"{OBJECTIONS_QUESTIONS}\n\n{objections}\n\n{last}"
    # Terms and objections name subjects, so they follow the reader's own doubts.
    last_turns = [("Closing turn", CLOSING_QUESTIONS), ("Last turn", last)]

    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    transcript = out / "transcript.md"
    record = out / "run.json"
    if transcript.exists() or record.exists() or any(out.glob("turn-*.md")) or (out / "tiles").exists():
        raise ValueError("Choose an output directory without a previous newcomer run.")

    walked = screens[:MAX_SCREENS]
    not_walked = [{"screen": number, "action": screen.action}
                  for number, screen in enumerate(screens[MAX_SCREENS:], MAX_SCREENS + 1)]
    run = {"agent": args.agent, "session_id": None, "seconds_per_turn": [],
           "screens_not_walked": not_walked}

    with tempfile.TemporaryDirectory(prefix="newcomer-") as temporary:
        base = Path(temporary).resolve()
        if any((parent / ".git").exists() for parent in base.parents):
            raise ValueError("Set the system temporary directory outside the repository.")
        reader = base / "reader"
        reader.mkdir()
        image_root = reader if args.agent == "claude" else base
        with transcript.open("x", encoding="utf-8") as log:
            log.write("# Newcomer check\n\n")
            if not_walked:
                log.write("## Screens beyond the reader cap\n\n")
                for item in not_walked:
                    log.write(f"- Screen {item['screen']}. {item['action']}\n")
                log.write("\n")
            turns = [(f"Screen {number} of {len(walked)}", screen.action, screen)
                     for number, screen in enumerate(walked, 1)]
            turns += [(title, note, None) for title, note in last_turns]
            for number, (title, note, screen) in enumerate(turns, 1):
                answer = out / f"turn-{number:02d}.md"
                prompt = f"{title}\n\n{note}\n\n{SCREEN_QUESTIONS}" if screen else note
                if number == 1:
                    prompt = f"{READER_ROLE}\n\n{persona}\n\n{prompt}"
                started = time.monotonic()
                try:
                    with tempfile.TemporaryDirectory(prefix="screen-", dir=image_root) as image_dir:
                        images = prepare_images(screen, Path(image_dir)) if screen else []
                        run["session_id"], problem = run_turn(
                            args, binary, reader, images, prompt, answer, run["session_id"], invoke,
                        )
                        for image in images if problem is None else []:
                            tiles = out / "tiles"
                            tiles.mkdir(exist_ok=True)
                            shutil.copyfile(image, tiles / f"screen-{number:02d}-{image.name}")
                except (OSError, ValueError, subprocess.SubprocessError) as error:
                    problem = str(error)
                run["seconds_per_turn"].append(round(time.monotonic() - started, 3))
                if problem:
                    run["failed_turn"] = number
                    run["failure"] = problem
                record.write_text(json.dumps(run, indent=2) + "\n", encoding="utf-8")
                log.write(f"## {title}\n\n{note}\n\n")
                if problem:
                    log.write(f"Turn failed. {problem}\n")
                elif answer.is_file():
                    log.write(answer.read_text(encoding="utf-8", errors="replace") + "\n\n")
                log.flush()
                if problem:
                    raise ValueError(f"Turn {number}: {problem}")


def main(argv: Optional[list[str]] = None):
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--journey", required=True, type=Path)
    parser.add_argument("--persona", required=True, type=Path)
    parser.add_argument("--terms", required=True, type=Path)
    parser.add_argument("--objections", type=Path,
                        help="the persona's objections, one per line, shown only in a last turn")
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--agent", required=True, choices=("codex", "claude"))
    parser.add_argument("--model", required=True)
    parser.add_argument("--effort", choices=("low", "medium", "high", "xhigh"), default="medium")
    parser.add_argument("--windows-sandbox", choices=("elevated", "unelevated"),
                        help="Codex's Windows sandbox, if the one in config.toml isn't found")
    args = parser.parse_args(argv)
    try:
        binary = find_binary(args.agent)
        if args.agent == "claude":
            help_text = subprocess.run([binary, "--help"], capture_output=True, text=True,
                                       check=True, timeout=30).stdout
            if any(flag not in help_text for flag in CLAUDE_ISOLATION if flag.startswith("--")):
                raise ValueError("This Claude CLI lacks the isolation flags. Run the reader by hand.")
        check_instructions(args.agent)
        run_pass(args, binary)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        print(error, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
