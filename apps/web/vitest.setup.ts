// Hard safety guard: tests must never run against a non-test database.
// See docs/superpowers/plans/2026-09-02-pulso-reader.md (final whole-branch
// review finding C1) — every test file's afterAll does an unscoped
// `db.delete(table)`, which would truncate the real dev/compose database if
// DATABASE_URL points at it.
if (!process.env.DATABASE_URL?.includes("_test")) {
  throw new Error(
    "Refusing to run tests: DATABASE_URL must point at a _test database. Got: " +
      process.env.DATABASE_URL
  );
}
