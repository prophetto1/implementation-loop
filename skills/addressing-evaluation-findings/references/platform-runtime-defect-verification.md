# Platform / Runtime Defect Verification (analysis-only)

Use when a handoff claims an OS, library, or runtime defect (for example a Windows
asyncio accept-loop failure) and you must verify it without editing the repo,
staging, deploying, or starting the full product with live credentials. The
deliverable is evidence, reproduction limits, a bounded repair proposal, and a
priority, not a patch.

## Procedure

1. **Fix the baseline facts.** Record repo HEAD, runtime version (Python, event
   loop, framework/server version), the retained failing assertion and traceback,
   and whether the files in scope are already modified by another session.
2. **Reproduce in bounded repeats.** Run the existing focused test several times
   and run the companion capability test that must keep passing. A repeat count
   and a companion pass are evidence; a single failure alone is not enough.
3. **Instrument observed state separately from mechanism.** Track the actual
   resource objects (listener socket and filenos, per-accept sockets, loop
   exception-handler contexts, task exceptions) before and after the trigger.
   Do not trust a framework flag such as `server.is_serving()` after an accept
   error: it can remain true while the underlying listening fd is already -1.
   Read the platform source to name the mechanism with file and line, and label
   that source-derived explanation as mechanism versus the directly observed
   state.
4. **Check the real startup path without the full product.** Use a minimal
   scratch ASGI/HTTP app with the exact production loop factory and server class;
   keep probes outside the repository. Run a baseline healthy request, the
   failure trigger, and a follow-up request. Report both what reproduced and
   what did not: a single post-accept peer reset on a normally running loop may
   not fail when the defect requires the reset to be queued before the accept
   completes. For timing-dependent accept failures, construct the queue state
   explicitly (a pre-bound listening socket with first and reset connections
   queued before `uvicorn.Server.run(sockets=[listener])` is one working
   pattern) and state that this is a deliberate condition, not the default
   startup behavior.
5. **Keep the working tree untouched by verification.** Run pytest with bytecode
   and cache disabled (`PYTHONDONTWRITEBYTECODE=1`, `-p no:cacheprovider`); use
   scratch paths for output; re-check `git diff` on the target files at the end.
6. **Propose the smallest repair at the owning layer.** Name the exact product
   files, the invariant the repair must preserve, and the acceptance commands.
   Include the companion capability constraint (for example, keep a
   Proactor-based loop on Windows because selector loops lack subprocess pipe
   support); do not propose switching engines merely to dodge the defect.

## Worked example: CPython Windows Proactor peer-reset listener closure

- Baseline probe with the production loop factory: listener fd stays valid,
  follow-up connect succeeds, loop error list stays empty.
- Reset-queued probe: after the accept completes, the listener fd is -1, the
  server object still reports serving true, the loop handler records WinError 64
  (accept failed) plus an unretrieved task exception, one accept socket leaks,
  and the follow-up connect fails WinError 1225.
- Mechanism source: CPython `asyncio/proactor_events.py`
  `BaseProactorEventLoop._start_serving` catches OSError from the accept future,
  calls the exception handler, and closes the listening socket whenever its
  fileno is not -1; it does not re-arm accept. `asyncio/windows_events.py`
  `IocpProactor.accept`'s `accept_coro` closes only on CancelledError, so an
  OSError accept leaks the accept socket.
- Bounded repair boundary: a `ProactorEventLoop` subclass in the app's loop
  factory that re-arms accept and keeps a live listener on peer-level accept
  errors, closes the failed accept socket, and stops only on fatal listener
  errors. The factory must still return a Proactor-based loop so subprocess
  pipes keep working.
- Acceptance: the focused peer-reset test and companion subprocess-pipe test
  pass, the pre-bound real-Uvicorn probe stays serving, then the worker's
  targeted gate node passes. State the scratch/probe limitation explicitly when
  the full product startup was out of scope.
