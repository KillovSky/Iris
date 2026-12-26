#!/usr/bin/env python3
"""Traduz os catálogos de ``locales/`` a partir do catálogo de referência.

Lê o catálogo de referência (por padrão ``pt-BR.json``), detecta o que precisa
de tradução por meio de um manifesto de hashes e traduz em lotes, com
retentativas, usando o ``googletrans``. A estrutura e a ordem das chaves do
catálogo de referência são mantidas em todos os idiomas.

Regras para decidir se uma chave é (re)traduzida em um idioma:

* a chave não existe, ou ainda está com o texto da referência (como deixa o
  ``sync_locales.py``): é traduzida;
* o texto da referência mudou desde a última tradução: é retraduzida;
* os placeholders da tradução divergem dos da referência: é retraduzida;
* a tradução existe e o manifesto não a conhece (texto escrito à mão): é
  mantida e passa a constar no manifesto. ``--force`` ignora essa proteção.

Antes de traduzir, rode ``sync_locales.py`` para alinhar as chaves.

Uso::

    pip install -r scripts/i18n/requirements.txt
    python3 scripts/i18n/translate_locales.py en-US --dry-run
    python3 scripts/i18n/translate_locales.py en-US es-ES
    python3 scripts/i18n/translate_locales.py --create-missing
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import hashlib
import inspect
import json
import logging
import os
import re
import shutil
import sys
import time
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

from sync_locales import (  # noqa: E402  (precisa do sys.path acima)
    DEFAULT_LOCALES_DIR,
    DEFAULT_SOURCE,
    FlatCatalog,
    dump,
    list_locale_files,
    load_flat,
    placeholders,
    unflatten,
)

HERE = Path(__file__).resolve().parent
MANIFEST_FILE = HERE / "translate_manifest.json"
BACKUP_DIR = HERE / ".backups"

SOURCE_GOOGLE_LANG = "pt"

# Idiomas criados por `--create-missing`.
SUPPORTED_LOCALES: list[str] = [
    "en-US", "es-ES", "fr-FR", "de-DE", "it-IT", "ja-JP", "ko-KR",
    "nl-NL", "pl-PL", "ru-RU", "tr-TR", "uk-UA", "zh-CN",
]

# Códigos do Google que não seguem a regra "idioma em minúsculas".
GOOGLE_LANG_OVERRIDES: dict[str, str] = {
    "zh-CN": "zh-cn",
    "zh-TW": "zh-tw",
    "he-IL": "iw",
}

# Siglas que o tradutor costuma reescrever em minúsculas. Só são restauradas
# quando já aparecem em maiúsculas no texto de origem.
PRESERVE_UPPERCASE: tuple[str, ...] = (
    "API", "URL", "HTTP", "HTTPS", "JSON", "SQL", "ID", "JID", "LID", "IP",
    "TTS", "CPU", "RAM", "PDF", "CSV", "PNG", "GIF", "SVG", "QR", "OK",
    "CEP", "DDD", "UTC", "GMT", "XP", "PIX", "NSFW", "AFK",
)

# Trechos que não podem passar pelo tradutor: código em crases, variáveis,
# endereços e nomes de comando (`!ping`, `/ajuda`).
PROTECTED_RE = re.compile(
    r"`[^`\n]+`"
    r"|\{\{\s*\w+\s*\}\}"
    r"|\{\w+\}"
    r"|https?://\S+"
    r"|(?<![\w/])[!/][A-Za-z][\w-]*"
)
MASK_RE = re.compile(r"_\s*_\s*PH\s*(\d+)\s*_\s*_", re.IGNORECASE)
LETTER_RE = re.compile(r"[^\W\d_]", re.UNICODE)
WA_MARKS = ("*", "_", "~")

BATCH_SIZE = 20
DELAY_BETWEEN_BATCHES = 2.0
DELAY_BETWEEN_FILES = 5.0
MAX_RETRIES = 6
RETRY_BACKOFF_BASE = 2.5

log = logging.getLogger("translate")


def setup_logging(to_file: bool = False) -> None:
    """Configura a saída no terminal e, opcionalmente, em arquivo."""
    log.setLevel(logging.DEBUG)
    log.handlers.clear()

    console = logging.StreamHandler(sys.stdout)
    console.setLevel(logging.INFO)
    console.setFormatter(logging.Formatter("%(message)s"))
    log.addHandler(console)

    if to_file:
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        path = Path(f"translate_{stamp}.log")
        handler = logging.FileHandler(path, encoding="utf-8")
        handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
        log.addHandler(handler)
        log.info("Log gravado em %s", path)


def text_hash(text: str) -> str:
    """Hash curto usado para detectar mudanças no texto de origem."""
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:12]


def google_lang(locale: str) -> str:
    """Converte um código de locale (``en-US``) no código aceito pelo Google (``en``)."""
    return GOOGLE_LANG_OVERRIDES.get(locale, locale.split("-")[0].lower())


def load_manifest(path: Path | None = None) -> dict[str, dict[str, str]]:
    """Carrega o manifesto de hashes, ou um manifesto vazio se não existir."""
    path = path or MANIFEST_FILE
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise SystemExit(f"Manifesto inválido em {path}: {exc}") from exc
    return data if isinstance(data, dict) else {}


def save_manifest(manifest: dict[str, dict[str, str]], path: Path | None = None) -> None:
    """Grava o manifesto em JSON ordenado, para diffs estáveis."""
    write_atomic(path or MANIFEST_FILE, json.dumps(manifest, ensure_ascii=False, indent=2, sort_keys=True) + "\n")


def write_atomic(path: Path, content: str) -> None:
    """Grava via arquivo temporário para não deixar JSON pela metade."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.tmp")
    tmp.write_text(content, encoding="utf-8")
    os.replace(tmp, path)


