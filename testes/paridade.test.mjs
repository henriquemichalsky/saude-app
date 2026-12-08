// O motor JS tem de dar exatamente o que o dieta.py dá (contas, textos, erros, arquivos gravados).
// testes/esperado-python.json foi gerado pelo dieta.py sobre os mesmos dados fictícios de testes/dados.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gerarDump } from "./cenario.mjs";
import { fixture, diferencas } from "./util.mjs";

const esperado = JSON.parse(readFileSync(new URL("./esperado-python.json", import.meta.url), "utf8"));

test("motor JS = dieta.py em todas as seções do cenário", async () => {
  const js = await gerarDump(fixture(), "2026-12-08");
  for (const secao of Object.keys(esperado)) {
    const d = diferencas(esperado[secao], js[secao], secao);
    assert.deepEqual(d, [], `diferenças em ${secao}:\n${d.slice(0, 10).join("\n")}`);
  }
});
