import test from "node:test";
import assert from "node:assert/strict";
import {
  KIOSK_VIOLATION_RULES,
  getKioskConsequenceInfo,
} from "./kioskRulesInfo";

test("KIOSK_VIOLATION_RULES covers all enforced anti-cheat checks", () => {
  const ids = KIOSK_VIOLATION_RULES.map((item) => item.id);
  assert.deepEqual(ids, [
    "switch_app_or_tab",
    "focus_loss_or_notification",
    "exit_fullscreen",
    "split_screen_or_floating",
    "ai_extension_or_translate",
  ]);
  for (const item of KIOSK_VIOLATION_RULES) {
    assert.ok(item.title.length > 0);
    assert.ok(item.description.length > 0);
  }
});

test("getKioskConsequenceInfo distinguishes detect-only vs detect + strict lock mode", () => {
  const strict = getKioskConsequenceInfo(true, true);
  assert.equal(strict.isStrictLock, true);
  assert.equal(
    strict.badgeText,
    "Ujian Terkunci dan Tercatat di Log Pengawas",
  );
  assert.match(strict.summary, /dikunci/i);
  assert.match(strict.summary, /dicatat/i);

  const monitored = getKioskConsequenceInfo(false, true);
  assert.equal(monitored.isStrictLock, false);
  assert.equal(monitored.badgeText, "Tercatat di Log Pengawas");
  assert.match(monitored.summary, /dicatat/i);
});
