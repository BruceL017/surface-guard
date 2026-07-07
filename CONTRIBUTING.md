# Contributing

Thanks for helping keep Surface Guard narrow, transparent, and testable.

## Scope

Surface Guard is for privacy research and defensive fingerprint reduction. Contributions must preserve these boundaries:

- no anti-sybil bypass
- no risk-control evasion
- no anti-cheat evasion
- no bulk accounts
- no promise of undetectability

The current protection scope is Canvas and WebGL only. Do not describe Audio, Fonts, Hardware, or other surfaces as
protected unless the implementation, tests, lab probes, and docs all land together.

## Local Checks

Run the focused checks for your change:

```bash
pnpm typecheck
pnpm test:unit
pnpm test:security
pnpm test:e2e
```

For lab changes, run:

```bash
pnpm lab:baseline
pnpm lab:with-extension
pnpm lab:report
```

Use fixture mode only when calibrating the lab itself:

```bash
pnpm lab:with-fixture
```

## Pull Requests

Keep changes small and tied to the request. Do not add default host permissions, static content scripts, remote scripts,
telemetry, runtime network calls, or page DOM/window leakage of seed, salt, or policy data.
