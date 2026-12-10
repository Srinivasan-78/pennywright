# Contributing to pennywright

Thank you for considering contributing!

## Development Workflow

1. Fork the repository and create a feature branch from `main`.
2. Keep changes focused and well-tested.
3. Run the checks locally before opening a PR: `node tools/audit.mjs`,
   `node --test tokenmiser/test/smoke.test.mjs`,
   `python hooks/filter-tool-output.py --selftest`, and `cargo test` in `rust-cli/`.
4. Ensure the CI, Secret Scan and CodeQL checks pass.

## Pull Request Guidelines

- Describe *what* changed and *why*.
- Link any related issues.
- Do not commit secrets, tokens, or local environment files.
