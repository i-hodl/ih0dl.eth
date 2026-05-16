# Drop Rescue Kit

Drop Rescue Kit is an artist-friendly toolkit to restore mint access when a platform page disappears but the original NFT collection contract still exists.

## Core Idea

- Keep minting on the original collection contract.
- Use a transparent rescue router contract.
- Show collectors a clear verification trail.
- Keep frontend static and IPFS-friendly.

## Modes

1. Standalone mode:
- Host `frontend/` on IPFS.
- Use links like `.../Collection/?id=bloctopus`.

2. Embedded mode:
- Mount the rescue UI inside your existing site using `frontend/src/embed.js`.
- Keeps rescue tools visible in your main experience.

## Project Structure

```text
Drop Rescue Kit/
  README.md
  package.json
  .env.example
  contracts/
    DropRescueMintRouter.sol
  scripts/
    deploy-router.js
    new-collection.js
  frontend/
    index.html
    Collection/index.html
    src/
      main.js
      embed.js
      style.css
      collections.json
  docs/
    integration-modes.md
    site-integration-plan.md
    artist-guide.md
    collector-verification-guide.md
    ipfs-hosting-guide.md
  examples/
    bloctopus.collection.json
    chromacclivity.collection.json
    chromacclivity.env.example
  references/
    BloctopusPublicMintRouter.sol
```

## Quick Start

```bash
npm install
npm run compile
npm run serve:frontend
```

Open:
- `http://127.0.0.1:4174/Collection/?id=bloctopus`
- `http://127.0.0.1:4174/Collection/?id=chromacclivity`

## Deploy Router

1. Copy env template:

```bash
cp .env.example .env
```

2. Fill `.env`.
3. Deploy:

```bash
npm run deploy:router:mainnet
```

4. Grant minter permission from the collection admin wallet.
5. Update `frontend/src/collections.json` with router address and tx hashes.

## Add New Collection In One Command

```bash
npm run new:collection -- \
  --name "My Collection" \
  --contract 0x1234567890abcdef1234567890abcdef12345678 \
  --price-eth 0.05 \
  --max-supply 100 \
  --metadata-base ipfs://QmYourMetadataRoot/
```

Optional:
- `--id my-collection`
- `--artist-wallet 0x...`
- `--router 0x...`
- `--router-cap 100`
- `--chain-id 1`
- `--description "..."`
- `--statement "..."`
- `--token-uri-pattern ipfs://.../<TOKEN_ID>.json`

## Embed Into Main Site

Use this in your existing site:

```html
<div id="rescue-widget"></div>
<script type="module">
  import { mountDropRescueApp } from "https://YOUR_GATEWAY/ipfs/YOUR_CID/src/main.js";
  mountDropRescueApp({
    root: document.getElementById("rescue-widget"),
    mode: "embed",
    collectionId: "bloctopus",
    configUrl: "https://YOUR_GATEWAY/ipfs/YOUR_CID/src/collections.json"
  });
</script>
```

## License

MIT
