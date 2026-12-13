#!/usr/bin/env python3
"""PreToolUse(Bash) hook: rewrite noisy commands so only decisive lines enter context.

A hook runs outside the model, so anything it filters is never paid for. A 10,000-line
test log becomes ~100 lines of failures; the exit status is preserved and reported, so a
filtered command can never look like it passed when it did not.

Install:   copy to ~/.claude/hooks/, then add the PreToolUse/Bash entry to
           settings.json -- copying alone does nothing.
Selftest:  python3 filter-tool-output.py --selftest
Disable:   export TOKENMISER_FILTER_OFF=1
Extend:    ~/.claude/tokenmiser-filter.json  ->  {"rules": [["^my-runner\\b", "{cmd} 2>&1 | tail -40"]]}

Design rules:
  * Never change WHICH command runs, only how much of its output survives.
  * Never touch a command that already limits its own output, or that uses shell
    operators (&&, ||, ;, pipes, redirects, substitution) — appending a pipe there
    would change semantics.
  * Always emit valid JSON on stdout, whatever happens.
"""

from __future__ import annotations

import json
import os
import re
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stdin, "reconfigure"):
    sys.stdin.reconfigure(encoding="utf-8")

CONFIG_PATH = os.path.join(
    os.environ.get("CLAUDE_CONFIG_DIR", os.path.expanduser("~/.claude")),
    "tokenmiser-filter.json",
)

# Any of these means the user (or the agent) already shaped the output, or the
# command is a compound one where appending a pipe would change what runs.
#
# `&` is in the list for a specific reason, not for symmetry with `&&`. Given
# `npm test &`, appending the filter produces `npm test & 2>&1 | grep ... ;
# exit $s`: npm is backgrounded, the pipeline runs as a separate command over
# empty input and exits 0, and the agent is told the suite passed before it has
# finished. That is the one outcome this file promises cannot happen.
#
# `#` because anything appended after it is commented out, so the rewrite is
# inert while the hook reports having filtered. `(` and `)` because a subshell
# or a glob group changes where the appended pipe attaches.
SHELL_OPS = ("|", "&", ";", ">", "<", "$(", "`", "\n", "#", "(", ")", "$?", "${?", "$_", "${_")

# Commands that must never be rewritten even though they match a rule prefix.
SKIP_IF = {
    "git log": ("--oneline", "--format", "--pretty", "--stat", "-p", "--patch", "-S", "-G", "-n"),
    "git diff": ("--stat", "--name-only", "--name-status", "--quiet", "--exit-code", "--numstat"),
}

# Keep the first failing lines and the exit status of the wrapped command, which
# the pipe would otherwise mask with the last stage's status.
#
# Two shells, one expression. bash sets PIPESTATUS and indexes from 0. zsh sets
# `pipestatus` and indexes from 1, has no PIPESTATUS at all, and reads index 0 of
# any array as the empty string -- so under zsh the first branch is empty and
# `:-` falls through to the right element. Under bash the first branch is always
# set, so the fallback is never reached. Getting this wrong under zsh reports
# every filtered command as exit 0, which hides real failures.
STATUS = (
    '; s=${{PIPESTATUS[0]:-${{pipestatus[1]}}}}'
    '; echo "[tokenmiser] exit=$s, output filtered"; exit $s'
)

# Cap output with `awk 'NR<=N'`, never `head -N`. head closes the pipe as soon as
# it has N lines, which SIGPIPEs the producer; a test suite that passes after
# 10,000 lines then reports exit 141 and looks like a failure. awk reads to EOF,
# so the status is the real one. The cost is honest: the producer still runs to
# completion, so this saves context, not wall time. `tail -N` reads to EOF too,
# so those rules are already safe.

