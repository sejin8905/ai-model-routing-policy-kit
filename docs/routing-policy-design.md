# Routing Policy Design

This kit separates three ideas:

- Model catalog: what models exist and what they can handle
- Routing request: what the current AI request needs
- Routing policy: what your app allows, blocks, prefers, or sends to review

Good routing policies should be explicit about:

- data sensitivity
- cost caps
- latency caps
- user plan limits
- provider blocklists
- tool-calling requirements
- review conditions

This starter does not know which real provider or model is best. It only applies the catalog and policy data you provide.
