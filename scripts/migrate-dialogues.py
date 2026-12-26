#!/usr/bin/env python3
"""
Importa diálogos de um CSV (exportado da tabela `dialogues`) para o banco
`databases/dialogues.db`.

Uso:
    python3 scripts/migrate-dialogues.py [--csv <arquivo.csv>] [--db <caminho.db>]

Opções:
    --csv  CSV de origem (padrão: databases/dialogues.csv)
    --db   SQLite de destino (padrão: databases/dialogues.db)
    --dry  Não grava nada, só mostra as estatísticas

Cria as tabelas se faltarem, converte variáveis antigas {var} para {{var}},
insere com INSERT OR IGNORE (não duplica) e mostra as estatísticas no fim.
"""

from __future__ import annotations
import argparse, csv, re, sqlite3, sys
from pathlib import Path

# Mapeamento de variáveis legadas → nova convenção {{var}}
VAR_MAP: dict[str, str] = {
    'userm': 'name', 'groupm': 'group',
    'botName': 'bot', 'botname': 'bot',
    'buildname': 'buildname', 'build': 'build', 'version': 'version',
    'winGame': 'coins', 'lostGame': 'coins', 'payCops': 'coins',
    'payment': 'coins', 'paymentCops': 'fines',
    'people': 'target', 'sorryPeople': 'target',
    'userName': 'name', 'userFormated': 'name',
    'suggestCMD': 'suggest', 'command': 'command', 'prefix': 'prefix',
    'reason': 'reason', 'warns': 'warns', 'seconds': 'seconds',
    'looser': 'loser', 'winner': 'winner', 'amount': 'amount',
}

_RE_SINGLE_BRACE = re.compile(r'\{(\w+)\}')


def normalize_vars(text: str) -> str:
    """Converte {var} legado para {{var}} moderno."""
    def rep(m: re.Match[str]) -> str:
        k = m.group(1)
        mapped = VAR_MAP.get(k, k)
        return '{{' + mapped + '}}'
    return _RE_SINGLE_BRACE.sub(rep, text)


# DDL mínimo para garantir que a tabela exista
DDL = """
CREATE TABLE IF NOT EXISTS dialogues (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    trigger     TEXT    NOT NULL COLLATE NOCASE,
    response    TEXT    NOT NULL,
    lang        TEXT    NOT NULL DEFAULT 'pt-BR',
    category    TEXT    NOT NULL DEFAULT 'general',
    personality TEXT    NOT NULL DEFAULT 'default',
    weight      INTEGER NOT NULL DEFAULT 50 CHECK (weight BETWEEN 1 AND 100),
    source      TEXT    NOT NULL DEFAULT 'builtin',
    uses        INTEGER NOT NULL DEFAULT 0,
    created_at  INTEGER NOT NULL DEFAULT (strftime('%s','now')),
    updated_at  INTEGER NOT NULL DEFAULT (strftime('%s','now'))
);
"""

INSERT_SQL = """
INSERT OR IGNORE INTO dialogues
    (trigger, response, lang, category, personality, weight, source, uses, created_at, updated_at)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
"""


def run(csv_path: Path, db_path: Path, dry: bool) -> None:
    if not csv_path.exists():
        print(f"[ERRO] CSV não encontrado: {csv_path}", file=sys.stderr)
        sys.exit(1)

    conn = sqlite3.connect(str(db_path))
    conn.executescript(DDL)

    inserted = skipped = errors = 0

    with csv_path.open(newline='', encoding='utf-8') as fh:
        reader = csv.DictReader(fh)
        rows: list[tuple] = []

        for row in reader:
            try:
                response = normalize_vars(row.get('response', '').strip())
                if not response:
                    skipped += 1
                    continue

                weight_raw = row.get('weight', '50')
                weight = max(1, min(100, int(weight_raw) if weight_raw.isdigit() else 50))

                rows.append((
                    row.get('trigger', '').strip().lower(),
                    response,
                    row.get('lang', 'pt-BR').strip(),
                    row.get('category', 'general').strip(),
                    row.get('personality', 'default').strip(),
                    weight,
                    row.get('source', 'legacy').strip(),
                    int(row.get('uses', 0) or 0),
                    int(row.get('created_at', 0) or 0),
                    int(row.get('updated_at', 0) or 0),
                ))
            except Exception as exc:
                print(f"[AVISO] Linha ignorada: {exc}")
                errors += 1

    if not dry:
        cursor = conn.cursor()
        for row in rows:
            try:
                cursor.execute(INSERT_SQL, row)
                if cursor.rowcount > 0:
                    inserted += 1
                else:
                    skipped += 1
            except Exception as exc:
                print(f"[AVISO] Inserção ignorada: {exc}")
                errors += 1
        conn.commit()
    else:
        inserted = len(rows)

    conn.close()

    print(f"\n{'[DRY RUN] ' if dry else ''}Migração concluída!")
    print(f"  ✅ Inseridos: {inserted}")
    print(f"  ⏭️  Ignorados (duplicatas): {skipped}")
    print(f"  ❌ Erros: {errors}")
    print(f"  📂 Banco: {db_path}")


def main() -> None:
    parser = argparse.ArgumentParser(description='Migra CSV → dialogues.db da Íris')
    parser.add_argument('--csv', default='databases/dialogues.csv', help='Arquivo CSV de origem')
    parser.add_argument('--db',  default='databases/dialogues.db',  help='Banco SQLite de destino')
    parser.add_argument('--dry', action='store_true', help='Modo dry-run (sem persistir)')
    args = parser.parse_args()

    run(Path(args.csv), Path(args.db), args.dry)


if __name__ == '__main__':
    main()
