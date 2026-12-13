#!/usr/bin/env bash
# What loads into EVERY session before you type anything.
# Estimates are chars/4 — good enough to rank sinks; cross-check with /context in session.
#
#   bash context-report.sh            human-readable, ranked
#   bash context-report.sh --json     machine-readable (for scripts and CI)
#   bash context-report.sh --quiet    totals only
set -uo pipefail

JSON=0; QUIET=0
for a in "$@"; do
  case "$a" in
    --json) JSON=1 ;;
    --quiet|-q) QUIET=1 ;;
    # 2,7 is the header comment. 2,9 reached past it and printed
    # `set -uo pipefail` as if it were help text.
    --help|-h) sed -n '2,7p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  esac
done

CLAUDE_HOME="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
TOTAL=0
ROWS=()   # "tokens<TAB>label<TAB>note"

est()  { local b; b=$(wc -c < "$1" 2>/dev/null || echo 0); echo $(( b / 4 )); }
tilde() { printf '%s' "${1/#$HOME/\~}"; }
add()  { # tokens label note
  TOTAL=$(( TOTAL + $1 ))
  ROWS+=("$1	$2	${3:-}")
}

# ---------------------------------------------------------------- memory files

# Identify a file by device and inode, not by its path. On a case-insensitive
# filesystem `CLAUDE.md` and `claude.md` are one file reached by two names, and
# `readlink -f` returns both names unchanged -- so the old path-based guard let
# the single largest memory file be counted twice and over-reported the total by
# its whole size. Inode identity also catches symlinks and hard links.
# GNU stat first, BSD/macOS second, path as the last resort.
fileid() {
  stat -Lc '%d:%i' "$1" 2>/dev/null \
    || stat -Lf '%d:%i' "$1" 2>/dev/null \
    || readlink -f "$1" 2>/dev/null \
    || printf '%s' "$1"
}

SEEN=""
for f in "$CLAUDE_HOME/CLAUDE.md" "$CLAUDE_HOME/claude.md" "$PWD/CLAUDE.md" "$PWD/.claude/CLAUDE.md" "$PWD/AGENTS.md" "$PWD/.cursorrules"; do
  [ -f "$f" ] || continue
  real=$(fileid "$f")
  case " $SEEN " in *" $real "*) continue ;; esac
  SEEN="$SEEN $real"
  t=$(est "$f"); lines=$(wc -l < "$f")
  note="${lines} lines"
  [ "$lines" -gt 200 ] && note="$note — OVER the 200-line guideline; compress it"
  add "$t" "$(tilde "$f")" "$note"
done

# @path imports pulled in by a CLAUDE.md
for f in "$CLAUDE_HOME/CLAUDE.md" "$PWD/CLAUDE.md"; do
  [ -f "$f" ] || continue
  while read -r imp; do
    [ -n "$imp" ] || continue
    p="${imp/#\~/$HOME}"
    [ -f "$p" ] && add "$(est "$p")" "  import: $imp" "loaded with its parent"
  done < <(grep -oE '^@[^ ]+' "$f" 2>/dev/null | sed 's/^@//')
done

# per-project memory index
# every non-alphanumeric character becomes '-'; pwd -W gives the C:/ form on Git Bash
SLUG=$(printf '%s' "$(pwd -W 2>/dev/null || pwd)" | tr -c 'A-Za-z0-9' '-')
MEM="$CLAUDE_HOME/projects/$SLUG/memory"
if [ -f "$MEM/MEMORY.md" ]; then
  files=$(find "$MEM" -maxdepth 1 -name '*.md' 2>/dev/null | wc -l)
  add "$(est "$MEM/MEMORY.md")" "memory/MEMORY.md (index, always loaded)" "$files memory files on disk"
fi

# settings
for f in "$CLAUDE_HOME/settings.json" "$PWD/.claude/settings.json" "$PWD/.claude/settings.local.json"; do
  [ -f "$f" ] && add "$(est "$f")" "$(tilde "$f")" ""
done

# ------------------------------------------------- skills / agents / commands
# Only the frontmatter block (name + description) is loaded until a skill fires.

