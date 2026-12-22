# magpie-desktop-pet 0.8.7

## Highlights

- Removed the standalone ground shadow beneath the native pets for a cleaner floating silhouette.
- Reworked the right-click menu with a soft light surface, consistent Microsoft YaHei typography, clearer spacing, hover feedback, and a restrained drop shadow while preserving all existing actions.
- Added WPF regression coverage for the no-standalone-shadow contract and menu styling.

## Upgrade note

The panel version is injected from the package version. If a local Magpie installation still shows `0.8.5`, it is loading an older installed plugin directory; update/import the `0.8.7` package and reopen the plugin page.
