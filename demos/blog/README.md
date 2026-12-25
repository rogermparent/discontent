# Sample blog

A small blog made from Discontent's packages as they are: `@discontent/cms`
stores, lists and commits the posts, `@discontent/component-library` has the
form and the Markdown. `lib/posts.ts` is all it has to say about its content.

It is a sample, for the demo clips (`../clips`) and to read. It has no sign-in,
so don't put it online: anyone who can open it can post.

```
pnpm --filter discontent-sample-blog build
CONTENT_DIRECTORY=/path/to/content pnpm --filter discontent-sample-blog start
```
