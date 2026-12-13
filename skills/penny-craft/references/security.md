# Security review

A threat-model pass over a diff or a path. This is not the generic security
checklist in `references/review.md` §2 — that one asks whether the change
introduced a hole. This one starts from the attacker and works inwards, which
finds the holes that were already there.

Target: a diff (`secure` on the current branch) or a path (`secure src/api/`).
State which one you did, because "the whole repo" is not a security review, it
is a list.

## Start with the trust boundaries

Before reading a single line for bugs, find every place data crosses from
somewhere you do not control into somewhere you do. Write the list down first.
Every finding below is a question about one of these lines:

- HTTP request bodies, query strings, headers, cookies, uploaded files
- anything from another service, including your own internal ones
- the database, if anything untrusted ever wrote to it
- environment, CI variables, config files, command-line arguments
- webhook payloads, message queues, cron inputs
- content a model generated, which is untrusted the moment a user influenced it

A boundary you did not list is one you will not check. Most real breaches are at
a boundary nobody had thought of as one — the "internal" admin endpoint, the
retry queue, the second code path into the same handler.

## The eight passes

Run all eight passes. Apply the ten-finding cap when preparing the report.

### 1. Authentication vs authorization

The single most common serious hole, and the one a type checker never catches.

- **Authentication** asks who you are. **Authorization** asks whether *this*
  identity may touch *this* object. Being logged in is not permission.
- For every handler that takes an id from the request, find the ownership check.
  `GET /orders/:id` that looks up by id alone and returns it is a full data
  breach whatever the login page looks like.
- Check the negative path too: does a failed check `return`, or does it log and
  fall through?
- Admin-only routes: is the check on the route, or on the UI that hides the
  button?

### 2. Injection sinks

Work backwards from the sink, not forwards from the input. There are far fewer
sinks; trace concatenated values to their sources and report injection when
an attacker can alter the interpreted command.

| Sink | What to require |
|------|-----------------|
| SQL | parameters, not interpolation. An ORM used with raw fragments is still a sink |
| shell / `exec` | an argument array, never a string; validate untrusted operands and place them after `--` when the target program supports it (otherwise apply that program's option-parsing rules) |
| file paths | see pass 5 |
| HTML / templates | escaping on by default; find every `dangerouslySetInnerHTML`, `v-html`, `\|safe`, `innerHTML` |
| redirects | an allowlist, not a prefix check |
| `eval`, `new Function` | never pass untrusted input to dynamic code evaluation |
| deserializers | see pass 6 |
| log lines | newlines stripped, or an attacker writes your audit log |

### 3. Secrets

- In code, in a test fixture, in a comment, in a committed `.env`, in a
  Dockerfile `ARG`, in a CI config, in a default value.
- In output: error messages, stack traces, debug logs, an API response that
  echoes the request. A token in a log is a token in whatever ships your logs.
- Rotation: if a secret was ever committed, it is compromised even after the
  commit is removed. Say so and name rotation as the fix, not deletion.

### 4. SSRF

Any outbound request whose URL is influenced by a request. Fetching a
user-supplied avatar URL is the classic.

- A blocklist of `localhost` and `127.0.0.1` is not a control: `0.0.0.0`,
  `[::1]`, `169.254.169.254`, a DNS name that resolves to a private range, and a
  redirect to any of them all defeat it.
- The controls that work: an allowlist of hosts; resolving the address,
  rejecting non-public ones, and then **connecting to that resolved address**,
  not to the hostname again; and refusing to follow redirects.
- Resolve-then-check-then-reconnect-by-name is still vulnerable, and this is the
  bug most "we validate the URL" code actually has. Between the check and the
  connection the name is resolved a second time, and a DNS record with a short
  TTL can return a public address for the first lookup and `169.254.169.254` for
  the second. Refusing redirects does not help: there is no redirect. Pin the
  connection to the address you validated, or validate in the connect callback.
- Cloud metadata endpoints are the prize. On a hosted box, SSRF is usually
  credential theft rather than a curiosity.

### 5. Path traversal

Any filesystem path built from input. `../` is the obvious shape; the ones that
get through are encoded (`..%2f`), absolute (`/etc/passwd` where a relative path
was expected), or a symlink inside an upload directory.

The check that works is resolving the final path, confirming it is inside the
intended directory, and opening that resolved location without following
symlinks. When path components can change concurrently, a check followed by a
reopen by name is not enough. A string check for `..` on the input is not that.

### 6. Unsafe deserialization

Turning bytes into objects while letting the bytes choose the type. Python
`pickle`, Java/PHP native serialization, YAML loaded unsafely, JSON parsed into
a class by a type field in the payload.

If untrusted input reaches one of these, it is remote code execution until
proven otherwise, and that is a BLOCKING finding without needing a working
exploit.

### 7. Dependency risk

Hand this off: run `references/guard.md` over any dependency the diff adds or
bumps. It owns the vetting questions, and duplicating them here would let the
two drift.

What belongs in *this* pass is how the dependency is used: a safe library called
unsafely (a template engine with escaping disabled, an HTTP client with TLS
verification off, a crypto library handed a static IV).

### 8. Everything the diff removed

Read the deletions as carefully as the additions. A removed check, a loosened
regex, a widened CORS origin, a `catch` that became a `catch` and `continue`, an
`if (!user.isAdmin) return` that moved — security regressions arrive as
subtractions, and a reviewer scanning added lines misses all of them.

## Earn each finding

The same rule as `references/review.md`, and it matters more here, because
security findings are the easiest to generate and the most expensive to
investigate.

Every finding needs **`file:line`** and **a concrete exploit scenario**: who the
attacker is, what they send, and what they get that they should not. Not "this
input is not validated" but "an unauthenticated POST to /api/export with
`?userId=1` returns another customer's invoices".

If you cannot write that scenario, **downgrade it**. Say what you suspect and
what would confirm it, under a "not verified" heading. Do not promote it by
describing the category more dramatically.

A security review that cries wolf is worse than no review: the team learns to
skim it, and the one real finding goes out with the noise.

## Cap: 10 findings

Ten, maximum, ranked worst first. The cap is not about token cost — it is about
what gets fixed. Nobody acts on a 60-item security report; they file it. Ten
findings with exploit scenarios get fixed this week.

If you genuinely found more than ten, report the worst ten and say how many you
cut and from which pass, so the user can ask for the rest. If more than ten are
BLOCKING, stop reviewing and say the component needs a design conversation
rather than a line-by-line pass.

## Report

```
secure — diff vs main (14 files)

boundaries: HTTP body/query, S3 webhook, admin UI, internal billing RPC

BLOCKING  src/api/orders.ts:88   No ownership check on :id.
          Any logged-in user: GET /api/orders/41021 returns another
          customer's address and line items.
BLOCKING  src/jobs/avatar.ts:23  SSRF: fetches a user-supplied URL with
          redirects enabled. Attacker posts a URL redirecting to
          169.254.169.254 and reads the instance role credentials.
SHOULD    src/db/report.ts:140   Date range interpolated into SQL. Reachable
          only by an admin today, so not BLOCKING, but it is a sink.

not verified
          src/auth/session.ts:60 Token comparison may not be constant-time.
          Would need the library's implementation checked to confirm.

cut 3 lower-severity findings from the secrets and load passes.
```

Read-only. `secure` never edits code — a security fix the user did not read is
how you turn one hole into two.
