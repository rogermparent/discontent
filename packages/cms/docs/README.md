# The engine's docs

- [`copies.md`](copies.md): several copies of one site, how they are joined without anyone losing a change, and reading a site as it was.
- [`site-history.md`](site-history.md): the history page of a small site, putting a save back, and a backup.
- [`incremental-regeneration.md`](incremental-regeneration.md): how a save refreshes as few pages as it can. The rest of this page is a guide to it.

## Finding your way in `incremental-regeneration.md`

That page is long because it is also the log of how that was built. Sections 1 to 9, about the first fifth, say how it works. The rest is history and measurements.

| If you want to know                                         | Read                                                                                                                        |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| What it is for, and what a perfect save would touch         | [1. The goal](incremental-regeneration.md#1-the-goal-minimum-page-regeneration)                                             |
| Which files are the truth, and what is worked out from them | [2. The model](incremental-regeneration.md#2-the-model-sources-derived-artifacts-and-the-dependency-graph)                  |
| Why page numbers count from the oldest item                 | [3. Pagination](incremental-regeneration.md#3-pagination-the-first-derived-index-kind)                                      |
| What is stored where                                        | [4. Storage layout](incremental-regeneration.md#4-storage-layout)                                                           |
| What happens on a save, and in what order                   | [5. The two phases](incremental-regeneration.md#5-the-two-phases)                                                           |
| How a change to one item reaches the items that mention it  | [6. Dependency-tracked invalidation](incremental-regeneration.md#6-dependency-tracked-invalidation)                         |
| How that becomes cache tags in Next.js                      | [7. Next integration](incremental-regeneration.md#7-next-integration)                                                       |
| What a list that loads more as you scroll needs             | [8. Infinite scroll](incremental-regeneration.md#8-tanstack-query-infinite-scroll)                                          |
| The functions to call                                       | [9. Core API](incremental-regeneration.md#9-core-api)                                                                       |
| What was built when, and what is still open                 | [10. Rollout](incremental-regeneration.md#10-rollout) and [11. Follow-up map](incremental-regeneration.md#11-follow-up-map) |
| How it was tested and measured                              | [12. Verification](incremental-regeneration.md#12-verification)                                                             |
| How to bring older content over                             | [13. Migration](incremental-regeneration.md#13-migration)                                                                   |

For content types, tags and slugs, start with [the engine's README](../README.md).
