# Política de Segurança - Projeto Íris

## Versões Suportadas

| Versão  | Suporte de Segurança |
|---------|----------------------|
| 2.x.x   | Ativa              |
| 1.x.x   | Sem suporte (legado ESM) |

Recomendamos sempre usar a versão mais recente da série `2.x`.

## Reportar uma Vulnerabilidade

**Não abra uma issue pública** para vulnerabilidades de segurança.

Reporte vulnerabilidades de forma privada através de um dos canais abaixo:

1. **GitHub Security Advisories** (preferido):
   Acesse a aba [Security](https://github.com/KillovSky/Iris/security/advisories/new)
   do repositório e clique em *"Report a vulnerability"*.

2. **Discord** (contato direto com o mantenedor):
   [discord.gg/ZtN9UH7XZu](https://discord.gg/ZtN9UH7XZu)

### O que incluir no reporte

- Descrição clara da vulnerabilidade
- Passos para reproduzir (proof-of-concept, se possível)
- Impacto potencial estimado
- Versão afetada
- Sugestão de correção (opcional, mas bem-vinda)

### O que esperar
- Os prazos informados são apenas estimativas e não constituem garantia de entrega.

- **Confirmação de recebimento**: em até 48 horas
- **Avaliação inicial**: em até 7 dias
- **Correção e divulgação**: em até 90 dias (dependendo da complexidade)

Vulnerabilidades confirmadas receberão crédito no CHANGELOG e nas release
notes, a não ser que o reportador prefira anonimato.

## Práticas de Segurança do Projeto

### Terminal Web

- Autenticação HMAC com IP-binding (sessões assinadas e não forjáveis)
- Rate limiting progressivo com bloqueio por IP
- TLS moderno (TLSv1.2+, ECDHE + AES-256-GCM / ChaCha20)
- Cookies `HttpOnly; SameSite=Strict` (inacessíveis via JavaScript)
- Auditoria de todos os eventos de login e execução

### Execução de Comandos

- Allowlist de comandos (plugin `iris/shell`)
- Timeout configurável por execução
- Limite de bytes de saída

### Dados Sensíveis

- Senhas nunca expostas via API (`operatorPass`, `secretKey`, `signingKey`)
- Chave de sessão gerada aleatoriamente se não configurada
- `secretKey` nunca retornada em `GET /api/iris-config`

### Dependências

- Dependências de produção minimizadas
- Atualizações de segurança aplicadas nas versões suportadas
- Análise CodeQL automática via GitHub Actions
