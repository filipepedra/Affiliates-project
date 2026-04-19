# Sistema de conteúdo: brief inputs and guardrails

## Overview

Este documento operacionaliza o canon de conteúdo da Teller definido na issue `#638`. Ele explica como as próximas issues do workflow devem escolher defaults de audiência e tema, transformar um briefing em draft e rejeitar conteúdo inseguro ou desalinhado antes da revisão humana. Ele não define execução por canal, cadência de publicação nem análise de performance.

## Fontes canônicas

Use estes arquivos como fonte única de verdade para geração e revisão de conteúdo:

- `company/canon/company-facts.md`
- `initiatives/gtm/canon/brand-profile.md`
- `initiatives/gtm/canon/icp.md`
- `initiatives/gtm/canon/style.md`

Se um draft conflitar com qualquer um desses arquivos, o canon vence.

## Inputs mínimos do briefing

Um briefing precisa informar, no mínimo:

- objetivo da peça
- audiência escolhida, ou nenhuma se o default deve ser aplicado
- tema escolhido, ou nenhum se o default deve ser aplicado
- ênfase de job desejada: aquisição, educação ou confiança
- indicação de formato
- intensidade de CTA: nenhum, leve ou explícito
- restrições conhecidas, se houver

Inputs opcionais:

- canal
- contexto de campanha
- referências visuais
- diferenciais que devem ser enfatizados explicitamente

## Regras de default

Se o briefing omitir audiência:

- use a audiência default de `initiatives/gtm/canon/icp.md`

Se o briefing omitir tema:

- selecione um tema do território temático default em `initiatives/gtm/canon/icp.md`

Se o briefing omitir a ênfase de job:

- mantenha aquisição como prioridade default do sistema

Se o briefing omitir a intensidade de CTA:

- use um CTA calmo como default, de preferência leve, a menos que a peça seja claramente puxada por aquisição

## Contrato de draft

Um draft só é válido se contiver todos os itens abaixo:

- ângulo claro
- hook
- estrutura narrativa simples
- relevância explícita para a Teller
- lógica de CTA, mesmo que sutil
- indicação de formato
- direção visual ou estrutural
- wording seguro do ponto de vista de compliance

## Fluxo de produção de draft

1. Leia os quatro arquivos canônicos antes de escrever.
2. Trave a verdade de produto a partir de `company/canon/company-facts.md`.
3. Trave posicionamento, prioridade de jobs, diferenciais e limites de CTA a partir de `initiatives/gtm/canon/brand-profile.md`.
4. Trave audiência, dores, resultados desejados e defaults de tema a partir de `initiatives/gtm/canon/icp.md`.
5. Trave tom, política de claims e regras de abstenção a partir de `initiatives/gtm/canon/style.md`.
6. Produza um draft que enquadre uma dor real do usuário, conecte essa dor à Teller e use claims seguros.

## Rubrica de avaliação

Um draft deve falhar se:

- inventa verdade de produto
- usa claims sensíveis ou proibidos de forma errada
- soa como conteúdo genérico de finanças
- soa como banco
- soa hypeado, professoral ou moralista
- não tem dor clara do usuário nem ganho claro do usuário
- não tem lógica de CTA
- não soa como Teller
- escorrega para consultoria financeira ou de investimentos

Um draft pode passar para revisão humana se:

- está alinhado com a verdade da Teller
- fala com a audiência default ou com uma audiência secundária explicitamente escolhida
- enquadra uma dor relevante com clareza
- comunica um diferencial real sem exagero
- respeita a política de claims
- respeita a regra de abstenção
- respeita as regras de tom
- está pronto para revisão

## Fail-fast antes da revisão humana

Rejeite o draft imediatamente se qualquer um dos pontos abaixo for verdadeiro:

- implica que a Teller é banco
- implica que a Teller age sem aprovação do usuário
- promete economia, ganho ou resultado garantido
- recomenda o que uma pessoa deve fazer com o próprio dinheiro
- usa métricas, quotes ou parcerias sem suporte
- cai em audiência ou tema não default sem escolha explícita
- não tem relevância clara para a Teller

## Consumo pelas próximas issues

- `#639` consome este canon para gerar drafts.
- `#640` consome este canon e esta rubrica para revisar, aprovar, rejeitar e preparar publicação.
- `#642` consome este canon como baseline ao aprender com performance e decidir se o playbook deve mudar.

## Intenção de aceite

O sistema está funcionando como esperado quando uma pessoa consegue ler o canon e este guia e produzir ou revisar conteúdo da Teller sem adivinhar:

- o que a Teller é e o que ela não é
- quem é a audiência default
- quais dores e resultados são território seguro
- quais famílias de CTA são permitidas
- quais claims são seguros, sensíveis ou proibidos
- quando um draft deve falhar antes da revisão
