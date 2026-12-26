# Estágio 1: Builder - compila TypeScript e instala dependências
FROM node:22-slim AS builder

WORKDIR /build

# Instalar dependências de compilação nativas (canvas, sharp, better-sqlite3)
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
      python3 make g++ git \
    && rm -rf /var/lib/apt/lists/*

# Copiar manifesto primeiro - layer cache ao instalar deps
COPY package*.json ./
RUN npm ci --ignore-scripts

# Copiar código-fonte e compilar
COPY tsconfig*.json ./
COPY src/ ./src/
COPY locales/ ./locales/

RUN npm run build:all

# Reinstalar apenas dependências de produção
RUN npm ci --omit=dev --ignore-scripts

# Estágio 2: Runtime - imagem final mínima
FROM node:22-slim AS runtime

WORKDIR /app

# Dependências de runtime do sistema operacional
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
      ca-certificates \
      curl \
      sqlite3 \
      python3 \
    && rm -rf /var/lib/apt/lists/*

# Artefatos do builder
COPY --from=builder /build/dist/        ./dist/
COPY --from=builder /build/node_modules/ ./node_modules/
COPY --from=builder /build/locales/     ./locales/
COPY --from=builder /build/package.json ./

# Assets do terminal web (não compilados - servidos diretamente do disco)
COPY src/plugins/terminal/public/ ./src/plugins/terminal/public/
COPY src/plugins/terminal/security/certificates/ \
     ./src/plugins/terminal/security/certificates/

# Config de exemplo - o usuário deve montar databases/config.json como volume
COPY databases/config.example.json ./databases/config.json

# Porta do terminal HTTP (HTTPS é opcional e requer certificados montados)
EXPOSE 3000

# Usuário não-root para segurança
RUN groupadd -r iris && useradd -r -g iris iris \
    && chown -R iris:iris /app
USER iris

# Health check via endpoint público
HEALTHCHECK --interval=30s --timeout=10s --start-period=15s --retries=3 \
  CMD curl -f http://localhost:3000/health || exit 1

CMD ["node", "dist/iris.js"]
