# Contributing

## Source of truth

Each layer follows from the one above it:

1. **`requirements.yaml` is the source of truth.** It states what must be
   possible and why, in the
   [requirements-yaml](https://github.com/andrioid/requirements-yaml) format.
   Requirement IDs are stable and never reused.
2. **RFCs reflect the requirements.** `rfcs/` specifies how the protocol meets
   them, and normative sections cite the requirement IDs they serve. If an RFC
   and `requirements.yaml` disagree, the requirements win. Fix the RFC, or raise
   the conflict; never quietly change a requirement to fit.
3. **Integration tests document the behaviour.** Each requirement is proven by
   tests that cite its ID. The tests are the executable record of how the
   system behaves.
4. **Code implements it.** Cite requirement IDs in commits and pull requests.
   Record open questions in the RFCs instead of making normative crypto choices
   early.

## Testing

Don't aim for full coverage. Test at these boundaries only:

- **Crypto: unit tests.** Every cryptographic operation gets unit tests,
  including known-answer vectors, tampered input and nonce handling.
- **Headless client: integration tests.** Behaviour is tested through the
  headless client's public interface, not its internals. These are the tests
  that cite requirement IDs.
- **Clients: tested against the headless client interface.** The browser
  extension, CLI and native clients test their own behaviour against that
  interface. They don't retest protocol behaviour.

Don't write unit tests for other internals unless the change calls for it.

## Guidelines

- **Crypto.** Never invent constructions. Use only reviewed protocols and
  audited libraries. Never handle real secrets. Mark test-only crypto clearly
  and keep it out of production builds.
- **Core boundaries.** The client core has no DOM, extension or Node
  dependencies (ARC-02). Packages follow RFC 001 §6: core, Lexicons and one
  adapter package per platform. Don't add packages outside that structure
  without agreeing it first.
- **Opinions over options.** Avoid settings, configuration and options.
  Understand the user flow well enough that they are not needed (UX-01). The
  exception is a security decision only the user can make, such as unlock
  mode. Offer it within the flow where it arises, never on a settings screen.
- **Diagrams.** Use Mermaid code blocks. The site renders them to SVG at build
  time with [Pele](https://pele.run), and an invalid diagram fails the build.

## Tooling

[Mise](https://mise.jdx.dev) runs all tasks. npm workspaces manage JS packages.

```sh
mise install        # toolchain
mise run install    # npm workspace dependencies
mise run check      # lint, format check, tests, requirements check, site build
mise run site:dev   # browse the RFCs and requirements at localhost:4321
mise run site:docker # build the site image (Caddy, HTTP on 8080)
mise tasks          # list all tasks
```

There is no CI. Run `mise run check` locally before pushing.

## Licensing

Code contributions are licensed under Apache-2.0, and RFC text under
CC-BY-4.0.
