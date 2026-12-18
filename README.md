# Football Manager Online · edição de desenvolvimento

Jogo de gestão de clubes para treinadores. O servidor executa a simulação, controla o acesso e grava os dados em SQLite. O navegador exibe os jogos e envia instruções.

## Executar no Windows

Use Node.js 22.13 ou mais recente. Desenvolvimento e testes desta versão usaram Node 24.19.0.

```powershell
Set-Location N:\mm\football-manager-online
npm.cmd ci
npm.cmd start
```

Se as dependências já estiverem instaladas, basta executar o último comando na pasta do jogo. Abra [o FMO local](http://localhost:3000). Para jogar entre duas contas no mesmo computador, use dois perfis de navegador ou uma janela anônima.

Antes de atualizar uma instalação, pare o servidor e copie a pasta data para uma localização segura. A primeira inicialização aplica as migrações ao arquivo data/game.sqlite. Execute apenas uma instância por banco. O jogo foi desenhado para SQLite local. Evite usar um arquivo compartilhado entre servidores.

## Primeiro jogo

1. Crie a conta e o treinador. Funde um clube ou assuma um dos disponíveis.
2. Em **Ver meu time**, selecione uma das sete formações. Use os seletores ou arraste atletas. A bandeira de alerta indica perda de rendimento. Goleiros jogam exclusivamente no gol. Escolha capitão e cobradores. Salve e recarregue a página para conferir.
3. No painel, escolha o plano tático padrão. O servidor também o utiliza em jogos automáticos.
4. Abra **Ligas** para jogar uma rodada pessoal, ou use a **Central de Jogos** para encontrar outro confronto. No detalhe ao vivo, ajuste a pressão e a estratégia ou substitua até cinco jogadores. Quem saiu não pode retornar ao mesmo jogo.
5. Em **Mercado**, faça uma proposta ao clube do atleta. Clubes de origem controlados pela IA respondem imediatamente. Outro treinador pode aceitar, recusar ou negociar, inclusive por titulares sem anúncio. Só a aceitação conclui a transferência. O orçamento protege três folhas salariais, atrasos e renovações próximas. Considere também três salários do reforço ao calcular o limite da oferta.
6. Acompanhe o extrato e invista na estrutura em **Finanças**. Consulte o calendário, a artilharia e o histórico nas áreas correspondentes.

## Regras adotadas

- O mercado combina atletas gerados e 507 registros de 40 clubes das listas das Séries A e B de 2026 fornecida pelo usuário. As listas incluem elencos parciais. Idade, país, posição, OVR, potencial e preço vêm da lista, sem verificação externa. A economia usa ₡1 por €1. Salários, atributos detalhados e medidas físicas são estimativas do jogo. O clube de origem é uma referência da lista e não recebe créditos na economia interna. Uma contratação é exclusiva por banco. Preserve a ordem e o tamanho de game/serie-a-2026.json e game/serie-b-2026.json. Os IDs de 1 a 324 pertencem à Série A e de 325 a 507 à Série B.
- Use Mercado → Origem → Série A 2026 ou Série B 2026 para consultar os jogadores disponíveis. As posições específicas da base são preservadas e mapeadas para GK, DEF, MID e FWD na escalação.
- Os bots da Liga Pessoal fazem ajustes aos 30, 55, 70 e 80 minutos. A IA compara a força do adversário, o placar, a fadiga e as alternativas no banco. Nas ligas online ela auxilia os clubes desconectados. Use Delegar à IA para ativar a assistência em uma partida enquanto estiver conectado e Retomar comando para voltar ao controle. O padrão é restaurado na partida seguinte.
- O motor usa os titulares em campo e os atributos individuais de finalizador, marcador e goleiro. O OVR influencia o resultado sem garantir vitória.
- A Liga Geral usa uma tabela compartilhada. As ligas privadas usam o mesmo sistema de pontos. Os campeonatos online têm divisão única. Cada conta possui também um campeonato pessoal isolado com duas divisões de dez equipes e 18 rodadas. Ligas antigas menores são ampliadas na transição. Os dois melhores da segunda sobem e os dois últimos da primeira descem por padrão.
- Cada vitória vale três pontos. O desempate considera saldo, gols marcados e nome. O histórico preserva classificação e artilharia. Os clubes de IA podem trocar atletas entre si na virada da temporada pessoal.
- A primeira data online é marcada para o dia seguinte e a rodada pessoal para cerca de 36 horas após a criação. É possível antecipar partidas. O agendador processa jogos vencidos com o usuário desconectado enquanto o servidor estiver em execução. Uma equipe já em campo aguarda nova verificação.
- O servidor mantém os lances em memória durante a partida. O placar final, os lances, a escalação final, as estatísticas e os lançamentos são gravados juntos. Se o processo for interrompido, partidas em andamento voltam à agenda na inicialização e recomeçam do zero.
- A moeda é o crédito do jogo. O saldo é compartilhado pelas competições do clube. O salário é cobrado por partida. Um empréstimo dura seis partidas do clube comprador. A renovação manual custa dois salários. No vencimento, o contrato é prorrogado por 18 jogos e custa três salários. Dívidas de folha passam ao próximo jogo. Lesões leves reduzem a força durante a partida e nas duas seguintes.
- As partidas são simuladas pelo mesmo motor nos modos acompanhado e automático. Não há necessidade de permanecer conectado.

## Testes

```powershell
npm.cmd test
```

A suíte usa bancos temporários. Inclui testes de motor, duas contas, permissões, transferências, contratos, empréstimos, reinício, ligas, eventos e temporadas. Um cenário força resultados em banco temporário para validar clubes específicos promovidos e rebaixados. Outro antecipa somente as datas e executa as 180 partidas da temporada pelo motor.

O teste opcional de interface requer Google Chrome e Playwright Core. Pode-se indicar um módulo instalado por meio de FMO_PLAYWRIGHT ou instalá-lo localmente.

```powershell
npm.cmd install --no-save --package-lock=false playwright-core@1.58.2
npm.cmd run test:browser
```

O teste abre um perfil temporário do Chrome sem janela e usa um banco em memória.

## Configuração

| Variável | Uso |
| --- | --- |
| PORT | Porta HTTP, padrão 3000 |
| FMO_BIND | Endereço de escuta. Use 127.0.0.1 para acesso apenas local |
| FMO_DB_PATH | Caminho alternativo do SQLite |
| FMO_PROMOTION_COUNT | Vagas por divisão, de 1 a 5 |
| FMO_INTERVAL_MS | Pausa entre blocos de dois minutos simulados, padrão 850 ms |
| FMO_POLL_MS | Intervalo de consulta do calendário, padrão 30000 ms |
| NODE_ENV | Em production o cookie exige HTTPS |

## Limitações

Esta versão ainda não inclui PostgreSQL, múltiplos servidores coordenados, licenciamento externo de bases esportivas ou imagens de atletas, copas, amistosos, central persistente de notificações nem moderação completa. Os clubes de IA negociam dentro do universo pessoal. O mercado entre contas é separado. Os testes locais não cobrem carga de produção nem recuperação de lances após queda do servidor.
