# Approved ADRs

Applies when the repo keeps ADRs. Collect Engineer-approved proposals from the issue and PRD that this
change implements, even on `verdict: routine`. Match by decision and covered requirements. Exclude
superseded proposals, decisions already recorded in the repo or on this branch, and duplicates in this
run's `design`. Pass the rest as `approved-adrs` on every build or retry. Recheck before retrying so a
partial build cannot commit the same decision twice.
