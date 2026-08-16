import json
import subprocess
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class TestCase:
    category: str
    input: object
    expected: object


HIDDEN_CASES = (
    TestCase("basic", "  Hello   WORLD  ", "hello world"),
    TestCase("basic", "multiple\tspaces\nand lines", "multiple spaces and lines"),
    TestCase("punctuation", "Hello , world !", "hello, world!"),
    TestCase("punctuation", "Wait...  What ?", "wait... what?"),
    TestCase("unicode", "  CAFÉ  déjà VU ", "café déjà vu"),
    TestCase("unicode", "ＡＢＣ　１２３", "abc 123"),
    TestCase("empty", "   \t\n", ""),
    TestCase("non-string", None, ""),
    TestCase("non-string", 42, "42"),
    TestCase("non-string", [" A ", "B"], "a b"),
)


class RemoteEvaluator:
    def __init__(self, target="ubuntu@118.89.200.156", timeout_seconds=3):
        self.target = target
        self.timeout_seconds = timeout_seconds

    def evaluate(self, candidate_path):
        source = Path(candidate_path).read_text()
        passed = 0
        failures = {}
        status = "ok"
        for case in HIDDEN_CASES:
            result = self._run_case(source, case.input)
            if result["status"] == "ok" and result["value"] == case.expected:
                passed += 1
                continue
            failure = result["status"]
            failures[case.category] = failures.get(case.category, 0) + 1
            if failure in {"crash", "timeout"}:
                status = failure
                failures["runtime"] = failures.get("runtime", 0) + 1
                break
        return {
            "score": passed,
            "total": len(HIDDEN_CASES),
            "status": status,
            "failure_categories": failures,
        }

    def _run_case(self, source, input_value):
        request = json.dumps({"source": source, "input": input_value}, ensure_ascii=False)
        command = [
            "ssh",
            "-o",
            "BatchMode=yes",
            self.target,
            "sudo -n /usr/local/libexec/self-iteration-run-case",
        ]
        try:
            completed = subprocess.run(
                command,
                input=request,
                capture_output=True,
                text=True,
                timeout=self.timeout_seconds + 5,
                check=False,
            )
        except subprocess.TimeoutExpired:
            return {"status": "timeout"}
        if completed.returncode != 0:
            return {"status": "crash"}
        try:
            response = json.loads(completed.stdout)
        except json.JSONDecodeError:
            return {"status": "crash"}
        return response
