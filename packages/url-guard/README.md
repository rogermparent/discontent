# @discontent/url-guard

A `fetch` for addresses that people type in. When an editor imports a page or a picture from a URL, the server does the asking, so a careless or hostile address could reach things only the server can see, such as a router's settings page. This package refuses those. The attack is called server-side request forgery, or SSRF. It isn't on npm.

```ts
import {
  FetchRefusedError,
  guardedFetch,
} from "@discontent/url-guard/guardedFetch";

try {
  const response = await guardedFetch(typedUrl, {}, { timeoutMs: 15_000 });
  // read it as you would any fetch
} catch (error) {
  if (error instanceof FetchRefusedError) {
    // the address is not one a public import may read
  }
}
```

For each request, and again for each redirect, it:

1. allows only `http` and `https`;
2. refuses a host that is local or private, by name or by number;
3. looks the name up and refuses it if any of its addresses is local or private;
4. connects only to the addresses it just checked, so a name can't answer differently the second time (DNS rebinding).

It follows at most five redirects unless you set `maxRedirects`. A refused address throws `FetchRefusedError`. A name that doesn't resolve, or a redirect that leads nowhere, throws `FetchChainError`. Anything `fetch` itself throws comes through unchanged.

It says nothing about what comes back. Check the size and type of a response yourself before you keep it.

## What's in it

| Module             | What it holds                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------------- |
| `guardedFetch`     | `guardedFetch` and its errors                                                                           |
| `urlGuard`         | `checkUrl` and `urlRefusal`, for checking an address without fetching it                                |
| `privateHost`      | `isPrivateHost`, a check by name or number with no lookup, which can also run in a browser              |
| `pinnedDispatcher` | The connection that goes only to checked addresses, built on [undici](https://github.com/nodejs/undici) |

## Part of [Discontent](https://github.com/rogermparent/discontent)
