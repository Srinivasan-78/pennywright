use clap::Parser;
use serde::Serialize;
use std::collections::HashSet;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use walkdir::{DirEntry, WalkDir};

#[derive(Parser, Debug)]
#[command(
    name = "pennywright-context",
    version,
    about = "Estimate always-on session context tokens"
)]
struct Cli {
    #[arg(long)]
    json: bool,
    #[arg(long, short)]
    quiet: bool,
}

#[derive(Debug, Clone, Serialize)]
struct ContextRow {
    tokens: usize,
    source: String,
    note: String,
}

#[derive(Debug, Clone, Serialize)]
struct ContextReport {
    #[serde(rename = "estimatedAlwaysOnTokens")]
    estimated_always_on_tokens: usize,
    #[serde(rename = "mcpServers")]
    mcp_servers: usize,
    #[serde(rename = "pluginSource")]
    plugin_source: String,
    incomplete: bool,
    rows: Vec<ContextRow>,
}

fn estimate_tokens(path: &Path) -> usize {
    fs::metadata(path)
        .map(|m| (m.len() as usize) / 4)
        .unwrap_or(0)
}

#[derive(Eq, Hash, PartialEq)]
enum FileId {
    #[cfg(unix)]
    DevIno(u64, u64),
    Path(PathBuf),
}

fn file_id(p: &Path) -> FileId {
    #[cfg(unix)]
    if let Ok(meta) = fs::metadata(p) {
        use std::os::unix::fs::MetadataExt;
        return FileId::DevIno(meta.dev(), meta.ino());
    }
    FileId::Path(fs::canonicalize(p).unwrap_or_else(|_| p.to_path_buf()))
}

/// Directories that advertise nothing, so counting them overstates the bill and
/// sends the user pruning things that were never loaded.
///
/// `plugins/marketplaces/` is a marketplace's catalogue clone: every plugin it
/// offers, installed or not. On a machine with 244 real skills it added 91.
/// The `tokenmiser/` copy nested inside pennywright is a development mirror the
/// plugin never loads; a standalone tokenmiser install is a real plugin and must
/// still count, which is why this matches on both names together.
///
/// Must stay in step with the PRUNE list in `scripts/context-report.sh` -- the
/// two tools are compared against one fixture in CI.
fn path_is_pruned(path: &Path) -> bool {
    let comps: Vec<_> = path.components().map(|c| c.as_os_str()).collect();
    if comps.iter().any(|c| *c == "node_modules") {
        return true;
    }
    if comps
        .windows(2)
        .any(|w| w[0] == "plugins" && w[1] == "marketplaces")
    {
        return true;
    }
    for anc in path.ancestors() {
        if anc.file_name().is_some_and(|n| n == "tokenmiser") {
            if let Some(parent) = anc.parent() {
                if parent.join(".claude-plugin").join("plugin.json").is_file() {
                    return true;
                }
            }
        }
    }
    false
}

fn is_pruned(entry: &DirEntry) -> bool {
    path_is_pruned(entry.path())
}

/// `<plugin root>/<sub>` for every installed plugin, where the root is the
/// directory holding `.claude-plugin/`.
///
/// That marker is the only reliable signal: the cache layout
/// (`cache/<marketplace>/<plugin>/<version>/`) is an implementation detail that
/// has changed before. Claude Code loads `agents/` and `commands/` from the
/// plugin root only, so this never recurses -- pennywright also ships
/// `codex/agents/`, which is not loaded.
///
/// Must stay in step with PLUGIN_ROOTS in `scripts/context-report.sh`.
/// Component paths a plugin's manifest declares for `sub`, as a string or a
/// list of strings relative to the plugin root. Entries escaping the root are
/// ignored: the manifest is data from an installed third party.
enum ManifestState {
    Absent,
    Valid(serde_json::Value),
    Rejected,
}

