# Comandos Disponíveis

> Lista dos comandos incluídos na Íris Core 2.0.0 *Coffee*. Os exemplos usam o prefixo `!`, que é o do `databases/config.json` fornecido; ele pode ser trocado em `prefixes`.

A tabela é gerada a partir do `COMMAND_REGISTRY` (`src/modules/commands/registry/`). Cada linha é um comando, com o nome principal e seus aliases. Para ver as opções de um comando no chat, use `!ajuda <comando>`; `!menu` lista tudo por categoria.

## Sumário

- [Sistema](#sistema) (1)
- [Utilitários](#utilitários) (27)
- [Ferramentas](#ferramentas) (7)
- [Mídia](#mídia) (8)
- [Diversão](#diversão) (21)
- [Jogos](#jogos) (27)
- [Social](#social) (12)
- [Chat & IA](#chat--ia) (1)
- [Economia](#economia) (12)
- [Nível & XP](#nível--xp) (2)
- [Moderação](#moderação) (16)
- [Administração](#administração) (1)
- [Dono](#dono) (1)

## Sistema

| Comando | Aliases | O que faz |
|---------|---------|-----------|
| `!default` | - | Comando padrão (fallback) - menu dinâmico e sugestão fuzzy de comandos |

## Utilitários

| Comando | Aliases | O que faz |
|---------|---------|-----------|
| `!4devs` | `devs`, `fakedata`, `cpf`, `cnpj`, `dados` | Geração de dados fictícios brasileiros para fins de desenvolvimento e testes |
| `!afk` | `ausente`, `away`, `ocupado` | Sistema AFK (Away From Keyboard) para grupos WhatsApp |
| `!ajuda` | `help`, `menu`, `comandos`, `commands`, `start` | Menu de ajuda interativo e paginado da Íris |
| `!ata` | `atadereuniao` | assistente de reunião |
| `!brainstorm` | `chuvadeideias` | assistente de brainstorm |
| `!cep` | `postal`, `endereco`, `endereço`, `zipcode`, `viacep` | Consulta de CEP brasileiro via ViaCEP (sem API key) |
| `!checarlink` | `verificarlink`, `linksuspeito` | verificador heurístico de link suspeito |
| `!contagem` | `countdown`, `regressiva` | contagem regressiva de evento, visível a qualquer momento |
| `!conversor` | `converter`, `unidade`, `convunidade`, `unitconvert` | conversor de unidades genérico |
| `!cooldown` | `cd`, `cooldowns` | Visualiza e gerencia os cooldowns REAIS de comandos/mídia do usuário atual |
| `!ddd` | `codigoregiao`, `dddbr`, `codigo`, `codigoarea`, `areacode`, `telefone` | Consulta DDD brasileiro - descobre de qual estado/cidade é um número |
| `!debate` | `prosecontras` | gerador de ângulos de debate equilibrados |
| `!encurtar` | `encurta`, `tinyurl`, `shorturl`, `short`, `url` | Encurta URLs via TinyURL (sem API key necessária) |
| `!feedback` | `sugestao`, `bug`, `report`, `contato`, `sugestão` | Envio de feedback / sugestão / bug-report ao dono do bot |
| `!fitness` | `imc`, `kcal`, `fitlife`, `health_calc`, `corpo`, `bmi` | Calculadora de saúde pessoal - porta fiel do legado `Commands/Health/index.js` |
| `!groupstats` | `estatisticasgrupo`, `painelgrupo` | painel de atividade do grupo |
| `!id` | `jid`, `myjid`, `meujid`, `whoami`, `quemeu` | Mostra o JID (identificador interno do WhatsApp) do usuário, grupo ou mencionado |
| `!lembrete` | `lembrar`, `remind`, `reminder`, `alarme`, `alarm`, `timer` | Lembretes com parsing inteligente de tempo - inclui horas e minutos do dia |
| `!modosimples` | `simplemode`, `textosimples` | modo texto simplificado, preferência pessoal |
| `!moeda` | `cambio`, `câmbio`, `currency`, `exchange`, `cotacao`, `cotação` | Conversor de moedas usando a API pública do AwesomeAPI / Open Exchange |
| `!ping` | `latency`, `pong`, `latencia`, `status`, `info`, `sistema`, `bot` ... | Diagnóstico unificado da Íris - substitui ping, status, health e info |
| `!rachar` | `splitbill`, `dividir` | Divide uma conta em centavos exatos, entre mencionados ou por `-pessoas n`, com `-gorjeta %` e `-semeu` |
| `!rastreio` | `trackorder`, `rastrear` | identifica a transportadora pelo formato do código |
| `!resumo` | `resume`, `resumir`, `summarize`, `summary`, `tldr`, `tl;dr`, `sintetizar` ... | Resume um texto longo de forma legível - sem IA externa |
| `!tabela` | `table`, `tabular`, `csv`, `formatar`, `grid`, `lista` | Formata texto como tabela ASCII ou lista organizada |
| `!trend` | `trends`, `trendings`, `twitter`, `x`, `viral` | Trends do X (Twitter) em tempo real por país/região |
| `!yt` | `youtube`, `play`, `video`, `mp3`, `mp4`, `download`, `dl`, `tiktok`, `insta`, `reels` | Busca e download do YouTube e redes sociais; `!play 2` ou `-n 2` escolhe um item da lista; link do YouTube sem flag mostra as informações |

## Ferramentas

| Comando | Aliases | O que faz |
|---------|---------|-----------|
| `!calc` | `calculadora`, `calcular`, `math`, `matematica`, `conta`, `=` | Calculadora científica segura via parser de expressões sem eval() |
| `!clima` | `tempo`, `weather`, `previsao`, `previsão` | Previsão do tempo via Open-Meteo (API pública, sem chave) |
| `!idioma` | `language`, `lang`, `meuidioma` | tradução pessoal das respostas da Íris |
| `!paleta` | `palette`, `cores`, `colors`, `harmonia` | Extrai as cores de uma imagem ou gera paletas harmônicas a partir de uma cor |
| `!senha` | `password`, `gerarsenha`, `pwgen` | Gerador de senhas aleatórias seguras |
| `!trad` | `tradutor`, `traduzir`, `translate`, `tr`, `traduz`, `traducao`, `tradução` | Tradução inteligente via Google Translate público (sem API key) |
| `!validar` | `validarcpf`, `validarcnpj`, `checkcpf`, `checkcnpj` | Valida CPF e CNPJ brasileiros pelo algoritmo oficial de dígitos |

## Mídia

| Comando | Aliases | O que faz |
|---------|---------|-----------|
| `!audio` | `som`, `voz`, `efeito`, `fine`, `fat`, `nightcore`, `slow` ... | Edição de áudio com FFmpeg |
| `!convert` | `toimg`, `tovideo`, `toaudio`, `topng`, `tomp4`, `togif`, `toptt` | Converte stickers e mídias entre formatos (sticker animado vira MP4/GIF) |
| `!img` | `imagem`, `image`, `foto`, `search`, `buscar` | Busca e envia imagens da web via @killovsky/gimages |
| `!qrcode` | `qr`, `qr-code`, `gerarqr`, `qrgen` | Gera QR Code (local) de texto, link, número, Wi-Fi, contato, Pix, WhatsApp, e-mail e telefone |
| `!sticker` | `s`, `stiker`, `figurinha`, `fig`, `rename` | Criação de stickers WhatsApp - imagem, vídeo e GIF, com formas, legenda, velocidade, metadados e sound sticker (`-saudio`) |
| `!telegraph` | `tgh`, `upload`, `hostimg`, `imghost` | Faz upload de imagens/GIFs/vídeos para o Telegraph e retorna link público |
| `!ttp` | `attp`, `text2pic`, `texto`, `textopic` | Sticker (ou PNG) de texto com ajuste automático de tamanho; `!attp` e `-anim rainbow\|blink\|pulse\|shake` geram sticker animado |
| `!tts` | `falar`, `speak`, `say`, `gtts` | Text-to-Speech via @killovsky/gtts |

## Diversão

| Comando | Aliases | O que faz |
|---------|---------|-----------|
| `!meme` | `instapost`, `shipimg`, `tweet`, `petpet`, `gay`, `kiss`, `triggered`, `wasted`, `jail`, `wanted`, `sepia`, `blur`, `drake`... | Gerador de memes com canvafy, canvacord, sharp e modelos prontos. Veja a lista completa com `!meme help` |
| `!anime` | `mal`, `myanimelist`, `animes` | Busca animes aleatórios no MyAnimeList |
| `!contar` | `count`, `counter`, `contador`, `wordcount`, `wc`, `chars`, `palavras` | Conta palavras, caracteres, linhas e ocorrências em um texto |
| `!curiosidade` | `curiosidades`, `sabia`, `fato`, `fact` | Fatos curiosos e trivia aleatória em várias categorias, com banco |
| `!dado` | `dice`, `rolar`, `roll`, `d20`, `d6`, `d8`, `d4` ... | Dados de RPG: `2d6+3`, `4d6kh3`, `2d8+1d4`, `adv`/`dis`, repetição `3x` e destaque de crítico |
| `!emojimix` | `misturar`, `emojikitchen`, `kitchen`, `fusao`, `fusão` | Mistura dois emojis com o Emoji Kitchen e envia como sticker |
| `!figlet` | `ascii`, `artetexto`, `asciifont` | Arte ASCII de texto com estilo de bloco |
| `!filtro` | `filtros`, `filter`, `fx`, `efeitofoto` | Aplica efeitos criativos (glitch, ascii, neon, vhs, polaroid...) em imagens |
| `!games` | `jogos`, `casino`, `flip`, `roleta`, `slot`, `cassino`, `spin` ... | Casino completo da Íris com prisão, apostas escalonadas, jokenpô, dados, |
| `!horoscopo` | `horóscopo`, `signo`, `zodiac`, `zodiaco`, `astro`, `aries`, `áries` ... | Horóscopo diário com previsões carregadas do banco de diálogos |
| `!legenda` | `legendar`, `caption`, `memetext`, `impact` | Coloca legenda no estilo meme em imagem, sticker, GIF ou vídeo |
| `!marry` | `casar`, `casamento`, `divorce`, `divorcio`, `couples`, `casais`, `accept` ... | Sistema de casamento para grupos WhatsApp |
| `!nasa` | `apod`, `space`, `cosmos`, `astronomia` | Astronomy Picture of the Day (APOD) da NASA |
| `!nomes` | `namegen`, `gerarnome` | gerador de nomes |
| `!piada` | `piadas`, `joke`, `jokes`, `humor`, `piadinha`, `cantada`, `piropo` ... | Piadas, cantadas, elogios e xingamentos engraçados |
| `!random` | `rand`, `aleatorio`, `aleatório` | canivete suíço de aleatoriedade da Íris |
| `!react` | `reacao`, `reação`, `emoji`, `reagir`, `emote` | Reage a mensagens com emojis - individual ou aleatório |
| `!roletadesafio` | `desafioaleatorio` | sorteia um desafio leve |
| `!ship` | `shippar`, `shipp`, `casal`, `amor`, `compatibilidade`, `match`, `love` | Calcula a "compatibilidade" entre dois usuários de forma divertida |
| `!sortear` | `sorteia`, `pick`, `escolher` | Sorteia membros ou itens (vírgula separa itens com várias palavras); `-n`, `-ordem` e `-times` |
| `!vozfig` | `figfalada`, `stickervoz`, `talksticker`, `vozsticker` | Figurinha com o texto escrito e a voz dele, como sound sticker |

## Jogos

| Comando | Aliases | O que faz |
|---------|---------|-----------|
| `!bingo` | - | bingo de números entre membros do grupo |
| `!blackjack` | `bj`, `21` | Blackjack completo com apostas em coins, divisão de aces (1 ou 11), |
| `!bolsa` | `stocks`, `acoes`, `ações` | Bolsa de valores fictícia - preços flutuam sozinhos (bucket de 15min, |
| `!chess` | `xadrez` | Xadrez completo contra a Íris (10 níveis, até 3 s por jogada) ou PvP; SAN/UCI, `-draw`/`-accept` e empates automáticos |
| `!duelorimas` | `batalharimas`, `rapbattle` | batalha de rimas entre dois membros |
| `!emojicharadas` | `emojiquiz`, `charadaemoji` | charadas de emoji |
| `!fazenda` | `farm`, `plantar` | Fazenda - plante, regue (opcional) e colha. `FARM_PLOT_COUNT` canteiros |
| `!forca` | `hangman`, `adivinhar` | Jogo da Forca com palavras carregadas do banco de diálogos |
| `!jokenpo` | `pedra`, `papel`, `tesoura`, `rps`, `jokenpô`, `janken`, `scissors` | Pedra, papel e tesoura contra o bot |
| `!missoes` | `missao`, `missions`, `diarias` | Missões diárias - 3 objetivos sorteados por dia, ligados a ações reais |
| `!mix` | `palavramix`, `wordmix`, `scramble`, `embaralhar`, `guess`, `advinha`, `inverse` ... | Jogo de palavras completo com resposta sem prefixo |
| `!mixquiz` | `quizmix`, `qualmix`, `adivinhamix` | Jogo: descubra os dois emojis que formam a mistura do Emoji Kitchen |
| `!palavraencadeada` | `wordchain`, `encadeada` | jogo de palavras encadeadas |
| `!pescar` | `fish`, `pesca`, `fishing` | Pesca - lance rápido, sem sessão de espera (diferente de `!mine`) |
| `!pet` | `pets`, `bichinho`, `bicho` | Bichinhos de estimação - sistema novo e 100% independente da loja |
| `!quiz` | `trivia`, `pergunta`, `vof` | Quiz Verdadeiro/Falso em tempo real para grupos |
| `!roletarussa` | `roletadaeliminacao` | jogo de eliminação por sorte entre participantes |
| `!rpg` | `aventura` | RPG de combate por turnos - conceito e sistema de atributos portados do |
| `!simon` | `simondiz`, `memoria` | jogo de memória "Simon diz" com emojis |
| `!speedrunmath` | `mathrace`, `contarapida` | corrida de matemática |
| `!temporada` | `season`, `temporadas` | Temporadas - ranking mensal cumulativo (pontuação = coins ganhos em |
| `!tesouro` | `treasure`, `cacaotesouro`, `cavar` | Caça ao tesouro em grupo - jogo coletivo rápido, "primeiro a acertar |
| `!tictactoe` | `velha`, `jogodavelha`, `ttt` | Jogo da velha PvP e vs IA com minimax perfeito |
| `!torneio` | `tournament`, `campeonato` | Torneio em bracket (mata-mata) entre pets. Estado em |
| `!trabalhar` | `trabalho`, `work`, `job`, `emprego` | Empregos/trabalhos passivos - grind alternativo ao `!mine`, |
| `!verdadeoudesafio` | `vod`, `verdade`, `desafio`, `truth`, `dare`, `truthordare` | Verdade ou Desafio para animar o grupo |
| `!wordlebr` | `wordle-br`, `termobr` | clone do Wordle em português |

## Social

| Comando | Aliases | O que faz |
|---------|---------|-----------|
| `!agenda` | `calendariogrupo`, `calendario` | calendário de eventos compartilhado do grupo |
| `!aniversario` | `aniversário`, `birthday`, `bday`, `niver` | Gerenciamento de aniversários do grupo |
| `!aniversariogrupo` | `grupobday`, `fundacao` | data de fundação do grupo, celebrada anualmente |
| `!capsula` | `cápsula`, `timecapsule` | mensagem selada até uma data futura |
| `!compras` | `shoppinglist`, `listadecompras` | lista de compras/tarefas compartilhada do grupo |
| `!confissao` | `confissão`, `confession` | posta anonimamente no grupo |
| `!kudos` | `parabenizar`, `famadogrupo` | quadro de elogios / mural da fama do grupo |
| `!mural` | `quadro-de-avisos`, `pin` | quadro de avisos fixo do grupo |
| `!padrinho` | `madrinha`, `mentor` | sistema de padrinho/madrinha pra novatos |
| `!perfil` | `profile`, `card`, `cartao`, `cartão` | Cartão de perfil completo (leveling, economia, mineração, casamento); `-img` gera o cartão em imagem com a foto |
| `!rep` | `reputacao`, `karma` | reputação/karma entre membros |
| `!whois` | `quem`, `queme`, `ip`, `dns`, `nslookup`, `ipinfo`, `geoip` ... | Ferramentas de rede - adaptado da Íris ESM legada |

## Chat & IA

| Comando | Aliases | O que faz |
|---------|---------|-----------|
| `!chat` | `conversa`, `ia`, `gpt`, `ai`, `simsimi`, `cleverbot`, `imagine` | `!ia` conversa com IA (memória, visão e vários provedores, nuvem ou local), `!imagine` gera imagens, além dos modos local, Cleverbot, SimSimi e TTS. Veja [IA](IA) |

## Economia

| Comando | Aliases | O que faz |
|---------|---------|-----------|
| `!banco` | `bank`, `cofre`, `vault`, `depositar`, `deposit`, `sacar`, `withdraw` | Painel de "Banco" - cofre seguro, protegido de `!steal`/`!roubar` |
| `!bolao` | `bolão`, `pool` | bolão fictício entre membros do grupo, com coins |
| `!daily` | `diario`, `dailyreward`, `diário`, `reward`, `recompensa`, `login`, `check-in` ... | Recompensa diária - coins, XP e materiais por login |
| `!eco` | `economia`, `wallet`, `carteira`, `saldo`, `balance`, `pagar`, `pay` ... | Painel de "Conta" do usuário - o saldo ATIVO e NÃO SEGURO: coins soltos e |
| `!emprestimo` | `loan`, `emprestar` | Empréstimos - pega coins emprestado do "banco" do bot, |
| `!giveaway` | `sorteio`, `raffle`, `giveway` | Sistema de sorteios com tickets ponderados e persistência em DB |
| `!guild` | `guilda`, `guildas`, `clan` | Sistema de guildas - comunidades globais (não por grupo) com um `type` |
| `!leilao` | `leilão`, `auction` | leilão fictício entre membros do grupo, com coins |
| `!mine` | `minerar`, `mining` | Mineração |
| `!moldura` | `setframe` | moldura customizável no perfil |
| `!shop` | `shopping`, `loja`, `store`, `buy`, `comprar`, `sell`, `vender` ... | Loja da Íris - catálogo, compra, venda, inventário e conversão de materiais |
| `!titulo` | `título`, `settitle` | título customizável no perfil |

## Nível & XP

| Comando | Aliases | O que faz |
|---------|---------|-----------|
| `!conquistas` | `achievements`, `medalhas` | sistema de conquistas |
| `!rank` | `ranking`, `score`, `placar`, `lvl`, `xp` | Ranking completo da Íris - supera o legado Ranking/index.js em todos os aspectos |

## Moderação

| Comando | Aliases | O que faz |
|---------|---------|-----------|
| `!agendarmsg` | `mensagemrecorrente`, `lembreterecorrente` | mensagens automáticas recorrentes |
| `!antilink` | `anti-link`, `nolink`, `semlink` | Gerenciamento do antilink por grupo |
| `!autopilot` | `automatico` | painel de opt-in das features automáticas da Íris |
| `!backup` | `backupgrupo` | backup e restauração de configurações do grupo |
| `!del` | `deletar`, `apagar`, `delete`, `rmsg` | Apaga mensagens |
| `!everyone` | `all`, `todos` | Menciona todos os membros do grupo com controle avançado de anti-abuse |
| `!handlers` | `config`, `cfg`, `settings`, `setup`, `group`, `configurar`, `configuracao` ... | Painel unificado de configuração e eventos de grupo |
| `!manager` | `promote`, `admin`, `demote`, `deadmin`, `kick`, `remove`, `ban` ... | Gerenciamento avançado de grupos WhatsApp |
| `!mute` | `mutar`, `silenciar`, `unmute`, `desmutar`, `dessilenciar` | Silencia e desmuta um usuário no grupo (restringe mensagens) |
| `!naoperturbe` | `dnd`, `silencioautomatico` | modo "não perturbe" agendado por horário |
| `!nsfw` | `adulto`, `adult` | Ativa ou desativa conteúdo adulto (NSFW) no grupo |
| `!poll` | `votacao`, `eleicao`, `urna`, `enquete`, `votar` | Sistema de votação interativo para grupos WhatsApp |
| `!quarentena` | `quarantine` | configura a quarentena de novos membros |
| `!regras` | `regra`, `rules`, `rule`, `normas` | Gerenciamento de regras do grupo |
| `!somenteadmin` | `onlyadmin`, `modoanuncio` | modo "só admin fala" temporário |
| `!votarban` | `votekick`, `banirvotacao` | democracia de grupo |

## Administração

| Comando | Aliases | O que faz |
|---------|---------|-----------|
| `!avisar` | `aviso`, `broadcast`, `anuncio`, `anúncio`, `announce` | Broadcast de mensagem do owner para todos os grupos conectados |

## Dono

| Comando | Aliases | O que faz |
|---------|---------|-----------|
| `!cheat` | `cheats`, `hack`, `godmode`, `setxp`, `setlevel`, `give` | Manipulação de stats de usuários - exclusivo para owners |

## Comandos Dinâmicos

Além dos comandos acima, é possível criar comandos de resposta fixa, sem código, no arquivo `databases/dynamic-commands.json`:

```json
[
  {
    "command": "oi",
    "aliases": ["olá", "hey"],
    "reply": "Olá, {{user}}!",
    "enabled": true
  }
]
```

O arquivo é relido automaticamente a cada 30 segundos, sem reiniciar o bot. Comandos internos têm prioridade sobre os dinâmicos. Os campos disponíveis (mídia, restrição a administradores e grupos, variáveis) estão em [[Comandos Dinâmicos|Comandos-Dinamicos]].

---

## Criando Seus Próprios Comandos

Quer adicionar funcionalidades? Veja o [[Guia de Desenvolvimento|Desenvolvimento]] para aprender a criar comandos e plugins em TypeScript.

---

> Um comando não funciona como esperado? Veja o [[Troubleshooting|Troubleshooting]] ou abra uma [issue](https://github.com/KillovSky/Iris/issues).
