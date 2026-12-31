# Contributing

```bash
npm ci
npm test          # builds and runs the tests, the shared suites among them
npm run format
```

CI runs the same on Linux and Windows. It runs on macOS too, as `ci-macos`, which may stay red when GitHub has no runner
for it: such a run does not hold a merge.

## What is copied

These files are byte copies of the ones WMS runs or reads by. They are never edited here: the tests of WMS compare them
with the originals and fail on a difference.

- `runtime/prelude.js`: the script around every run, which makes `wms`, `event`, `input` and `console`;
- `runtime/wms.mjs` and `runtime/decimal.mjs`: the modules the code may import;
- `schemas/`: the JSON Schemas of the format of a project.

## The shared suites

WMS runs these in its own tests, at a version of the kit it pins:

- [scenarios](scenarios/README.md): what a run of the code does;
- [structure cases](structure-cases/README.md): what is wrong with the folders, descriptors and print forms of a project;
- [source cases](source-cases/README.md): what is wrong with the code;
- [path cases](path-cases/README.md): where a field path leads.

So a change of what the code may do goes in this order:

1. here: the case that states the behaviour, the copies if they change, and the code of the kit;
2. a release of the kit;
3. WMS: the change itself, with the pinned version moved.

Before the release, the tests of WMS can run against a checkout of the kit, so both sides are seen green first.

A behaviour the kit cannot share with WMS has no case. It is named in the README, under "What the kit does not
imitate".

## Content

The repository is public. Names, addresses and data in code, tests and examples are invented.

## Release

Move `version` in `package.json` (`npm version --no-git-tag-version <version>`), merge it, and push the tag `v<version>`
of that commit on `main`. The workflow publishes it to npm after a maintainer approves the `npm` environment. A version
with a hyphen, such as `1.1.0-rc.1`, goes under the tag `next`.
