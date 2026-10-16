# Contributing

Open a pull request here for SDK fixes, tests or examples. Run `pnpm install`,
`pnpm build`, `pnpm typecheck` and `pnpm test` before submitting it. Public CI
runs portable tests and checks the packed package. Use
[issues](https://github.com/tyxter/tyxter-node/issues) for bugs and proposals;
include the SDK/Node versions, a minimal reproduction and expected/observed results.

The implementation is synchronized from the development monorepo, where private
API contract checks also run. Maintainers carry an accepted PR into that source,
preserve author attribution, run full checks, and export the resulting release
back here. The public PR is closed with a link to the release containing the fix.
Maintainers must not merge edits directly into generated main: the next export
would overwrite them. Changes to generated build/release files must also be
applied to the export templates in the development monorepo.

This repository builds and publishes `tyxter` through GitHub Actions. See [MIGRATION.md](./MIGRATION.md) when upgrading from `@tyxter/sdk-js`.

Remove API keys, webhook secrets, phone numbers and customer payloads from
reports. Use fictional input and redacted logs. API failures are easier to
investigate with their `error.code`, `request_id` or `trace_id` when available.
