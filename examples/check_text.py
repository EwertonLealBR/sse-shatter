"""Offline SSE text cases. Python 3.10+, standard library only."""
import argparse
import codecs
import inspect
import json
from pathlib import Path
import re


def read_example(format_name, chunks):
    """Decode incrementally and buffer the tiny fixture for field parsing."""
    decoder = codecs.getincrementaldecoder("utf-8-sig")()
    text = "".join(decoder.decode(chunk) for chunk in chunks) + decoder.decode(b"", final=True)
    fields, deltas = [], []
    # The last fragment is the incomplete line after the last terminator.
    for line in re.split(r"\r\n|\r|\n", text)[:-1]:
        if line:
            field, _, value = line.partition(":")
            if field == "data":
                fields.append(value.removeprefix(" "))
            continue
        if not fields:
            continue
        data = "\n".join(fields)
        fields.clear()
        if format_name == "chat" and data == "[DONE]":
            break
        obj = json.loads(data)
        if format_name == "chat":
            value = obj["choices"][0]["delta"].get("content")
        elif obj["type"] == "message_stop":
            break
        elif obj["type"] == "content_block_delta":
            value = obj["delta"].get("text")
        else:
            continue
        if isinstance(value, str):
            deltas.append(value)
    return deltas


def plans(raw, requested=None):
    if requested in (None, "whole"):
        yield "whole", [raw]
    if requested in (None, "byte"):
        yield "byte", [raw[i:i + 1] for i in range(len(raw))]
    for i in range(1, len(raw)):
        name = f"split:{i}"
        if requested in (None, "splits", name):
            yield name, [raw[:i], raw[i:]]


def _runs(read, case_id, requested):
    if not callable(read):
        raise TypeError("Expected a text delta reader")
    cases = json.loads(Path(__file__).with_name("text-cases.json").read_text(encoding="utf-8"))
    if case_id is not None:
        cases = [case for case in cases if case_id in (case["format"], case["id"])]
    if not cases:
        raise ValueError("Unknown text case")
    if requested is not None and (len(cases) != 1 or cases[0]["id"] != case_id):
        raise ValueError("A plan requires one text case ID")
    found = False
    for case in cases:
        for plan, chunks in plans(case["wire"].encode("utf-8"), requested):
            found = True
            yield case, plan, chunks
    if not found:
        raise ValueError("Invalid plan for this text case")


def _failure(report, case, plan, reason):
    report["failed"] += 1
    report.setdefault("first", {"id": case["id"], "plan": plan, "reason": reason})


def check_text(read, case_id=None, *, plan=None):
    report = {"checked": 0, "failed": 0}
    for case, current, chunks in _runs(read, case_id, plan):
        report["checked"] += 1
        try:
            if read(case["format"], chunks) != case["deltas"]:
                _failure(report, case, current, "deltas")
        except Exception:
            _failure(report, case, current, "reader-threw")
    return report


async def check_text_async(read, case_id=None, *, plan=None):
    """Run one plan at a time. Await a list or collect an async stream of deltas."""
    report = {"checked": 0, "failed": 0}
    for case, current, chunks in _runs(read, case_id, plan):
        report["checked"] += 1
        try:
            result = read(case["format"], chunks)
            if inspect.isawaitable(result):
                result = await result
            if hasattr(result, "__aiter__"):
                result = [delta async for delta in result]
            if result != case["deltas"]:
                _failure(report, case, current, "deltas")
        except Exception:
            _failure(report, case, current, "reader-threw")
    return report


def broken(format_name, chunks):
    text = "".join(chunk.decode("utf-8", errors="replace") for chunk in chunks)
    return read_example(format_name, [text.encode("utf-8")])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--broken", action="store_true", help="demonstrate per-chunk decoding")
    parser.add_argument("--plan", help="whole, byte, splits or split:N for one case ID")
    parser.add_argument("case_id", nargs="?", help="chat, messages or one case ID")
    args = parser.parse_args()
    try:
        result = check_text(broken if args.broken else read_example, args.case_id, plan=args.plan)
    except ValueError as error:
        parser.error(str(error))
    print(json.dumps(result, separators=(",", ":")))
    raise SystemExit(int(result["failed"] > 0))