def _wrap(pipeline: str) -> str:
    # Detect any existing EXIT trap (or zsh TRAPEXIT function) in the owning
    # shell first; if one is already installed (or cannot be inspected safely),
    # run {cmd} unchanged so its cleanup runs in the owning shell untouched.
    # Otherwise, install our EXIT trap, keep {cmd} outside conditionals so
    # `errexit` is preserved, capture PIPESTATUS[0]/pipestatus[0..1], and exit
    # with $__tm_s.
    return (
        "__tm_prev=''; "
        "if [ -n \"${{ZSH_VERSION:-}}\" ]; then "
        "if typeset -f TRAPEXIT >/dev/null 2>&1; then __tm_prev='TRAPEXIT'; "
        "else "
        "__tm_tf=$(mktemp 2>/dev/null || true); "
        "if [ -n \"$__tm_tf\" ]; then trap > \"$__tm_tf\"; "
        "if grep -qE '^trap -- .* EXIT$' \"$__tm_tf\"; then __tm_prev='EXIT'; "
        "else __tm_gs=$?; "
        "if [ \"$__tm_gs\" -ne 1 ]; then __tm_prev='UNKNOWN'; fi; fi; "
        "rm -f \"$__tm_tf\"; "
        "else __tm_prev='UNKNOWN'; fi; "
        "fi; "
        "else "
        "__tm_prev=$(trap -p EXIT); "
        "__tm_prev=${{__tm_prev#trap -- }}; __tm_prev=${{__tm_prev% EXIT}}; "
        "fi; "
        "if [ -n \"$__tm_prev\" ]; then {cmd}; "
        "else "
        "__tm_s=''; "
        "trap '__tm_ps=${{PIPESTATUS[0]:-${{pipestatus[0]:-${{pipestatus[1]}}}}}} __tm_es=$?; "
        "if [ -z \"$__tm_s\" ]; then __tm_s=${{__tm_ps:-$__tm_es}}; fi; "
        "if [ -z \"$__tm_s\" ]; then __tm_s=$__tm_es; fi; "
        "echo \"[tokenmiser] exit=$__tm_s, output filtered\"; "
        "exit $__tm_s' EXIT; "
        f"{pipeline}; "
        "__tm_s=${{PIPESTATUS[0]:-${{pipestatus[0]:-${{pipestatus[1]}}}}}}; exit $__tm_s; fi"
    )


RULES: list[tuple[str, str]] = [
    # test runners: failures plus 5 lines of context
    (r"^(npm (run )?test|npx jest|jest|yarn test|pnpm test|pytest|py\.test|go test|cargo test|mvn test|gradle test|rspec|vitest)\b",
     _wrap("{cmd} 2>&1 | {{ grep -E -A5 '(FAIL|FAILED|ERROR|error:|panic:|AssertionError|Traceback|✗|✘| failed)' || [ $? -eq 1 ]; }} | awk 'NR<=120'")),
    # builds and type checks: errors only
    (r"^(npm run build|npx tsc|tsc|yarn build|pnpm build|cargo build|cargo check|go build|make|mvn (-q )?package|gradle build)\b",
     _wrap("{cmd} 2>&1 | {{ grep -E -A3 '(error|Error|ERROR|warning TS|failed|undefined reference)' || [ $? -eq 1 ]; }} | awk 'NR<=80'")),
    # installers: only the tail matters
    (r"^(npm (install|ci|i)|pnpm (install|i)|yarn( install)?$|yarn install|pip install|pip3 install|uv (pip )?install|bundle install|go mod download)\b",
     _wrap("{cmd} 2>&1 | tail -15")),
    # linters: findings only
    (r"^(npx eslint|eslint|ruff check|flake8|golangci-lint run|clippy|cargo clippy)\b",
     _wrap("{cmd} 2>&1 | {{ grep -E -v '^\\s*$' || [ $? -eq 1 ]; }} | awk 'NR<=80'")),
    # log sources: error lines only
    (r"^(docker logs|kubectl logs|journalctl|heroku logs)\b",
     _wrap("{cmd} 2>&1 | {{ grep -E -i '(error|fatal|panic|exception|traceback)' || [ $? -eq 1 ]; }} | tail -60")),
    (r"^git log\b", _wrap("{cmd} --oneline | awk 'NR<=30'")),
    (r"^git diff\b", _wrap("{cmd} | awk 'NR<=400'")),
    (r"^git show\b", _wrap("{cmd} | awk 'NR<=300'")),
    # Pipe the command the agent asked for into tail; do not swap `cat` for
    # `tail`, which would break design rule 1 and silently change what runs
    # (`less` and `more` are pagers, not readers, and take different flags).
    (r"^(cat|less|more) \S+\.(log|jsonl|ndjson|csv)\b", _wrap("{cmd} | tail -100")),
    # unbounded directory walks
    (r"^find [^-]*(-name|-type)\b", _wrap("{cmd} | awk 'NR<=100'")),
]


