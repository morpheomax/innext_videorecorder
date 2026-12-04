# Contributing

Thanks for your interest in contributing to Studio Recorder.

This project is open to bug fixes, UX improvements, documentation updates, performance work and larger feature proposals, as long as they respect the core product principles.

## Project Principles

Please keep these principles intact when contributing:

- local-first
- privacy by default
- no backend required
- no forced cloud upload flow
- simple workflow for recording and editing tutorials

## Recommended Setup

Requirements:
- Node.js `>= 22.12.0`

Install dependencies:

```bash
npm install
```

Run development server:

```bash
npm run dev
```

Run checks before opening a PR:

```bash
npm run lint
npm run check
npm test
npm run build
```

## Contribution Workflow

1. Fork the repository.
2. Create a branch from your main branch.
3. Make the smallest correct change.
4. Validate with `npm run lint`, `npm run check`, `npm test` and `npm run build`.
5. Open a pull request with a clear summary.

## What Makes A Good Pull Request

- one clear objective
- minimal unrelated changes
- updated docs when behavior changes
- screenshots or GIFs for visible UI changes when possible
- clear explanation of the problem and solution

## Areas Where Help Is Welcome

- timeline editing
- drag and drop UX
- editor refactors
- browser compatibility testing
- accessibility improvements
- export performance
- IndexedDB and project persistence UX
- documentation

## Coding Guidelines

- prefer the smallest correct change
- avoid introducing backend assumptions
- preserve local-first behavior
- do not add network uploads by default
- keep UX messages clear and direct
- avoid unnecessary abstractions when a local function is enough

## Documentation Expectations

Update documentation when you change:
- setup instructions
- roadmap expectations
- contributor workflow
- user-facing behavior
- browser support assumptions

## Security And Privacy Expectations

Do not introduce features that upload recordings, projects or media to third parties by default.

If a future contribution needs network access, it should be:
- optional
- explicit
- documented
- off by default

## Before Opening A PR

Please verify:

- `npm run lint` passes
- `npm run check` passes
- `npm test` passes
- `npm run build` passes
- recording flow still works
- editor still opens correctly
- timeline interactions still behave correctly

## Reporting Bugs

Use the bug report template and include:
- browser and OS
- exact steps to reproduce
- expected result
- actual result
- screenshots, recordings or console output if relevant

## Feature Requests

Use the feature request template and explain:
- the user problem
- the expected workflow
- why it fits the local-first product vision
