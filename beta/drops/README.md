# Beta Drops Scaffold

`beta/drops/` is an internal registry for imported drop/claim records.

- `index.json`: drop registry and data source pointers.
- `foundation-*.json`: copied beta entries for existing Foundation-based drops.
- `claims/manifold-claims.template.json`: template for Manifold claim imports.
- `claims/manifold-claim-normalizer.js`: claim normalization helper.
- `generated/`: generated claim feeds and derived item payloads.

No public navigation should point here in v0.4.
