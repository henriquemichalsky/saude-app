#!/usr/bin/env node
// Dump do motor JS sobre uma cópia em memória dos dados, no mesmo formato do dump do Python,
// para comparar os dois item a item. Uso: node ferramentas/dump.mjs PASTA_DOS_DADOS AAAA-MM-DD
// Não grava nada no disco.
import { carregarPasta } from "./pasta.mjs";
import { gerarDump } from "../testes/cenario.mjs";

const [dir, hoje] = process.argv.slice(2);
console.log(JSON.stringify(await gerarDump(carregarPasta(dir).arquivos, hoje), null, 1));
