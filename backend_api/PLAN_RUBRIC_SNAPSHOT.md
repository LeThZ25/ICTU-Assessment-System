# Rubric Snapshot & Data Integrity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ensure `ExamQuestion.SnapshotJson` and `HomeAssignmentQuestion.SnapshotJson` immutably capture `RubricCriterion` data at exam/assignment creation time, and verify data integrity with automated tests.

**Architecture:** Extend `ExamQuestion.Capture(...)` (used by both `ExamQuestion` and `HomeAssignmentQuestion`) with an optional `IEnumerable<RubricCriterion>? criteria = null` parameter serialized into `SnapshotJson`, keeping `GetContent()` backward-compatible with existing snapshots. Add a helper `GetRubricCriteria()` on both snapshot entities so grading and review read the frozen criteria instead of mutable live rows.

**Tech Stack:** .NET 10, C#, EF Core / SQLite, `System.Text.Json`, `BackendApiSmokeTests`.

**Spec:** `backend_api/BUSINESS_AND_DESIGN.md` (§4, §8) and `backend_api/PROPOSAL_ALIGNMENT.md` (PI 2.1).

## Global Constraints
- Preserve backward compatibility with existing `SnapshotJson` records that do not contain `RubricCriteria`.
- Release build (`dotnet build backend_api\backend_api.csproj -c Release`) must pass with 0 warnings and 0 errors.
- All existing `BackendApiSmokeTests` must continue to pass.

---

### Task 1: Extend `ExamQuestion.Capture` and add `GetRubricCriteria()`
- [ ] **Files:** `backend_api/Models/AppModels.cs`
- [ ] Add `RubricCriterionSnapshot` record (`Title`, `Points`, `SortOrder`).
- [ ] Update `ExamQuestion.Capture(Question question, IEnumerable<RubricCriterion>? criteria = null)` to include `RubricCriteria` in the serialized JSON.
- [ ] Add `GetRubricCriteria()` on `ExamQuestion` and `HomeAssignmentQuestion` to deserialize `RubricCriteria` from `SnapshotJson` (returning empty list if absent).
- [ ] Verify: `dotnet build backend_api\backend_api.csproj -c Release --nologo -v q` -> 0 warnings, 0 errors.

### Task 2: Pass `RubricCriterion` when creating exams / home assignments
- [ ] **Files:** `backend_api/Controllers/LecturerController.cs`, `backend_api/Controllers/LecturerLcmsController.cs`
- [ ] Locate all call sites of `ExamQuestion.Capture(...)` and pass any associated `RubricCriterion` items.
- [ ] Verify: `dotnet build backend_api\backend_api.csproj -c Release --nologo -v q` -> 0 warnings, 0 errors.

### Task 3: Add Data Integrity Smoke Tests
- [ ] **Files:** `backend_api/Tests/ExamGroupATests.cs` (or `backend_api/Tests/LcmsGroupBTests.cs`)
- [ ] Write a test that creates an exam / home assignment with `RubricCriterion` items, mutates or deletes the live `RubricCriterion` rows afterward, and asserts `GetRubricCriteria()` on `ExamQuestion` / `HomeAssignmentQuestion` still returns the original frozen criteria.
- [ ] Run `dotnet run --project backend_api\Tests\BackendApiSmokeTests.csproj` and confirm all tests PASS.
