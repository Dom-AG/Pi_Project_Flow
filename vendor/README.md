# Vendored Runtime Components

Project Flow vendors runtime Pi companion code here so the package does not depend on a separately installed extension drifting over time.

## `pi-subagents`

Source package: `@tintinweb/pi-subagents`
Vendored version: `0.8.0`
Path loaded by Pi: `vendor/pi-subagents/src/index.ts`

Runtime dependencies are included under `vendor/pi-subagents/node_modules/` for local-path installs:

- `@sinclair/typebox` `0.34.49`
- `croner` `10.0.1`
- `nanoid` `5.0.0`

Pi core packages remain peer/runtime-provided by Pi and are intentionally not vendored:

- `@earendil-works/pi-ai`
- `@earendil-works/pi-coding-agent`
- `@earendil-works/pi-tui`

If a global `npm:@tintinweb/pi-subagents` package is also installed, remove or disable it to avoid duplicate subagent commands:

```bash
pi remove npm:@tintinweb/pi-subagents
```