fn read_plugin_manifest(root: &Path) -> ManifestState {
    let Ok(root_real) = fs::canonicalize(root) else {
        return ManifestState::Rejected;
    };
    let manifest = root.join(".claude-plugin").join("plugin.json");
    let meta = match fs::symlink_metadata(&manifest) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return ManifestState::Absent,
        Err(_) => return ManifestState::Rejected,
    };
    if !meta.file_type().is_file() {
        return ManifestState::Rejected;
    }
    let Ok(manifest_real) = fs::canonicalize(&manifest) else {
        return ManifestState::Rejected;
    };
    if !manifest_real.starts_with(&root_real) {
        return ManifestState::Rejected;
    }
    let Ok(raw) = fs::read_to_string(&manifest_real) else {
        return ManifestState::Rejected;
    };
    match serde_json::from_str::<serde_json::Value>(&raw) {
        Ok(v) if v.is_object() => ManifestState::Valid(v),
        _ => ManifestState::Rejected,
    }
}

fn declared_paths_from(root: &Path, val: &serde_json::Value, sub: &str) -> (Vec<PathBuf>, bool) {
    let mut missing = false;
    let entries: Vec<&str> = match val.get(sub) {
        Some(serde_json::Value::String(s)) => vec![s.as_str()],
        Some(serde_json::Value::Array(a)) => a
            .iter()
            .filter_map(|v| match v.as_str() {
                Some(s) => Some(s),
                None => {
                    missing = true;
                    None
                }
            })
            .collect(),
        Some(serde_json::Value::Object(_)) if sub == "commands" => return (Vec::new(), false),
        Some(serde_json::Value::Object(m)) => m
            .values()
            .filter_map(|v| v.get("source").and_then(|s| s.as_str()))
            .collect(),
        _ => return (Vec::new(), false),
    };
    // Canonicalise before the containment check: `starts_with` compares path
    // components, so a declared "../../etc" still "starts with" the root until
    // the `..` is resolved away.
    let Ok(root_real) = fs::canonicalize(root) else {
        return (Vec::new(), missing || !entries.is_empty());
    };
    let mut out = Vec::new();
    for e in entries {
        match fs::canonicalize(root.join(e)) {
            Ok(p) if p.starts_with(&root_real) && p.exists() => out.push(p),
            _ => missing = true,
        }
    }
    (out, missing)
}

