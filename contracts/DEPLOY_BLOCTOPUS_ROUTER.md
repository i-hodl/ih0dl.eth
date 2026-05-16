# Foundation Public Mint Router v2

Router contract file:
- `contracts/FoundationPublicMintRouterV2.sol`

Legacy single-collection router (kept for reference):
- `contracts/BloctopusPublicMintRouter.sol`

## Why v2
- One router can serve multiple Foundation-style collections.
- Each collection has its own config: price, wallet cap, enabled/disabled.
- Frontend sends the collection address in tx data for mints.

## Deploy (Remix)
1. Open [Remix](https://remix.ethereum.org/).
2. Create `FoundationPublicMintRouterV2.sol` and paste the source.
3. Compile with Solidity `0.8.24` (or newer `0.8.x`).
4. Deploy with constructor args:
   - `initialOwner`: your admin wallet.
   - `initialPayoutAddress`: your payout wallet.

## Configure each collection
After router deploy, call on router:
- `setCollectionConfig(collectionAddress, mintPriceWei, maxPerWallet, enabled)`

Example for 0.05 ETH and unlimited wallet cap:
- `mintPriceWei`: `50000000000000000`
- `maxPerWallet`: `0`
- `enabled`: `true`

## Required one-time setup per collection
From the collection admin wallet, call:
- `grantMinter(<router address>)`

Without this, mint calls will revert.

## Browser signer flow
- Open `router-admin.html`.
- Use MetaMask on Ethereum mainnet:
1. Deploy router v2 (paste creation bytecode).
2. Configure collection on router.
3. Grant router as minter on the collection.

## Manifest wiring per collection
In `data/collections-manifest.json`, set:
- `mintRouterAddress`: deployed router address.
- `mintRouterMode`: `v2`
- `mintRouterCollectionAddress`: collection contract address (optional if `contractAddress` is already correct, but recommended).
- `mintPriceEth`: display/mint value used by the UI.

## Post-deploy checks
1. Open a mint-enabled collection page.
2. Connect wallet.
3. Click `Mint 1 (...)`.
4. Confirm tx and verify the new token appears after confirmation.
