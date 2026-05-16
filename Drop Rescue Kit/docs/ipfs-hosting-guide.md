# IPFS Hosting Guide

## Publish Frontend

Publish the `frontend/` folder to IPFS with your preferred pinning flow.

Use this route style:
- `https://<gateway>/ipfs/<cid>/Collection/?id=bloctopus`

## Keep It Discoverable

- Pin from at least two pinning providers.
- Keep your own node pin active.
- Link rescue URL from official socials and ENS text records.
- Avoid changing route structure after collectors share links.

## CORS Notes

If using your own gateway, avoid sending multiple `Access-Control-Allow-Origin` values in one header response.
