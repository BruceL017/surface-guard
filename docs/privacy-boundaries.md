# Privacy Boundaries

Surface Guard is a local-only Chrome MV3 extension for privacy research and defensive fingerprint reduction. The MVP should stay inert until a user adds a protected site and grants that exact origin permission.

Required boundaries:

- Permissions stay exactly `storage` and `scripting`.
- Host access stays in `optional_host_permissions`; runtime `permissions.request`, `permissions.contains`, and `permissions.remove` must use concrete origin match patterns derived from protected sites.
- No default `host_permissions`.
- No `web_accessible_resources` in v1.
- No static `content_scripts`.
- No default all-site content-script registration. MAIN world registration matches must come from the protected-sites allowlist.
- No `postMessage("*")`.
- No seed, salt, or policy data in DOM attributes, `dataset`, `window` globals, URLs, page storage, page messages, or console output.
- No telemetry, remote config, or external network exfiltration.

Current coverage:

- Covered in the current MVP: Canvas and WebGL protections for fingerprint-like small or hidden probes.
- Not covered in the current MVP: Audio, Fonts, Hardware Concurrency, Device Memory, screen metrics, media devices,
  locale, time zone, battery, storage quota, WebRTC, and other browser fingerprint surfaces.

Limitations: this project reduces selected high-entropy surfaces for research and user defense. It does not promise undetectability, does not emulate real device pools, and does not target specific risk-control or anti-cheat systems.
