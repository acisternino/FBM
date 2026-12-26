# Test fixtures

`bookmarks-sample.json` is a deterministic, entirely fictional Firefox Places
backup shared by the frontend tests, Go tests, and Firefox restore acceptance.
It contains no real bookmarks or personal data.

The 300-node document has maximum depth 6 and contains 20 folders, 268
bookmarks, and 12 separators. It includes all four built-in roots, nested
folders, five empty folders, 105 tagged bookmarks, two `iconUri` fields, four
`place:` URIs, nonsequential numeric IDs with a high-water mark of 8,149, and a
permitted root index gap (`0,1,3,4`) that saving normalizes to `0,1,2,3`.

Regenerate it from the repository root with:

```sh
node frontend/scripts/generate-sample-fixture.mjs
```

The generator uses no third-party packages and asserts the fixture's structure
before writing it. The generated JSON is tracked so tests do not need to run the
generator first.

Firefox acceptance uses this file by default. Set `FBM_EXAMPLE_PATH` to the path
of another uncompressed Places backup to opt into testing that file instead;
any such external file is read-only and is never modified.