fn resolve_git_root_opt(cwd: &Path, follow_worktree_commondir: bool) -> (Option<PathBuf>, bool) {
    if cfg!(windows) {
        return (Some(cwd.to_path_buf()), false);
    }
    let home = env::var_os("HOME")
        .or_else(|| env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .and_then(|h| fs::canonicalize(&h).ok().or(Some(h)));
    let mut unverified_commondir = false;
    let candidate_opt = std::process::Command::new("git")
        .args(["rev-parse", "--show-toplevel"])
        .current_dir(cwd)
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| {
            let bytes = o.stdout.strip_suffix(b"\n").unwrap_or(&o.stdout);
            #[cfg(unix)]
            {
                use std::os::unix::ffi::OsStringExt;
                PathBuf::from(std::ffi::OsString::from_vec(bytes.to_vec()))
            }
            #[cfg(not(unix))]
            {
                PathBuf::from(String::from_utf8_lossy(bytes).into_owned())
            }
        })
        .filter(|p| !p.as_os_str().is_empty())
        .and_then(|root| {
            if !follow_worktree_commondir {
                return Some(root);
            }
            let dot_git = root.join(".git");
            if dot_git.is_dir() {
                return Some(root);
            }
            if !dot_git.is_file() {
                return None;
            }
            let raw = fs::read_to_string(&dot_git).ok()?;
            let gitdir_raw = raw.lines().find_map(|l| l.strip_prefix("gitdir:"))?.trim();
            if gitdir_raw.is_empty() {
                return None;
            }
            let gitdir = if Path::new(gitdir_raw).is_absolute() {
                PathBuf::from(gitdir_raw)
            } else {
                root.join(gitdir_raw)
            };
            if !gitdir.is_dir() {
                return None;
            }
            let commondir_file = gitdir.join("commondir");
            if !commondir_file.is_file() {
                return Some(root);
            }
            let c = fs::read_to_string(&commondir_file).ok()?;
            let t = c.trim();
            let commondir = if Path::new(t).is_absolute() {
                PathBuf::from(t)
            } else {
                gitdir.join(t)
            };
            let resolved = fs::canonicalize(&commondir).unwrap_or(commondir);
            let Some(parent) = resolved.parent() else {
                unverified_commondir = true;
                return None;
            };
            let parent_git = parent.join(".git");
            let is_main = if parent_git.is_dir() {
                fs::canonicalize(&parent_git).ok().as_ref() == Some(&resolved)
            } else if parent_git.is_file() {
                fs::read_to_string(&parent_git)
                    .ok()
                    .and_then(|s| {
                        s.lines()
                            .find_map(|l| l.strip_prefix("gitdir:"))
                            .map(|g| g.trim().to_string())
                    })
                    .filter(|g| !g.is_empty())
                    .map(|g| {
                        if Path::new(&g).is_absolute() {
                            PathBuf::from(g)
                        } else {
                            parent.join(g)
                        }
                    })
                    .and_then(|g| fs::canonicalize(&g).ok())
                    .as_ref()
                    == Some(&resolved)
            } else {
                false
            };
            if is_main {
                Some(parent.to_path_buf())
            } else {
                unverified_commondir = true;
                None
            }
        });
    if unverified_commondir {
        return (None, true);
    }
    let candidate = candidate_opt.unwrap_or_else(|| cwd.to_path_buf());
    let real_candidate = fs::canonicalize(&candidate).unwrap_or_else(|_| candidate.clone());
    let owned_ok = {
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            let euid = std::process::Command::new("id")
                .arg("-u")
                .output()
                .ok()
                .and_then(|o| String::from_utf8(o.stdout).ok())
                .and_then(|s| s.trim().parse::<u32>().ok());
            let owned_or_missing = |p: &Path| -> bool {
                let Some(uid) = euid else {
                    return true;
                };
                match fs::metadata(p) {
                    Ok(m) => m.uid() == uid,
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => true,
                    Err(_) => false,
                }
            };
            owned_or_missing(&candidate)
                && owned_or_missing(&candidate.join(".git"))
                && owned_or_missing(&candidate.join(".claude"))
        }
        #[cfg(not(unix))]
        {
            true
        }
    };
    if !owned_ok || home.as_ref().is_some_and(|h| h == &real_candidate) {
        (Some(cwd.to_path_buf()), false)
    } else {
        (Some(candidate), false)
    }
}

fn resolve_git_root(cwd: &Path, follow_worktree_commondir: bool) -> PathBuf {
    resolve_git_root_opt(cwd, follow_worktree_commondir)
        .0
        .unwrap_or_else(|| cwd.to_path_buf())
}

fn enabled_plugins_map(
    claude_home: &Path,
    cwd: &Path,
    project_root: &Path,
) -> (std::collections::HashMap<String, bool>, bool) {
    let mut enabled = std::collections::HashMap::new();
    let managed = env::var("CLAUDE_CODE_MANAGED_SETTINGS_PATH")
        .ok()
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .map(|p| {
            if p.is_dir() {
                p.join("managed-settings.json")
            } else {
                p
            }
        })
        .unwrap_or_else(|| {
            if cfg!(target_os = "macos") {
                PathBuf::from("/Library/Application Support/ClaudeCode/managed-settings.json")
            } else if cfg!(windows) {
                PathBuf::from(r"C:\Program Files\ClaudeCode\managed-settings.json")
            } else {
                PathBuf::from("/etc/claude-code/managed-settings.json")
            }
        });
    let (main_root_opt, main_incomplete) = resolve_git_root_opt(cwd, true);
    let mut settings_files = vec![
        claude_home.join("settings.json"),
        project_root.join(".claude").join("settings.json"),
        cwd.join(".claude").join("settings.json"),
        cwd.join(".claude").join("settings.local.json"),
    ];
    if let Some(main_root) = main_root_opt {
        settings_files.push(main_root.join(".claude").join("settings.local.json"));
    }
    settings_files.push(managed);
    for sf in settings_files {
        if !sf.is_file() {
            continue;
        }
        let Ok(raw) = fs::read_to_string(&sf) else {
            continue;
        };
        let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else {
            continue;
        };
        if let Some(ep) = val.get("enabledPlugins").and_then(|v| v.as_object()) {
            for (k, v) in ep {
                if let Some(b) = v.as_bool() {
                    enabled.insert(k.clone(), b);
                }
            }
        }
    }
    (enabled, main_incomplete)
}

