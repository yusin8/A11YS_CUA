# Deterministic Accessibility Transition Contracts (DATC) v1

> Status: implementation contract for the CHI research prototype. Changes to an
> approved benchmark scenario require a new content hash and reviewer approval.

## 1. Research unit

DATC evaluates an interaction boundary, not an isolated DOM snapshot. A state is:

```text
S_t = {
  URL and title,
  normalized DOM observations,
  accessibility-tree snapshot,
  active element,
  input/focus/submit event trace,
  live-region/status/alert events
}

S_t -- action --> S_t+1
```

Pointer and keyboard branches run in separate browser contexts. Both replay the
same setup. Their boundary pre-state fingerprints must match before comparison.

## 2. Contracts

### Input equivalence

The pointer branch establishes the reference effect. The equivalent keyboard
action must produce the same normalized effect from the same pre-state.

```text
Effect(pointer(S_t)) ~= Effect(keyboard(S_t))
```

If the pointer effect does not occur, the reference is invalid; this is not an
accessibility pass.

### Perception equivalence

A declared meaningful visual effect must have a programmatic exposure through an
accessibility-tree change, a live/status/alert event, or an explicitly permitted
focus relocation.

```text
MeaningfulEffect(S_t, S_t+1) -> ProgrammaticSignal(S_t, S_t+1)
```

The automated result is phrased as **programmatic exposure not observed**. DATC
does not claim an actual NVDA, JAWS, or VoiceOver utterance unless a separate AT
validation records it.

### Focus continuity

The required relation depends on the transition:

```text
open(dialog)   -> activeElement is in dialog
while(dialog)  -> Tab focus does not enter the background
escape(surface) -> Escape dismisses or leaves an escapable transition container
close(dialog)  -> activeElement returns to the trigger
update/route   -> activeElement remains connected and is at the declared destination
```

Containment, Escape behavior, and restoration are independently declared so
scenarios do not infer requirements from visual appearance alone.

## 3. Verdicts

| Verdict | Meaning |
|---|---|
| `PASS` | The declared effect occurred and every applicable contract obligation held. |
| `FAIL` | The effect occurred and deterministic evidence violated an obligation. |
| `INCONCLUSIVE` | DATC could not establish a valid comparison or collect sufficient evidence. |

Required inconclusive reasons include `PRESTATE_DIVERGED`, `STATE_TIMEOUT`,
`LOCATOR_AMBIGUOUS`, `REFERENCE_EFFECT_MISSING`, and browser/frame collection
failure. An execution problem must never be reported as `PASS`.

## 4. Scenario and approval rules

- `role` plus exact accessible name is the preferred target. `id` and then CSS are
  fallbacks; ambiguous targets make a run inconclusive.
- Setup is replayable and contains no irreversible action. Real payment, order
  confirmation, CAPTCHA bypass, or unapproved account mutation is prohibited.
- LLM output is an unapproved authoring draft only. It does not supply ground truth
  and is not used by the runner or oracle.
- Approval validates the Zod schema and records reviewer, prompt version, model,
  and the SHA-256 hash of canonical scenario content.
- The approved manifest has its own SHA-256 hash, freezing scenario order,
  benchmark version, and approval records as one evaluation unit.
- The runner rejects missing or stale approvals. Editing any hashed field requires
  reapproval.

## 5. Stabilization and evidence

After an explicit `waitFor`, the runner waits for a 300 ms DOM-mutation quiet
window, capped at 3 seconds. Every branch preserves URL/title, active element,
target observations, accessibility snapshot, events, live-region mutations,
screenshot, and timestamps. Timestamps and run identifiers are excluded from
normalized evidence comparisons.

## 6. Recovery cost

After a focus failure, DATC replays the failed state and searches both Tab and
Shift+Tab directions, at most 300 keystrokes each. It reports the minimum count to
the declared recovery target or `unreachable`. Wall-clock automation time is kept
separate and is not interpreted as human task time.

## 7. Benchmark freeze

The controlled benchmark contains 30 broken/fixed pairs:

- Input: button, tab, select, date picker, accordion, carousel, menu, checkbox,
  form, and filter.
- Perception: cart, validation, result count, autosave, filter, timeout, loading,
  modal, download, and quantity updates.
- Focus: modal, close restoration, drawer, popover, DOM replacement, validation,
  SPA route, removed trigger, nested dialog, and trap.

For each contract, six pairs are development data and four are held out. Scenario
content and expected verdicts are hashed before oracle tuning. A held-out scenario
may be disclosed only after the oracle is frozen; any subsequent change creates a
new benchmark version.

## 8. Evaluation boundary

Controlled fixtures test oracle correctness and determinism. Live sites test
external validity but may legitimately produce `INCONCLUSIVE` because of UI
changes, bot defenses, authentication, or third-party frames. NVDA cross-checks
are reported separately from accessibility-tree proxy results.
