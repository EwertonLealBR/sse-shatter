"""Exercise the optional Python consumer against bytes emitted by the CLI."""

import asyncio
import base64
import json
import runpy
import subprocess
import sys
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]


def emit(offset):
    return subprocess.check_output(
        ["node", "bin/cli.js", "emit", "--fixture", "delta", "--case", f"split:{offset}"],
        cwd=ROOT, timeout=10,
    )


def consume(payload):
    return subprocess.run(
        [sys.executable, "-I", "-B", "examples/replay.py"], input=payload,
        cwd=ROOT, capture_output=True, timeout=10,
    )


class PythonReplay(unittest.TestCase):
    def test_readme_output(self):
        result = consume(emit(52))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stderr, b"")
        self.assertEqual(result.stdout.splitlines(), [
            b"Independent decoding: two replacement characters",
            b"Incremental decoding: OK",
        ])

    def assert_rejected(self, payload):
        result = consume(payload)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, b"")
        self.assertEqual(result.stderr.splitlines(), [
            b"Expected the synthetic delta fixture with --case split:52"
        ])

    def test_reject_neighbors_and_truncated_utf8(self):
        for offset in (51, 53):
            self.assert_rejected(emit(offset))
        record = json.loads(emit(52))
        tail = base64.b64decode(record["chunks"][1])
        record["chunks"][1] = base64.b64encode(tail + b"\xc3").decode()
        self.assert_rejected(json.dumps(record).encode())

    def test_split_label_alone_cannot_prove_where_the_character_broke(self):
        record = json.loads(emit(52))
        for first, last in [(b"a\xc3", b"\xa7" + "ão".encode()),
                            (b"x" * 51 + b"\xc3", b"\xa7 " + "ação".encode())]:
            record["chunks"] = [base64.b64encode(item).decode() for item in (first, last)]
            self.assert_rejected(json.dumps(record).encode())

    def test_bad_input_never_echoes_payload(self):
        for payload in (b"PRIVATE", b"null", b"{}", b'{"case":"split:52","chunks":["PRIVATE!",""]}'):
            self.assert_rejected(payload)


class PortableTextCases(unittest.TestCase):
    def probe(self, *args):
        return subprocess.run(
            [sys.executable, "-I", "-B", "examples/check_text.py", *args],
            cwd=ROOT, capture_output=True, timeout=10,
        )

    def test_portable_cases(self):
        result = self.probe()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout), {"checked": 2996, "failed": 0})

    def test_select_one_format(self):
        for name, count in [("chat", 1495), ("messages", 1501)]:
            with self.subTest(name=name):
                result = self.probe(name)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(json.loads(result.stdout), {"checked": count, "failed": 0})

    def test_splitlines_breaks_only_the_literal_wire(self):
        cases = json.loads((ROOT / "examples/text-cases.json").read_bytes())
        by_id = {case["id"]: case for case in cases}
        for code in ("2028", "2029", "0085"):
            with self.subTest(code=code):
                literal = by_id["chat.u" + code]["wire"]
                escaped = by_id["chat.u" + code + "-escaped"]["wire"]
                # A line-based JSON reader will see a truncated first payload.
                with self.assertRaises(json.JSONDecodeError):
                    json.loads(literal.splitlines()[0].removeprefix("data: "))
                first = json.loads(escaped.splitlines()[0].removeprefix("data: "))
                self.assertEqual(first["choices"][0]["delta"]["content"], "A" + chr(int(code, 16)) + "B")

    def test_broken_reader(self):
        for name, count in [("chat.utf8", 76), ("messages.utf8", 108)]:
            with self.subTest(name=name):
                result = self.probe("--broken", name)
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertEqual(json.loads(result.stdout), {
                    "checked": count, "failed": 9,
                    "first": {"id": name, "plan": "byte", "reason": "deltas"},
                })

    def test_unknown_case(self):
        result = self.probe("unknown")
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stdout, b"")


class AsyncTextCases(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        module = runpy.run_path(str(ROOT / "examples/check_text.py"))
        self.check = module["check_text_async"]
        self.reference = module["read_example"]

    async def test_awaitable_and_async_iterator(self):
        async def collect(fmt, chunks):
            return self.reference(fmt, chunks)

        async def stream(fmt, chunks):
            for delta in self.reference(fmt, chunks):
                yield delta

        for read, selector, count in [(collect, "chat", 1495), (stream, "messages", 1501)]:
            with self.subTest(selector=selector):
                result = await self.check(read, selector)
                self.assertEqual(result, {"checked": count, "failed": 0})

    async def test_delta_mismatch_does_not_echo_payload(self):
        async def stream(fmt, chunks):
            if len(chunks) == 1:
                yield "PRIVATE"
            else:
                yield self.reference(fmt, chunks)[0]

        self.assertEqual(await self.check(stream, "chat.utf8"), {
            "checked": 76, "failed": 1,
            "first": {"id": "chat.utf8", "plan": "whole", "reason": "deltas"},
        })

    async def test_reader_error_and_cancellation(self):
        async def broken(fmt, chunks):
            yield self.reference(fmt, chunks)[0]
            raise RuntimeError("PRIVATE")

        async def cancelled(fmt, chunks):
            raise asyncio.CancelledError

        result = await self.check(broken, "chat.u2028")
        self.assertEqual(result, {
            "checked": 99, "failed": 99,
            "first": {"id": "chat.u2028", "plan": "whole", "reason": "reader-threw"},
        })
        with self.assertRaises(asyncio.CancelledError):
            await self.check(cancelled)
        with self.assertRaises(ValueError):
            await self.check(broken, "unknown")
        with self.assertRaises(TypeError):
            await self.check(None)