fn plugin_roots_with_source(
    claude_home: &Path,
    cwd: &Path,
) -> (Vec<(PathBuf, ManifestState)>, bool, bool) {
    let plugins = claude_home.join("plugins");
    if !plugins.exists() {
        return (Vec::new(), true, false);
    }
    let project_root = resolve_git_root(cwd, false);
    let (enabled, main_incomplete) = enabled_plugins_map(claude_home, cwd, &project_root);
    let installed_file = plugins.join("installed_plugins.json");
    if installed_file.is_file() {
        if let Ok(raw) = fs::read_to_string(&installed_file) {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                if let Some(top) = val.as_object() {
                    let plugins_val = top.get("plugins");
                    let valid_plugins = match plugins_val {
                        None | Some(serde_json::Value::Null) => Some(None),
                        Some(serde_json::Value::Object(map)) => Some(Some(map)),
                        _ => None,
                    };
                    if let Some(maybe_map) = valid_plugins {
                        let mut roots: Vec<(PathBuf, ManifestState)> = Vec::new();
                        let mut malformed_entry = false;
                        let mut missing_install = main_incomplete;
                        if let Some(map) = maybe_map {
                            for (plugin_key, entry) in map {
                                let explicit_enabled = enabled.get(plugin_key).copied();
                                let items: Vec<&serde_json::Value> = match entry {
                                    serde_json::Value::Array(arr) => arr.iter().collect(),
                                    obj @ serde_json::Value::Object(_) => vec![obj],
                                    _ => {
                                        malformed_entry = true;
                                        break;
                                    }
                                };
                                if explicit_enabled == Some(false) {
                                    continue;
                                }
                                for item in items {
                                    let scope = item.get("scope").and_then(|s| s.as_str());
                                    if matches!(scope, Some("project" | "local")) {
                                        let Some(proj) =
                                            item.get("projectPath").and_then(|s| s.as_str())
                                        else {
                                            continue;
                                        };
                                        let (Ok(proj_real), Ok(cwd_real)) = (
                                            fs::canonicalize(proj),
                                            fs::canonicalize(&project_root),
                                        ) else {
                                            continue;
                                        };
                                        if proj_real != cwd_real {
                                            continue;
                                        }
                                    }
                                    if let Some(p) =
                                        item.get("installPath").and_then(|s| s.as_str())
                                    {
                                        let pb = PathBuf::from(p);
                                        if let Ok(canon) = fs::canonicalize(&pb) {
                                            if canon.is_dir() {
                                                let mstate = read_plugin_manifest(&canon);
                                                let eff_enabled =
                                                    explicit_enabled.unwrap_or_else(|| {
                                                        if let ManifestState::Valid(ref mval) =
                                                            mstate
                                                        {
                                                            mval.get("defaultEnabled")
                                                                .and_then(|v| v.as_bool())
                                                                .unwrap_or(true)
                                                        } else {
                                                            true
                                                        }
                                                    });
                                                if !eff_enabled {
                                                    continue;
                                                }
                                                roots.push((canon, mstate));
                                            } else {
                                                missing_install = true;
                                            }
                                        } else {
                                            missing_install = true;
                                        }
                                    } else {
                                        missing_install = true;
                                    }
                                }
                            }
                        }
                        if !malformed_entry {
                            roots.sort_by(|a, b| a.0.cmp(&b.0));
                            roots.dedup_by(|a, b| a.0 == b.0);
                            return (roots, false, missing_install);
                        }
                    }
                }
            }
        }
    }
    let mut roots: Vec<(PathBuf, ManifestState)> = Vec::new();
    for entry in WalkDir::new(&plugins)
        .max_depth(6)
        .into_iter()
        .filter_entry(|e| !is_pruned(e))
        .flatten()
    {
        if entry.file_type().is_dir() && entry.file_name() == ".claude-plugin" {
            if let Some(root) = entry.path().parent() {
                if root.file_name().is_some_and(|n| n == "tokenmiser")
                    && root
                        .parent()
                        .is_some_and(|p| p.join(".claude-plugin").join("plugin.json").is_file())
                {
                    continue;
                }
                if let Ok(canon) = fs::canonicalize(root) {
                    let st = read_plugin_manifest(&canon);
                    roots.push((canon, st));
                }
            }
        }
    }
    roots.sort_by(|a, b| a.0.cmp(&b.0));
    roots.dedup_by(|a, b| a.0 == b.0);
    (roots, true, false)
}

