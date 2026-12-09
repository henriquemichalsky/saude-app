// Arquivos iniciais de saude-dados/treino/, criados pelo app quando ainda não existem.
// Depois de criados, o app só lê: edite os .md à mão (ou pelo app) para mudar fichas e catálogo.

export const EXERCICIOS_MD = `# Exercícios

Catálogo usado pelas fichas e pela substituição. Um exercício só entra se tiver grupo, mecânica, força e equipamento.

- grupo: músculo principal (peito, costas, ombro, ombro-posterior, triceps, biceps, antebraco, quadriceps, posterior, gluteo, panturrilha, abdomen, cardio)
- mecanica: composto ou isolado
- forca: empurrar, puxar ou estatico
- equipamento: barra, halteres, maquina, cabo, peso-do-corpo, kettlebell, smith

| id | nome | grupo | mecanica | forca | equipamento |
|---|---|---|---|---|---|
| supino-inclinado-halteres | Supino inclinado com halteres | peito | composto | empurrar | halteres |
| supino-maquina | Supino máquina | peito | composto | empurrar | maquina |
| supino-reto-barra | Supino reto com barra | peito | composto | empurrar | barra |
| supino-reto-halteres | Supino reto com halteres | peito | composto | empurrar | halteres |
| supino-inclinado-smith | Supino inclinado no smith | peito | composto | empurrar | smith |
| press-peito-cabos | Press de peito nos cabos | peito | composto | empurrar | cabo |
| flexao-bracos | Flexão de braços | peito | composto | empurrar | peso-do-corpo |
| peck-deck | Peck deck (pectoral) | peito | isolado | empurrar | maquina |
| crucifixo-halteres | Crucifixo com halteres | peito | isolado | empurrar | halteres |
| crossover-cabos | Crossover nos cabos | peito | isolado | empurrar | cabo |
| press-sentado-barra | Press sentado com barra | ombro | composto | empurrar | barra |
| desenvolvimento-halteres | Desenvolvimento com halteres | ombro | composto | empurrar | halteres |
| desenvolvimento-maquina | Desenvolvimento na máquina | ombro | composto | empurrar | maquina |
| elevacao-lateral | Elevação lateral com halteres | ombro | isolado | empurrar | halteres |
| elevacao-lateral-cabo | Elevação lateral no cabo | ombro | isolado | empurrar | cabo |
| elevacao-lateral-maquina | Elevação lateral na máquina | ombro | isolado | empurrar | maquina |
| triceps-frances-polia | Tríceps francês na polia (corda) | triceps | isolado | empurrar | cabo |
| triceps-maquina-dips | Tríceps na máquina de dips | triceps | composto | empurrar | maquina |
| triceps-corda | Tríceps na polia com corda | triceps | isolado | empurrar | cabo |
| triceps-testa-halteres | Tríceps testa com halteres | triceps | isolado | empurrar | halteres |
| paralelas | Paralelas | triceps | composto | empurrar | peso-do-corpo |
| front-squat | Front squat | quadriceps | composto | empurrar | barra |
| goblet-squat | Goblet squat | quadriceps | composto | empurrar | halteres |
| leg-press | Leg press | quadriceps | composto | empurrar | maquina |
| agachamento-smith | Agachamento no smith | quadriceps | composto | empurrar | smith |
| hack-squat | Hack squat | quadriceps | composto | empurrar | maquina |
| extensora | Cadeira extensora | quadriceps | isolado | empurrar | maquina |
| leg-curl-sentado | Leg curl sentado | posterior | isolado | puxar | maquina |
| leg-curl-deitado | Leg curl deitado | posterior | isolado | puxar | maquina |
| rdl-halteres | RDL com halteres | posterior | composto | puxar | halteres |
| rdl-barra | RDL com barra | posterior | composto | puxar | barra |
| panturrilha-em-pe | Panturrilha em pé | panturrilha | isolado | empurrar | maquina |
| panturrilha-sentado | Panturrilha sentado | panturrilha | isolado | empurrar | maquina |
| panturrilha-leg-press | Panturrilha no leg press | panturrilha | isolado | empurrar | maquina |
| rosca-punho | Rosca de punho | antebraco | isolado | puxar | halteres |
| rosca-punho-barra | Rosca de punho com barra | antebraco | isolado | puxar | barra |
| vertical-traction | Vertical traction | costas | composto | puxar | maquina |
| puxada-convergente | Puxada convergente | costas | composto | puxar | maquina |
| puxada-frente-polia | Puxada na frente (polia) | costas | composto | puxar | cabo |
| barra-fixa | Barra fixa | costas | composto | puxar | peso-do-corpo |
| remada-peito-apoiado | Remada inclinada com peito apoiado | costas | composto | puxar | halteres |
| remada-baixa-polia | Remada baixa na polia | costas | composto | puxar | cabo |
| remada-maquina | Remada na máquina | costas | composto | puxar | maquina |
| remada-curvada-barra | Remada curvada com barra | costas | composto | puxar | barra |
| voador-inverso | Posterior de ombro (voador inverso) | ombro-posterior | isolado | puxar | maquina |
| crucifixo-inverso-halteres | Crucifixo inverso com halteres | ombro-posterior | isolado | puxar | halteres |
| face-pull | Face pull | ombro-posterior | isolado | puxar | cabo |
| rosca-polia-baixa | Rosca na polia baixa | biceps | isolado | puxar | cabo |
| rosca-martelo | Rosca martelo | biceps | isolado | puxar | halteres |
| rosca-direta-barra | Rosca direta com barra | biceps | isolado | puxar | barra |
| rosca-maquina | Rosca na máquina | biceps | isolado | puxar | maquina |
| abdominal-mesa | Abdominal na mesa | abdomen | isolado | puxar | maquina |
| abdominal-polia | Abdominal na polia | abdomen | isolado | puxar | cabo |
| abdominal-solo | Abdominal no solo | abdomen | isolado | puxar | peso-do-corpo |
| prancha | Prancha | abdomen | isolado | estatico | peso-do-corpo |
| prancha-lateral | Prancha lateral | abdomen | isolado | estatico | peso-do-corpo |
| agachamento-livre | Agachamento livre com barra | quadriceps | composto | empurrar | barra |
| afundo-halteres | Afundo com halteres | quadriceps | composto | empurrar | halteres |
| elevacao-pelvica | Elevação pélvica | gluteo | composto | empurrar | barra |
| bicicleta | Bicicleta ergométrica | cardio | composto | estatico | maquina |
| esteira | Esteira | cardio | composto | estatico | maquina |
| eliptico | Elíptico | cardio | composto | estatico | maquina |
`;

