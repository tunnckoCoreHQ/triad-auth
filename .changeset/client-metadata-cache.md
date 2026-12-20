---
"triad-auth": patch
---

Sign-ins through Accounts no longer fail in busy minutes. Accounts lets the issuer keep its client metadata for 5 minutes. Before, the issuer fetched it again for every sign-in and refused sign-ins after 30 fetches in a minute.