fn push_default_dir_or_root_skill(
    out: &mut Vec<PathBuf>,
    root: &Path,
    sub: &str,
    has_manifest_key: bool,
) {
    let Ok(root_real) = fs::canonicalize(root) else {
        return;
    };
    if let Ok(dir_real) = fs::canonicalize(root.join(sub)) {
        if dir_real.is_dir() && dir_real.starts_with(&root_real) {
            out.push(dir_real);
            return;
        }
    }
    if sub == "skills" && !has_manifest_key {
        if let Ok(skill_real) = fs::canonicalize(root.join("SKILL.md")) {
            if skill_real.is_file() && skill_real.starts_with(&root_real) {
                out.push(skill_real);
            }
        }
    }
}

fn plugin_dirs_for(manifests: &[(PathBuf, ManifestState)], sub: &str) -> (Vec<PathBuf>, bool) {
    let mut out = Vec::new();
    let mut missing = false;
    for (root, state) in manifests {
        match state {
            ManifestState::Rejected => continue,
            ManifestState::Absent => {
                push_default_dir_or_root_skill(&mut out, root, sub, false);
            }
            ManifestState::Valid(val) => {
                let has_key = !val.get(sub).is_none_or(|v| v.is_null());
                if !has_key {
                    push_default_dir_or_root_skill(&mut out, root, sub, false);
                } else {
                    // For skills, manifest paths add to the default `skills/` directory;
                    // for agents and commands, manifest keys replace the default scan.
                    if sub == "skills" {
                        push_default_dir_or_root_skill(&mut out, root, sub, true);
                    }
                    let (declared, m) = declared_paths_from(root, val, sub);
                    if m {
                        missing = true;
                    }
                    out.extend(declared);
                }
            }
        }
    }
    out.sort();
    out.dedup();
    (out, missing)
}

fn inline_commands_for(manifests: &[(PathBuf, ManifestState)]) -> (usize, bool) {
    let mut count = 0usize;
    let mut missing = false;
    for (root, state) in manifests {
        let ManifestState::Valid(val) = state else {
            continue;
        };
        let Ok(root_real) = fs::canonicalize(root) else {
            continue;
        };
        if let Some(map) = val.get("commands").and_then(|v| v.as_object()) {
            for v in map.values() {
                let Some(obj) = v.as_object() else {
                    continue;
                };
                let has_src = obj.contains_key("source");
                let has_content = obj.contains_key("content");
                if has_src == has_content {
                    continue;
                }
                if has_src {
                    let ok = obj
                        .get("source")
                        .and_then(|s| s.as_str())
                        .is_some_and(|src| {
                            fs::canonicalize(root.join(src)).is_ok_and(|p| {
                                p.starts_with(&root_real)
                                    && p.is_file()
                                    && p.extension().is_some_and(|e| e == "md")
                                    && fs::read_to_string(&p).is_ok()
                            })
                        });
                    if ok {
                        count += 1;
                    } else {
                        missing = true;
                    }
                } else if obj.get("content").is_some_and(|c| c.is_string()) {
                    count += 1;
                }
            }
        }
    }
    (count, missing)
}

