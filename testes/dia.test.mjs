import { test } from "node:test";
import assert from "node:assert/strict";
import { diaDaDieta, hojeISO } from "../lib/md.js";

test("dia da dieta vira às 06:00", () => {
  assert.equal(diaDaDieta(new Date(2026, 11, 15, 2, 17)), "2026-12-14");
  assert.equal(diaDaDieta(new Date(2026, 11, 15, 5, 59)), "2026-12-14");
  assert.equal(diaDaDieta(new Date(2026, 11, 15, 6, 0)), "2026-12-15");
  assert.equal(diaDaDieta(new Date(2026, 11, 14, 23, 59)), "2026-12-14");
  assert.equal(diaDaDieta(new Date(2027, 0, 1, 1, 0)), "2026-12-31");
});

test("hojeISO continua usando a data do calendário (peso, treino)", () => {
  assert.equal(hojeISO(new Date(2026, 11, 15, 2, 17)), "2026-12-15");
});
