# Documentação

| Pasta | Conteúdo |
|-------|----------|
| [`wiki/`](wiki/) | Páginas publicadas na [Wiki do GitHub](https://github.com/KillovSky/Iris/wiki): instalação, configuração, comandos, desenvolvimento e comunidade. |
| [`architecture/`](architecture/) | Referência técnica para quem desenvolve: [núcleo](architecture/core.md), [motor CEP](architecture/cep.md) e [plugin do terminal](architecture/terminal-plugin.md). |

A pasta `wiki/` é sincronizada automaticamente com a Wiki pelo workflow
`wiki-sync.yml` a cada push na `main`. O `Changelog` da Wiki é gerado a partir
do [`CHANGELOG.md`](../CHANGELOG.md) da raiz e não existe em `wiki/`.