def needs_translation(text: str) -> bool:
    """Indica se o texto tem algo além de variáveis, comandos, símbolos e emojis."""
    return LETTER_RE.search(PROTECTED_RE.sub("", text)) is not None


def mask(text: str) -> tuple[str, list[str]]:
    """Troca os trechos protegidos por marcadores ``__PHn__``."""
    protected: list[str] = []

    def replace(match: re.Match[str]) -> str:
        protected.append(match.group(0))
        return f"__PH{len(protected) - 1}__"

    return PROTECTED_RE.sub(replace, text), protected


def restore(text: str, protected: list[str]) -> str | None:
    """Devolve os trechos protegidos ao texto.

    Retorna ``None`` se algum marcador sumiu ou foi duplicado, caso em que a
    tradução não é confiável.
    """
    seen: list[int] = []

    def replace(match: re.Match[str]) -> str:
        index = int(match.group(1))
        seen.append(index)
        return protected[index] if index < len(protected) else match.group(0)

    restored = MASK_RE.sub(replace, text)
    if sorted(seen) != list(range(len(protected))):
        return None
    return restored


def postprocess(translated: str, original: str, lang: str) -> str:
    """Corrige os desvios mais comuns do tradutor automático."""
    if not translated.strip():
        return original

    text = translated.replace("\u2018", "'").replace("\u2019", "'")
    text = text.replace("\u201c", '"').replace("\u201d", '"')

    if not re.search(r" {2,}", original):
        text = re.sub(r"(?<=\S) {2,}", " ", text)
    if lang != "fr":
        text = re.sub(r"(?<=\S) ([.,;:!?])(?=\s|$)", r"\1", text)

    for mark in WA_MARKS:
        marked = re.compile(rf"(?<!\w){re.escape(mark)}[^{re.escape(mark)}\n]+{re.escape(mark)}(?!\w)")
        if marked.search(original):
            text = re.sub(
                rf"(?<!\w){re.escape(mark)}[ \t]+([^{re.escape(mark)}\n]*?\S)[ \t]+{re.escape(mark)}(?!\w)",
                rf"{mark}\1{mark}",
                text,
            )

    for acronym in PRESERVE_UPPERCASE:
        if re.search(rf"\b{acronym}\b", original):
            text = re.sub(rf"\b{acronym}\b", acronym, text, flags=re.IGNORECASE)

    if original[:1].isupper() and text[:1].islower():
        text = text[0].upper() + text[1:]
    if original.rstrip().endswith("...") and not text.rstrip().endswith("..."):
        text = text.rstrip(" .") + "..."

    leading = original[: len(original) - len(original.lstrip())]
    trailing = original[len(original.rstrip()):]
    return f"{leading}{text.strip()}{trailing}"


