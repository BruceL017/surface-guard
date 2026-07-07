# Measurement

Measurement is part of the MVP because defensive fingerprint reduction needs evidence. The lab should compare baseline and with-extension runs, distinguish main world from isolated world behavior, and report whether expected probe hashes changed without storing raw high-entropy fingerprint values.

Reports must avoid page text, cookies, localStorage, seed, salt, raw fingerprint values, and any content that is not needed for privacy research. Measurements should document limitations clearly and must not be framed as proof of undetectability.

The current lab probes cover Canvas and WebGL only. Audio, Fonts, Hardware Concurrency, Device Memory, screen metrics,
media devices, locale, time zone, and other surfaces are out of scope for the current report until dedicated probes and
protections are implemented.

`lab:with-extension` loads the built extension from `dist` by default and may require an interactive Chrome host-access
grant for the lab origin. CI may use `--pregrant-host-access` to request that exact origin permission before sampling;
that still loads the built extension code and is reported as `extension-pregranted`. Fixture mode is only for test calibration
and must be requested explicitly with `--fixture main-world`, `--fixture isolated-only`, or the `LAB_EXTENSION_FIXTURE`
environment variable. Reports distinguish fixture runs from real extension runs through `extensionBuildId`.
