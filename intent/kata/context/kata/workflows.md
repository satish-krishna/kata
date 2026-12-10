# Workflows: kata

## A run

```mermaid
sequenceDiagram
    participant H as Host (Workbench, CLI, .NET, CI)
    participant K as kata
    participant C as Claude Code
    participant O as Operator
    H->>K: run-spec
    K->>K: validate, check Claude version, assemble kit, apply switches
    K->>C: start, send task on input
    C-->>K: start report, events
    K-->>H: run.started, run.given, events
    C->>K: ask_user or approval
    K-->>O: ask.requested / permission.requested
    O->>K: answer / decide / say / cancel
    K->>C: answer, decision or message
    C-->>K: result
    K-->>H: run.completed, error or cancelled
    K->>H: exit code (0, 122, 123, 124, 125, 130)
```

## A change in the AI-SDLC mode

```mermaid
stateDiagram-v2
    [*] --> IntentDraft: New change (intent skill)
    IntentDraft --> ReadyForSpec: Accept intent
    IntentDraft --> IntentRejected: Reject
    IntentRejected --> IntentDraft: Revise
    ReadyForSpec --> SpecDraft: Write spec
    SpecDraft --> ReadyToPlan: Accept spec
    SpecDraft --> SpecRejected: Reject
    SpecRejected --> SpecDraft: Revise
    ReadyToPlan --> PlanDraft: Write plan
    PlanDraft --> ReadyToBuild: Accept plan
    PlanDraft --> PlanRejected: Reject
    PlanRejected --> PlanDraft: Revise
    ReadyToBuild --> Building: Build
    Building --> Built: every task done or blocked
    Built --> Reviewed: Review
    Reviewed --> Reviewed: Build (fix findings), Review again
    Reviewed --> [*]: Done (push, pull request)
```
