#!/usr/bin/env python3
"""Pipe sample PreToolUse JSON into the guard hooks and check what they decide.

No agent needed: a command hook is a program that reads JSON on stdin and answers with
an exit code and stdout, so it is tested like one. Run after every edit to a hook or
its config:

    python <this file's folder>/test_hooks.py    (once installed: python .claude/hooks/test_hooks.py)

It tests the shipped example rules. When you replace them, replace the cases in
guard_cases with your own (keep the canary cases): one that must ask, one look-alike that must not. The
look-alikes are the point; the original guard was narrowed after firing on a heredoc
that only mentioned a command.
"""
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
GUARD = os.path.join(HERE, "guard_one_way_doors.py")
IDENTITY = os.path.join(HERE, "block_wrong_identity.py")


def pre_tool_use(command, cwd):
    return {
        "session_id": "test",
        "cwd": cwd,
        "permission_mode": "auto",
        "hook_event_name": "PreToolUse",
        "tool_name": "Bash",
        "tool_input": {"command": command, "description": "test"},
        "tool_use_id": "toolu_test",
    }


def run(script, payload, env=None, cwd=None):
    stdin = payload if isinstance(payload, str) else json.dumps(payload)
    full_env = dict(os.environ, **(env or {}))
    for key in ("ONE_WAY_DOORS_CONFIG", "ONE_WAY_DOORS_MODE", "BLOCKED_GIT_EMAILS", "GIT_IDENTITY_HINT"):
        if key not in (env or {}):
            full_env.pop(key, None)
    # Run where a hook runs, the session's folder, so a project's own cleanup.py is never read.
    p = subprocess.run([sys.executable, script], input=stdin, capture_output=True,
                       encoding="utf-8", errors="replace", env=full_env, cwd=cwd or None)
    decision = None
    if p.stdout.strip():
        decision = json.loads(p.stdout)["hookSpecificOutput"]["permissionDecision"]
    return p.returncode, decision, p.stdout.strip(), p.stderr.strip()


