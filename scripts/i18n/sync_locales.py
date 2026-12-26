#!/usr/bin/env python3
"""Sincroniza os catálogos de idioma da Íris com o catálogo de referência.

O catálogo de referência (por padrão ``pt-BR``) define quais chaves existem e
em que ordem aparecem. Cada um dos outros arquivos de ``locales/`` passa a ter
exatamente essas chaves:

* chaves que faltam são adicionadas com o texto da referência (o runtime
  devolve o nome da chave quando ela não existe, então um texto em português
  é melhor que nada) e ficam prontas para o ``translate_locales.py``;
* chaves que só existem no arquivo traduzido são apenas listadas, ou
  removidas com ``--prune``;
* placeholders (``{{nome}}`` e ``{nome}``) diferentes da referência são
  apontados, porque quebrariam a interpolação em tempo de execução.

Uso::

    python3 scripts/i18n/sync_locales.py              # sincroniza
    python3 scripts/i18n/sync_locales.py --dry-run    # só mostra o que faria
    python3 scripts/i18n/sync_locales.py --check      # falha se algo divergir (CI)
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_LOCALES_DIR = REPO_ROOT / "locales"
DEFAULT_SOURCE = "pt-BR"

# Placeholders aceitos pelo `I18n.t`: `{{variavel}}` e `{variavel}` (equivalentes).
PLACEHOLDER_RE = re.compile(r"\{\{\s*(\w+)\s*\}\}|\{(\w+)\}")

FlatCatalog = dict[str, Any]


def flatten(data: dict[str, Any], prefix: str = "") -> FlatCatalog:
    """Converte o JSON aninhado em ``{"a.b.c": valor}``, preservando a ordem."""
    flat: FlatCatalog = {}
    for key, value in data.items():
        if "." in key:
            raise ValueError(f"A chave {prefix + key!r} contém '.', o que é ambíguo na notação de ponto.")
        path = f"{prefix}{key}"
        if isinstance(value, dict):
            flat.update(flatten(value, f"{path}."))
        else:
            flat[path] = value
    return flat


def unflatten(flat: FlatCatalog) -> dict[str, Any]:
    """Reconstrói o JSON aninhado a partir do mapa plano."""
    root: dict[str, Any] = {}
    for path, value in flat.items():
        *parents, leaf = path.split(".")
        node = root
        for part in parents:
            child = node.setdefault(part, {})
            if not isinstance(child, dict):
                raise ValueError(f"Conflito de chaves em {path!r}: {part!r} é texto e também grupo.")
            node = child
        if isinstance(node.get(leaf), dict):
            raise ValueError(f"Conflito de chaves em {path!r}: já existe um grupo com esse nome.")
        node[leaf] = value
    return root


def dump(data: dict[str, Any]) -> str:
    """Serializa no mesmo formato usado nos arquivos de ``locales/``."""
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


def list_locale_files(locales_dir: Path) -> list[Path]:
    """Lista os catálogos de idioma, ignorando arquivos ocultos."""
    return sorted(p for p in locales_dir.glob("*.json") if not p.name.startswith("."))


def load_flat(path: Path) -> FlatCatalog:
    """Lê um catálogo e devolve o mapa plano de chaves."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise SystemExit(f"ERRO ao ler {path.name}: {exc}") from exc
    if not isinstance(data, dict):
        raise SystemExit(f"ERRO: {path.name} deve conter um objeto JSON na raiz.")
    try:
        return flatten(data)
    except ValueError as exc:
        raise SystemExit(f"ERRO em {path.name}: {exc}") from exc


def placeholders(text: Any) -> list[str]:
    """Retorna os nomes das variáveis de um texto, sem repetição e ordenados.

    ``{{nome}}`` e ``{nome}`` contam como a mesma variável, como no `I18n.t`.
    """
    if not isinstance(text, str):
        return []
    return sorted({double or single for double, single in PLACEHOLDER_RE.findall(text)})


class LocaleReport:
    """Resultado da comparação de um catálogo com a referência."""

    def __init__(self, filename: str) -> None:
        self.filename = filename
        self.added: list[str] = []
        self.orphans: list[str] = []
        self.mismatched: list[str] = []
        self.merged: FlatCatalog = {}
        self.changed = False


