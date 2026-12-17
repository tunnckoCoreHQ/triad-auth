---
"triad-auth": patch
---

Sign-in no longer fails at random. A request that ended before the issuer had started could break every later sign-in request on the same server.
