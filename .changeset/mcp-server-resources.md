---
"triad-auth": minor
---

Other apps can use Triad as the authorization server of their MCP servers. An app registers the URL of its MCP server at `/api/auth/oauth2/resources`. Triad registers it when the server's protected resource metadata names Triad, and then issues tokens with that URL as their audience to any MCP client. These tokens carry only Disclosure Scopes.