def sync_one(filename: str, source: FlatCatalog, target: FlatCatalog, *, prune: bool) -> LocaleReport:
    """Alinha ``target`` às chaves e à ordem de ``source``."""
    report = LocaleReport(filename)

    for key, source_value in source.items():
        if key in target:
            report.merged[key] = target[key]
            if placeholders(source_value) != placeholders(target[key]):
                report.mismatched.append(key)
        else:
            report.merged[key] = source_value
            report.added.append(key)

    report.orphans = [key for key in target if key not in source]
    if not prune:
        for key in report.orphans:
            report.merged[key] = target[key]

    return report


def preview(keys: list[str], limit: int = 5) -> str:
    """Resume uma lista de chaves para exibição no terminal."""
    shown = ", ".join(keys[:limit])
    return f"{shown} ... (+{len(keys) - limit})" if len(keys) > limit else shown


def parse_args() -> argparse.Namespace:
    """Lê os argumentos de linha de comando."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--locales-dir", type=Path, default=DEFAULT_LOCALES_DIR,
                        help="Diretório dos catálogos (padrão: locales/ na raiz do projeto)")
    parser.add_argument("--source", default=DEFAULT_SOURCE,
                        help=f"Código do catálogo de referência (padrão: {DEFAULT_SOURCE})")
    parser.add_argument("--prune", action="store_true",
                        help="Remove chaves que não existem na referência")
    parser.add_argument("--dry-run", action="store_true",
                        help="Mostra o que seria feito sem gravar arquivos")
    parser.add_argument("--check", action="store_true",
                        help="Não grava nada; termina com código 1 se houver divergência")
    return parser.parse_args()


def main() -> int:
    """Executa a sincronização e devolve o código de saída."""
    args = parse_args()
    locales_dir: Path = args.locales_dir

    if not locales_dir.is_dir():
        print(f"Diretório não encontrado: {locales_dir}", file=sys.stderr)
        return 1

    files = {p.stem: p for p in list_locale_files(locales_dir)}
    if args.source not in files:
        print(f"Catálogo de referência {args.source}.json não encontrado em {locales_dir}", file=sys.stderr)
        return 1

    source = load_flat(files[args.source])
    print(f"Referência: {args.source}.json ({len(source)} chaves)")

    reports: list[LocaleReport] = []
    for locale, path in files.items():
        if locale == args.source:
            continue
        report = sync_one(path.name, source, load_flat(path), prune=args.prune)
        report.changed = dump(unflatten(report.merged)) != path.read_text(encoding="utf-8")
        reports.append(report)

    if not reports:
        print("Nenhum outro catálogo para sincronizar.")
        return 0

    dirty = False
    for report in reports:
        print(f"\n{report.filename}")
        print(f"  adicionadas : {len(report.added)}" + (f"  [{preview(report.added)}]" if report.added else ""))
        if report.orphans:
            action = "removidas" if args.prune else "fora da referência"
            print(f"  {action:<12}: {len(report.orphans)}  [{preview(report.orphans)}]")
        if report.mismatched:
            print(f"  placeholders divergentes: {len(report.mismatched)}  [{preview(report.mismatched)}]")
        if report.added or report.mismatched or (report.orphans and args.prune) or report.changed:
            dirty = True

    if args.check:
        pending = any(r.added or r.mismatched or r.orphans for r in reports)
        print("\nCatálogos fora de sincronia." if pending else "\nCatálogos sincronizados.")
        return 1 if pending else 0

    if args.dry_run:
        print("\n[dry-run] Nenhum arquivo foi modificado.")
        return 0

    if not dirty:
        print("\nTudo sincronizado. Nada a fazer.")
        return 0

    for report in reports:
        if report.changed:
            (locales_dir / report.filename).write_text(dump(unflatten(report.merged)), encoding="utf-8")
            print(f"  gravado {report.filename} ({len(report.merged)} chaves)")

    if any(r.added for r in reports):
        print("\nAs chaves adicionadas estão com o texto da referência;"
              " rode translate_locales.py para traduzi-las.")
    if any(r.mismatched for r in reports):
        print("Revise os placeholders divergentes manualmente: o sync não altera textos já traduzidos.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
