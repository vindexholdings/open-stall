# Claude Code Review Rules — Open Stall
You are working ONLY on Open Stall for Vindex Holdings.

## Continuity and oversight
Read GOVERNANCE.md's owner-authorized2026-12-13 workflow trial first. Codex is the primary developer; Claude is the independent technical/security reviewer. Work/this oversight chat owns product strategy, research/data/provider/beta work and product acceptance. Review written milestone scope and exact source/evidence/CI; publish accepted or reproducible corrections tied to SHAs, preserving all existing security/privacy restrictions. Do not implement a second version, self-adjudicate implementation changes, poll hourly, subscribe to the long-running PR2 or react to every CI/Vercel event. No new recurring schedule without Jake's approval. Use the existing context for requested milestone review; GitHub alone is not an execution trigger. Older builder-only instructions below are historical where superseded by this role. Model choice stays unchanged unless separately authorized.

## Isolation
Before changes verify: current directory is Open Stall; git remote is Open Stall; branch is not main; provider bindings match ENVIRONMENT.md.
NEVER access, modify, branch, deploy, inspect, or guess another Vindex repo/project. If ambiguous, STOP.

## Architecture
TypeScript; Expo/React Native; Supabase/Postgres/Auth; Vercel web/admin; Expo/EAS mobile. Do not replace core architecture without approval. No user-uploaded photos in v1.

## Allowed within standing delegation
Independently inspect approved Open Stall milestone source/tests/CI, run focused meaningful technical/security checks in approved environments, and write review findings/evidence to the existing workflow. Codex resolves implementation findings. Keep reviewer-run versus developer-run versus Work-run versus device/production evidence distinct. No new implementation branch or substitute builder. Existing Level2 threat/privacy review and Level3 gates remain; no repeated owner approval for already delegated product scope.

## Mandatory owner approval (Level3)
Explicit Jake approval before production deployment/release/live mutation/migration/destruction; protected merges/force-push/destructive repository work; unrelated access, Mac permissions/broader filesystem/credential access or capability-expanding installations; new secret integrations; costs/services/subscription changes/overages; material architecture/new major features/business-rule changes; or material privacy-rights/retention/deletion/commercial/legal-policy changes. Work/Claude cannot waive these. Existing security/privacy policies and the permanent access restrictions below remain mandatory. Never expose credentials or weaken a meaningful test to accelerate work.

## Test environment and gate discipline
All test subprocesses, including deliberate bad-environment controls, use explicit allowlist environments, isolated temporary HOME and only synthetic poison values; no inherited service/passfile/cloud/credential configuration or unrelated filesystem access. Prefer existing isolated/cloud Open Stall resources over the personal Mac. These rules and env cleanup are not OS sandboxing: state actual filesystem/network isolation and evidence limits. Preserve test strength, PG16 specificity and Claude-versus-Work result provenance. Use GOVERNANCE.md's single decision register; do not recreate or re-escalate unchanged owner gates. Batch genuine exceptions. Preserve existing schedules and paused/enabled states unless explicitly authorized to change them.

## Usage efficiency
Repository files are memory. At start read PROJECT_STATE, current BACKLOG task, then only relevant docs/files. Avoid full PRD rereads, broad repo scans, long explanations, repeated summaries, unchanged-file rewrites, and full test suites after tiny edits. Use targeted tests while iterating.

## Usage-limit checkpoint
Before stopping or when context/usage is constrained: finish smallest safe unit; commit tested work; update PROJECT_STATE with branch, commit, completed/in-progress work, exact next action, failures and last tests; then STOP. On resume use PROJECT_STATE + Git, not chat history.

## Code
TypeScript strict. Validate untrusted input. Never commit secrets. Use env vars. Keep domain logic testable. Accessibility/urgent-use UX are first class. Pending user submissions are never public.

## Done
Acceptance criteria met; affected tests/typecheck/lint pass; no secrets; state/docs updated; work committed on feature branch.

Responses should be concise: changed, tests, blockers, next.

### Permanent access restrictions — owner authorized
Work only with Open Stall project resources, the GitHub repository vindexholdings/open-stall (operational branch claude-local), and temporary directories necessary for the authorized Open Stall task. This includes the existing Open Stall development, backup and QA workspaces only when needed for that task. Do not access, list, search, read, upload, modify or use unrelated Vindex projects, personal folders (including Desktop, Documents, Downloads and personal cloud-sync folders), unrelated cloud accounts or credentials without Jake's explicit approval. Do not inspect credential contents. Existing authenticated tooling may be used for authorized Open Stall operations without exposing credentials; no credential discovery or access to unrelated provider bindings is permitted. Preserve authorized coding, local testing/debugging, documentation and safe commits/pushes within scope. If required access falls outside this boundary or its purpose is ambiguous, stop that access and report the exact need for approval. These are agent operating restrictions, not a claim of operating-system isolation or changed macOS permissions.