const CABECALHO = `Linha: \`- id | alvo | nota\`. Alvo: \`2 x 8-10\` (reps), \`3 x 30 s\` (tempo) ou \`20 min\` (cardio).
As fichas sem "opcional" formam o ciclo, na ordem deste arquivo. Os primeiros exercícios de cada ficha são os principais (regra do mínimo).
Faltou um treino? Faz o pendente no próximo dia. Nunca dois no mesmo dia. Nenhuma ficha do ciclo fica de fora.`;

export const FICHAS_MD = `---
programa: ABC + D opcional
principais: 3
por_semana: 3
nivel: N1
nome_nivel: Retorno
series_principais: 2
rir: 3
regra: 2 séries nos principais · 3 reps de sobra · sem falha · sem exercício novo
---
# Fichas

${CABECALHO}

## A · Push · segunda
Peito, ombro e tríceps
- supino-inclinado-halteres | 2 x 8
- supino-maquina | 2 x 8
- peck-deck | 2 x 10-12
- press-sentado-barra | 2 x 6
- elevacao-lateral | 2 x 12
- triceps-frances-polia | 2 x 10-12
- triceps-maquina-dips | — | ajuste combinado

## B · Legs · quarta
Pernas, antebraço e ombro lateral
- front-squat | 2 x 6-8 | ou goblet / leg press
- leg-curl-sentado | 2 x 10
- extensora | 2 x 10-12
- panturrilha-em-pe | 2 x 12
- rosca-punho | 1-2 x 12-15 | flexão + extensão
- elevacao-lateral | 2-3 x 12-15

## C · Pull · sexta
Costas, posterior, bíceps e abdômen
- vertical-traction | 2 x 8-10
- remada-peito-apoiado | 2 x 10
- remada-baixa-polia | 1-2 x 8-10 | barra neutra aberta · nº 4 (ocupada: 3)
- voador-inverso | 2 x 12-15
- rosca-polia-baixa | 2 x 8-10
- rosca-martelo | — | ajuste combinado
- abdominal-mesa | 2 x 12-15

## D · Full Body · sábado · opcional
Corpo todo, leve
- leg-press | 2 x 10
- rdl-halteres | 2 x 8-10
- supino-inclinado-halteres | 2 x 8
- puxada-convergente | 2 x 8-10
- elevacao-lateral | 2 x 12-15
`;

