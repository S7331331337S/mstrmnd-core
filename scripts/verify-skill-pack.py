#!/usr/bin/env python3
"""Validate skills/operator-zero.manifest.json (issue #92).

Exit 0 on a valid manifest; non-zero on schema errors, a missing or invalid local
skill path, or any *.zip file tracked in the repo. --self-test proves each failure mode.
"""
import fnmatch, json, os, re, subprocess, sys, tempfile, shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = os.path.join("skills", "operator-zero.manifest.json")
SHA = re.compile(r"^[0-9a-f]{40}$")
SLUG = re.compile(r"^[a-z0-9][a-z0-9-]*$")


def tracked_files(root):
    try:
        out = subprocess.check_output(["git", "ls-files"], cwd=root, stderr=subprocess.DEVNULL, text=True)
        return out.splitlines()
    except Exception:
        files = []
        for base, dirs, names in os.walk(root):
            dirs[:] = [d for d in dirs if d not in (".git", "node_modules")]
            files += [os.path.relpath(os.path.join(base, n), root) for n in names]
        return files


def check(root):
    errors = []
    path = os.path.join(root, MANIFEST)
    try:
        m = json.load(open(path))
    except Exception as e:
        return ["manifest unreadable: %s" % e]
    if m.get("schemaVersion") != 1:
        errors.append("schemaVersion must be 1")
    if not re.match(r"^\d+\.\d+\.\d+$", str(m.get("version", ""))):
        errors.append("version must be semver")
    if "core" not in str(m.get("precedence", "")):
        errors.append("precedence must state that mstrmnd-core invariants win")
    for up in m.get("upstreams") or []:
        if not SHA.match(str(up.get("ref", ""))):
            errors.append("upstream %s must pin a 40-char commit SHA" % up.get("id"))
        if not re.match(r"^S7331331337S/[\w.-]+$", str(up.get("repo", ""))):
            errors.append("upstream %s repo must be an S7331331337S repo" % up.get("id"))
        if "mstrmnd/skill-pack" in json.dumps(up) or up.get("repo") == "S7331331337S/mstrmnd":
            errors.append("upstream %s must not pin the product skill-pack catalog" % up.get("id"))
    core = ((m.get("profiles") or {}).get("core") or {}).get("skills")
    if not isinstance(core, list) or not core:
        errors.append("profiles.core.skills must be a non-empty list")
        core = []
    excluded = [e.get("slug", "") for e in (m.get("exclusions") or {}).get("skills", [])]
    seen = set()
    for s in core:
        slug = s.get("slug", "")
        if not SLUG.match(slug):
            errors.append("bad slug %r" % slug)
        if slug in seen:
            errors.append("duplicate slug %s" % slug)
        seen.add(slug)
        if any(fnmatch.fnmatch(slug, pat) for pat in excluded):
            errors.append("core skill %s is on the exclusion list" % slug)
        if s.get("source") not in ("local", "invariant"):
            errors.append("%s: source must be local or invariant" % slug)
        if not s.get("surfaces"):
            errors.append("%s: surfaces required" % slug)
        p = s.get("path", "")
        full = os.path.join(root, p)
        if not p or not os.path.isfile(full):
            errors.append("%s: path %s does not exist" % (slug, p))
            continue
        if s.get("source") == "local":
            if not p.startswith("mstrmnd-os/agent/skills/") or not p.endswith(".md"):
                errors.append("%s: local skills live in mstrmnd-os/agent/skills/*.md" % slug)
            text = open(full).read()
            fm = re.match(r"^---\n(.*?)\n---\n", text, re.S)
            if not fm:
                errors.append("%s: missing frontmatter" % slug)
            else:
                name = re.search(r"^name:\s*(\S+)", fm.group(1), re.M)
                if not name or name.group(1) != slug:
                    errors.append("%s: frontmatter name must equal slug" % slug)
                if not re.search(r"^description:\s*\S", fm.group(1), re.M):
                    errors.append("%s: frontmatter description required" % slug)
    globs = (m.get("exclusions") or {}).get("globs") or []
    if "**/*.zip" not in globs:
        errors.append("exclusions.globs must include **/*.zip")
    for f in tracked_files(root):
        if f.lower().endswith(".zip"):
            errors.append("excluded artifact tracked in repo: %s" % f)
    return errors


def self_test():
    def clone():
        d = tempfile.mkdtemp(prefix="skillpack-")
        for rel in [MANIFEST] + [s["path"] for s in json.load(open(os.path.join(ROOT, MANIFEST)))["profiles"]["core"]["skills"]]:
            os.makedirs(os.path.join(d, os.path.dirname(rel)), exist_ok=True)
            shutil.copy(os.path.join(ROOT, rel), os.path.join(d, rel))
        return d
    cases = []
    d = clone(); cases.append(("valid manifest passes", check(d) == [])); shutil.rmtree(d)
    d = clone(); os.remove(os.path.join(d, "mstrmnd-os/agent/skills/vgpu.md"))
    cases.append(("broken local path fails", any("does not exist" in e for e in check(d)))); shutil.rmtree(d)
    d = clone(); mp = os.path.join(d, MANIFEST); m = json.load(open(mp)); m["schemaVersion"] = 2; m["upstreams"][0]["ref"] = "main"; json.dump(m, open(mp, "w"))
    errs = check(d); cases.append(("invalid schema fails", any("schemaVersion" in e for e in errs) and any("SHA" in e for e in errs))); shutil.rmtree(d)
    d = clone(); open(os.path.join(d, "skills", "vendored.zip"), "wb").write(b"PK")
    cases.append((".zip artifact fails", any(".zip" in e for e in check(d)))); shutil.rmtree(d)
    ok = True
    for name, passed in cases:
        print(("ok   " if passed else "FAIL ") + name)
        ok = ok and passed
    return 0 if ok else 1


if __name__ == "__main__":
    if "--self-test" in sys.argv:
        sys.exit(self_test())
    errs = check(ROOT)
    for e in errs:
        print("skill-pack: " + e, file=sys.stderr)
    if not errs:
        print("skill-pack: operator-zero manifest OK")
    sys.exit(1 if errs else 0)
