# Development stack

A local PLC directory and the reference PDS (with Spaces) in Docker. Nothing
talks to public ATProto infrastructure. Data lives in tmpfs, so stopping the
stack wipes every account.

```sh
mise run dev:up     # PLC on :2582, PDS on :2583
mise run test:pds   # integration tests against the local PDS
mise run dev:down
```

`dev:up` regenerates the OAuth client metadata from `OAUTH_SCOPE`. The PDS
caches client metadata, so after changing the scope restart it
(`docker restart atproto-vault-dev-pds-1`), or sign-in fails with "Scope … is
not declared in the client metadata".