@dataclass
class Settings:
    """Parâmetros de uma execução."""

    batch_size: int = BATCH_SIZE
    delay_batches: float = DELAY_BETWEEN_BATCHES
    delay_files: float = DELAY_BETWEEN_FILES
    force: bool = False
    dry_run: bool = False
    only_prefix: str = ""
    source_lang: str = SOURCE_GOOGLE_LANG


@dataclass
class Stats:
    """Resumo de um idioma."""

    locale: str
    new: int = 0
    updated: int = 0
    fixed: int = 0
    adopted: int = 0
    skipped: int = 0
    fallback: int = 0
    elapsed: float = 0.0

    def summary(self) -> str:
        """Linha do relatório final."""
        return (
            f"{self.locale:8s} | novas: {self.new:4d} | atualizadas: {self.updated:4d} | "
            f"placeholders: {self.fixed:3d} | mantidas: {self.adopted:4d} | "
            f"puladas: {self.skipped:4d} | fallback: {self.fallback:3d} | {self.elapsed:.1f}s"
        )


def classify(
    source: FlatCatalog,
    current: FlatCatalog,
    locale_manifest: dict[str, str],
    settings: Settings,
    stats: Stats,
) -> list[tuple[str, str, str]]:
    """Separa as chaves que precisam de tradução e ajusta o manifesto das demais.

    Retorna tuplas ``(chave, texto de origem, motivo)``.
    """
    pending: list[tuple[str, str, str]] = []

    for key, src in source.items():
        if settings.only_prefix and not key.startswith(settings.only_prefix):
            continue
        if not isinstance(src, str):
            current.setdefault(key, src)
            continue

        digest = text_hash(src)
        value = current.get(key)

        if not needs_translation(src):
            current[key] = src
            locale_manifest[key] = digest
            stats.skipped += 1
        elif value is None or (value == src and key not in locale_manifest):
            pending.append((key, src, "nova"))
        elif settings.force:
            pending.append((key, src, "forçada"))
        elif not isinstance(value, str) or placeholders(value) != placeholders(src):
            pending.append((key, src, "placeholders"))
        elif key not in locale_manifest:
            locale_manifest[key] = digest
            stats.adopted += 1
        elif locale_manifest[key] != digest:
            pending.append((key, src, "atualizada"))
        else:
            stats.skipped += 1

    return pending


def merge_in_source_order(source: FlatCatalog, current: FlatCatalog) -> FlatCatalog:
    """Ordena o catálogo como a referência, mantendo chaves extras no final."""
    merged: FlatCatalog = {key: current.get(key, value) for key, value in source.items()}
    for key, value in current.items():
        merged.setdefault(key, value)
    return merged


async def call_translator(translator: Any, texts: list[str], dest: str, src: str) -> list[str]:
    """Traduz um lote com backoff exponencial. Levanta ``RuntimeError`` se esgotar as tentativas."""
    last_error: Exception | None = None
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            result = translator.translate(texts, src=src, dest=dest)
            if inspect.isawaitable(result):
                result = await result
            items = result if isinstance(result, list) else [result]
            if len(items) != len(texts):
                raise ValueError(f"o tradutor devolveu {len(items)} itens para {len(texts)} textos")
            return [item.text or "" for item in items]
        except Exception as exc:  # noqa: BLE001 - a biblioteca levanta tipos variados (httpx, ValueError...)
            last_error = exc
            wait = RETRY_BACKOFF_BASE * (2 ** (attempt - 1))
            log.warning("    tentativa %d/%d falhou (%s): %s", attempt, MAX_RETRIES, type(exc).__name__, exc)
            if attempt < MAX_RETRIES:
                await asyncio.sleep(wait)
    raise RuntimeError(f"lote falhou após {MAX_RETRIES} tentativas: {last_error!r}")


def backup_once(path: Path, done: set[Path]) -> None:
    """Copia o arquivo para ``.backups/`` na primeira gravação da execução."""
    if path in done or not path.exists():
        return
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    shutil.copy2(path, BACKUP_DIR / f"{path.stem}_{stamp}.json")
    done.add(path)


