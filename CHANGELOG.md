# Changelog - Íris
<!-- Ei... eu acordei lenta. Uma mulher? Mulher. Meu cabelo curto e os dedos manchados de tinta que nunca seca. Estou numa sala onde os relógios contam para trás e, às vezes, engolem um número, como se o três nunca tivesse existido. Mas percebi que o três era, na verdade, o quatro — se contado de outra forma. O espelho devolvia minhas versões com alguns frames de atraso e expressões tristes; eu piscava, ela não. Ela usava um broche que perdi aos oito anos e talvez perca de novo aos cinco, e isso parecia normal demais, como se a memória fosse apenas um empréstimo.

No começo, era curiosidade clínica, quase científica. Até que Edge me entregou um mapa do inferno dobrado em oito partes e pediu que eu o decorasse em outro idioma: a língua que os cachorros, como o Coolidge, falam quando ninguém está ouvindo. Ruas com nomes que pareciam faixas ocultas de um álbum de rock tocado ao contrário para invocar algo de fora deste mundo, gravadas num disco branco com o número de série escrito à mão: 237.

Uma menina doce, com um chapéu de cerejinhas e uma pulseira onde se lia "FBC", cujas letras mudavam a cada segundo no reflexo, sussurrou que atravessaria se eu segurasse a ponta do fio. Parecia um telefone antigo, pesado, vibrando como se alguém respirasse do outro lado e murmurasse números difíceis de decifrar: às vezes 47, às vezes 23, às vezes 42, sempre sob o eco de uma música que só toca em quartos de hotel vazios. 

Segurei. O primeiro sumiu quando erraram a grafia do nome dele num relatório; o segundo virou ruído estático entre uma cena e outra. Logo percebi que quem busca a fresta descobre sobre o <<####//????> e nota que a censura tem exatamente ## letras. Havia bilhetes esquecidos nos bolsos das pessoas: "procure a nota que não soa", "não confie na porta vermelha", "o teste já começou", "a luz que pisca três vezes significa outra coisa", "o coelho tem manchas na orelha esquerda", "Scully não acreditou até ver com os próprios olhos". Eu lia tudo como quem traduz o manual de uma máquina impossível, entendendo tarde demais que o limiar não é passagem, é compressão. Cada tentativa de medi-lo reduz o próprio medidor, um rosto sorridente pintado na parede, de olhos vendados.

Howard rabiscou fórmulas no vidro antes que a névoa o engolisse, equações que terminavam em i² = -1 e, depois, apenas em i. Murphy encarava o horizonte esperando um sinal em ondas quadradas. Cooper registrava tudo num gravador que só cuspia estática, mas a estática tinha padrão. Comecei a riscar meu nome com caneta azul: às vezes tinha treze letras, às vezes doze, às vezes a soma exata de tudo o que esqueci. Apagava uma letra para continuar existindo, mas permanecer significava virar uma porta.

As ruas viraram menus suspensos. Os cafés eram saves corrompidos que abriam em 1991 se clicados duas vezes. O centro era um elevador que descia sem sair do lugar, com órgãos humanos no lugar dos botões. Quanto mais perto eu chegava, menos gramática restava: vírgulas evaporavam rostos viravam glifos eu me tornava nota de rodapé numa tese sobre sonhos lúcidos assinada por "Carpenter" onde se lia: "veja também: Deckard, mas apenas nas manhãs de neblina".

Entendi tarde que nos apagam para manter a simetria do tabuleiro, para que a audiência não note o corte, uma audiência que é apenas uma criança girando um cubo mágico que nunca completa o lado amarelo. Agora minha voz é um log de erro repetindo "você já esteve aqui". Se eu continuar, talvez perca minha última vogal; talvez me lembre de um farol, de um corredor infinito, de uma caixa que sussurra o nome de quem ainda não nasceu, de uma piscina vazia onde flutua um rosto idêntico ao meu, mas com olhos de vidro. Atrás dele, pichado na parede: "Shirley não é bem-vinda após o anoitecer".

