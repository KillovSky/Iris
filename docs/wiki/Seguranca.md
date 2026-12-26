# Política de Segurança

## Versões Suportadas

| Versão | Suporte de Segurança |
|--------|----------------------|
| 2.x.x (Coffee - TypeScript) | Ativa |
| 1.x.x (Legado ESM - JavaScript) | Sem suporte |

Recomendamos sempre usar a versão mais recente da série **2.x**.

---

## Reportar uma Vulnerabilidade

> **Não abra uma issue pública** para vulnerabilidades de segurança.

Reporte de forma **privada** através de:

1. **GitHub Security Advisories (preferido):**
   Acesse a aba [Security](https://github.com/KillovSky/Iris/security/advisories/new) do repositório → *"Report a vulnerability"*

2. **Discord (contato direto com o mantenedor):**
   [discord.gg/ZtN9UH7XZu](https://discord.gg/ZtN9UH7XZu)

### O que incluir no reporte

- Descrição clara da vulnerabilidade
- Passos para reproduzir (proof-of-concept, se possível)
- Impacto potencial estimado
- Versão afetada
- Sugestão de correção (opcional, mas bem-vinda)

### O que esperar

| Marco | Prazo |
|-------|-------|
| Confirmação de recebimento | Até 48 horas |
| Avaliação inicial | Até 7 dias |
| Correção e divulgação | Até 90 dias |

Vulnerabilidades confirmadas receberão crédito no CHANGELOG e release notes - a não ser que o reportador prefira anonimato.

---

## Práticas de Segurança do Projeto

### Terminal Web (`iris/terminal`)

- **Autenticação HMAC** com IP-binding - sessões assinadas e não forjáveis
- **Rate limiting progressivo** com bloqueio por IP (`blocked → hacked → prank`)
- **TLS moderno** (TLSv1.2+, ECDHE + AES-256-GCM / ChaCha20)
- **Cookies** `HttpOnly; SameSite=Strict` - inacessíveis via JavaScript
- **Auditoria** de todos os eventos de login e execução via EventBus

### Execução de Comandos (`iris/shell`)

- **Allowlist** de comandos - apenas comandos explicitamente permitidos podem ser executados
- **Timeout configurável** por execução (`commandTimeoutMs`)
- **Limite de bytes** de saída por comando (`maxOutputBytes`)

### Dados Sensíveis

- Senhas nunca expostas via API (`operatorPass`, `secretKey`, `signingKey`)
- `config.json` deve ser adicionado ao `.gitignore` - nunca versionado com credenciais reais

### Entrada de Dados

- Todo input externo é tratado como não confiável
- Validação de schema na inicialização do `config.json`
- Sanitização de inputs em todos os pontos de entrada (API, WhatsApp, terminal)

---

## Boas Práticas para Operadores

1. **Troque a senha padrão** antes de colocar em produção - nunca use `IrisBOT@Root#123`

2. **Não exponha a porta 3000** diretamente na internet - use proxy reverso com TLS

3. **Restrinja o `host`** para acesso local se não precisar de acesso remoto:
   ```json
   "host": "127.0.0.1"
   ```

4. **Nunca dê permissão de dono** para pessoas não confiáveis - a Íris pode executar comandos de terminal

5. **Mantenha a Íris atualizada** - patches de segurança são distribuídos pela série 2.x

6. **Use volumes Docker** para isolar dados em produção

7. **Monitore os logs** do terminal web - tentativas de login suspeitas ficam registradas