fn count_frontmatter(
    dirs: &[PathBuf],
    file_name: Option<&str>,
    by_path: bool,
) -> (usize, usize, bool) {
    let mut count = 0usize;
    let mut chars = 0usize;
    let mut had_error = false;
    let mut seen = HashSet::new();
    for dir in dirs {
        if !dir.exists() {
            continue;
        }
        for res in WalkDir::new(dir)
            .into_iter()
            .filter_entry(|e| !is_pruned(e))
        {
            let entry = match res {
                Ok(e) => e,
                Err(e) => {
                    if !e
                        .io_error()
                        .is_some_and(|io| io.kind() == std::io::ErrorKind::NotFound)
                    {
                        had_error = true;
                    }
                    continue;
                }
            };
            if !entry.file_type().is_file() {
                continue;
            }
            let name = entry.file_name().to_string_lossy();
            let matched = match file_name {
                Some(exact) => name == exact,
                None => name.ends_with(".md"),
            };
            if !matched {
                continue;
            }
            if path_is_pruned(entry.path()) {
                continue;
            }
            let key = if by_path {
                FileId::Path(
                    fs::canonicalize(entry.path()).unwrap_or_else(|_| entry.path().to_path_buf()),
                )
            } else {
                file_id(entry.path())
            };
            if seen.contains(&key) {
                continue;
            }
            match fs::read_to_string(entry.path()) {
                Ok(content) => {
                    seen.insert(key);
                    count += 1;
                    let mut fences = 0;
                    for line in content.lines() {
                        if line.trim() == "---" {
                            fences += 1;
                            continue;
                        }
                        if fences == 1 {
                            chars += line.len() + 1;
                        }
                    }
                }
                Err(e) => {
                    if e.kind() != std::io::ErrorKind::NotFound {
                        had_error = true;
                    }
                }
            }
        }
    }
    (count, chars / 4, had_error)
}

fn count_mcp_servers(paths: &[PathBuf]) -> Vec<(String, String)> {
    let mut out = Vec::new();
    for p in paths {
        let Ok(raw) = fs::read_to_string(p) else {
            continue;
        };
        let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else {
            continue;
        };
        if let Some(servers) = val.get("mcpServers").and_then(|v| v.as_object()) {
            for (k, v) in servers {
                let target = v
                    .get("command")
                    .or_else(|| v.get("url"))
                    .and_then(|s| s.as_str())
                    .unwrap_or("");
                out.push((k.clone(), target.to_string()));
            }
        }
    }
    out
}

/// Claude Code's per-project directory name: every non-alphanumeric character becomes '-'.
fn project_slug(cwd: &Path) -> String {
    cwd.to_string_lossy()
        .replace(|c: char| !c.is_ascii_alphanumeric(), "-")
}

