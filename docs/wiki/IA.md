# IA: texto e imagens

> Como ligar a conversa com IA (`!ia`) e a geração de imagens (`!imagine`), com
> provedores na nuvem ou rodando na sua própria máquina.

## Sumário

- [Visão geral](#visão-geral)
- [Começo rápido](#começo-rápido)
- [Comandos](#comandos)
- [Provedores de texto](#provedores-de-texto)
- [Provedores de imagem](#provedores-de-imagem)
- [Rodando localmente](#rodando-localmente)
- [Limites e proteção](#limites-e-proteção)
- [Configuração completa](#configuração-completa)
- [Problemas comuns](#problemas-comuns)

---

## Visão geral

O plugin `iris/ai` atende os comandos `!ia`, `!gpt`, `!imagine` e `!chat -gpt`.
Você pode configurar **vários provedores ao mesmo tempo**: se um falhar ou estiver
fora do ar, a Íris tenta o próximo, e pula por 1 minuto o que acabou de falhar.

**Nada fica ativo sem configuração.** Por padrão a IA de texto está desligada
(`allowGPT: false`) e nenhum provedor está configurado, então o bot não envia
nenhuma mensagem de ninguém para fora.

> Atenção à privacidade: com provedores de nuvem, o texto, as imagens enviadas e os
> pedidos de imagem **saem do seu servidor** para a empresa do provedor. Provedores
> locais (Ollama, LM Studio, llama.cpp, A1111, ComfyUI) mantêm tudo na sua rede.

## Começo rápido

Escolha **uma** das opções para o texto.

**Nuvem, com chave por variável de ambiente** (recomendado: a chave não fica no
`config.json`):

```bash
export GROQ_API_KEY="sua-chave"      # ou OPENAI_API_KEY, ANTHROPIC_API_KEY, GEMINI_API_KEY...
```

e no `databases/config.json`:

```json
{ "allowGPT": true }
```

**Local, com Ollama** (sem chave, sem custo, sem sair de casa):

```json
{
  "allowGPT": true,
  "plugins": {
    "iris/ai": {
      "text": { "providers": { "ollama": { "model": "llama3.2" } } }
    }
  }
}
```

Para imagens locais com o Stable Diffusion WebUI (iniciado com `--api`):

```json
{ "plugins": { "iris/ai": { "image": { "providers": { "a1111": {} } } } } }
```

Reinicie a Íris e use `!ia -status` para ver o que foi carregado.

## Comandos

| Comando | O que faz |
|---------|-----------|
| `!ia <texto>` | Conversa com a IA, que lembra do assunto por 30 minutos (também `!gpt`, `!ai`) |
| `!ia <pergunta>` com imagem anexa ou citada | A IA analisa a imagem (precisa de um provedor com visão) |
| `!ia -clear` | Apaga a sua memória de conversa |
| `!ia -status` | Mostra os provedores de texto e de imagem; `⚠️` marca o que falhou há pouco |
| `!imagine <texto>` | Gera uma imagem |
| `!imagine ... -size 512x768` | Tamanho (ou só `768` para quadrado) |
| `!imagine ... -seed 42` | Repete um resultado, em provedores que aceitam seed |
| `!imagine ... -neg feio borrado` | O que a imagem deve evitar |
| `!imagine ... -via a1111` | Usa só esse provedor |
| `!imagine ... -sticker` | Envia como figurinha |
| `!chat -gpt -imagine <ideia>` | A IA escreve o prompt (em inglês) e a imagem é gerada |

As respostas longas são divididas em várias mensagens. Todo comando responde com o
motivo quando algo impede: IA desligada, sem provedor, limite de uso, texto grande
demais, pedido bloqueado ou falha dos provedores.

## Provedores de texto

| Id | Tipo | Chave | Visão | Observação |
|----|------|-------|:-----:|------------|
| `openai` | nuvem | `OPENAI_API_KEY` | sim | |
| `anthropic` | nuvem | `ANTHROPIC_API_KEY` | sim | |
| `gemini` | nuvem | `GEMINI_API_KEY` ou `GOOGLE_API_KEY` | sim | |
| `groq` | nuvem | `GROQ_API_KEY` | não | Tem plano gratuito limitado |
| `openrouter` | nuvem | `OPENROUTER_API_KEY` | não | Acesso a muitos modelos |
| `together` | nuvem | `TOGETHER_API_KEY` | não | |
| `ollama` | local | nenhuma | opcional | Porta 11434 |
| `lmstudio` | local | nenhuma | opcional | Porta 1234 |
| `llamacpp` | local | nenhuma | opcional | `llama-server`, porta 8080 |
| `custom` | local | `IRIS_AI_API_KEY` (opcional) | opcional | Qualquer servidor compatível com a API da OpenAI (vLLM, LocalAI...) |

- Um provedor de **nuvem** entra quando há chave (no bloco ou na variável de ambiente).
- Um provedor **local** entra quando o bloco dele existe em `plugins["iris/ai"].text.providers`.
- Cada bloco aceita `model`, `baseUrl`, `apiKey`, `timeoutMs`, `enabled` e `vision`
  (use `"vision": true` se o seu modelo local aceita imagens, como o LLaVA).
- Os modelos padrão são só um ponto de partida e **podem estar defasados**: defina
  `model` com um nome que exista na sua conta.
- `text.order` (lista de ids) define a ordem do fallback. Sem ela, vale a ordem da tabela.
- Modelos que mostram o raciocínio entre `<think>` e `</think>` (como o DeepSeek-R1)
  têm esse trecho removido da resposta.

## Provedores de imagem

| Id | Tipo | Chave | Observação |
|----|------|-------|------------|
| `a1111` | local | nenhuma | Stable Diffusion WebUI (AUTOMATIC1111), Forge, SD.Next. Inicie com `--api` |
| `comfyui` | local | nenhuma | Precisa de um workflow salvo no **formato de API** (veja abaixo) |
| `openai` | nuvem | `OPENAI_API_KEY` | `model` padrão `gpt-image-1` |
| `stability` | nuvem | `STABILITY_API_KEY` | `model`: `core`, `ultra`, `sd3`... |
| `replicate` | nuvem | `REPLICATE_API_TOKEN` | `model` no formato `dono/modelo` |
| `huggingface` | nuvem | `HF_TOKEN` | `baseUrl` configurável, pois o endereço da API muda com o tempo |
| `pollinations` | nuvem | nenhuma | Gratuito e sem chave; só liga se o bloco existir |

- Nuvem com chave entra sozinha; `a1111`, `comfyui` e `pollinations` só com bloco no config.
- `mediaSettings` (na raiz do config) continua valendo para `width`, `height`, `steps`,
  `guidance`, `negativePrompt`, `maxRetries` e `backOffMS`, e `mediaSettings.API` passa
  a ser o **primeiro** provedor tentado. Os valores `diffusers` e `transformers`
  (Python local) não são suportados por este plugin e geram um aviso no log.
- **ComfyUI:** exporte o workflow com *Save (API Format)* e coloque em
  `comfyui-workflows/`. Se o texto tiver os marcadores `%prompt%` e `%negative%`, eles
  são substituídos; sem marcadores, a Íris acha o `KSampler` e os campos de texto
  ligados a ele, e ajusta seed, passos, `cfg` e o tamanho do `EmptyLatentImage`.
- Toda resposta de imagem é conferida (PNG, JPEG, GIF ou WebP) antes de ser enviada.

## Rodando localmente

```bash
# Texto: Ollama
ollama pull llama3.2
# (o servidor já escuta em http://127.0.0.1:11434)

# Texto: llama.cpp
llama-server -m modelo.gguf --port 8080

# Imagem: Stable Diffusion WebUI
./webui.sh --api
```

Se a Íris roda em Docker ou em outra máquina, troque `127.0.0.1` pelo endereço real
do servidor em `baseUrl`. Modelos locais são lentos em CPU: aumente `timeoutMs` do
provedor e deixe `maxConcurrentImage` em `1` para não travar a placa de vídeo.

## Limites e proteção

Tudo em `plugins["iris/ai"]`:

| Chave | Padrão | Função |
|-------|--------|--------|
| `userCooldownMs` | 4000 | Intervalo mínimo entre perguntas de um mesmo usuário |
| `imageCooldownMs` | 15000 | Intervalo mínimo entre imagens de um mesmo usuário |
| `imagesPerHour` | 10 | Imagens por usuário por hora (`0` desliga o limite) |
| `maxPromptChars` | 1500 | Tamanho máximo do pedido |
| `providerCooldownMs` | 60000 | Quanto tempo um provedor que falhou fica em espera |
| `maxConcurrentText` / `maxConcurrentImage` | 3 / 1 | Pedidos simultâneos (os demais esperam na fila) |
| `blockedTerms` | `[]` | Palavras que bloqueiam um pedido de imagem |
| `systemPrompt` | (vazio) | Substitui a personalidade padrão, montada com `botName` e `botPersonality` |

Os limites protegem o seu bolso (provedores pagos) e o seu hardware. Mensagens de erro
dos provedores têm trechos que parecem chaves de API mascarados antes de ir para o log.

Por segurança, `answerMode` e os modelos de prompt do GGUF antigo (`gptPromptTemplate`,
`gptSystemPrompt`) **não** são usados.

## Configuração completa

O bloco comentado, com todos os campos, está em `databases/config.example.json`, em
`plugins["iris/ai"]`. Entradas cujo nome começa com `_` (como `_exemplo_ollama`) são
ignoradas: remova o prefixo para ativá-las.

## Problemas comuns

| Sintoma | Causa provável |
|---------|----------------|
| "A IA está desligada" | `allowGPT` está `false` e `text.enabled` não foi definido |
| "Nenhum provedor de IA está configurado" | Falta a chave (config ou variável de ambiente) ou o bloco do provedor local |
| Sempre "não responderam" | `!ia -status` mostra `⚠️`; veja o motivo no log (`ai:` e o nome do provedor) e confira `model` e `baseUrl` |
| Funciona no terminal, mas não no Docker | `127.0.0.1` dentro do contêiner é o próprio contêiner; use o endereço do host |
| "Nenhum dos provedores entende imagens" | Use `openai`, `anthropic` ou `gemini`, ou marque `"vision": true` num modelo local multimodal |
| ComfyUI: "workflow não encontrado" | Confira `workflowDir` e `workflowFile` (relativos à pasta do projeto) |
