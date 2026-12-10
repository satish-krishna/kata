---
name: context
description: Reads a system's repositories and writes or refreshes intent/<system>/context/<repository>/ - one folder of linked docs per repository, saying in plain business language what it does today - its rules numbered and tagged with their provenance, capabilities, domain terms, integrations, gaps, oddities and Mermaid workflows. Use when the user asks to extract business context or knowledge from code, to document what a repository or system does in business terms, to list the business rules or capabilities a codebase has, to write or refresh its knowledge base docs, or to create, update or refresh a context folder; also before the first intent for a system.
hooks:
  Stop:
    - hooks:
        - type: command
          command: sh "${CLAUDE_PLUGIN_ROOT}/tools/check.sh" context --hook
---

# Extract business context from code

Read a system's code and write down what it does today in plain business language, so product owners never have to read source code. The folder you write is the repository's one set of business docs: hoshin's other skills read it, and so does Dojo's knowledge base, as it is. Write it once; never keep a second copy elsewhere.

Code shows what a system **does**, not what the business **intends**. Bugs, workarounds and leftovers look just like requirements in source code, so tag every rule with honest provenance and never raise certainty by guessing.

The folder's files and their tables, what each provenance tag means, what counts as a rule, a capability, a gap or an oddity, and when a folder is out of date are in `${CLAUDE_PLUGIN_ROOT}/tools/GRAMMAR.md`, section Context. Read that section first; the context check holds the folder to it.

## When the engineer is not available

The engineer is not available when they, or the request, say so. Then ask nothing: take the system and its repositories from the request, the repository you are in and any existing context folders; say in your reply what you assumed; tag every doubtful rule `intent unknown`, with what is unknown in its Note; and commit without waiting for a review. Otherwise, ask as below.

## Where it goes

1. Ask for the system's name if you were not given it.
2. Ask which repositories make up the system, unless you were told, or the system already has context folders in `intent/<system>/context/`, which name them. Confirm the list before you read any code.
3. Write one folder per repository, `intent/<system>/context/<repository>/`, in the repository that holds the system's documents. If the repository has a context file of the earlier single-file layout, `<repository>.md`, split it into the folder, keeping its rule numbers and provenance, and delete the file.
4. Read a clean tree: if `git status --porcelain` in a code repository is not empty, tell the engineer, since `source_commit` would then name code you did not read.

## What to capture per repository

Progressive disclosure: `overview.md` is what everyone reads, so keep it to a page; detail goes in the file it links to, and a reader opens only what it needs.

- **`overview.md`:** one short paragraph on what the repository exists for and who relies on it, then `## Contents`, a link to every other file with one line on what it holds.
- **`rules.md`:** validations, limits, approvals, state changes, permissions, schedules and money rules, in plain business prose, one row each. The Note names the code that enforces the rule (a file or function), for engineers and for the next refresh.
- **`capabilities.md`:** what each kind of user can do today, found from the actual entry points, not the folder layout: one row per capability, with its status, actors, limits (citing rule numbers where a rule sets them), related systems and screenshots.
- **`data-and-concepts.md`:** plain definitions of the business words used in models, enums and messages, and the identifier other systems know each by, when they share it.
- **`integrations.md`:** the outside and sibling systems it talks to, named by business purpose, with the direction, the mechanism in business words and the identifiers they share. Compare the seams between repositories: a disagreement on a limit, a status or a permission is a question for the engineer, or, with none available, puts the rules on both sides at `intent unknown`.
- **`constraints-and-gaps.md`:** what the repository cannot do that a user could expect (single currency, no bulk edit), with any workaround, under `## Known gaps`; apparent workarounds, dead feature flags and exceptions for one customer, recorded without judgment, under `## Known oddities`.
- **`workflows.md`**, when the repository has journeys worth drawing: each main journey or lifecycle as a Mermaid diagram under its own heading, never ASCII art.
- **`screenshots/`**, only when the engineer gives you a running app to look at: the key screens, with no real customer data, named in the capabilities they show.

Keep class names, file paths and framework names out of the prose; the Note column may name them. Never copy source code, secrets, connection strings, internal host names or customer data into the folder: it is shared beyond the repository, and the check refuses anything that looks like a credential.

## Provenance

Interview first: ask the engineer only where the code leaves real doubt, one question per turn, saying what the code does today. Then tag each rule and oddity by these questions, in order:

1. Did an engineer say, in this session or as recorded in the earlier folder, that it is deliberate and current, and has the code under it not changed since? Then `confirmed by engineer`.
2. Does anything that `GRAMMAR.md` lists as casting doubt apply, or did the engineer call it a bug or obsolete? Then `intent unknown`, with the reason in the Note.
3. Otherwise, one clear code path does it: `seen in code`.

## Refreshing a context folder

- Keep the earlier folder's rule numbers and capability and gap IDs. A new rule takes the next number never used.
- A rule that no longer holds, or whose behavior changed, leaves the table and goes under `## Retired rules` as `- C<n>: <what it was> (removed at <new source_commit, short>)`. A changed rule's new behavior takes a new number, since intents cite rules by number. Edit a rule in place only to reword it.
- An oddity that no longer exists is deleted, and so is a gap that a capability now closes.
- Keep an engineer's confirmation only while the code under the rule is unchanged: compare with `git diff --stat <old source_commit> HEAD -- <the code the Note names>`. When it changed, or the Note names no code, tag the rule again by the questions above, and say in the Note what the engineer had confirmed.

## Check and hand over

1. Set `source_commit` to the full SHA of the commit of the repository you read (`git rev-parse HEAD` there), and `date` to today.
2. Run the context check on each folder you wrote, from the root of the repository that holds them, and fix every problem it prints until it prints none. If it exits 2, report why and stop; do not commit.

   ```
   sh "${CLAUDE_PLUGIN_ROOT}/tools/check.sh" context intent/<system>/context/<repository>
   ```

3. Show the engineer the rules tagged `intent unknown`, the gaps and the oddities, in a few lines, and commit each folder as `docs(<scope>): context for <repository>` once they accept it. `<scope>` is the system's name, unless the repository's commit conventions say otherwise.

When you finish, a Stop hook runs the same check on every context folder the branch of the session's repository touches. When the documents are in another repository, the check in step 2 is the only one.
