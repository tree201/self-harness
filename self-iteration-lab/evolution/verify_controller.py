import json
import tempfile
from pathlib import Path

from controller import EvolutionController, PathEvaluator, SequenceModel
from evaluator import RemoteEvaluator

IMPROVED = """import re

def normalize(value):
    if value is None:
        return ""
    return re.sub(r"\\s+", " ", str(value)).strip().lower()
"""

REGRESSED = """def normalize(value):
    return "broken"
"""

CRASHED = """def normalize(value):
    raise RuntimeError("boom")
"""

TIMED_OUT = """def normalize(value):
    while True:
        pass
"""

EXCESSIVE_OUTPUT = """import sys
sys.stdout.write("x" * 1000000)

def normalize(value):
    return value
"""

FINAL = """import re
import unicodedata

def normalize(value):
    if value is None:
        return ""
    if isinstance(value, list):
        value = " ".join(str(item) for item in value)
    text = unicodedata.normalize("NFKC", str(value)).lower()
    text = re.sub(r"\\s+", " ", text).strip()
    return re.sub(r"\\s+([,!?;:])", r"\\1", text)
"""


class RecordingModel(SequenceModel):
    def __init__(self, sources):
        super().__init__(sources)
        self.feedback = []

    def generate(self, current, feedback, round_number):
        self.feedback.append(feedback)
        return super().generate(current, feedback, round_number)


def main():
    evaluator = PathEvaluator(RemoteEvaluator())
    output_limited = evaluator.evaluate_source(EXCESSIVE_OUTPUT)
    assert output_limited["status"] == "crash"
    with tempfile.TemporaryDirectory() as directory:
        model = RecordingModel([IMPROVED, IMPROVED, REGRESSED, CRASHED, TIMED_OUT, FINAL])
        controller = EvolutionController(
            evaluator,
            model,
            rounds=6,
            output_dir=directory,
        )
        result = controller.run()
        trajectory = result["trajectory"]
        assert trajectory[0]["accepted"] is True
        assert trajectory[1]["accepted"] is True
        assert trajectory[2]["accepted"] is False
        assert trajectory[2]["evaluation"]["score"] == trajectory[1]["evaluation"]["score"]
        assert trajectory[3]["accepted"] is False
        assert trajectory[4]["accepted"] is False
        assert trajectory[4]["evaluation"]["status"] == "crash"
        assert trajectory[5]["accepted"] is False
        assert trajectory[5]["evaluation"]["status"] == "timeout"
        assert trajectory[6]["accepted"] is True
        assert result["best"]["score"] == result["best"]["total"]
        assert Path(directory, "best.py").read_text() == FINAL
        persisted = json.loads(Path(directory, "trajectory.json").read_text())
        assert persisted == trajectory
        assert all(
            set(feedback) == {"score", "total", "failure_categories"}
            for feedback in model.feedback
        )
    print("PASS deterministic evolution controller")


if __name__ == "__main__":
    main()
