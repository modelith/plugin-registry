# plugin-registry

The index of [Modelith](https://github.com/modelith/modelith) plugins. It holds one JSON file per plugin, not the plugins themselves.

Every change to `main` is combined into one file, the [registry index](https://github.com/modelith/plugin-sdk/blob/dev/schema/registry-index.schema.json),
and published at <https://registry.modelith-studio.org/index.json>.

## Adding a plugin

1. Publish your plugin from its own GitHub repository, and attach the package to a GitHub Release.
2. Open the pull request from the GitHub account (or organization) named in `publisher.github`, and add `plugins/<id>.json`, named after your plugin's ID (for example `plugins/com.example.fmea-check.json`).
   The format is the [registry entry](https://github.com/modelith/plugin-sdk/blob/dev/schema/registry-entry.schema.json)
   from [plugin-sdk](https://github.com/modelith/plugin-sdk); see the
   [example](https://github.com/modelith/plugin-sdk/blob/dev/examples/registry-entry.json).
3. Open a pull request. To release a new version later, add it to `versions` in the same file.
   A version, once merged, cannot be changed or removed: publish a new version instead.

If the plugin belongs to an organization and you open the pull request from your own account, a maintainer checks that
you speak for the organization and adds the label `publisher-verified`.

```json
{
  "id": "com.example.fmea-check",
  "name": "FMEA trace check",
  "publisher": { "name": "Example Inc.", "github": "example-inc" },
  "repository": "https://github.com/example-inc/modelith-fmea",
  "apiVersion": "0",
  "runtime": "rules",
  "license": "MIT",
  "pricing": "free",
  "versions": [
    {
      "version": "0.1.0",
      "url": "https://github.com/example-inc/modelith-fmea/releases/download/v0.1.0/plugin.zip",
      "sha256": "<SHA-256 of plugin.zip, lowercase hex>"
    }
  ]
}
```

## What the check looks at

Each pull request runs `npm run check`. It never downloads or runs your plugin's code. It checks that:

- the file matches the registry entry schema of plugin-sdk (no unknown fields)
- the file name is `<id>.json`, so two plugins cannot share an ID
- `apiVersion` is one the registry accepts (`"0"` while plugin-sdk is 0.x)
- `license` is an [SPDX expression](https://spdx.org/licenses/) such as `MIT` or `MIT OR Apache-2.0`
- every version is SemVer and listed once, and every URL is `https`
- `repository` is a GitHub repository of `publisher.github`, and every download is a release file of that repository

The `registry/changes` check also compares the pull request with `main`. It runs the checker from `main` and only reads
the files of the pull request. It runs in two stages: `registry-collect` (on the pull request, with no permissions) only
records the pull request number, and `registry` (from `main`) reads the pull request again, runs the checker, and a
dedicated GitHub App sets the result as a commit status. It checks that:

- the pull request is opened by `publisher.github` (or carries `publisher-verified`)
- `publisher.github` of an existing entry does not change
- a published version (its `url`, `sha256` and `signature`) does not change and is not removed
- an entry is removed only with `publisher-verified`

Every pull request also needs a maintainer's review (`.github/CODEOWNERS`).

Maintainers' changes made with Claude Code are opened by the `Modelith Claude` App through the `Claude pull request`
workflow (see [modelith/.github](https://github.com/modelith/.github/blob/main/docs/claude-pull-requests.md)), so a
maintainer can review them. The App is not a publisher: such a pull request that adds or changes an entry needs
`publisher-verified`.

## Development

```sh
npm ci
npm run typecheck
npm test
npm run coverage # the tests again, with a coverage table
npm run mutation # mutation testing (Stryker): how many deliberate bugs the tests notice
npm run bench    # benchmarks for 10, 100 and 1000 entries
npm run fuzz -- [<seconds>] [<target>...]   # fuzzing (Jazzer.js), 60 seconds per target by default
npm run check    # checks plugins/
npm run build    # checks plugins/, then writes dist/index.json
PR_AUTHOR=<login> node src/pr-main.ts <main>/plugins <pr>/plugins   # what the registry check runs
```

The rules live in `src/check.ts`, `src/changes.ts` and `src/build.ts`. `src/main.ts`, `src/build-main.ts`,
`src/pr-main.ts` and `src/io.ts` only read and write files.

`src/properties.test.ts` uses fast-check: it builds many inputs, including broken ones, and checks rules that must hold for all of them
(for example, the check never throws on an entry file, whatever it contains). A failing input is shrunk to a small one.

`src/*.fuzz.ts` are fuzz targets. `fuzz/run.mjs` compiles the TypeScript to `reports/fuzz/js/` and runs each target with
Jazzer.js, which changes the input while watching which code it reaches (coverage-guided fuzzing). The `check` target feeds any
text to the check as an entry file: the check must not throw, and an entry that passes must survive the index and the change check
unchanged. Seeds are `fuzz/<target>/seed-*`. An input that breaks a target is written to `reports/fuzz/artifacts/<target>/`;
after the fix, add it as a test or a seed.

Mutation testing, the benchmarks and fuzzing take longer and their numbers vary between machines, so the `Quality` workflow runs them
weekly (and on demand) instead of on every pull request. The numbers do not fail the workflow yet; read them in the job summary.
Fuzzing is the exception: an input that breaks a target fails the workflow, because it is a defect.
