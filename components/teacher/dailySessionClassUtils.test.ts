import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAvailableTargetClassLabels,
  buildSessionClassOptions,
  isSessionTargetTagEquivalent,
  normalizeSessionTargetClassList,
  toggleSessionTargetClass,
} from "./dailySessionClassUtils.ts";
import { parseClassTargetTag } from "../../utils/scheduleUtils.ts";

test("matches School-Class and School - Class across spacing, capacity, casing, and separator differences", () => {
  assert.equal(
    isSessionTargetTagEquivalent(
      "SD Negeri 1 Padangsambian-6B",
      "SD Negeri 1 Padangsambian - 6B",
    ),
    true,
  );
  assert.equal(
    isSessionTargetTagEquivalent(
      "SD Negeri 1 Padangsambian - 6B (30)",
      "sd negeri 1 padangsambian-6b",
    ),
    true,
  );
  assert.equal(
    isSessionTargetTagEquivalent(
      "SD Negeri 1 Padangsambian::6B:32",
      "SD Negeri 1 Padangsambian - Kelas 6B",
    ),
    true,
  );
  assert.equal(
    isSessionTargetTagEquivalent("SD Al-Azhar-6A", "SD Al-Azhar - 6A"),
    true,
  );
  assert.deepEqual(parseClassTargetTag("Kelas 8-A"), {
    schoolName: "",
    className: "Kelas 8-A",
  });
});

test("prevents cross-school collisions even when class names are identical", () => {
  assert.equal(
    isSessionTargetTagEquivalent(
      "SD Negeri 1 Padangsambian - 6B",
      "SD Negeri 2 Padangsambian-6B",
    ),
    false,
  );
  assert.equal(
    isSessionTargetTagEquivalent(
      "SDN 12 Padangsambian - 6A",
      "6A",
    ),
    false,
  );
  assert.equal(
    isSessionTargetTagEquivalent(
      "SDN 12 Padangsambian - 6A",
      "6A",
      "SDN 12 Padangsambian",
    ),
    true,
  );
});

test("highlights configured session class in chip list even when hyphen spacing differs and preserves orphan session classes", () => {
  const available = buildAvailableTargetClassLabels([
    "SD No. 5 Taman - 6",
    "SD Negeri 1 Padangsambian-6B(30)",
    "SD Negeri 2 Padangsambian-6B",
    "SD Negeri 1 Padangsambian - 6B",
  ]);

  assert.deepEqual(available, [
    "SD No. 5 Taman - 6",
    "SD Negeri 1 Padangsambian-6B",
    "SD Negeri 2 Padangsambian-6B",
  ]);

  const options = buildSessionClassOptions(available, [
    "SD Negeri 1 Padangsambian - 6B",
    "SD Negeri 99 Denpasar - 6C",
  ]);

  const padang1 = options.find((o) => o.label === "SD Negeri 1 Padangsambian-6B");
  const padang2 = options.find((o) => o.label === "SD Negeri 2 Padangsambian-6B");
  const orphan = options.find((o) => o.label === "SD Negeri 99 Denpasar - 6C");

  assert.equal(padang1?.isSelected, true);
  assert.equal(padang1?.isFromGlobalConfig, true);
  assert.equal(padang2?.isSelected, false);
  assert.equal(orphan?.isSelected, true);
  assert.equal(orphan?.isFromGlobalConfig, false);
});

test("surfaces configured session classes even if global targetClasses is empty or SQL returned stringified JSON", () => {
  const normalizedFromJson = normalizeSessionTargetClassList(
    '["SD Negeri 1 Padangsambian - 6B (25)", "SD Negeri 2 Werdi Bhuwana-6"]',
  );
  assert.deepEqual(normalizedFromJson, [
    "SD Negeri 1 Padangsambian - 6B",
    "SD Negeri 2 Werdi Bhuwana-6",
  ]);

  const options = buildSessionClassOptions([], normalizedFromJson);
  assert.equal(options.length, 2);
  assert.equal(options.every((o) => o.isSelected && !o.isFromGlobalConfig), true);
});

test("toggles equivalent class tags cleanly without leaving unmatched stale variants", () => {
  const afterUncheck = toggleSessionTargetClass(
    ["SD Negeri 1 Padangsambian - 6B", "SD Negeri 1 Padangsambian - 6B (30)"],
    "SD Negeri 1 Padangsambian-6B",
  );
  assert.deepEqual(afterUncheck, { targetClasses: [], isGeneral: true });

  const afterCheck = toggleSessionTargetClass(
    ["SD Negeri 1 Padangsambian - 6B"],
    "SD Negeri 2 Padangsambian-6B",
  );
  assert.deepEqual(afterCheck, {
    targetClasses: [
      "SD Negeri 1 Padangsambian - 6B",
      "SD Negeri 2 Padangsambian-6B",
    ],
    isGeneral: false,
  });
});