async def translate_locale(
    translator: Any,
    source: FlatCatalog,
    target_path: Path,
    manifest: dict[str, dict[str, str]],
    settings: Settings,
    backed_up: set[Path],
) -> Stats:
    """Traduz um arquivo de idioma, gravando o progresso a cada lote."""
    started = time.monotonic()
    locale = target_path.stem
    dest = google_lang(locale)
    stats = Stats(locale)

    current: FlatCatalog = load_flat(target_path) if target_path.exists() else {}
    locale_manifest = manifest.setdefault(locale, {})
    pending = classify(source, current, locale_manifest, settings, stats)

    log.info("\n%s\n%s (Google: %s)", "=" * 60, target_path.name, dest)
    log.info("  referência: %d chaves | pendentes: %d | puladas: %d | mantidas: %d",
             len(source), len(pending), stats.skipped, stats.adopted)

    if settings.dry_run:
        for reason in ("nova", "atualizada", "placeholders", "forçada"):
            count = sum(1 for _, _, r in pending if r == reason)
            if count:
                log.info("  [dry-run] %s: %d", reason, count)
        stats.elapsed = time.monotonic() - started
        return stats

    def persist() -> None:
        backup_once(target_path, backed_up)
        write_atomic(target_path, dump(unflatten(merge_in_source_order(source, current))))
        save_manifest(manifest)

    persist_needed = bool(stats.adopted) or not target_path.exists()
    total_batches = (len(pending) + settings.batch_size - 1) // settings.batch_size

    for number, start in enumerate(range(0, len(pending), settings.batch_size), 1):
        batch = pending[start:start + settings.batch_size]
        masked = [mask(src) for _, src, _ in batch]
        log.info("  lote %d/%d (%d chaves)", number, total_batches, len(batch))

        try:
            raw = await call_translator(translator, [m[0] for m in masked], dest, settings.source_lang)
        except RuntimeError as exc:
            log.error("  ✗ %s. As %d chaves ficam pendentes.", exc, len(batch))
            stats.fallback += len(batch)
            continue

        for (key, src, reason), (_, protected), text in zip(batch, masked, raw, strict=True):
            restored = restore(text, protected)
            final = postprocess(restored, src, locale.split("-")[0].lower()) if restored is not None else None

            if final is None or placeholders(final) != placeholders(src):
                log.warning("  ✗ %s: tradução descartada (placeholders alterados).", key)
                current.setdefault(key, src)
                stats.fallback += 1
                continue

            current[key] = final
            locale_manifest[key] = text_hash(src)
            if reason == "nova":
                stats.new += 1
            elif reason == "placeholders":
                stats.fixed += 1
            else:
                stats.updated += 1

        persist()
        persist_needed = False
        if start + settings.batch_size < len(pending):
            await asyncio.sleep(settings.delay_batches)

    if persist_needed or (not pending and stats.adopted):
        persist()

    stats.elapsed = time.monotonic() - started
    log.info("  ✓ %s concluído em %.1fs", target_path.name, stats.elapsed)
    return stats


def create_missing_files(locales_dir: Path, source: FlatCatalog, wanted: list[str], dry_run: bool) -> None:
    """Cria os arquivos que ainda não existem, copiando a referência."""
    for locale in wanted:
        path = locales_dir / f"{locale}.json"
        if path.exists():
            continue
        log.info("Criando %s", path.name)
        if not dry_run:
            write_atomic(path, dump(unflatten(source)))


