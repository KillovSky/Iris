"""Testes dos scripts de ``scripts/i18n`` com um tradutor falso (sem rede)."""

from __future__ import annotations

import asyncio
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts" / "i18n"))

import sync_locales as sync  # noqa: E402
import translate_locales as tr  # noqa: E402

SOURCE = {
    "system": {"start": "Sistema iniciado (v{{version}})", "stop": "Encerrado."},
    "cmd": {
        "ping": "*Pong!* Use `!ping` ou veja https://exemplo.com para a API.",
        "olá": "Olá, {nome}!\n",
        "emoji": "🏓 {{ms}}",
    },
}


class FakeTranslator:
    """Imita o googletrans, inclusive espaçando os marcadores como o serviço real faz."""

    def __init__(self, break_markers: bool = False) -> None:
        self.calls = 0
        self.break_markers = break_markers

    async def translate(self, texts, src, dest):  # noqa: ANN001
        self.calls += 1
        out = []
        for text in texts:
            if self.break_markers:
                text = re.sub(r"__PH\d+__", "", text)
            else:
                text = re.sub(r"__PH(\d+)__", r"__ ph \1 __", text)
            out.append(SimpleNamespace(text=f"[{dest}] {text}"))
        return out


def write(path: Path, data: dict) -> None:
    path.write_text(sync.dump(data), encoding="utf-8")


class SyncTests(unittest.TestCase):
    def test_flatten_roundtrip_keeps_order(self) -> None:
        self.assertEqual(sync.unflatten(sync.flatten(SOURCE)), SOURCE)
        self.assertEqual(list(sync.flatten(SOURCE))[:2], ["system.start", "system.stop"])

    def test_placeholders_treat_single_and_double_braces_as_equal(self) -> None:
        self.assertEqual(sync.placeholders("{{a}} {b}"), sync.placeholders("{a} {{ b }} {{a}}"))

    def test_sync_adds_missing_keys_in_source_order(self) -> None:
        target = {"system.stop": "Stopped.", "extra.key": "x"}
        report = sync.sync_one("en-US.json", sync.flatten(SOURCE), target, prune=False)
        self.assertEqual(list(report.merged)[:3], ["system.start", "system.stop", "cmd.ping"])
        self.assertEqual(report.merged["system.stop"], "Stopped.")
        self.assertEqual(report.merged["system.start"], SOURCE["system"]["start"])
        self.assertEqual(report.orphans, ["extra.key"])
        self.assertIn("extra.key", report.merged)
        self.assertNotIn("extra.key", sync.sync_one("x", sync.flatten(SOURCE), target, prune=True).merged)


class TranslateTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        write(self.dir / "pt-BR.json", SOURCE)
        self.addCleanup(self.tmp.cleanup)
        tr.BACKUP_DIR = self.dir / "backups"
        tr.MANIFEST_FILE = self.dir / "manifest.json"

    def run_locale(self, translator, manifest=None, **overrides):  # noqa: ANN001
        settings = tr.Settings(delay_batches=0, **overrides)
        manifest = {} if manifest is None else manifest
        stats = asyncio.run(tr.translate_locale(
            translator, sync.flatten(SOURCE), self.dir / "en-US.json", manifest, settings, set()))
        return stats, manifest

    def test_translates_protects_tokens_and_keeps_structure(self) -> None:
        stats, manifest = self.run_locale(FakeTranslator())
        result = json.loads((self.dir / "en-US.json").read_text(encoding="utf-8"))
        self.assertEqual(list(result), ["system", "cmd"])
        self.assertEqual(result["system"]["start"], "[en] Sistema iniciado (v{{version}})")
        ping = result["cmd"]["ping"]
        self.assertIn("`!ping`", ping)
        self.assertIn("https://exemplo.com", ping)
        self.assertTrue(result["cmd"]["olá"].endswith("!\n"))
        self.assertEqual(result["cmd"]["emoji"], "🏓 {{ms}}")  # nada a traduzir
        self.assertEqual(stats.fallback, 0)
        self.assertEqual(len(manifest["en-US"]), 5)

    def test_second_run_does_nothing(self) -> None:
        _, manifest = self.run_locale(FakeTranslator())
        spy = FakeTranslator()
        stats, _ = self.run_locale(spy, manifest)
        self.assertEqual(spy.calls, 0)
        self.assertEqual(stats.skipped, 5)

    def test_handwritten_translation_is_kept_and_adopted(self) -> None:
        write(self.dir / "en-US.json", {"system": {"stop": "Shut down."}})
        stats, manifest = self.run_locale(FakeTranslator())
        result = json.loads((self.dir / "en-US.json").read_text(encoding="utf-8"))
        self.assertEqual(result["system"]["stop"], "Shut down.")
        self.assertEqual(stats.adopted, 1)
        self.assertIn("system.stop", manifest["en-US"])

    def test_force_overwrites_handwritten_text(self) -> None:
        write(self.dir / "en-US.json", {"system": {"stop": "Shut down."}})
        self.run_locale(FakeTranslator(), force=True)
        result = json.loads((self.dir / "en-US.json").read_text(encoding="utf-8"))
        self.assertEqual(result["system"]["stop"], "[en] Encerrado.")

    def test_changed_placeholders_are_retranslated(self) -> None:
        write(self.dir / "en-US.json", {"system": {"start": "Started (v{ver})", "stop": "Stopped."}})
        stats, _ = self.run_locale(FakeTranslator())
        result = json.loads((self.dir / "en-US.json").read_text(encoding="utf-8"))
        self.assertEqual(stats.fixed, 1)
        self.assertIn("{{version}}", result["system"]["start"])

    def test_lost_markers_discard_translation_and_stay_pending(self) -> None:
        stats, manifest = self.run_locale(FakeTranslator(break_markers=True))
        self.assertGreater(stats.fallback, 0)
        self.assertNotIn("system.start", manifest["en-US"])
        result = json.loads((self.dir / "en-US.json").read_text(encoding="utf-8"))
        self.assertEqual(result["system"]["start"], SOURCE["system"]["start"])

    def test_dry_run_never_touches_translator_or_files(self) -> None:
        stats, _ = self.run_locale(None, dry_run=True)
        self.assertFalse((self.dir / "en-US.json").exists())
        self.assertEqual(stats.new, 0)

    def test_postprocess_whatsapp_marks_and_french_punctuation(self) -> None:
        self.assertEqual(tr.postprocess("* Pong ! *", "*Pong!*", "en"), "*Pong!*")
        self.assertEqual(tr.postprocess("Salut !", "Olá!", "fr"), "Salut !")
        self.assertEqual(tr.postprocess("hello .", "Olá.", "en"), "Hello.")
        self.assertEqual(tr.postprocess("use the api", "Use a API", "en"), "Use the API")

    def test_google_lang_mapping(self) -> None:
        self.assertEqual(tr.google_lang("en-US"), "en")
        self.assertEqual(tr.google_lang("zh-CN"), "zh-cn")


if __name__ == "__main__":
    unittest.main()