# A quantifier applied to a group that already contains one: (a+)+, (a*)*,
# (a|aa)+. That is the catastrophic-backtracking signature, and this hook is the
# worst possible place for it -- it runs on EVERY Bash call, Python's `re` has no
# timeout, and a single bad pattern makes every tool call in every session hang
# with nothing on screen to say why. Measured: `^(a+)+$` against 35 characters
# does not finish in 10 seconds.
#
# A heuristic, deliberately. It is allowed to reject a safe pattern, because a
# skipped rule is a visible no-op while a hung hook is an unusable agent. Only
# user-supplied patterns are checked; the built-ins above are all anchored and
# linear.
# Matched by walking the parentheses, not by a regex: a regex that forbids `(`
# inside the group misses `^((a)+)+$`, which backtracks just as badly.
def has_nested_quantifier(pattern: str) -> bool:
    """True if any quantified group itself contains a quantifier or alternation."""
    stack = []
    i = 0
    while i < len(pattern):
        c = pattern[i]
        if c == "\\":
            i += 2
            continue
        if c == "[":                      # character class: no grouping inside
            i += 1
            while i < len(pattern) and pattern[i] != "]":
                i += 2 if pattern[i] == "\\" else 1
        elif c == "(":
            stack.append(i)
        elif c == ")" and stack:
            start = stack.pop()
            after = pattern[i + 1: i + 2]
            if after and after in "+*{":
                inner = pattern[start + 1: i]
                if re.search(r"(?:^|[^\\])(?:\\\\)*([+*?|]|\{\d)", inner):
                    return True
        i += 1
    return False


def load_user_rules() -> list[tuple[str, str]]:
    """Repo- or machine-specific rules, appended after the built-ins."""
    try:
        with open(CONFIG_PATH, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        return []
    if not (isinstance(data, dict) and isinstance(data.get("rules"), list)):
        return []
    out = []
    for entry in data["rules"]:
        if not (isinstance(entry, (list, tuple)) and len(entry) == 2):
            continue
        pattern, template = str(entry[0]), str(entry[1])
        if has_nested_quantifier(pattern):
            print(
                f"[tokenmiser] skipped rule with a nested quantifier: {pattern!r}",
                file=sys.stderr,
            )
            continue
        try:
            re.compile(pattern)
        except Exception as err:  # noqa: BLE001 - see below
            # Deliberately broad. `re.compile` does not raise only `re.error`:
            # `a{4294967296}` raises OverflowError, and this runs on every Bash
            # call, so any uncaught exception here breaks every tool call in the
            # session. One bad rule must cost that rule, never the hook.
            print(f"[tokenmiser] skipped invalid rule {pattern!r}: "
                  f"{type(err).__name__}: {err}", file=sys.stderr)
            continue
        out.append((pattern, template))
    return out


def should_skip(cmd: str) -> bool:
    if os.environ.get("TOKENMISER_FILTER_OFF"):
        return True
    if not cmd or any(op in cmd for op in SHELL_OPS):
        return True
    # An unescaped trailing backslash would escape the appended redirection/pipe.
    if (len(cmd) - len(cmd.rstrip("\\"))) % 2 == 1:
        return True
    for prefix, flags in SKIP_IF.items():
        if cmd.startswith(prefix) and any(f in cmd for f in flags):
            return True
    # `git log -1`, `git log -5` etc. are already bounded
    if re.match(r"^git log\s+-\d", cmd):
        return True
    return False


def rewrite(cmd: str) -> str | None:
    """Return the rewritten command, or None to leave it untouched."""
    cmd = cmd.strip()
    if should_skip(cmd):
        return None
    parts = cmd.split(maxsplit=1)
    args = parts[1] if len(parts) > 1 else ""
    for pattern, template in RULES + load_user_rules():
        try:
            matched = re.search(pattern, cmd)
        except re.error:
            continue
        if matched:
            try:
                new = template.format(cmd=cmd, args=args)
            except (KeyError, IndexError, ValueError):
                continue
            return new if new != cmd else None
    return None


def main() -> None:
    try:
        payload = json.load(sys.stdin)
    except (ValueError, OSError):
        print("{}")
        return
    tool_input = payload.get("tool_input") if isinstance(payload, dict) else None
    cmd = tool_input.get("command") if isinstance(tool_input, dict) else ""
    if not isinstance(cmd, str):
        cmd = ""
    new = rewrite(cmd)
    if new is None:
        print("{}")
        return
    print(json.dumps({
        "hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "updatedInput": {"command": new},
        }
    }))


# --------------------------------------------------------------------- selftest