def parse_args() -> argparse.Namespace:
    """Lê os argumentos de linha de comando."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("locales", nargs="*", metavar="LOCALE",
                        help="Idiomas a processar (ex.: en-US es-ES). Omita para processar todos.")
    parser.add_argument("--locales-dir", type=Path, default=DEFAULT_LOCALES_DIR,
                        help="Diretório dos catálogos (padrão: locales/ na raiz do projeto)")
    parser.add_argument("--source", default=DEFAULT_SOURCE,
                        help=f"Catálogo de referência (padrão: {DEFAULT_SOURCE})")
    parser.add_argument("--only", default="", metavar="PREFIXO",
                        help="Só processa chaves que começam com o prefixo (ex.: command.ping.)")
    parser.add_argument("--force", action="store_true",
                        help="Retraduz tudo, inclusive textos escritos à mão")
    parser.add_argument("--dry-run", action="store_true",
                        help="Mostra o que seria traduzido, sem chamar o tradutor nem gravar arquivos")
    parser.add_argument("--create-missing", action="store_true",
                        help="Cria os idiomas pedidos (ou os de SUPPORTED_LOCALES) que ainda não existem")
    parser.add_argument("--log", action="store_true", help="Grava um log detalhado em arquivo")
    parser.add_argument("--batch-size", type=int, default=BATCH_SIZE, metavar="N",
                        help=f"Chaves por lote (padrão: {BATCH_SIZE})")
    parser.add_argument("--delay-batches", type=float, default=DELAY_BETWEEN_BATCHES, metavar="SEG",
                        help=f"Pausa entre lotes (padrão: {DELAY_BETWEEN_BATCHES})")
    parser.add_argument("--delay-files", type=float, default=DELAY_BETWEEN_FILES, metavar="SEG",
                        help=f"Pausa entre idiomas (padrão: {DELAY_BETWEEN_FILES})")
    return parser.parse_args()


def select_targets(args: argparse.Namespace, locales_dir: Path) -> list[Path]:
    """Resolve quais arquivos de idioma serão processados."""
    existing = {p.stem: p for p in list_locale_files(locales_dir) if p.stem != args.source}
    if not args.locales:
        return list(existing.values())

    targets: list[Path] = []
    for value in args.locales:
        code = value.removesuffix(".json")
        if code == args.source:
            log.warning("%s é a referência e não será traduzido.", code)
        elif google_lang(code) == SOURCE_GOOGLE_LANG:
            log.warning("%s tem o mesmo idioma da referência e foi ignorado.", code)
        elif code in existing:
            targets.append(existing[code])
        elif args.create_missing:
            targets.append(locales_dir / f"{code}.json")
        else:
            log.error("Idioma %s não existe em %s (use --create-missing).", code, locales_dir)
            raise SystemExit(1)
    return targets


async def run(args: argparse.Namespace) -> int:
    """Fluxo principal. Devolve o código de saída."""
    locales_dir: Path = args.locales_dir
    source_path = locales_dir / f"{args.source}.json"
    if not source_path.exists():
        log.error("Catálogo de referência não encontrado: %s", source_path)
        return 1

    source = load_flat(source_path)
    log.info("Referência: %s (%d chaves)", source_path.name, len(source))

    if args.create_missing:
        wanted = [v.removesuffix(".json") for v in args.locales] or SUPPORTED_LOCALES
        wanted = [c for c in wanted if c != args.source and google_lang(c) != SOURCE_GOOGLE_LANG]
        create_missing_files(locales_dir, source, wanted, args.dry_run)

    targets = select_targets(args, locales_dir)
    if args.dry_run:
        targets = [t for t in targets if t.exists() or t.stem in (args.locales or [])] or targets
    if not targets:
        log.warning("Nenhum idioma para traduzir. Use --create-missing para criar arquivos novos.")
        return 0

    settings = Settings(
        batch_size=max(1, args.batch_size),
        delay_batches=args.delay_batches,
        delay_files=args.delay_files,
        force=args.force,
        dry_run=args.dry_run,
        only_prefix=args.only,
    )
    manifest = load_manifest()
    all_stats: list[Stats] = []
    backed_up: set[Path] = set()

    async with contextlib.AsyncExitStack() as stack:
        translator: Any = None
        if not args.dry_run:
            try:
                from googletrans import Translator  # type: ignore[import-not-found]  # noqa: PLC0415
            except ImportError:
                log.error("googletrans não encontrado. Instale: pip install -r scripts/i18n/requirements.txt")
                return 1
            translator = Translator()
            if hasattr(translator, "__aenter__"):
                await stack.enter_async_context(translator)

        for index, path in enumerate(targets):
            all_stats.append(await translate_locale(translator, source, path, manifest, settings, backed_up))
            if not args.dry_run and index < len(targets) - 1:
                log.info("\nAguardando %.0fs antes do próximo idioma...", settings.delay_files)
                await asyncio.sleep(settings.delay_files)

    if not args.dry_run:
        save_manifest(manifest)

    log.info("\n%s\nRELATÓRIO\n%s", "=" * 60, "=" * 60)
    for stats in all_stats:
        log.info(stats.summary())
    failed = sum(s.fallback for s in all_stats)
    if failed:
        log.warning("\n%d chave(s) não foram traduzidas e continuam pendentes. Rode novamente.", failed)
    return 1 if failed else 0


def main() -> int:
    """Ponto de entrada."""
    args = parse_args()
    setup_logging(to_file=args.log)
    try:
        return asyncio.run(run(args))
    except KeyboardInterrupt:
        log.warning("\nInterrompido. O progresso dos lotes concluídos foi salvo.")
        return 130


if __name__ == "__main__":
    sys.exit(main())
