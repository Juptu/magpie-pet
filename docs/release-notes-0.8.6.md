# magpie-desktop-pet 0.8.6

## Highlights

- Hardened native pet startup when sprite frames, atlas images, or client icons are missing or corrupt; safe placeholders and neutral state fallbacks keep the pet window alive.
- Separated real task completion from gateway request success across the bubble summary, WPF rows, and pet animation.
- Added immediate panel feedback for opening and closing the pet, with duplicate-click protection, safe retry behavior, and disconnected-state handling.
- Tightened solo-window and bubble layout contracts while preserving the double-pet stage, pagination, dismissal, footer controls, and full long-title tooltips.
- Added Windows/WPF regression coverage for resource failures, state semantics, layout boundaries, tooltip fidelity, and panel command flows.

## Release integrity

- Root package and generated PI adapter versions are `0.8.6`.
- The publish workflow uses Node `24.2.0` and relies on the checked-in npm toolchain instead of installing an unpinned latest npm.
- The package allowlist continues to exclude `.private/` and pairing secrets.
