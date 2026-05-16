# ih0dl.eth Integration Plan

Goal:
- Keep Drop Rescue Kit standalone.
- Also embed it into the main site for a seamless collector flow.

## Phase 1: Keep Standalone Live

1. Publish `frontend/` to IPFS.
2. Confirm `/Collection/?id=bloctopus` and `/Collection/?id=chromacclivity` resolve.
3. Keep this URL as permanent fallback.

## Phase 2: Embed In Main Site

1. Add a mount node to main site:
- `<div id="rescue-widget"></div>`

2. Import app module:
- `frontend/src/main.js`

3. Call:
- `mountDropRescueApp({ root, mode: "embed", collectionId, configUrl })`

4. Add a visible link to standalone fallback route in the UI.

## Phase 3: Operational Safety

1. Every router deployment must include:
- deployment tx hash
- minter grant tx hash
- updated router address in config

2. Keep a per-collection statement in config.
3. If main site breaks, point users to standalone route immediately.
