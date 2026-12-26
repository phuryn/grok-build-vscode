#!/usr/bin/env python3
"""PreToolUse guard for shell commands: never author a git commit with the wrong identity.

A template. Put the addresses that must never author a commit in CONFIG, or set
BLOCKED_GIT_EMAILS="a@example.com,b@example.com" (and optionally GIT_IDENTITY_HINT).
With no addresses configured it allows everything.

Why it exists (receipts, 2026-09 to 2026-10). An agent harness showed the owner's
sign-in address to the agent as "the user's email". On the code host, that address
belonged to a different account, so every commit the agent authored with it was
credited to the wrong person: three repositories, on 2026-09-07, 2026-10-02 and
2026-10-05. A commit, once pushed, cannot be re-credited without rewriting history.

What it blocks (exit 2, reason on stderr, which the agent reads):
  - the address set as an identity: `git config user.email`, `git -c user.email=`,
    GIT_AUTHOR_EMAIL= / GIT_COMMITTER_EMAIL= / EMAIL=
  - the address passed as `--author` on a commit
What it allows: searching for the address (grep, git grep, `git log --author=`),
because finding where it was used is how you clean up after it.

Exit 2 is honored as a block by Claude Code, Codex and Cursor alike (read 2026-10-24).
Input: tool_input.command (Claude Code, Codex) or a top-level "command" (Cursor).
Test after every edit: run the test_hooks.py beside this file (python .claude/hooks/test_hooks.py once installed).
"""
import json
import os
import re
import shlex
import sys

CONFIG = {
    # EXAMPLE: replace with the address(es) that must never author your commits.
    "blocked_emails": [],
    # What the agent should do instead; shown in the block message.
    "use_instead": "the repository's own git config, or the identity your instructions name",
}

SEGMENT_SPLIT = re.compile(r"&&|\|\||[;|\n]")
SHELL_TOKEN = re.compile(r"""[;&|()\n]+|(?:\\[\s\S]|"(?:[^"\\]|\\[\s\S])*"|'[^']*'|[^\s"'\\;&|()])+""")
GIT = re.compile(r"(?:.*[/\\])?git(?:\.exe)?", re.I)
IDENTITY_ENV = re.compile(r"(?:\$?env:)?(?:GIT_AUTHOR_EMAIL|GIT_COMMITTER_EMAIL|EMAIL)", re.I)
GLOBAL_VALUE_OPTIONS = {"-c", "-C", "--git-dir", "--work-tree", "--namespace", "--config-env", "--attr-source"}
# `git config` operations that read, list or remove: they set no address. A subcommand comes first.
READ_OPTIONS = {"--get", "--get-all", "--get-regexp", "--get-urlmatch", "-l", "--list", "--unset", "--unset-all",
                "-e", "--edit", "--remove-section", "--rename-section"}
READ_SUBCOMMANDS = {"get", "list", "unset", "edit", "remove-section", "rename-section"}
COMMIT_VALUE_OPTIONS = {"-m", "--message", "-F", "--file", "-C", "--reuse-message", "-c", "--reedit-message",
                        "--fixup", "--squash", "--date", "--trailer", "-t", "--template", "--cleanup"}


def read_payload():
    """The hook JSON is UTF-8. On Windows, Python decodes a pipe with the ANSI code page
    and writes stderr in it too, so non-ASCII text arrives garbled (observed 2026-10-24,
    Python 3.13, Windows 11: a hook's section sign reached the transcript as U+FFFD).
    Read bytes, decode UTF-8, and write UTF-8."""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except (AttributeError, ValueError):
            pass
    try:
        payload = json.loads(sys.stdin.buffer.read().decode("utf-8", errors="replace"))
    except Exception:
        return None
    return payload if isinstance(payload, dict) else None


def blocked_emails():
    env = os.environ.get("BLOCKED_GIT_EMAILS")
    emails = [e.strip() for e in env.split(",")] if env is not None else CONFIG["blocked_emails"]
    return [e for e in emails if e]


GIT_TRIMS = "".join(map(chr, range(33))) + ",:;<>\"\\'"


def is_address(value, email):
    # Git trims these characters from both ends of an address; the old prefix match caught them too.
    return value.strip(GIT_TRIMS).lower() == email


def command_segments(command):
    # Split before unquoting, so a quoted ";" remains an argument.
    segments = [[]]
    end = 0
    for token in SHELL_TOKEN.finditer(command):
        if command[end:token.start()].strip():
            break
        end = token.end()
        word = token[0]
        if word[0] in ";&|()\n":
            segments.append([])
        # POSIX shlex would eat the separators of an unquoted Windows Git path.
        elif '"' in word or "'" in word or ("\\" in word and not GIT.fullmatch(word)):
            segments[-1].extend(shlex.split(word))
        else:
            segments[-1].append(word)
    else:
        if not command[end:].strip():
            return segments
    # Preserve the old split when the input has unmatched quotes or escapes.
    segments = []
    for segment in SEGMENT_SPLIT.split(command):
        try:
            segments.append(shlex.split(segment))
        except ValueError:
            segments.append([word.strip("'\"") for word in segment.split()])
    return segments


def git_offending(args, email):
    for arg in args:
        if not arg.startswith("-"):
            break
        if arg in GLOBAL_VALUE_OPTIONS:
            value = next(args, "")
            key, _, set_to = value.partition("=")
            if arg == "-c" and key.strip().lower() == "user.email" and is_address(set_to, email):
                return "set as user.email"
    else:
        return None

    if arg == "config":
        config_args = list(args)
        operands = [a for a in config_args if not a.startswith("-")]
        if READ_OPTIONS.intersection(config_args) or operands[:1] and operands[0] in READ_SUBCOMMANDS:
            return None
        if any(key.lower() == "user.email" and is_address(value, email)
               for key, value in zip(config_args, config_args[1:])):
            return "set as user.email"
    if arg == "commit":
        for arg in args:
            if arg == "--":
                break
            opt, equals, value = arg.partition("=")
            if opt == "--author":
                if email in (value if equals else next(args, "")).lower():
                    return "passed as a commit's --author"
            elif arg in COMMIT_VALUE_OPTIONS:
                next(args, "")
    return None


def offending(command, email):
    email = email.lower()
    for words in command_segments(command):
        # Keep the live wiring check for this guard.
        if words and words[0] == "true" and f"user.email={email}" in (w.lower() for w in words[1:]):
            return "set as user.email"
        for i, arg in enumerate(words):
            if GIT.fullmatch(arg):
                if how := git_offending(iter(words[i + 1:]), email):
                    return how
                break
            key, equals, value = arg.partition("=")
            if IDENTITY_ENV.fullmatch(key):
                if not equals and i + 2 < len(words) and words[i + 1] == "=":
                    value = words[i + 2]
                if is_address(value, email):
                    return "set as an identity environment variable"
    return None


def main():
    payload = read_payload()
    if payload is None:
        return 0
    tool_input = payload.get("tool_input")
    command = (tool_input.get("command") if isinstance(tool_input, dict) else None) or payload.get("command")
    if not isinstance(command, str) or not command:
        return 0
    hint = os.environ.get("GIT_IDENTITY_HINT", CONFIG["use_instead"])
    for email in blocked_emails():
        how = offending(command, email)
        if how:
            sys.stderr.write(
                f"Blocked: {email} must never author a commit here ({how}); commits made with it "
                f"are credited to the wrong account. Use {hint}.\n"
            )
            return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
