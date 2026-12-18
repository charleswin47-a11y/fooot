# Validação local do FMO

Ambiente Windows, Node 24.19.0, SQLite integrado, Chrome sem janela e Playwright Core 1.58.2. A execução final de npm.cmd test concluiu dez testes em 48,4 segundos, sem falhas.

- game/duels.test.js compara 10 mil finalizações no alvo por cenário, com a mesma sequência pseudoaleatória. Com todos em OVR 70 houve 2.898 gols. Alterar apenas um atacante para 85 produziu 3.155. Alterar apenas o goleiro adversário para 85 produziu 2.372. São verificações de sensibilidade do motor, sem calibração com estatísticas oficiais.
- O catálogo foi conferido com 324 registros de 20 clubes, sendo 36 goleiros, 114 defensores, 97 meias e 77 atacantes. A integração testa compra sem saldo, exclusividade entre contas e persistência após reiniciar. O Chrome testa o filtro por clube e a busca sem acentos por Matías Viña, compra, substituição, delegação à IA e retomada.
- game/live.test.js e game/match-engine.test.js verificam elenco, formações, compatibilidade, decisões, limite de substituições, atributos e 500 simulações com semente fixa.
- server.test.js usa duas contas, SQLite temporário e Socket.IO. Verifica criação e escolha de clube, escalação, permissões, gols, tabela, repetição de comandos, compra, contraproposta, empréstimo, retorno, reinício e logout. Usa resultados preparados em uma temporada pessoal para verificar a identidade dos clubes promovidos.
- season.test.js antecipa datas de uma temporada independente e processa 180 partidas reais do motor após logout. Verifica a integridade referencial, o arquivo, a nova temporada e três acessos e descensos configurados.
- browser-smoke.mjs exercita cadastro, fundação, campo, arraste, capitão, recarga, mercado, extrato, estrutura e substituição em jogo pessoal. Verifica a largura da página em oito telas a 390 pixels.
- Uma cópia temporária do SQLite local passou por duas inicializações com verificação de integridade, chaves estrangeiras, contagem dos registros originais e onze titulares por clube. O banco original permaneceu fora dos testes de escrita.

O teste de largura não substitui revisão visual em dispositivos físicos. A validação local não mede capacidade de usuários simultâneos em produção.