CASES = [
    ("npm test", True),
    ("pytest -q", True),
    ("npm test | tail -5", False),            # already bounded
    ("npm test && npm run build", False),     # compound: leave alone
    ("npm test > out.txt", False),            # redirect: leave alone
    ("npm test &", False),                    # backgrounded: a rewrite would exit 0 at once
    ("npm test # note", False),               # trailing comment would swallow the filter
    ("(cd sub && npm test)", False),          # subshell
    ('npm test "$_"', False),
    ('npm test "${_}"', False),
    ('npm test "$?"', False),
    ("npm test 2>&1", False),                 # already redirected
    ("git log", True),
    ("git log --oneline", False),             # already bounded
    ("git log -1 --format=%H", False),        # bounded and formatted
    ("git diff", True),
    ("git diff --stat", False),
    ("cat server.log", True),
    ("cat README.md", False),
    ("ls -la", False),
    ("echo hi", False),
    ("journalctl -u app", True),
    ("cat missing.log", True),
    ("npm test a\\", False),
]


def selftest() -> int:
    failures = 0
    for cmd, expect_rewrite in CASES:
        got = rewrite(cmd)
        ok = (got is not None) == expect_rewrite
        if not ok:
            failures += 1
        print(f"{'ok  ' if ok else 'FAIL'} {cmd!r} -> {got!r}")

    # Structural guards. These catch a regression the per-command cases cannot:
    # a cap that SIGPIPEs the producer, or a status expression that only works
    # in bash. Both fail silently in normal use -- the command still runs, it
    # just reports the wrong exit status.
    for pattern, template in RULES:
        if re.search(r"\|\s*head\b", template):
            failures += 1
            print(f"FAIL {pattern}: caps with `head`, which SIGPIPEs the producer")
        if "PIPESTATUS" in template and "pipestatus[1]" not in template:
            failures += 1
            print(f"FAIL {pattern}: PIPESTATUS with no zsh fallback")
        # Any rule that pipes the wrapped command must recover its status, or a
        # failing command reports the status of the last stage instead.
        if re.search(r"\{cmd\}\s*(?:2>&1\s*)?\|", template) and "PIPESTATUS" not in template:
            failures += 1
            print(f"FAIL {pattern}: pipes {{cmd}} without recovering its exit status")

    # The user-rule validators are the only thing between a bad config and a
    # hook that hangs or crashes on every Bash call, so exercise them directly.
    rule_cases = [
        ("^(a+)+$", "nested quantifier"),
        ("^((a)+)+$", "nested quantifier behind a group"),
        ("^(a|aa)+$", "quantified alternation"),
        ("^echo (a?a)+$", "optional quantifier inside repeated group"),
        (r"^echo (\\+)+$", "quantifier after escaped backslash"),
    ]
    for pattern, why in rule_cases:
        if not has_nested_quantifier(pattern):
            failures += 1
            print(f"FAIL {pattern!r} should be rejected ({why})")
    for pattern in ("^my-runner\\b", "^npm (run )?test$", "^(cat|less) \\S+[.]log$", r"^echo (\+)+$"):
        if has_nested_quantifier(pattern):
            failures += 1
            print(f"FAIL {pattern!r} is safe and must not be rejected")

    checks = len(CASES) + 3 * len(RULES) + len(rule_cases) + 3
    import subprocess
    for sh in ("bash", "zsh"):
        sh_cmd = [sh, "-f"] if sh == "zsh" else [sh]
        sh_env = {k: v for k, v in os.environ.items() if k != "BASH_ENV"} if sh == "bash" else None
        try:
            probe = subprocess.run(sh_cmd + ["-c", "true"], capture_output=True, env=sh_env, timeout=5)
            if probe.returncode != 0:
                continue
        except (OSError, subprocess.SubprocessError):
            continue
        fail_cmd = rewrite("git log")
        pass_cmd = rewrite("git log")
        if fail_cmd and pass_cmd:
            fail_wrapped = fail_cmd.replace("git log --oneline", "(exit 7)").replace("git log;", "(exit 7);")
            pass_wrapped = pass_cmd.replace("git log --oneline", "true").replace("git log;", "true;")
            checks += 6
            r_ok = subprocess.run(
                sh_cmd + ["-s"],
                input=f"{pass_wrapped}\n".encode("utf-8"),
                capture_output=True, env=sh_env, timeout=10,
            )
            out_ok = r_ok.stdout.decode("utf-8", "replace")
            if r_ok.returncode != 0 or "[tokenmiser] exit=0, output filtered" not in out_ok:
                failures += 1
                print(f"FAIL {sh} notrap-pass: rc={r_ok.returncode} out={out_ok!r}")
            r_fail = subprocess.run(
                sh_cmd + ["-s"],
                input=f"{fail_wrapped}\n".encode("utf-8"),
                capture_output=True, env=sh_env, timeout=10,
            )
            out_fail = r_fail.stdout.decode("utf-8", "replace")
            if r_fail.returncode != 7 or "[tokenmiser] exit=7, output filtered" not in out_fail:
                failures += 1
                print(f"FAIL {sh} notrap-fail: rc={r_fail.returncode} out={out_fail!r}")
            r_errexit = subprocess.run(
                sh_cmd + ["-s"],
                input=f"set -euo pipefail\n{fail_wrapped}\n".encode("utf-8"),
                capture_output=True, env=sh_env, timeout=10,
            )
            out_errexit = r_errexit.stdout.decode("utf-8", "replace")
            if r_errexit.returncode != 7 or "[tokenmiser] exit=7, output filtered" not in out_errexit:
                failures += 1
                print(f"FAIL {sh} notrap-errexit: rc={r_errexit.returncode} out={out_errexit!r}")
            r1 = subprocess.run(
                sh_cmd + ["-s"],
                input=f"trap 's=$?; echo CLEANUP:$s' EXIT\n{fail_wrapped}\n".encode("utf-8"),
                capture_output=True, env=sh_env, timeout=10,
            )
            out1 = r1.stdout.decode("utf-8", "replace")
            if r1.returncode != 7 or "CLEANUP:7" not in out1:
                failures += 1
                print(f"FAIL {sh} trap-fail: rc={r1.returncode} out={out1!r} err={r1.stderr.decode('utf-8', 'replace')!r}")
            r2 = subprocess.run(
                sh_cmd + ["-s"],
                input=f"trap 'echo CLEANUP' EXIT\n{pass_wrapped}\n".encode("utf-8"),
                capture_output=True, env=sh_env, timeout=10,
            )
            out2 = r2.stdout.decode("utf-8", "replace")
            if r2.returncode != 0 or "CLEANUP" not in out2:
                failures += 1
                print(f"FAIL {sh} trap-pass: rc={r2.returncode} out={out2!r} err={r2.stderr.decode('utf-8', 'replace')!r}")
            r3 = subprocess.run(
                sh_cmd + ["-s"],
                input=f"set -euo pipefail\ntrap 's=$?; echo CLEANUP:$s' EXIT\n{fail_wrapped}\n".encode("utf-8"),
                capture_output=True, env=sh_env, timeout=10,
            )
            out3 = r3.stdout.decode("utf-8", "replace")
            if r3.returncode != 7 or "CLEANUP:7" not in out3:
                failures += 1
                print(f"FAIL {sh} trap-errexit: rc={r3.returncode} out={out3!r} err={r3.stderr.decode('utf-8', 'replace')!r}")
            if sh == "zsh":
                checks += 1
                r4 = subprocess.run(
                    sh_cmd + ["-s"],
                    input=f"TRAPEXIT() {{ s=$?; echo CLEANUP:$s; }}\n{fail_wrapped}\n".encode("utf-8"),
                    capture_output=True, env=sh_env, timeout=10,
                )
                out4 = r4.stdout.decode("utf-8", "replace")
                if r4.returncode != 7 or "CLEANUP:7" not in out4:
                    failures += 1
                    print(f"FAIL {sh} trapexit-fn: rc={r4.returncode} out={out4!r} err={r4.stderr.decode('utf-8', 'replace')!r}")
            checks += 1
            r5 = subprocess.run(
                sh_cmd + ["-s"],
                input=f"ZSH_VERSION=1\ngrep() {{ return 2; }}\ntrap 'echo CLEANUP' EXIT\n{pass_wrapped}\n".encode("utf-8"),
                capture_output=True, env=sh_env, timeout=10,
            )
            out5 = r5.stdout.decode("utf-8", "replace")
            if r5.returncode != 0 or "CLEANUP" not in out5:
                failures += 1
                print(f"FAIL {sh} trap-inspect-err: rc={r5.returncode} out={out5!r} err={r5.stderr.decode('utf-8', 'replace')!r}")
    print(f"\n{checks - failures}/{checks} passed")
    return 1 if failures else 0


if __name__ == "__main__":
    if "--selftest" in sys.argv:
        sys.exit(selftest())
    main()
