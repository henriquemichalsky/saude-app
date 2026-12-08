import test from "node:test";
import assert from "node:assert/strict";
import { br, num, pyRound, parseTables, splitFrontMatter, setFrontMatter, idade, linhas, checkDate, diasEntre, RegraErro } from "../lib/md.js";

test("br arredonda como o Python (empate exato vai para o par)", () => {
  assert.equal(br(0.5, 0), "0");
  assert.equal(br(1.5, 0), "2");
  assert.equal(br(2.5, 0), "2");
  assert.equal(br(0.125, 2), "0,12");
  assert.equal(br(2.675, 2), "2,67"); // binário abaixo de 2,675
  assert.equal(br(1234.5, 1), "1.234,5");
  assert.equal(br(1234.5, 1, false), "1234,5");
  assert.equal(br(-0.3, 0), "-0");
  assert.equal(br(null), "?");
});

test("pyRound", () => {
  assert.deepEqual([0.5, 1.5, 2.5, -0.5, -1.5, 2.4, 2.6].map(pyRound), [0, 2, 2, -0, -2, 2, 3]);
});

test("num aceita vírgula e recusa lixo", () => {
  assert.equal(num("1,5"), 1.5);
  assert.equal(num("≈ 12"), 12);
  assert.equal(num("n/d"), null);
  assert.equal(num(""), null);
  assert.throws(() => num("12a"), RegraErro);
});

test("tabelas, cabeçalho e linhas", () => {
  const t = "x\n| Id | Nome |\n|---|:---:|\n| a | Á |\n| b |\nfim";
  assert.deepEqual(parseTables(t), [[4, { id: "a", nome: "Á" }], [5, { id: "b", nome: "" }]]);
  const [fm, body] = splitFrontMatter("---\na: 1\nb: x: y\n---\ncorpo");
  assert.deepEqual(fm, { a: "1", b: "x: y" });
  assert.equal(body, "corpo");
  assert.equal(setFrontMatter("---\na: 1\n---\nc", { a: "2", n: "3" }), "---\na: 2\nn: 3\n---\nc");
  assert.throws(() => splitFrontMatter("---\na: 1\n"), RegraErro);
  assert.deepEqual(linhas("a\r\nb\rc\n"), ["a", "b", "c"]);
});

test("datas e idade", () => {
  assert.equal(idade("1995-03-10", "2026-03-09"), 30);
  assert.equal(idade("1995-03-10", "2026-03-10"), 31);
  assert.equal(diasEntre("2026-02-27", "2026-03-01"), 2);
  assert.throws(() => checkDate("2026-02-30"), RegraErro);
  assert.throws(() => checkDate("08/12/2026"), RegraErro);
});
