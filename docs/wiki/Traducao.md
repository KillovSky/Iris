# Tradução (i18n)

> Como manter os catálogos de idioma da Íris e gerar novas traduções.

## Sumário

- [Como funciona](#como-funciona)
- [Requisitos](#requisitos)
- [Fluxo de trabalho](#fluxo-de-trabalho)
- [Opções](#opções)
- [O que o tradutor preserva](#o-que-o-tradutor-preserva)
- [Adicionando um idioma](#adicionando-um-idioma)

---

## Como funciona

Os textos ficam em `locales/<idioma>.json`, como objetos aninhados:

```json
{ "system": { "start": { "success": "Sistema iniciado com sucesso (v{{version}})" } } }
```

O `pt-BR.json` é a **referência**: ele define quais chaves existem e em que
ordem. Os demais arquivos são derivados dele por dois scripts em
`scripts/i18n/`:

| Script | Função |
|--------|--------|
| `sync_locales.py` | Alinha as chaves de cada idioma à referência. Chaves ausentes entram com o texto em português. |
| `translate_locales.py` | Traduz o que está pendente usando o `googletrans`. |

O `I18n.t()` devolve o nome da chave quando ela não existe. Por isso, rode
sempre o `sync` antes de publicar: um texto em português é melhor do que
`command.ping.help` aparecendo no chat.

## Requisitos

- Python 3.10 ou superior
- `pip install -r scripts/i18n/requirements.txt`

## Fluxo de trabalho

```bash
npm run i18n:sync                      # 1. alinha as chaves
npm run i18n:translate -- en-US        # 2. traduz o que falta em en-US
npm run i18n:check                     # 3. confere (falha se algo divergir)
```

Para ver o que seria feito sem gravar nada nem chamar o serviço de tradução:

```bash
npm run i18n:translate -- en-US --dry-run
```

O progresso é salvo a cada lote. Se a execução for interrompida (ou se o
serviço bloquear por excesso de requisições), basta rodar de novo: só as
chaves pendentes são enviadas.

## Opções

### `sync_locales.py`

| Opção | Efeito |
|-------|--------|
| `--dry-run` | Mostra o que mudaria |
| `--check` | Não grava; sai com código 1 se houver divergência |
| `--prune` | Remove chaves que não existem na referência |
| `--source CODIGO` | Usa outro catálogo como referência |

### `translate_locales.py`

| Opção | Efeito |
|-------|--------|
| `LOCALE...` | Idiomas a processar (ex.: `en-US es-ES`). Sem argumentos, todos |
| `--dry-run` | Lista o que seria traduzido, sem chamar o serviço |
| `--force` | Retraduz tudo, inclusive textos escritos à mão |
| `--create-missing` | Cria os idiomas pedidos que ainda não existem |
| `--only PREFIXO` | Só chaves que começam com o prefixo (ex.: `command.ping.`) |
| `--batch-size`, `--delay-batches`, `--delay-files` | Ajustam o ritmo das requisições |
| `--log` | Grava um log detalhado em `translate_*.log` |

Uma chave é traduzida quando:

- não existe no idioma, ou ainda está com o texto em português;
- o texto da referência mudou desde a última tradução;
- os placeholders da tradução diferem dos da referência.

Traduções escritas à mão e que continuam válidas **não** são sobrescritas. O
estado fica em `scripts/i18n/translate_manifest.json`, que deve ser versionado.
Uma cópia dos arquivos alterados é guardada em `scripts/i18n/.backups/`.

## O que o tradutor preserva

Os trechos abaixo não passam pelo serviço de tradução:

- variáveis `{{nome}}` e `{nome}`;
- código entre crases e nomes de comando (`!ping`);
- endereços `http(s)://`.

Depois da tradução, o script confere se as variáveis continuam idênticas às da
referência. Se alguma foi alterada, a tradução é descartada e a chave segue
pendente. Também são corrigidos o espaçamento de marcações do WhatsApp
(`*negrito*`, `_itálico_`, `~riscado~`), siglas e espaços antes de pontuação.

## Adicionando um idioma

```bash
npm run i18n:translate -- es-ES --create-missing
```

Os arquivos seguem o formato BCP 47 (`es-ES`, `pt-PT`, `zh-CN`). Para usar o
idioma, defina `IRIS_LOCALE=es-ES`. Revise o resultado: tradução automática
erra tom e contexto, principalmente em textos com humor.
