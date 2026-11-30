# plevsy/claude-plugin

The source and the published artefacts of [`@plevsy/dev`](https://www.npmjs.com/package/@plevsy/dev), version 0.1.0, by [Plevsy](https://plevsy.com).

`source/` is this version's source, at the tag `source/v0.1.0`: what rebuilds the tarballs, the
code with its build and package configuration. Each release here carries the npm
tarballs and their `SHA256SUMS`; npm publishes the same tarballs, from this
repository's `npm-publish` workflow, and `reproduce` rebuilds them from
`source/` on every release. One commit per version, by Plevsy: development
happens elsewhere, so there is no history here, and the repository takes no
issues or pull requests (below). Plevsy's hub, edge and control plane are
not open source.

## Build it yourself

With Node 24.22.3 and npm 11.21.2, as the release built with, on Linux
(where the release and the `reproduce` workflow build it):

```sh
git clone --depth 1 --branch source/v0.1.0 https://github.com/plevsy/claude-plugin
cd claude-plugin
.github/reproduce.sh
```

It copies `source/`, runs `npm ci --ignore-scripts`, `npm run build` and
`npm pack`, and compares each tarball with npm's. By hand, in `source/`:

```sh
npm ci --ignore-scripts && npm run build
npm pack --ignore-scripts
npm view @plevsy/dev@0.1.0 dist.integrity
openssl dgst -sha512 -binary plevsy-dev-0.1.0.tgz | openssl base64 -A; echo
```

The integrity npm has for each, which the rebuilt tarball matches:

- `@plevsy/dev@0.1.0`: `sha512-UFF5/NXpWLXCy4aU08Vz4/gq5I1GX/7WZEbGf1WdEs1hqqUaxRIOJChwMV0x11N86ACow0VETGnbc6iOkve3SA==`

A tarball is gzip, and with another Node the same files are compressed to
other bytes: the integrity then differs while every file inside is the
same, which `.github/reproduce.sh --contents` checks (`gzip -dc` both
tarballs and compare). On 2026-11-30 a Mac with Node 26 gave other bytes
than npm's for the same files; Node 24.22.3 with npm 11.21.2 on Linux gives
npm's, which is what the `reproduce` workflow checks.

The tests are not in the public tree: `source/` holds what rebuilds the tarballs, and nothing else.

## Install

```sh
npm install @plevsy/dev
```

The Claude Code plugin, from this repository:

```sh
claude plugin marketplace add plevsy/claude-plugin
claude plugin install plevsy@plevsy-dev
```

`plugin/` is the plugin as the npm package carries it, byte for byte.

## Problems and questions

Report a problem on [plevsy/plevsy](https://github.com/plevsy/plevsy/issues), where Plevsy takes issues
for the hub, the edge and every package: the version, what you did, and
what happened. Never paste an API key, a token, a prompt or customer data
into an issue. A security problem goes by email to
[contact@plevsy.com](mailto:contact@plevsy.com), not into a public issue.

## Documentation

Plevsy is documented at [plevsy.com](https://plevsy.com). The hub and the
edge are closed source, released as signed builds in
[plevsy/plevsy](https://github.com/plevsy/plevsy).

## Licence

Apache-2.0: see [LICENSE](LICENSE) and [NOTICE](NOTICE). Copyright 2026
Plevsy (plevsy.com).
