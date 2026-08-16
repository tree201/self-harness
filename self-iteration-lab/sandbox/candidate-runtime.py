import importlib.util
import json
import sys

spec = importlib.util.spec_from_file_location("candidate", "/candidate/candidate.py")
candidate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(candidate)

request = json.load(sys.stdin)
result = candidate.normalize(request["input"])
json.dump({"result": result}, sys.stdout, ensure_ascii=False)
