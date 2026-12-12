#!/usr/bin/env python3
"""Checks for issue #93 (Operator Zero onboard MVP), AC1-AC3. Read-only apart from temp dirs.

AC1: operator:init creates all 5 files and refuses a non-empty dest without --force.
AC2: the dogfood pack has zero example-co placeholders (Hermes dry-run runs separately in CI).
AC3: agent-graph.json holds only the parent plus workflow sub-agents, and no new Board/roster seats.
"""
import json, os, re, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PACK = os.path.join(ROOT, "operators", "operator-zero")
FILES = ["company.md", "operator.md", "identity.md", "agent-graph.json", "mstrmnd.host.json"]
ALLOWED = re.compile(r"^(operator-agent|workspace-scout|workflow-[a-z0-9-]+)$")
errors = []

with tempfile.TemporaryDirectory() as tmp:
    dest = os.path.join(tmp, "pack")
    init = [sys.executable, os.path.join(ROOT, "scripts", "init-operator-pack.py"), "--dir", dest]
    r = subprocess.run(init, capture_output=True, text=True)
    if r.returncode != 0:
        errors.append("AC1: operator:init failed: " + r.stderr.strip())
    missing = [f for f in FILES if not os.path.isfile(os.path.join(dest, f))]
    if missing:
        errors.append("AC1: operator:init did not create " + ", ".join(missing))
    again = subprocess.run(init, capture_output=True, text=True)
    if again.returncode == 0:
        errors.append("AC1: operator:init overwrote a non-empty dest without --force")
    forced = subprocess.run(init + ["--force"], capture_output=True, text=True)
    if forced.returncode != 0:
        errors.append("AC1: operator:init --force failed")

for f in FILES:
    p = os.path.join(PACK, f)
    if not os.path.isfile(p):
        errors.append("AC2: dogfood pack missing " + f)
        continue
    if re.search(r"example-co|Example Company|example-operator|Example Operator", open(p).read()):
        errors.append("AC2: placeholder left in operators/operator-zero/" + f)

graph = json.load(open(os.path.join(PACK, "agent-graph.json")))
ids = [a.get("id", "") for a in graph.get("agents", [])]
parents = [a for a in graph.get("agents", []) if a.get("role") == "parent"]
if len(parents) != 1:
    errors.append("AC3: agent-graph must have exactly one parent")
for i in ids:
    if not ALLOWED.match(i):
        errors.append("AC3: agent-graph id not allowed: " + i)
for a in graph.get("agents", []):
    for s in a.get("subAgents", []):
        if s not in ids:
            errors.append("AC3: sub-agent %s is not declared" % s)

for e in errors:
    print("operator-pack: " + e, file=sys.stderr)
if not errors:
    print("operator-pack: AC1-AC3 OK (%d agents: %s)" % (len(ids), ", ".join(ids)))
sys.exit(1 if errors else 0)
