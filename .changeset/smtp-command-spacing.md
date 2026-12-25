---
'worker-mailer': patch
---

fix: remove stray spaces from `MAIL FROM` and `RCPT TO` commands, which strict servers reject with a 501 when DSN is supported but `RET` is not set
