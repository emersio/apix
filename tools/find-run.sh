#!/usr/bin/env bash
set -euo pipefail
tree=$(git rev-parse 'HEAD^{tree}')
run=$(gh api "repos/$GITHUB_REPOSITORY/actions/workflows/$1/runs?event=pull_request&status=success&per_page=100" \
  --jq "[.workflow_runs[] | select(.head_commit.tree_id == \"$tree\" and .head_repository.id == .repository.id)][0].id // empty")
if [ -z "$run" ]; then
  echo "::error::No successful $1 pull request run built tree $tree" >&2
  exit 1
fi
echo "$run"