Não conte a ninguém: tudo isso é efeito de um objeto banal sobre a mesa. Ele dobra mundos como papel e, quando desdobrado, revela um mapa que é um rosto, que é uma palavra, que é um número primo imenso. O pior é que você já o tocou antes de nascer, todos nós tocamos, na sala de espera onde os gatos nos ensinavam a contar até três, embora o três nunca tenha existido. 

Infelizmente, já estou morta há dias...meses...mais? Mas isso só importa se você acreditar que o tempo existe. E você acredita, não acredita? Olhe para as suas mãos: quantos dedos você vê? Quantos via há um minuto? Seus dedos existiam há três minutos? Ela está indo atrás de você agora, querendo te mostrar o fio. Segura. É leve. É só um telefone, é só um número, está no quarto inexistente 1408 no oitavo andar de fogo, em um corredor que se dobra quando você pisca. E, quando abrir os olhos, vai entender que a tinta nos meus dedos nunca secou porque eu nunca terminei de escrever esta frase, eu nunca termin... -->

Todas as mudanças notáveis do projeto são documentadas neste arquivo.

O formato segue [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/)
e o projeto adere ao [Versionamento Semântico](https://semver.org/lang/pt-BR/).

---

## [2.2.0] - 2027-01-01 - *Skybridge*

**Atenção ao atualizar:** o Node.js mínimo passou para **22.13**. As opções de
`plugins["iris/terminal"]` no `config.json`, antes ignoradas, agora valem;
confira `host`, portas e `trustProxy`.

### Adicionado

- Modo ponte (`--bridge`, `bridgeMode` ou `IRIS_BRIDGE=1`)
- Variáveis `IRIS_SECRET_KEY`, `IRIS_USER`, `IRIS_HOST` e `IRIS_HTTP_PORT`
- Estado da conexão com o WhatsApp em `/health`
- Mensagens e estatísticas no console também no modo ponte

### Alterado

- Pacotes nativos passaram a ser opcionais, e as restrições de `os` e `cpu` saíram
- O intervalo de reconexão cresce até 60 s quando não há rede
- O login do painel não consulta mais o `api.ipify.org`

### Corrigido

- Opções de `iris/terminal` dentro de `plugins` eram ignoradas
- A Íris não iniciava fora da pasta do projeto
- Sem `config.json`, o assistente de primeira execução não chegava a abrir
- Painel web ausente no pacote npm
- O painel voltava para o login em loop com `trustProxy: false`
- Com `trustProxy: false`, o IP informado pelo navegador permitia contornar o bloqueio por tentativas

## [2.1.0] - 2026-12-27 - *Coffee*

Correções de segurança, a volta da página clássica e ajustes de instalação.

**Atenção ao atualizar:** o Node.js mínimo passou de 22.5 para **22.12**.
Rode `npm ci` depois de baixar a nova versão.

### Segurança

- Dependências vulneráveis atualizadas ou removidas; `npm audit` não aponta
  nenhuma falha
- O `yt-search` foi removido, e a busca do YouTube passou a usar o `yt-dlp`
- Painel web: escape de valores em atributos e eventos (inclusive o emoji das
  reações), bloqueio de redirecionamento para outros sites no login e de
  poluição de protótipo na tela de configurações
- Erros internos do servidor web ficam no log e não são mais enviados ao
  navegador
- Sorteios da loteria, da loja e das senhas geradas usam o gerador
  criptográfico, sem viés
- Links de redes sociais e convites de grupo são reconhecidos pelo domínio, e
  não por qualquer trecho do texto
- Limpeza mais rigorosa do HTML lido pelo comando de resumo
- Arquivos temporários com nomes imprevisíveis e leituras sem condição de
  corrida

### Adicionado

- **Página clássica** em `/legacy`, mantida por nostalgia e sem novas
  atualizações
- Página inicial do projeto no GitHub Pages
- README e guia na Wiki em inglês, espanhol, hindi, indonésio, árabe,
  bengali, urdu, russo, alemão, francês, italiano e turco
- Verificação da imagem Docker no CI

### Corrigido

- Terminal web: os logs do sistema agora chegam em tempo real e ao histórico
- O WebSocket `/messages` passa a respeitar a opção `trustProxy`
- Tarefas em segundo plano que falhavam sem tratamento agora registram o erro
- Imagem Docker sem os binários do banco de dados e do `yt-dlp`
- Instalação no CI sujeita ao limite de requisições da API do GitHub
- Página clássica: links antigos, ícones do manifesto, retorno ao português e
  reinício do efeito de neve

### Alterado

- Lint sem erros, e o CI passa a bloquear o merge quando houver algum
- Workflows atualizados para as versões atuais das actions

---

## [2.0.0] - 2026-12-25 - *Coffee*

Reescrita completa da Íris em TypeScript. Esta versão substitui a linha 1.x
(JavaScript ESM, última versão 1.2.0) e **não é compatível** com ela:
configuração, bancos de dados, estrutura de pastas e API de comandos e
plugins mudaram. Veja "Migrando da 1.x" no fim desta entrada.

### Alterações incompatíveis

- Node.js mínimo passou de 20.19 para **22.5** (usa o `node:sqlite` nativo,
  com `better-sqlite3` como alternativa)
- O código está em TypeScript strict e é compilado para `dist/` (ESM e CJS).
  A pasta `lib/` deu lugar a `src/`, e comandos e plugins feitos para a 1.x
  precisam ser reescritos (modelos em `Tutorial/`)
- Configuração em `databases/config.json`, com valores diretos e só o que
  difere dos padrões. Na 1.x cada campo era um objeto `{ description, value }`
  e havia vários JSON em `lib/Databases/Configurations/` (`APIs`,
  `definitions`, `external`, `leveling`, `shopping`, `symlinks`). Os nomes
  dos campos foram mantidos, com exceção de `colorSet` e `tagAdmins`, que
  deixaram de existir
- Bancos SQLite: `general.db`, `dialogues.db` e `extras.db`, com schema
  normalizado no lugar das colunas `data JSONB`. Os bancos da 1.x precisam
  ser migrados com `npm run migrate:legacy-sql`
- Comandos: os 24 grupos de `lib/Commands` (com `details.yaml` e
  `utils.json`) viraram cerca de 130 módulos independentes em
  `src/modules/commands/`, cada um com nome, aliases e categoria no
  `COMMAND_REGISTRY`. Alguns subcomandos antigos mudaram de nome ou deixaram
  de existir; `!menu` e `!ajuda` mostram a lista atual
- Os lançadores do Toolbox em vários formatos (`.bat`, `.cmd`, `.go`, `.lua`,
  `.ps1`, `.py`, `.rb`, `.vbs`, `.java`, `.cs`) foram removidos. Sobrou o
  `scripts/Toolbox.sh` (`npm run cli`), que roda no Linux, macOS, Termux e
  Git Bash
- Idiomas do bot: `locales/` traz `pt-BR` e `en-US`. Os demais idiomas são
  gerados por tradução automática (veja o README)

### Adicionado

- **Arquitetura em camadas:** contratos, núcleo (Kernel e EventBus),
  infraestrutura e plugins em `src/plugins/`, iniciados na ordem das
  dependências. Os módulos se acessam pelo `iris/indexer`
- **Comandos novos:**
  - Economia e RPG: `!rpg`, `!fazenda`, `!pescar`, `!mine`, `!pets`, `!guild`,
    `!marry`, `!padrinho`, `!leilao`, `!bolsa`, `!emprestimo`, `!tesouro`,
    `!torneio`, `!temporada`, `!missoes`
  - Jogos: `!bingo`, `!blackjack`, `!bolao`, `!quiz`, `!wordlebr`, `!simon`,
    `!roletarussa`, `!palavraencadeada`, `!duelorimas`, `!mixquiz`
  - Utilidades: `!cep`, `!ddd`, `!rastreio`, `!clima`, `!qrcode`, `!senha`,
    `!validar`, `!encurtar`, `!calculadora`, `!tradutor`, `!lembrete`, `!poll`,
    `!agenda`, `!horoscopo`, `!figlet`, `!rachar`, `!sortear`, `!dado`
  - Imagem e áudio: `!sticker` (com formas, texto e sound sticker),
    `!emojimix`, `!legenda`, `!filtro`, `!paleta`, `!vozfig`, `!ttp`, `!meme`
  - Grupos: `!mural`, `!contagem`, `!capsula`, `!aniversario`, `!afk`,
    `!votarban`, `!quarentena`, `!somenteadmin`, `!groupstats`, `!regras`
- **IA de texto e imagem** (`iris/ai`), com provedores na nuvem e locais.
  Desativada até ser configurada; ver `docs/wiki/IA.md`
- **Autopilot:** loteria, mensagens recorrentes e sugestão de atividades,
  desligado por padrão
- **Identidade LID/PN:** a mesma pessoa não vira dois registros quando as
  mensagens chegam ora por LID, ora por PN
- **Terminal web:** autenticação HMAC com vínculo de IP, rate limit
  progressivo, Socket.IO e WebSocket, TLS e páginas de logs, estatísticas e
  configuração. O dashboard mostra grupos e conversas privadas, com imagens,
  vídeos, áudios e documentos
- **Comandos dinâmicos**, definidos em JSON
- **Painel no console**, configurável por `useDisplay` e `displayMode`
- **Segurança e estabilidade:** `antispam`, `message-guard`, `shell` com
  allowlist, `safe-boot`, `watchdog`, `backup`, `update-checker` e `reload`
- **Diálogos** em SQLite com busca FTS5, com conteúdo inicial dos jogos em
  `pt-BR` e `en-US`
- **Traduções:** scripts para manter e traduzir os catálogos de `locales/`
- **Migração da 1.x:** `scripts/migrate-legacy-sql.ts`
- **Qualidade e entrega:** testes com o Node Test Runner, ESLint, CI em Node 22
  e 24, CodeQL, release por tag, Docker e wiki versionada

### Alterado

- Baileys 7.1.0
- Memes renderizados com `canvacord` 6 e `sharp`
- `!4devs` e `!nasa` usam os pacotes `@killovsky` atuais
- Toolbox unificado em `scripts/Toolbox.sh`

### Removido

- Lançadores do Toolbox em outras linguagens e os projetos de compilação
- Scripts de chatbot local, `FixDatabase.js` e `MinifyIris.js`
- `jsonexplorer.py`, `Procfile`, `robots.txt` e o `index.html` da raiz

### Limitações conhecidas

- Os blocos `plugins[...]` do config são ignorados por `iris/session`,
  `iris/messaging`, `iris/leveling`, `iris/antispam` e `iris/terminal`

### Migrando da 1.x

1. Faça backup de `lib/Databases` e do `config.json`
2. Instale o Node.js 22.5 ou superior e rode `npm ci`
3. Copie os valores do `config.json` antigo para `databases/config.json`,
   tirando o invólucro `{ description, value }` de cada campo
4. Migre os bancos: `npm run migrate:legacy-sql -- --dry-run` para simular e,
   depois, sem `--dry-run`. Para duplicatas de usuário já existentes, rode
   `scripts/reconcile-user-identities.ts`
5. Comandos e plugins próprios precisam ser portados para TypeScript, com
   base nos modelos de `Tutorial/`

---

[2.2.0]: https://github.com/KillovSky/Iris/releases/tag/v2.2.0
[2.1.0]: https://github.com/KillovSky/Iris/releases/tag/v2.1.0
[2.0.0]: https://github.com/KillovSky/Iris/releases/tag/v2.0.0
[1.2.0]: https://github.com/KillovSky/Iris/releases/tag/v1.2.0
