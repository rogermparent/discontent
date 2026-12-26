# @discontent/content-tools

What a site's command line and MCP server are made of. The resume builder and the portfolio editor are built on it.

- `collection.ts`: `list`, `get`, `create`, `copy`, `update` and `reindex` for one content type, through the engine's own writes. It never deletes.
- `mcp.ts`: tools as data (`tool`) and the server that offers them (`createServer`).
- `stdio.ts`: serving it over standard input and output, which opens no port.
- `http.ts`: serving it to a request that carries an API token. A read token is only offered the tools that read.
- `cli.ts`: JSON in, JSON out, and the exit codes.
- `target.ts`: which content folder, from a flag, the site's own variable or the app's setup. `CONTENT_DIRECTORY` in the shell is not read.
- `errors.ts`: `{error: {code, message, …}}`, which never quotes what an item holds.
- `fields.ts`: field rules. Links can't run code, and every length has an end.

A site gives `collection` the fields its tools know. Any other field on a stored item is named under `withheld` and not shown, so a field added later stays private until someone lists it. `withhold` keeps a known field that way for good: it can be written and never read back.

```ts
const resumes = collection({
  config: resumeContentConfig,
  noun: "resume",
  fields: ["company", "job", "phone"],
  withhold: ["phone"],
  pathOf: (slug) => `/resume/${slug}`,
});
await resumes.copy(target, "acme-engineer", {
  company: "Globex",
  job: "Welder",
});
```
