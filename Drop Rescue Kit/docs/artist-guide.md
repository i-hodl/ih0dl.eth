# Artist Guide

## When To Use Drop Rescue Kit

Use it when:
- the original mint page is down
- the collection contract still exists
- metadata still resolves
- you want a transparent recovery path for collectors

## Rescue Steps

1. Confirm collection contract is correct.
2. Deploy `DropRescueMintRouter`.
3. Grant router mint permission on collection contract.
4. Add collection entry to `frontend/src/collections.json`.
5. Publish frontend to IPFS.
6. Share the rescue route publicly.

## Transparency Checklist

- collection contract address
- router contract address
- deployment tx hash
- minter grant tx hash
- metadata location
- short artist statement