fn build_report(
    cwd: &Path,
    home: &Path,
    claude_home: &Path,
    claude_json_path: &Path,
) -> ContextReport {
    let mut rows = Vec::new();
    let mut total = 0usize;
    let mut add = |tokens: usize, source: String, note: String| {
        total += tokens;
        rows.push(ContextRow {
            tokens,
            source,
            note,
        });
    };

    let mut seen = HashSet::new();
    let mem_candidates = [
        claude_home.join("CLAUDE.md"),
        claude_home.join("claude.md"),
        cwd.join("CLAUDE.md"),
        cwd.join(".claude").join("CLAUDE.md"),
        cwd.join("AGENTS.md"),
        cwd.join(".cursorrules"),
    ];
    for p in mem_candidates {
        if !p.is_file() {
            continue;
        }
        if !seen.insert(file_id(&p)) {
            continue;
        }
        let tokens = estimate_tokens(&p);
        let lines = fs::read_to_string(&p)
            .map(|s| s.lines().count())
            .unwrap_or(0);
        let note = if lines > 200 {
            // Same wording as scripts/context-report.sh: the two are compared
            // line by line in CI. This used to name a pre-pillar command that
            // no longer exists, so it told the user to run nothing.
            format!("{lines} lines — OVER the 200-line guideline; compress it")
        } else {
            format!("{lines} lines")
        };
        add(tokens, p.to_string_lossy().into_owned(), note);
    }

    // @path imports pulled in by a CLAUDE.md
    for parent in [claude_home.join("CLAUDE.md"), cwd.join("CLAUDE.md")] {
        let Ok(content) = fs::read_to_string(&parent) else {
            continue;
        };
        for line in content.lines() {
            let Some(rest) = line.strip_prefix('@') else {
                continue;
            };
            let imp = rest.split(' ').next().unwrap_or("");
            let p = match imp.strip_prefix('~') {
                Some(tail) => PathBuf::from(format!("{}{tail}", home.display())),
                None => PathBuf::from(imp),
            };
            if p.is_file() {
                add(
                    estimate_tokens(&p),
                    format!("  import: {imp}"),
                    "loaded with its parent".into(),
                );
            }
        }
    }

    // per-project memory index
    let mem = claude_home
        .join("projects")
        .join(project_slug(cwd))
        .join("memory")
        .join("MEMORY.md");
    if mem.is_file() {
        add(
            estimate_tokens(&mem),
            "memory/MEMORY.md (index, always loaded)".into(),
            String::new(),
        );
    }

    for p in [
        claude_home.join("settings.json"),
        cwd.join(".claude").join("settings.json"),
        cwd.join(".claude").join("settings.local.json"),
    ] {
        if p.is_file() {
            add(
                estimate_tokens(&p),
                p.to_string_lossy().into_owned(),
                String::new(),
            );
        }
    }

    let (plugin_manifests, is_fallback, missing_install) =
        plugin_roots_with_source(claude_home, cwd);
    let manifest_incomplete = plugin_manifests
        .iter()
        .any(|(_, st)| matches!(st, ManifestState::Rejected));
    let mut skill_dirs = vec![
        claude_home.join("skills"),
        cwd.join(".claude").join("skills"),
    ];
    for base in [
        claude_home.join("skills"),
        cwd.join(".claude").join("skills"),
    ] {
        if let Ok(entries) = fs::read_dir(&base) {
            for entry in entries.flatten() {
                let skill_candidate = entry.path().join("SKILL.md");
                let dir_is_link = entry.file_type().is_ok_and(|ft| ft.is_symlink());
                let file_is_link = fs::symlink_metadata(&skill_candidate)
                    .is_ok_and(|m| m.file_type().is_symlink());
                if dir_is_link || file_is_link {
                    if let Ok(resolved) = fs::canonicalize(&skill_candidate) {
                        if resolved.is_file() {
                            skill_dirs.push(resolved);
                        }
                    }
                }
            }
        }
    }
    let (p_skill_dirs, missing_sk) = plugin_dirs_for(&plugin_manifests, "skills");
    skill_dirs.extend(p_skill_dirs);
    let (sk_n, sk_t, sk_err) = count_frontmatter(&skill_dirs, Some("SKILL.md"), false);
    if sk_n > 0 {
        add(
            sk_t,
            format!("{sk_n} skills advertised"),
            format!("~{} tokens each", sk_t / sk_n),
        );
    }

    let mut agent_dirs = vec![
        claude_home.join("agents"),
        cwd.join(".claude").join("agents"),
    ];
    let (p_agent_dirs, missing_ag) = plugin_dirs_for(&plugin_manifests, "agents");
    agent_dirs.extend(p_agent_dirs);
    let (ag_n, ag_t, ag_err) = count_frontmatter(&agent_dirs, None, false);
    if ag_n > 0 {
        add(
            ag_t,
            format!("{ag_n} subagent definitions"),
            "name + description listed every session".into(),
        );
    }

    let mut cmd_dirs = vec![
        claude_home.join("commands"),
        cwd.join(".claude").join("commands"),
    ];
    let (p_cmd_dirs, missing_cmd) = plugin_dirs_for(&plugin_manifests, "commands");
    cmd_dirs.extend(p_cmd_dirs);
    let (file_cmd_n, _, cmd_err) = count_frontmatter(&cmd_dirs, None, true);
    let (inline_cmd_n, missing_inline) = inline_commands_for(&plugin_manifests);
    let cmd_n = file_cmd_n + inline_cmd_n;
    if cmd_n > 0 {
        add(
            cmd_n * 15,
            format!("{cmd_n} slash commands"),
            "rough estimate, ~15 tokens of listing each".into(),
        );
    }

    let mcp = count_mcp_servers(&[claude_json_path.into(), cwd.join(".mcp.json")]);
    ContextReport {
        estimated_always_on_tokens: total,
        mcp_servers: mcp.len(),
        plugin_source: if is_fallback {
            "cache-fallback".into()
        } else {
            "registry".into()
        },
        incomplete: is_fallback
            || manifest_incomplete
            || missing_install
            || missing_sk
            || missing_ag
            || missing_cmd
            || missing_inline
            || sk_err
            || ag_err
            || cmd_err,
        rows,
    }
}

