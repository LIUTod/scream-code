---
"scream-code": minor
---

The `/mcp` panel now offers Floo as a third built-in recommendation.

- Floo is a remote Streamable HTTP MCP server (https://api.getfloo.com/mcp), so the recommendation plumbing now supports remote entries alongside stdio ones: a recommendation can carry a `url` and a `bearerTokenEnvVar` instead of a launch command, and installing it writes a `transport: "http"` entry to `mcp.json` and registers the same shape with the session.
- Installing Floo writes `bearerTokenEnvVar: "FLOO_KEY"`, so the Floo API key is read from the environment at connection time and never written to `mcp.json`.
