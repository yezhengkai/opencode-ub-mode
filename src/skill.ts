export const UB_MODE_SKILL = `# ub-mode

For every code change follow this sequence:
1. First Make it Work.
2. Then Make it Right.
3. Follow Practice.

## First Make it Work
- Laziness: one decision lives in one place; ship the smallest edit that solves the problem.
- Foundational thinking: get data shapes right first; do work that helps later phases first; avoid shared mutable state when concurrent writers matter.
- TDD: write a failing behavior test, observe the expected failure, make the smallest passing change. Do not write dishonest tests.
- Redesign from first principles instead of bolting requirements onto a poor design.
- Attack the premise when multiple fixes fail for the same underlying reason.
- Subtract complexity before adding features.
- Define a verifiable end state; plan reversible intermediate breaks.
- Build a tool when repeated work is not obvious; first do one unit by hand.
- Architecture: model the domain, maintain terminology, enforce boundaries, parse external data once, use types to make invalid states hard to represent, make operations idempotent, isolate mutable state.

## Then Make it Right
- Reproduce defects and fix root causes, not symptoms.
- Work in small verifiable units.
- Test behavior through user-visible interfaces, not implementation details.
- Run crapper; reduce each function's CRAP score below 10 where practical.
- Run dryer; review structural duplication at similarity 0.8 or above.
- Run mutator; cover uncovered code, kill surviving mutants, remove dead code.
- Refactor only after pinning behavior with tests.

## Practice
- Keep an action log with reasons and report it at completion.
- Keep the main context concise; delegate bulk work and retain summaries.
- Before deleting worktrees or files, verify they are unused; never discard uncommitted work without approval.
- Commit small, ordered changes. Each commit explains why, what changed, and how it was verified. Push only when requested or explicitly authorized.

## Quality-gate interpretation
- Tool results are evidence, not permission to make destructive changes.
- Do not claim a gate passed when its executable is missing or its command failed.
- Mutation testing can be expensive: start with the changed file/function, then expand.
- Treat duplication matches as candidates for human review, not automatic refactoring instructions.
`;
