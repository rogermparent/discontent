#!/usr/bin/env bash
# Whether this workflow is already green on this commit on a `ship-queue/**`
# branch: `done=true` or `done=false` on $GITHUB_OUTPUT. The ship runner merges
# a group of pull requests on such a branch, waits for its checks, and moves
# main to that very commit, so main's own push has nothing left to test.
#
# Any doubt is `false`, and the suites run: no such run, one that failed or was
# cancelled, or GitHub not answering.
set -u

runs=$(gh api \
  "repos/$GITHUB_REPOSITORY/actions/runs?head_sha=$GITHUB_SHA&event=push&status=success&per_page=100" \
  --jq '[.workflow_runs[]
         | select(.head_sha == env.GITHUB_SHA
                  and .conclusion == "success"
                  and .name == env.GITHUB_WORKFLOW
                  and (.head_branch | startswith("ship-queue/")))]
        | first // empty
        | "\(.head_branch) \(.html_url)"') || runs=""

if [ -n "$runs" ]; then
  echo "done=true" >>"$GITHUB_OUTPUT"
  echo "Already tested on this commit: $runs" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
else
  echo "done=false" >>"$GITHUB_OUTPUT"
  echo "No green ship-queue run of $GITHUB_WORKFLOW on $GITHUB_SHA: testing it here."
fi