# Paths under the plugin tree that cost nothing, so counting them overstates the
# bill and sends you pruning things that were never loaded:
#
#   plugins/marketplaces/  the catalogue clone of every plugin a marketplace
#                          offers, installed or not. On a machine with a few
#                          dozen skills installed this read 335.
#   pennywright's nested tokenmiser/  a development mirror the plugin never
#                          loads. A standalone tokenmiser install is a real
#                          plugin and still counts, which is why this is matched
#                          on both names together rather than on tokenmiser/.
PRUNE=(
  \( -name 'node_modules' -o -path '*/plugins/marketplaces' \) -prune -o
)

# Claude Code loads a plugin's agents/ and commands/ from the plugin root. The
# root is the directory holding .claude-plugin/, which is the only reliable
# marker: the cache layout (cache/<marketplace>/<plugin>/<version>/) is an
# implementation detail and has changed before. Without this, a /plugin install
# left every plugin's agents and commands out of "always-on" -- so this kit
# undercounted its own 14 agents and 11 commands, which is the opposite of the
# honesty it asks for everywhere else.
PY_BIN=""
for _py in python3 python; do
  if command -v "$_py" >/dev/null 2>&1 && "$_py" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 6) else 1)' >/dev/null 2>&1; then
    PY_BIN="$_py"
    break
  fi
done