const N1 = `principais: 3
nivel: N1
nome_nivel: Retorno
rir: 3
regra: 2 séries nos principais · 3 reps de sobra · sem falha · sem exercício novo`;

const FULL_BODY_MD = `---
programa: Full Body
por_semana: 3
${N1}
---
# Fichas

${CABECALHO}

## A · Full Body · qualquer dia
Corpo todo
- leg-press | 2 x 10
- supino-inclinado-halteres | 2 x 8
- puxada-convergente | 2 x 8-10
- rdl-halteres | 2 x 8-10
- elevacao-lateral | 2 x 12-15
- rosca-polia-baixa | 2 x 10-12
- prancha | 2 x 30 s
`;

const PPL_MD = `---
programa: Push Pull Legs
por_semana: 3
${N1}
---
# Fichas

${CABECALHO}

## A · Push · segunda
Peito, ombro e tríceps
- supino-inclinado-halteres | 2 x 8
- supino-maquina | 2 x 8
- desenvolvimento-halteres | 2 x 8-10
- peck-deck | 2 x 10-12
- elevacao-lateral | 2 x 12-15
- triceps-corda | 2 x 10-12

## B · Pull · quarta
Costas, posterior de ombro e bíceps
- vertical-traction | 2 x 8-10
- remada-peito-apoiado | 2 x 10
- remada-baixa-polia | 2 x 8-10
- face-pull | 2 x 12-15
- rosca-polia-baixa | 2 x 8-10
- rosca-martelo | 2 x 10-12

## C · Legs · sexta
Pernas e abdômen
- leg-press | 2 x 10
- rdl-halteres | 2 x 8-10
- extensora | 2 x 10-12
- leg-curl-sentado | 2 x 10-12
- panturrilha-em-pe | 2 x 12
- prancha | 2 x 30 s
`;

const UPPER_LOWER_MD = `---
programa: Upper / Lower
por_semana: 4
${N1}
---
# Fichas

${CABECALHO}

## A · Upper · segunda e quinta
Parte de cima
- supino-inclinado-halteres | 2 x 8
- vertical-traction | 2 x 8-10
- desenvolvimento-halteres | 2 x 8-10
- remada-baixa-polia | 2 x 8-10
- elevacao-lateral | 2 x 12-15
- triceps-corda | 2 x 10-12
- rosca-polia-baixa | 2 x 10-12

## B · Lower · terça e sexta
Parte de baixo e abdômen
- leg-press | 2 x 10
- rdl-halteres | 2 x 8-10
- extensora | 2 x 10-12
- leg-curl-sentado | 2 x 10-12
- panturrilha-em-pe | 2 x 12
- abdominal-mesa | 2 x 12-15
`;

/** Programas prontos para escolher no app. por_semana pode ser mudado na hora de escolher. */
export const PROGRAMAS = [
  { id: "abc-d", nome: "ABC + D opcional", desc: "Push, Legs, Pull e um Full Body opcional no sábado", por_semana: 3, texto: FICHAS_MD },
  { id: "full-body", nome: "Full Body", desc: "Uma ficha de corpo todo, repetida X vezes na semana", por_semana: 3, texto: FULL_BODY_MD },
  { id: "ppl", nome: "Push Pull Legs", desc: "3 fichas em ciclo; 3x ou 6x na semana", por_semana: 3, texto: PPL_MD },
  { id: "upper-lower", nome: "Upper / Lower", desc: "2 fichas alternadas; 4x na semana", por_semana: 4, texto: UPPER_LOWER_MD },
];
