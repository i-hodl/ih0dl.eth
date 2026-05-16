# Integration Modes

## Standalone

Use when:
- you want an independent rescue route
- you need a fallback if main site tooling breaks

Path pattern:
- `/Collection/?id=<collection-id>`

Pros:
- simplest deployment
- no dependency on existing site code

## Embedded

Use when:
- you want rescue tools directly inside your existing site UX

Approach:
- import `frontend/src/main.js`
- call `mountDropRescueApp({ root, mode: "embed", collectionId, configUrl })`

Pros:
- no context switching for collectors
- same transparency panel + mint actions

## Recommended Production Setup

1. Keep standalone deployment live on IPFS.
2. Embed the same app in main site.
3. Link both directions:
- main site -> standalone fallback
- standalone -> official site
