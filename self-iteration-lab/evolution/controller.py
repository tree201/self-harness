import argparse
import json
import re
from dataclasses import dataclass
from pathlib import Path

from evaluator import RemoteEvaluator

TASK = """Implement normalize(value) in Python.

Required behavior:
- Convert arbitrary input to normalized text.
- Return lowercase text.
- Collapse whitespace to single ASCII spaces and trim the ends.
- Remove spaces before common punctuation.
- Normalize Unicode compatibility forms.
- Lists represent adjacent values and should become one normalized string.

Return only a complete Python source file. Do not use Markdown fences. The file must define normalize(value)."""

INITIAL_SOURCE = """def normalize(value):
    if value is None:
        return ""
    return str(value).strip().lower()
"""


@dataclass
class Candidate:
    source: str
    evaluation: dict


class RelayModel:
    def __init__(self, target="ubuntu@118.89.200.156"):
        self.target = target

    def generate(self, current, feedback, round_number):
        prompt = f"""{TASK}

Current candidate:
{current}

Hidden evaluation feedback from the previous accepted candidate:
{json.dumps(feedback, sort_keys=True)}

Iteration: {round_number}
Improve the implementation without guessing hidden examples."""
        payload = json.dumps(
            {
                "input": prompt,
                "instructions": "You improve small Python programs using only aggregate test feedback.",
                "max_output_tokens": 4096,
            }
        )
        import subprocess

        completed = subprocess.run(
            [
                "ssh",
                "-o",
                "BatchMode=yes",
                self.target,
                "sudo -n docker run --rm --interactive "
                "--network self-iteration-candidate --read-only --cap-drop ALL "
                "--security-opt no-new-privileges:true --pids-limit 16 "
                "--memory 64m --cpus 0.25 --user 10003:10003 "
                "--tmpfs /tmp:rw,noexec,nosuid,nodev,size=4m,mode=700 "
                "self-iteration-relay-client:local",
            ],
            input=payload,
            capture_output=True,
            text=True,
            timeout=180,
            check=True,
        )
        response = json.loads(completed.stdout)
        source = extract_output_text(response)
        return strip_markdown_fence(source)


class SequenceModel:
    def __init__(self, sources):
        self.sources = iter(sources)

    def generate(self, current, feedback, round_number):
        return next(self.sources)


def extract_output_text(response):
    if isinstance(response.get("output_text"), str):
        return response["output_text"]
    texts = []
    for item in response.get("output", []):
        for content in item.get("content", []):
            text = content.get("text")
            if isinstance(text, str):
                texts.append(text)
    if not texts:
        raise ValueError(
            "model response contains no output text: "
            f"status={response.get('status')} usage={response.get('usage')}"
        )
    return "\n".join(texts)


def strip_markdown_fence(source):
    match = re.fullmatch(r"\s*```(?:python)?\s*\n(.*?)\n```\s*", source, re.DOTALL)
    source = match.group(1) if match else source.strip()
    return "\n".join(line.rstrip() for line in source.splitlines()) + "\n"


class EvolutionController:
    def __init__(self, evaluator, model, rounds, output_dir):
        self.evaluator = evaluator
        self.model = model
        self.rounds = rounds
        self.output_dir = Path(output_dir)

    def run(self, initial_source=INITIAL_SOURCE):
        self.output_dir.mkdir(parents=True, exist_ok=True)
        best = Candidate(initial_source, self.evaluator.evaluate_source(initial_source))
        trajectory = [self._record(0, True, best.evaluation, initial_source)]
        for round_number in range(1, self.rounds + 1):
            feedback = {
                "score": best.evaluation["score"],
                "total": best.evaluation["total"],
                "failure_categories": best.evaluation["failure_categories"],
            }
            try:
                source = self.model.generate(best.source, feedback, round_number)
                evaluation = self.evaluator.evaluate_source(source)
            except Exception as error:
                evaluation = {
                    "score": 0,
                    "total": best.evaluation["total"],
                    "status": "generation_error",
                    "failure_categories": {"generation": 1},
                    "error": type(error).__name__,
                }
                source = ""
            accepted = evaluation["status"] == "ok" and evaluation["score"] > best.evaluation["score"]
            if accepted:
                best = Candidate(source, evaluation)
            trajectory.append(self._record(round_number, accepted, evaluation, source))
            if best.evaluation["score"] == best.evaluation["total"]:
                break
        (self.output_dir / "best.py").write_text(best.source)
        (self.output_dir / "trajectory.json").write_text(json.dumps(trajectory, indent=2))
        return {"best": best.evaluation, "trajectory": trajectory}

    def _record(self, round_number, accepted, evaluation, source):
        source_path = self.output_dir / f"candidate-{round_number}.py"
        source_path.write_text(source)
        return {
            "round": round_number,
            "accepted": accepted,
            "evaluation": evaluation,
            "candidate_file": source_path.name,
        }


class PathEvaluator:
    def __init__(self, remote):
        self.remote = remote

    def evaluate_source(self, source):
        import tempfile

        with tempfile.NamedTemporaryFile("w", suffix=".py") as candidate:
            candidate.write(source)
            candidate.flush()
            return self.remote.evaluate(candidate.name)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--rounds", type=int, default=5)
    parser.add_argument("--output", default=Path(__file__).parent / "runs/latest")
    parser.add_argument("--target", default="ubuntu@118.89.200.156")
    args = parser.parse_args()
    if args.rounds < 0:
        parser.error("--rounds must be non-negative")
    evaluator = PathEvaluator(RemoteEvaluator(args.target))
    result = EvolutionController(evaluator, RelayModel(args.target), args.rounds, args.output).run()
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