fn main() {
    let cli = Cli::parse();
    let cwd = env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let home = env::var("HOME")
        .or_else(|_| env::var("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|_| PathBuf::from("."));
    let config_dir = env::var_os("CLAUDE_CONFIG_DIR").map(PathBuf::from);
    // .claude.json lives in CLAUDE_CONFIG_DIR when that is set, else in the home dir
    let json_dir = config_dir.as_ref().unwrap_or(&home);
    let claude_json_path = json_dir.join(".claude.json");
    let claude_home = config_dir.unwrap_or_else(|| home.join(".claude"));
    let report = build_report(&cwd, &home, &claude_home, &claude_json_path);

    if cli.json {
        println!(
            "{}",
            serde_json::to_string_pretty(&report).unwrap_or_default()
        );
        return;
    }
    if !cli.quiet {
        println!("=== always-on context (estimate, chars/4) ===");
        if report.incomplete {
            if report.plugin_source == "cache-fallback" {
                println!("  note: plugin inventory from cache fallback (may include disabled or stale plugins)");
            } else {
                println!("  note: one or more plugin manifests, install paths, or component directories could not be read; inventory may be incomplete");
            }
        }
        println!("{:>8}  {:<52} note", "tokens", "source");
        let mut sorted = report.rows.clone();
        sorted.sort_by_key(|a| std::cmp::Reverse(a.tokens));
        for r in sorted {
            println!("{:>8}  {:<52} {}", r.tokens, r.source, r.note);
        }
        println!("\nMCP servers: {}", report.mcp_servers);
    }
    println!(
        "{:>8}  ESTIMATED ALWAYS-ON TOKENS",
        report.estimated_always_on_tokens
    );
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_context_report_for_temp_workspace() {
        let dir = env::temp_dir().join("pw-ctx-test");
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join(".claude/skills/demo")).unwrap();
        fs::write(dir.join("AGENTS.md"), "hello world\n").unwrap();
        fs::write(
            dir.join(".mcp.json"),
            r#"{"mcpServers":{"gh":{"command":"gh"}}}"#,
        )
        .unwrap();
        fs::write(
            dir.join(".claude/skills/demo/SKILL.md"),
            "---\nname: demo\ndescription: hi\n---\nbody\n",
        )
        .unwrap();
        fs::create_dir_all(dir.join(".claude/commands")).unwrap();
        fs::write(dir.join(".claude/commands/x.md"), "x").unwrap();
        let mem_dir = dir
            .join(".claude/projects")
            .join(project_slug(&dir))
            .join("memory");
        fs::create_dir_all(&mem_dir).unwrap();
        fs::write(mem_dir.join("MEMORY.md"), "x\n").unwrap();

        let claude_json = dir.join(".claude.json");
        let report = build_report(&dir, &dir, &dir.join(".claude"), &claude_json);
        let has_row = |text: &str| report.rows.iter().any(|r| r.source.contains(text));
        assert_eq!(report.mcp_servers, 1);
        assert!(report.estimated_always_on_tokens > 0);
        assert!(has_row("slash commands"));
        assert!(has_row("memory/MEMORY.md"));
        let _ = fs::remove_dir_all(&dir);
    }
}