def main():
    tmp = tempfile.mkdtemp(prefix="guard-test-")
    with open(os.path.join(tmp, "cleanup.py"), "w", encoding="utf-8") as fh:
        fh.write("from client import Client\nClient().delete_post(42)\n")
    with open(os.path.join(tmp, "notes.py"), "w", encoding="utf-8") as fh:
        fh.write('"""Never run publish_cli.py delete from here."""\nprint("ok")\n')
    with open(os.path.join(tmp, "cleanup.mjs"), "w", encoding="utf-8") as fh:
        fh.write("client.delete_post(42);\n")
    os.makedirs(os.path.join(tmp, "webhooks"))
    with open(os.path.join(tmp, "webhooks", "test_hooks.py"), "w", encoding="utf-8") as fh:
        fh.write("from client import Client\nClient().delete_post(9)\n")

    # (name, command, env, expected exit code, expected decision)
    guard_cases = [
        ("public delete asks", "gh repo delete me/old-site --yes", None, 0, "ask"),
        ("chained publish asks", "npm run build && npm publish", None, 0, "ask"),
        ("ordinary command passes", "npm test", None, 0, None),
        ("heredoc that only MENTIONS a delete passes",
         "cat > todo.md <<'EOF'\nlater: gh repo delete me/old-site\nEOF", None, 0, None),
        ("inline script calling the delete API asks",
         "python - <<'EOF'\nfrom client import Client\nClient().delete_post(42)\nEOF", None, 0, "ask"),
        ("an escaped heredoc delimiter still exposes the inline script",
         "python - <<\\EOF\nClient().delete_post(42)\nEOF", None, 0, "ask"),
        ("a hyphenated heredoc delimiter still exposes the inline script",
         "python - <<'END-SCRIPT'\nClient().delete_post(42)\nEND-SCRIPT", None, 0, "ask"),
        ("a dotted heredoc delimiter still exposes the inline script",
         'python - <<"end.py"\nClient().delete_post(42)\nend.py', None, 0, "ask"),
        ("a command after an empty heredoc still asks",
         "cat <<'EOF'\nEOF\nnpm publish\ncat <<'EOF'\nnotes\nEOF", None, 0, "ask"),
        ("ordinary commands after an empty heredoc pass",
         "cat <<'EOF'\nEOF\nnpm test\ncat <<'EOF'\nnotes\nEOF", None, 0, None),
        ("local script calling the delete API asks", "python cleanup.py", None, 0, "ask"),
        ("a local script in a subshell still asks", "(python cleanup.py)", None, 0, "ask"),
        ("a local script in backticks still asks", "echo `python cleanup.py`", None, 0, "ask"),
        ("a quoted virtualenv interpreter path still asks", '"$VIRTUAL_ENV"/bin/python cleanup.py', None, 0, "ask"),
        ("a quoted interpreter path with a space still asks", '"$PWD/my env"/bin/python cleanup.py', None, 0, "ask"),
        ("a full interpreter path with .exe still exposes the script",
         "C:/Python313/python.exe cleanup.py", None, 0, "ask"),
        ("a versioned interpreter still exposes the script", "python3.12 cleanup.py", None, 0, "ask"),
        ("Python -X with a value still exposes the script", "python -X utf8 cleanup.py", None, 0, "ask"),
        ("Python -W with a value still exposes the script", "python -W ignore cleanup.py", None, 0, "ask"),
        ("Node --env-file=value still exposes the script", "node --env-file=.env cleanup.mjs", None, 0, "ask"),
        ("a harmless script with a versioned interpreter and flags passes",
         "C:/Python313/python3.13.exe -X utf8 -W ignore notes.py", None, 0, None),
        ("local script whose docstring mentions a delete passes", "python notes.py", None, 0, None),
        ("the wiring canary asks", "true guard-canary", None, 0, "ask"),
        ("a delete chained on a heredoc's opener line asks",
         "cat <<'EOF' && gh release delete v1 --yes\nhello\nEOF", None, 0, "ask"),
        ("a mention of the canary passes", "git log --grep guard-canary", None, 0, None),
        ("another project's test_hooks.py calling the delete API asks", "python webhooks/test_hooks.py", None, 0, "ask"),
        ("this guard's own test runner passes", "python " + os.path.join(HERE, "test_hooks.py"), None, 0, None),
        ("deny mode denies", "gh gist delete 123", {"ONE_WAY_DOORS_MODE": "deny"}, 0, "deny"),
        ("block mode exits 2", "npm publish", {"ONE_WAY_DOORS_MODE": "block"}, 2, None),
        ("unparseable input passes", "<<not json>>", None, 0, None),
    ]
    if os.name == "nt":
        drive, rest = os.path.splitdrive(tmp.replace("\\", "/"))
        guard_cases.append(("Git Bash /c/ path to a local script asks",
                            f"python /{drive[0].lower()}{rest}/cleanup.py", None, 0, "ask"))

    identity_env = {"BLOCKED_GIT_EMAILS": "wrong@example.com", "GIT_IDENTITY_HINT": "Right Person <right@example.com>"}
    identity_cases = [
        ("user.email via -c blocks", "git -c user.email=wrong@example.com commit -m x", 2),
        ("git config user.email blocks", 'git config user.email "wrong@example.com"', 2),
        ("an address with surrounding spaces still blocks", "git -c user.email='wrong@example.com ' commit -m x", 2),
        ("git config with a spaced address still blocks", "git config --global user.email ' wrong@example.com'", 2),
        ("searching git config for the address passes", "git config --get-regexp 'user.email' 'wrong@example.com'", 0),
        ("a value pattern named like a read still blocks", "git config --replace-all user.email wrong@example.com list", 2),
        ("the set subcommand blocks", "git config set user.email wrong@example.com", 2),
        ("the get subcommand passes", "git config get user.email wrong@example.com", 0),
        ("an address git trims to the blocked one still blocks", "git -c user.email='wrong@example.com > >' commit -m x", 2),
        ("an address with other punctuation passes", "git -c user.email='wrong@example.com.' commit -m x", 0),
        ("unsetting the address passes", "git config --unset user.email wrong@example.com", 0),
        ("commit --author blocks", 'git commit --author="Someone <wrong@example.com>" -F msg.txt', 2),
        ("commit --author in a subshell still blocks", '(git commit --author="X <wrong@example.com>")', 2),
        ("a quoted semicolon in a commit message keeps --author in the segment",
         'git commit -m "fix: a; b" --author="X <wrong@example.com>"', 2),
        ("a quoted separator by itself remains a commit message",
         'git commit -m ";" --author="X <wrong@example.com>"', 2),
        ("a quoted name in -c does not hide commit --author",
         'git -c user.name="Jane Doe" commit --author="Jane Doe <wrong@example.com>"', 2),
        ("git.exe commit --author blocks", 'git.exe commit --author="X <wrong@example.com>"', 2),
        ("a full Windows path to git.exe still blocks commit --author",
         r'C:\tools\git.exe commit --author="X <wrong@example.com>"', 2),
        ("git --git-dir and other global option values do not hide commit --author",
         'git --git-dir /r/.git --work-tree /r --namespace test commit --author "X <wrong@example.com>"', 2),
        ("a quoted user.email config key blocks", 'git config "user.email" "wrong@example.com"', 2),
        ("an apostrophe in the author name does not hide the address",
         '''git commit --author="Conan O'Brien <wrong@example.com>"''', 2),
        ("the address as a quoted commit message passes", 'git commit -m "fix; wrong@example.com"', 0),
        ("a commit message mentioning user.email passes", 'git commit -m "user.email=wrong@example.com"', 0),
        ("a commit message shaped like an author option passes",
         "git commit -m '--author=X <wrong@example.com>'", 0),
        ("a newline starts a new command segment", 'git status\ngit.exe commit --author "X <wrong@example.com>"', 2),
        ("malformed quoting falls back to checking later segments",
         'echo "unfinished; git commit --author "X <wrong@example.com>"', 2),
        ("author env var blocks", "GIT_AUTHOR_EMAIL=wrong@example.com git commit -F msg.txt", 2),
        ("an unset identity variable does not hide commit --author",
         'env -u EMAIL git commit --author "X <wrong@example.com>"', 2),
        ("searching git log by author passes", "git log --author=wrong@example.com --oneline", 0),
        ("git log --grep commit by author passes", "git log --author=wrong@example.com --grep commit", 0),
        ("commit --author after -C blocks", 'git -C "my repo" commit --author="X <wrong@example.com>" -F msg.txt', 2),
        ("grep for the address passes", "grep -rn wrong@example.com .", 0),
        ("the right identity passes", "git -c user.email=right@example.com commit -F msg.txt", 0),
        ("the live check's `true user.email=` blocks", "true user.email=wrong@example.com", 2),
    ]

    failures = 0

    def check(name, ok, detail):
        nonlocal failures
        print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"   -> {detail}"))
        failures += 0 if ok else 1

    for name, command, env, want_code, want_decision in guard_cases:
        payload = command if command.startswith("<<not") else pre_tool_use(command, tmp)
        code, decision, out, err = run(GUARD, payload, env, tmp)
        check("guard: " + name, code == want_code and decision == want_decision,
              f"exit {code}, decision {decision}, stdout {out!r}, stderr {err!r}")

    worktree = os.path.join(tmp, "worktree")
    os.mkdir(worktree)
    with open(os.path.join(worktree, "notes.py"), "w", encoding="utf-8") as fh:
        fh.write("Client().delete_post(42)\n")
    with open(os.path.join(worktree, "cleanup.py"), "w", encoding="utf-8") as fh:
        fh.write('print("ok")\n')
    for path, want_decision in (("notes.py", "ask"), ("cleanup.py", None)):
        code, decision, _, err = run(GUARD, pre_tool_use(f"python {path}", worktree), cwd=tmp)
        check(f"guard: payload cwd takes precedence for {path}", code == 0 and decision == want_decision,
              f"exit {code}, decision {decision}, stderr {err!r}")

    config = os.path.join(tmp, "doors.json")
    with open(config, "w", encoding="utf-8") as fh:
        json.dump({"mode": "block", "command_rules": [[r"\bwdróż\s+prod\b", "wdrożenie na produkcję"]]}, fh)
    code, _, _, err = run(GUARD, pre_tool_use("wdróż prod --teraz", tmp), {"ONE_WAY_DOORS_CONFIG": config})
    check("guard: config file + non-ASCII rule and reason survive UTF-8 round trip",
          code == 2 and "wdrożenie na produkcję" in err, f"exit {code}, stderr {err!r}")
    code, _, _, err = run(GUARD, pre_tool_use("npm publish", tmp), {"ONE_WAY_DOORS_CONFIG": config})
    check("guard: a config file's rules replace the built-in ones", code == 0, f"exit {code}, stderr {err!r}")
    code, _, _, err = run(GUARD, pre_tool_use("true guard-canary", tmp), {"ONE_WAY_DOORS_CONFIG": config})
    check("guard: the canary answers whatever a config file's rules", code == 2 and "canary" in err, f"exit {code}, stderr {err!r}")

    cursor = {"hook_event_name": "beforeShellExecution", "command": "gh release delete v1 --yes", "cwd": tmp}
    code, _, _, err = run(GUARD, cursor, {"ONE_WAY_DOORS_MODE": "block"})
    check("guard: Cursor-shaped input, block mode exits 2", code == 2 and "release delete" in err, f"exit {code}, stderr {err!r}")

    for name, command, want_code in identity_cases:
        code, _, _, err = run(IDENTITY, pre_tool_use(command, tmp), identity_env)
        check("identity: " + name, code == want_code, f"exit {code}, stderr {err!r}")

    code, _, _, _ = run(IDENTITY, pre_tool_use("git -c user.email=wrong@example.com commit", tmp))
    check("identity: nothing configured passes", code == 0, f"exit {code}")

    print(f"\n{failures} failure(s)")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
