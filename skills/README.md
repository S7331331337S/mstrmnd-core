# Operator Zero skill pack

`operator-zero.manifest.json` is the canonical list of skills Operator Zero runs on in `mstrmnd-core`. It is **independent** of the `S7331331337S/mstrmnd` product `skill-pack/catalog.json`: never pin or sync that file from here.

## Profiles

- **core** (v0) holds only the skills the OS runtime loads from `mstrmnd-os/agent/skills/`, plus the `mstrmnd-stack` invariants (`docs/MASTER.md`). The other box-installed department skills are optional and stay out of v0.
- `surfaces` says where a skill applies (`mstrmnd-os` today; `apps/board` / `mstrmnd-alliance` only once a skill in this profile is needed there).

## Upstreams

`upstreams` pins `S7331331337S/agent-skills` and `S7331331337S/skills` to exact commit SHAs, so an optional install is reproducible. Bump a pin deliberately in a PR. Never hand-vendor third-party `SKILL.md` folders or `*.zip` dumps into this repo.

## Precedence

When an upstream or box-installed skill conflicts with `mstrmnd-core`'s locked invariants, **`mstrmnd-core` wins**. Those invariants are in `docs/MASTER.md`, `AGENTS.md` and the `mstrmnd-stack` skill: the runtime boundaries (Postgres/eve/AI Gateway), approval gates, and the brand system. Excluded skills (`exclusions.skills`) are never part of the core profile.

## Verify

```sh
pnpm skills:verify            # validate the manifest and every local path; reject *.zip
pnpm skills:verify --self-test  # prove the check fails on a broken path, a bad schema and a .zip
```

Both run in `pnpm verify`.
