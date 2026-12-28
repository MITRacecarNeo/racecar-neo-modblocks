# racecar-neo-modblocks

Modular block-programming standard and abstraction layer for RACECAR Neo, built
on the racecar-neo-library standard.

## Table of Contents

- [Overview](#overview)
- [Repository Layout](#repository-layout)
- [Architecture](#architecture)
- [Changelog](#changelog)

## Overview

Students connect visual blocks, and each block maps to a Python function call.
The result is a Python program that runs in the simulator or on the car. No code
is implemented yet. Draft rules: [docs/block-standard.md](docs/block-standard.md).

Dependency: [racecar-neo-library](https://github.com/MITRacecarNeo/racecar-neo-library).

## Repository Layout

| Path       | Contents                                   |
| ---------- | ------------------------------------------ |
| `src/`     | Source                                     |
| `config/`  | Configuration; no secrets                  |
| `tests/`   | Test suite; mirrors `src/`                 |
| `scripts/` | Setup, deploy, and one-off tooling         |
| `data/`    | Fixtures; raw data in `data/raw/` is ignored |
| `docs/`    | Architecture and changelog                 |

## Architecture

See [docs/architecture.md](docs/architecture.md).

## Changelog

Latest entries; full history in [docs/changelog.md](docs/changelog.md).

### [Unreleased]

- Added: initial scaffold.
- Added: draft block standard.
