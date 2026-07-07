# Privacy Boundaries

Surface Guard is a local-only Chrome MV3 extension for privacy research and defensive fingerprint reduction. The MVP should stay inert until a user explicitly grants optional host access and enables protection.

Required boundaries:

- Permissions stay exactly `storage` and `scripting`.
- Host access stays in `optional_host_permissions`.
- No default `host_permissions`.
- No `web_accessible_resources` in v1.
- No static `content_scripts`.
- No `postMessage("*")`.
- No seed, salt, or policy data in DOM attributes, `dataset`, `window` globals, URLs, page storage, page messages, or console output.
- No telemetry, remote config, or external network exfiltration.

Limitations: this project reduces selected high-entropy surfaces for research and user defense. It does not promise undetectability, does not emulate real device pools, and does not target specific risk-control or anti-cheat systems.
