import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCalendarMonthGrid,
  canNavigateNextMonth,
  canNavigatePrevMonth,
  clampDateToRange,
  extractLocalExamDate,
  getExamDateBounds,
} from "./sessionDateUtils";

test("extractLocalExamDate handles plain dates and UTC-boundary ISO timestamps in WIB/WITA", () => {
  assert.equal(extractLocalExamDate("2026-12-07", "WIB"), "2026-12-07");
  // 2026-12-12T23:30:00Z is 2026-12-13 07:30 WITA (+8)
  assert.equal(
    extractLocalExamDate("2026-12-12T23:30:00.000Z", "WITA"),
    "2026-12-13",
  );
  // 2026-12-06T23:00:00Z is 2026-12-07 06:00 WIB (+7)
  assert.equal(
    extractLocalExamDate("2026-12-06T23:00:00.000Z", "WIB"),
    "2026-12-07",
  );
});

test("getExamDateBounds returns exact bounded range for Dec 7 to Dec 13 exam", () => {
  const bounds = getExamDateBounds({
    startDate: "2026-12-07",
    endDate: "2026-12-13",
    timezone: "WITA",
  });
  assert.deepEqual(bounds, {
    startDate: "2026-12-07",
    endDate: "2026-12-13",
  });
});

test("buildCalendarMonthGrid strictly enables only Dec 7..13 and disables Dec 1..6 and 14..31", () => {
  const cells = buildCalendarMonthGrid(2026, 11, "2026-12-07", "2026-12-13");
  const decCells = cells.filter((c) => c.inCurrentMonth);
  assert.equal(decCells.length, 31);

  const enabledDays = decCells.filter((c) => !c.isDisabled).map((c) => c.day);
  assert.deepEqual(enabledDays, [7, 8, 9, 10, 11, 12, 13]);

  const dec14To31 = decCells.filter((c) => c.day >= 14);
  assert.equal(dec14To31.every((c) => c.isDisabled), true);

  const dec1To6 = decCells.filter((c) => c.day <= 6);
  assert.equal(dec1To6.every((c) => c.isDisabled), true);

  assert.equal(canNavigatePrevMonth(2026, 11, "2026-12-07"), false);
  assert.equal(canNavigateNextMonth(2026, 11, "2026-12-13"), false);
});

test("clampDateToRange clamps out-of-range dates cleanly", () => {
  assert.equal(
    clampDateToRange("2026-12-25", "2026-12-07", "2026-12-13"),
    "2026-12-13",
  );
  assert.equal(
    clampDateToRange("2026-12-02", "2026-12-07", "2026-12-13"),
    "2026-12-07",
  );
  assert.equal(
    clampDateToRange("2026-12-10", "2026-12-07", "2026-12-13"),
    "2026-12-10",
  );
});