PLUGIN_ROOTS=()
USE_CACHE_FALLBACK=1
MANIFEST_INCOMPLETE=0
if [ -n "$PY_BIN" ] && [ -f "$CLAUDE_HOME/plugins/installed_plugins.json" ]; then
  MANAGED_SF="${CLAUDE_CODE_MANAGED_SETTINGS_PATH:-}"
  if [ -n "$MANAGED_SF" ] && [ -d "$MANAGED_SF" ]; then
    MANAGED_SF="$MANAGED_SF/managed-settings.json"
  fi
  if [ -z "$MANAGED_SF" ]; then
    case "$(uname -s 2>/dev/null || echo "")" in
      Darwin) MANAGED_SF="/Library/Application Support/ClaudeCode/managed-settings.json" ;;
      MINGW*|MSYS*) MANAGED_SF="/c/Program Files/ClaudeCode/managed-settings.json" ;;
      CYGWIN*) MANAGED_SF="$(cygpath -u 'C:\Program Files\ClaudeCode\managed-settings.json' 2>/dev/null || echo '/cygdrive/c/Program Files/ClaudeCode/managed-settings.json')" ;;
      *) MANAGED_SF="/etc/claude-code/managed-settings.json" ;;
    esac
  fi
  LOCAL_SF="$PWD/.claude/settings.local.json"
  PROJECT_ROOT="$PWD"
  case "$(uname -s 2>/dev/null || echo "")" in
    MINGW*|MSYS*|CYGWIN*) ;;
    *)
      if command -v git >/dev/null 2>&1; then
        TOP_DIR=$(git rev-parse --show-toplevel 2>/dev/null || echo "")
        if [ -n "$TOP_DIR" ]; then
          REAL_TOP=$(cd "$TOP_DIR" 2>/dev/null && pwd -P 2>/dev/null || echo "$TOP_DIR")
          REAL_HOME=$(cd "$HOME" 2>/dev/null && pwd -P 2>/dev/null || echo "$HOME")
          if [ "$REAL_TOP" != "$REAL_HOME" ] \
            && [ -O "$TOP_DIR" ] \
            && { [ ! -e "$TOP_DIR/.git" ] || [ -O "$TOP_DIR/.git" ]; } \
            && { [ ! -e "$TOP_DIR/.claude" ] || [ -O "$TOP_DIR/.claude" ]; }; then
            PROJECT_ROOT="$TOP_DIR"
          fi
        fi
        GIT_DIR=$(git rev-parse --git-dir 2>/dev/null || echo "")
        if [ -n "$GIT_DIR" ] && [ -f "$GIT_DIR/commondir" ]; then
          GIT_COMMON=$(git rev-parse --git-common-dir 2>/dev/null || echo "")
          COMMON_REAL=$(cd "$GIT_COMMON" 2>/dev/null && pwd -P 2>/dev/null || echo "")
          CANDIDATE_MAIN=$(dirname "$COMMON_REAL" 2>/dev/null || echo "")
          MAIN_ROOT=""
          if [ -n "$CANDIDATE_MAIN" ] && [ -n "$COMMON_REAL" ]; then
            if [ -d "$CANDIDATE_MAIN/.git" ]; then
              CAND_GIT=$(cd "$CANDIDATE_MAIN/.git" 2>/dev/null && pwd -P 2>/dev/null || echo "")
              [ "$CAND_GIT" = "$COMMON_REAL" ] && MAIN_ROOT="$CANDIDATE_MAIN"
            elif [ -f "$CANDIDATE_MAIN/.git" ]; then
              CAND_GIT=$(awk '/^gitdir:/{sub(/^gitdir:[[:space:]]*/, ""); print; exit}' "$CANDIDATE_MAIN/.git" 2>/dev/null || echo "")
              if [ -n "$CAND_GIT" ]; then
                case "$CAND_GIT" in /*) ;; *) CAND_GIT="$CANDIDATE_MAIN/$CAND_GIT" ;; esac
                CAND_GIT_REAL=$(cd "$CAND_GIT" 2>/dev/null && pwd -P 2>/dev/null || echo "")
                [ "$CAND_GIT_REAL" = "$COMMON_REAL" ] && MAIN_ROOT="$CANDIDATE_MAIN"
              fi
            fi
          fi
          if [ -z "$MAIN_ROOT" ]; then
            LOCAL_SF=""
            MANIFEST_INCOMPLETE=1
          fi
        else
          MAIN_ROOT="$TOP_DIR"
        fi
        if [ -n "$MAIN_ROOT" ]; then
          REAL_ROOT=$(cd "$MAIN_ROOT" 2>/dev/null && pwd -P 2>/dev/null || echo "$MAIN_ROOT")
          REAL_HOME=$(cd "$HOME" 2>/dev/null && pwd -P 2>/dev/null || echo "$HOME")
          if [ "$REAL_ROOT" != "$REAL_HOME" ] \
            && [ -O "$MAIN_ROOT" ] \
            && { [ ! -e "$MAIN_ROOT/.git" ] || [ -O "$MAIN_ROOT/.git" ]; } \
            && { [ ! -e "$MAIN_ROOT/.claude" ] || [ -O "$MAIN_ROOT/.claude" ]; }; then
            LOCAL_SF="$MAIN_ROOT/.claude/settings.local.json"
          fi
        fi
      fi
      ;;
  esac
  if REG_OUT=$("$PY_BIN" - "$CLAUDE_HOME/plugins/installed_plugins.json" "$PROJECT_ROOT" "$CLAUDE_HOME/settings.json" "$PROJECT_ROOT/.claude/settings.json" "$PWD/.claude/settings.json" "$PWD/.claude/settings.local.json" "$LOCAL_SF" "$MANAGED_SF" <<'PY' 2>/dev/null
import json, os, sys
project_root = sys.argv[2]
try:
    raw = json.load(open(sys.argv[1], encoding="utf-8"))
    data = raw.get("plugins")
    if data is None:
        data = {}
    if not isinstance(data, dict):
        sys.exit(2)
except Exception:
    sys.exit(2)
enabled = {}
for sf in sys.argv[3:]:
    if not sf or not os.path.isfile(sf):
        continue
    try:
        sdata = json.load(open(sf, encoding="utf-8"))
        ep = sdata.get("enabledPlugins") if isinstance(sdata, dict) else None
        if isinstance(ep, dict):
            for k, v in ep.items():
                if isinstance(v, bool):
                    enabled[k] = v
    except Exception:
        continue
seen = set()
for plugin_key, entry in data.items():
    if isinstance(entry, list):
        items = entry
    elif isinstance(entry, dict):
        items = [entry]
    else:
        sys.exit(2)
    for item in items:
        if not isinstance(item, dict):
            if enabled.get(plugin_key) is not False:
                print("__MISSING__")
            continue
        p = item.get("installPath")
        scope = item.get("scope")
        proj = item.get("projectPath")
        if scope in ("project", "local"):
            if not isinstance(proj, str):
                continue
            try:
                if os.path.realpath(proj) != os.path.realpath(project_root):
                    continue
            except (OSError, ValueError):
                continue
        eff_enabled = enabled.get(plugin_key)
        if eff_enabled is False:
            continue
        if not isinstance(p, str) or "\n" in p or "\r" in p:
            print("__MISSING__")
            continue
        try:
            if not os.path.isdir(p):
                print("__MISSING__")
                continue
            norm = os.path.realpath(p).replace(os.sep, "/")
        except (OSError, ValueError):
            print("__MISSING__")
            continue
        if eff_enabled is None:
            try:
                norm_real = os.path.realpath(norm)
                mpath = os.path.join(norm_real, ".claude-plugin", "plugin.json")
                if not os.path.islink(mpath) and os.path.isfile(mpath):
                    mpath_real = os.path.realpath(mpath)
                    if os.path.commonpath([norm_real, mpath_real]) == norm_real:
                        mdata = json.load(open(mpath_real, encoding="utf-8"))
                        if isinstance(mdata, dict) and isinstance(mdata.get("defaultEnabled"), bool):
                            eff_enabled = mdata["defaultEnabled"]
            except Exception:
                pass
        if eff_enabled is False:
            continue
        if "\n" in norm or "\r" in norm:
            print("__MISSING__")
            continue
        if norm not in seen:
            seen.add(norm)
            print(norm)
PY
); then
    USE_CACHE_FALLBACK=0
    while IFS= read -r root_dir; do
      if [ "$root_dir" = "__MISSING__" ]; then
        MANIFEST_INCOMPLETE=1
      elif [ -n "$root_dir" ]; then
        PLUGIN_ROOTS+=("$root_dir")
      fi
    done <<< "$REG_OUT"
  fi
fi
if [ "$USE_CACHE_FALLBACK" -eq 1 ]; then
  while IFS= read -r -d '' marker; do
    [ -n "$marker" ] || continue
    _r="$(dirname "$marker")"
    case "$_r" in
      */tokenmiser) [ -f "${_r%/tokenmiser}/.claude-plugin/plugin.json" ] && continue ;;
    esac
    PLUGIN_ROOTS+=("$_r")
  done < <(find -H "$CLAUDE_HOME/plugins" -maxdepth 6 "${PRUNE[@]}" -type d -name '.claude-plugin' -print0 2>/dev/null)
