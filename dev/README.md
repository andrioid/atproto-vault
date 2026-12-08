# Development stack

A local PLC directory and the reference PDS (with Spaces) in Docker. Nothing
talks to public ATProto infrastructure. Data lives in tmpfs, so stopping the
stack wipes every account.

```sh
mise run dev:up     # PLC on :2582, PDS on :2583
mise run test:pds   # integration tests against the local PDS
mise run dev:down
```
