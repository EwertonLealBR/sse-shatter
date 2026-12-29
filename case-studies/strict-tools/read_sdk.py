"""Optional reader for the synthetic cases. Requires an existing Anthropic SDK."""
import base64
import json
import sys

import anthropic

if anthropic.__version__ == "2.23.0":
    import httpx2 as httpx
elif anthropic.__version__ == "0.73.0":
    import httpx
else:
    raise SystemExit("This comparison targets anthropic 0.73.0 or 2.23.0.")


class Wire(httpx.SyncByteStream):
    def __init__(self, chunks):
        self.chunks = chunks

    def __iter__(self):
        for chunk in self.chunks:
            yield base64.b64decode(chunk, validate=True)


def observe(chunks):
    def reply(request):
        return httpx.Response(200, stream=Wire(chunks), headers={"content-type": "text/event-stream"})

    transport = httpx.MockTransport(reply)
    with anthropic.Anthropic(
        api_key="offline", base_url="https://mock.invalid", max_retries=0,
        http_client=httpx.Client(transport=transport, trust_env=False),
    ) as client:
        with client.messages.stream(
            model="mock", max_tokens=128, messages=[{"role": "user", "content": "Weather?"}],
            tools=[{"name": "weather", "strict": True, "input_schema": {
                "type": "object", "additionalProperties": False, "required": ["city", "units"],
                "properties": {"city": {"type": "string"}, "units": {"type": "string"}},
            }}],
        ) as stream:
            events = [event.type for event in stream]
            return events[-1], stream.get_final_message()


names = {"complete", "closed-limit", "open-limit", "open-schema", "open-error",
         "eof-in-input", "eof-before-stop", "eof-in-stop"}
pending = {(name, plan) for name in names for plan in ("whole", "utf8", "byte")}
snapshots = {}
for line in sys.stdin:
    case = json.loads(line)
    key = (case["id"], case["plan"])
    if key not in pending:
        raise ValueError("Repeated or unknown case")
    pending.remove(key)
    try:
        last, message = observe(case["chunks"])
    except anthropic.APIStatusError as exc:
        if case["id"] != "open-error" or "simulated" not in str(exc):
            raise
        print(*key, "APIStatusError")
        continue
    print(*key, last, message.stop_reason, len(message.content))
    if case["id"] == "open-error":
        raise ValueError("Expected the simulated provider error")
    if (last == "message_stop" and message.stop_reason == "tool_use") != (case["id"] == "complete"):
        raise ValueError(key)
    if case["id"] in ("complete", "eof-before-stop", "eof-in-stop"):
        snapshots[key] = message.model_dump()
if pending:
    raise ValueError("Expected 24 cases")
if any(value != snapshots["complete", "whole"] for value in snapshots.values()):
    raise ValueError("The final message now differs across the full and cut responses")