fi

# The default `<root>/<sub>`, plus any path the manifest declares. A plugin may
# put its components elsewhere — `"agents": ["./custom/reviewer.md"]` in
# plugin.json — and counting only the default directory reports zero for it,
# which is the same undercount this block exists to fix.
#
# Never a recursive search: pennywright also ships codex/agents/, which Claude
# Code does not load.
PLUGIN_SKILL_DIRS=(); PLUGIN_AGENT_DIRS=(); PLUGIN_CMD_DIRS=(); INLINE_CMD_COUNT=0; _HELPER_OK=0
if [ ${#PLUGIN_ROOTS[@]} -gt 0 ]; then
  if [ -n "$PY_BIN" ]; then
    while IFS= read -r -d '' _rec; do
      _tag="${_rec%%$'\t'*}"
      _val="${_rec#*$'\t'}"
      case "$_tag" in
        I) MANIFEST_INCOMPLETE=1 ;;
        S) [ -n "$_val" ] && PLUGIN_SKILL_DIRS+=("$_val") ;;
        A) [ -n "$_val" ] && PLUGIN_AGENT_DIRS+=("$_val") ;;
        C) [ -n "$_val" ] && PLUGIN_CMD_DIRS+=("$_val") ;;
        N) INLINE_CMD_COUNT="${_val:-0}" ;;
        OK) _HELPER_OK=1 ;;
      esac
    done < <("$PY_BIN" - "${PLUGIN_ROOTS[@]}" <<'PY' 2>/dev/null
import json, os, sys

def emit(tag, val):
    vb = val if isinstance(val, bytes) else os.fsencode(val)
    sys.stdout.buffer.write(tag.encode("ascii") + b"\t" + vb + b"\0")

def emit_path(tag, p):
    pb = os.fsencode(p).replace(os.fsencode(os.sep), b"/")
    emit(tag, pb)
    return True

def under_root(root, p):
    try:
        return os.path.commonpath([root, p]) == root
    except ValueError:
        emit("I", "1")
        return False

inline_cmds = 0
for raw_root in sys.argv[1:]:
    try:
        root = os.path.realpath(raw_root)
    except (OSError, ValueError):
        emit("I", "1")
        continue
    manifest = os.path.join(root, ".claude-plugin", "plugin.json")
    try:
        os.lstat(manifest)
        has_manifest = True
    except FileNotFoundError:
        has_manifest = False
    except OSError:
        emit("I", "1")
        continue
    data = None
    if has_manifest:
        if os.path.islink(manifest) or not os.path.isfile(manifest):
            emit("I", "1")
            continue
        manifest_real = os.path.realpath(manifest)
        if not under_root(root, manifest_real):
            emit("I", "1")
            continue
        try:
            data = json.load(open(manifest_real, encoding="utf-8"))
        except Exception:
            emit("I", "1")
            continue
        if not isinstance(data, dict):
            emit("I", "1")
            continue

    for key, tag in (("skills", "S"), ("agents", "A"), ("commands", "C")):
        if data is None or key not in data or data.get(key) is None:
            default_dir = os.path.realpath(os.path.join(root, key))
            if under_root(root, default_dir) and os.path.isdir(default_dir):
                emit_path(tag, default_dir)
            elif key == "skills":
                root_skill = os.path.realpath(os.path.join(root, "SKILL.md"))
                if under_root(root, root_skill) and os.path.isfile(root_skill):
                    emit_path(tag, root_skill)
            continue

        declared = data.get(key)
        if key == "skills":
            default_dir = os.path.realpath(os.path.join(root, key))
            if under_root(root, default_dir) and os.path.isdir(default_dir):
                emit_path(tag, default_dir)
        if key == "commands" and isinstance(declared, dict):
            for v in declared.values():
                if not isinstance(v, dict):
                    continue
                has_src = "source" in v
                has_content = "content" in v
                if has_src == has_content:
                    continue
                if has_src:
                    src = v.get("source")
                    if isinstance(src, str) and "\n" not in src and "\r" not in src:
                        try:
                            p = os.path.realpath(os.path.join(root, src))
                            pb = os.fsencode(p)
                            if b"\n" not in pb and b"\r" not in pb and os.path.commonpath([root, p]) == root and os.path.isfile(p) and p.endswith(".md"):
                                with open(p, encoding="utf-8") as cf:
                                    cf.read()
                                inline_cmds += 1
                            else:
                                emit("I", "1")
                        except (OSError, ValueError):
                            emit("I", "1")
                    else:
                        emit("I", "1")
                elif isinstance(v.get("content"), str):
                    inline_cmds += 1
            continue

        if isinstance(declared, dict):
            entries = [v.get("source") for v in declared.values() if isinstance(v, dict) and isinstance(v.get("source"), str)]
        elif isinstance(declared, str):
            entries = [declared]
        elif isinstance(declared, list):
            entries = declared
        else:
            continue
        for entry in entries:
            if not isinstance(entry, str) or "\n" in entry or "\r" in entry:
                emit("I", "1")
                continue
            try:
                path = os.path.realpath(os.path.join(root, entry))
                if os.path.commonpath([root, path]) == root and os.path.exists(path):
                    emit_path(tag, path)
                else:
                    emit("I", "1")
            except (OSError, ValueError):
                emit("I", "1")

emit("N", str(inline_cmds))
emit("OK", "1")
PY
)
    [ "$_HELPER_OK" -eq 1 ] || MANIFEST_INCOMPLETE=1
  else
    for r in "${PLUGIN_ROOTS[@]}"; do
      [ -d "$r/skills" ] && [ ! -L "$r/skills" ] && PLUGIN_SKILL_DIRS+=("$r/skills")
      [ -f "$r/SKILL.md" ] && [ ! -L "$r/SKILL.md" ] && [ ! -d "$r/skills" ] && PLUGIN_SKILL_DIRS+=("$r/SKILL.md")
      [ -d "$r/agents" ] && [ ! -L "$r/agents" ] && PLUGIN_AGENT_DIRS+=("$r/agents")
      [ -d "$r/commands" ] && [ ! -L "$r/commands" ] && PLUGIN_CMD_DIRS+=("$r/commands")
    done
  fi
fi

count_frontmatter() { # [--by-path] pattern dir... -> "count<TAB>tokens<TAB>err"
  local by_path=0
  if [ "${1:-}" = "--by-path" ]; then by_path=1; shift; fi
  local pat="$1"; shift
  local _existing=() _d _out _find_rc=0
  for _d in "$@"; do
    [ -e "$_d" ] && _existing+=("$_d")
  done
  if [ ${#_existing[@]} -eq 0 ]; then
    printf '0\t0\t0\n'
    return 0
  fi
  if [ -n "$PY_BIN" ]; then
    _out=$(find "${_existing[@]}" "${PRUNE[@]}" -name "$pat" -print0 2>/dev/null | "$PY_BIN" -c '
import errno, os, sys
by_path = sys.argv[1] == "1"
raw = sys.stdin.buffer.read().split(b"\0")
seen = set()
count = 0
chars = 0
had_err = 0
for bpath in raw:
    if not bpath:
        continue
    f = os.fsdecode(bpath)
    if sys.platform == "win32" and len(f) >= 3 and f[0] == "/" and f[1].isalpha() and f[2] == "/":
        f = f[1].upper() + ":" + f[2:]
    if os.path.islink(f) or not os.path.isfile(f):
        continue
    norm = f.replace(os.sep, "/")
    if "/node_modules/" in norm or norm.endswith("/node_modules") or "/plugins/marketplaces/" in norm or norm.endswith("/plugins/marketplaces"):
        continue
    cur = norm
    pruned = False
    while cur and cur != "/" and cur != ".":
        base = os.path.basename(cur)
        par = os.path.dirname(cur)
        if par == cur:
            break
        if base == "tokenmiser" and os.path.isfile(os.path.join(par, ".claude-plugin", "plugin.json")):
            pruned = True
            break
        cur = par
    if pruned:
        continue
    try:
        st = os.stat(f)
        key = os.path.realpath(f) if by_path else (st.st_dev, st.st_ino)
    except OSError as exc:
        if exc.errno != errno.ENOENT:
            had_err = 1
        continue
    if key in seen:
        continue
    try:
        text = open(f, "r", encoding="utf-8", newline="").read()
    except OSError as exc:
        if exc.errno != errno.ENOENT:
            had_err = 1
        continue
    except UnicodeDecodeError:
        had_err = 1
        continue
    seen.add(key)
    fm_chars = 0
    n = 0
    normalized = text.replace("\r\n", "\n")
    lines = (normalized[:-1].split("\n") if normalized.endswith("\n") else normalized.split("\n")) if normalized else []
    for line in lines:
        if line.strip() == "---":
            n += 1
            continue
        if n == 1:
            fm_chars += len(line.encode("utf-8")) + 1
    count += 1
    chars += fm_chars
sys.stdout.buffer.write(f"{count}\t{chars // 4}\t{had_err}\n".encode("utf-8"))
' "$by_path" 2>/dev/null)
    _find_rc=${PIPESTATUS[0]}
    local _c=0 _t=0 _e=0
    IFS=$'\t' read -r _c _t _e <<<"${_out:-0	0	0}"
    [ "$_find_rc" -ne 0 ] && _e=1
    printf '%s\t%s\t%s\n' "${_c:-0}" "${_t:-0}" "${_e:-0}"
    return 0
  fi
  local count=0 chars=0 had_err=0 f real fm_chars seen=$'\n'
  while IFS= read -r -d '' f; do
    [ -f "$f" ] && [ ! -L "$f" ] && [ -r "$f" ] || continue
    case "$f" in
      */node_modules|*/node_modules/*|*/plugins/marketplaces|*/plugins/marketplaces/*) continue ;;
      */tokenmiser|*/tokenmiser/*)
        _tm_cur="$f"
        while [ "$_tm_cur" != "/" ] && [ "$_tm_cur" != "." ]; do
          _tm_base="${_tm_cur##*/}"
          _tm_par="${_tm_cur%/*}"
          [ "$_tm_par" = "$_tm_cur" ] && break
          if [ "$_tm_base" = "tokenmiser" ] && [ -f "$_tm_par/.claude-plugin/plugin.json" ]; then
            continue 2
          fi
          _tm_cur="$_tm_par"
        done
        ;;
    esac
    if [ "$by_path" -eq 1 ]; then
      real=$(readlink -f "$f" 2>/dev/null || printf '%s' "$f")
    else
      real=$(fileid "$f")
    fi
    case "$seen" in *$'\n'"$real"$'\n'*) continue ;; esac
    if command -v iconv >/dev/null 2>&1; then
      iconv -f UTF-8 -t UTF-8 "$f" >/dev/null 2>&1 || continue
    fi
    fm_chars=$(set -o pipefail; awk '{sub(/\r$/, "")} /^---[[:space:]]*$/{n++; next} n==1' "$f" 2>/dev/null | wc -c) || continue
    seen+="$real"$'\n'
    count=$(( count + 1 ))
    chars=$(( chars + ${fm_chars:-0} ))
  done < <(find "${_existing[@]}" "${PRUNE[@]}" -name "$pat" -print0 2>/dev/null)
  printf '%s\t%s\t%s\n' "$count" "$(( chars / 4 ))" "$had_err"
}

INSTALLED_SKILL_DIRS=("$CLAUDE_HOME/skills" "$PWD/.claude/skills")
for _sd in "$CLAUDE_HOME/skills" "$PWD/.claude/skills"; do
  [ -d "$_sd" ] || continue
  for _se in "$_sd"/*; do
    [ -e "$_se/SKILL.md" ] || continue
    if [ -L "$_se" ] || [ -L "$_se/SKILL.md" ]; then
      if [ -n "$PY_BIN" ]; then
        _resolved=$("$PY_BIN" -c 'import os, sys; p = os.path.realpath(sys.argv[1]); print(p) if os.path.isfile(p) else None' "$_se/SKILL.md" 2>/dev/null || true)
      else
        _resolved=$(readlink -f "$_se/SKILL.md" 2>/dev/null || true)
      fi
      [ -n "$_resolved" ] && [ -f "$_resolved" ] && [ ! -L "$_resolved" ] && INSTALLED_SKILL_DIRS+=("$_resolved")
    fi
  done
done
read -r SK_N SK_T SK_ERR < <(count_frontmatter "SKILL.md" "${INSTALLED_SKILL_DIRS[@]}" ${PLUGIN_SKILL_DIRS[@]+"${PLUGIN_SKILL_DIRS[@]}"})
[ "${SK_ERR:-0}" -eq 1 ] && MANIFEST_INCOMPLETE=1
[ "${SK_N:-0}" -gt 0 ] && add "$SK_T" "$SK_N skills advertised" "~$(( SK_T / SK_N )) tokens each — delete the ones you never fire"

read -r AG_N AG_T AG_ERR < <(count_frontmatter "*.md" "$CLAUDE_HOME/agents" "$PWD/.claude/agents" ${PLUGIN_AGENT_DIRS[@]+"${PLUGIN_AGENT_DIRS[@]}"})
[ "${AG_ERR:-0}" -eq 1 ] && MANIFEST_INCOMPLETE=1
[ "${AG_N:-0}" -gt 0 ] && add "$AG_T" "$AG_N subagent definitions" "name + description listed every session"

read -r CMD_N _ CMD_ERR < <(count_frontmatter --by-path "*.md" "$CLAUDE_HOME/commands" "$PWD/.claude/commands" ${PLUGIN_CMD_DIRS[@]+"${PLUGIN_CMD_DIRS[@]}"})
[ "${CMD_ERR:-0}" -eq 1 ] && MANIFEST_INCOMPLETE=1
CMD_N=$(( ${CMD_N:-0} + ${INLINE_CMD_COUNT:-0} ))
[ "${CMD_N:-0}" -gt 0 ] && add $(( CMD_N * 15 )) "$CMD_N slash commands" "rough estimate, ~15 tokens of listing each"

# ------------------------------------------------------------------ mcp servers

# .claude.json lives in CLAUDE_CONFIG_DIR when that is set, else in $HOME
MCP_LIST=$(for f in "${CLAUDE_CONFIG_DIR:-$HOME}/.claude.json" "$PWD/.mcp.json"; do
  [ -f "$f" ] || continue
  [ -n "$PY_BIN" ] || continue
  "$PY_BIN" - "$f" <<'PY' 2>/dev/null
import json, sys
try:
    d = json.load(open(sys.argv[1]))
except Exception:
    sys.exit(0)
servers = d.get("mcpServers") or {}
for k, v in servers.items():
    print("%s\t%s" % (k, (v.get("command") or v.get("url") or "")))
PY
done)
MCP_N=$(printf '%s' "$MCP_LIST" | grep -c . || true)

# ---------------------------------------------------------------------- output

if [ "$JSON" -eq 1 ]; then
  _psrc="registry"; _incomp="false"
  [ "$USE_CACHE_FALLBACK" -eq 1 ] && _psrc="cache-fallback" && _incomp="true"
  [ "$MANIFEST_INCOMPLETE" -eq 1 ] && _incomp="true"
  printf '{\n  "estimatedAlwaysOnTokens": %s,\n  "mcpServers": %s,\n  "pluginSource": "%s",\n  "incomplete": %s,\n  "rows": [\n' "$TOTAL" "${MCP_N:-0}" "$_psrc" "$_incomp"
  first=1
  for r in ${ROWS[@]+"${ROWS[@]}"}; do
    IFS=$'\t' read -r t l note <<<"$r"
    l="${l//\\/\\\\}"; l="${l//\"/\\\"}"
    note="${note//\\/\\\\}"; note="${note//\"/\\\"}"
    [ $first -eq 1 ] || printf ',\n'; first=0
    printf '    {"tokens": %s, "source": "%s", "note": "%s"}' "$t" "$l" "$note"
  done
  printf '\n  ]\n}\n'
  exit 0
fi

if [ "$QUIET" -eq 0 ]; then
  echo "=== always-on context (estimate, chars/4) ==="
  [ "$USE_CACHE_FALLBACK" -eq 1 ] && echo "  note: plugin inventory from cache fallback (may include disabled or stale plugins)"
  [ "$USE_CACHE_FALLBACK" -eq 0 ] && [ "$MANIFEST_INCOMPLETE" -eq 1 ] && echo "  note: one or more plugin manifests, install paths, or component directories could not be read; inventory may be incomplete"
  printf '%8s  %-52s %s\n' "tokens" "source" "note"
  if [ ${#ROWS[@]} -gt 0 ]; then
    printf '%s\n' "${ROWS[@]}" | sort -t$'\t' -k1 -nr | while IFS=$'\t' read -r t l note; do
      printf '%8s  %-52s %s\n' "$t" "$l" "$note"
    done
  fi

  echo
  echo "=== MCP servers (schemas are deferred by default, but each one still costs on first use) ==="
  if [ "${MCP_N:-0}" -eq 0 ]; then
    echo "  none"
  else
    printf '%s\n' "$MCP_LIST" | while IFS=$'\t' read -r name cmd; do
      [ -n "$name" ] && printf '  %-24s %s\n' "$name" "$cmd"
    done
    echo "  a large server costs 10-17k tokens of tool definitions; disable unused ones with /mcp"
  fi
  echo
fi

printf '%8s  %s\n' "$TOTAL" "ESTIMATED ALWAYS-ON TOKENS (excludes the system prompt and built-in tools)"
echo
echo "Cross-check in session with /context and /usage."
echo "Per-turn cost = this + conversation history + tool results + output."
echo "Next: node \"\${AGENT_KIT:-\${MISER:-.}}/scripts/miser-bench.mjs\" report --since 7d"
