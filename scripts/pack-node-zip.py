"""Write the Node website zip from the current tree, then refresh the built copy."""
import os
import shutil
import zipfile

root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
skip = {"node_modules", "dist", ".git", "artifacts", "screenshots", "data", ".vercel", ".nitro"}
tmp = os.path.join(root, "public", ".election-relay-node.zip.tmp")
destinations = [os.path.join(root, "public", "election-relay-node.zip")]
static = os.path.join(root, ".vercel", "output", "static")
if os.path.isdir(static):
    destinations.append(os.path.join(static, "election-relay-node.zip"))

with zipfile.ZipFile(tmp, "w", compression=zipfile.ZIP_DEFLATED) as zout:
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in skip and not d.startswith(".git")]
        for name in filenames:
            full = os.path.join(dirpath, name)
            rel = os.path.relpath(full, root).replace("\\", "/")
            if rel.startswith("public/election-relay") or rel.startswith("public/.election-relay"):
                continue
            if ".nitro" in rel:
                continue
            zout.write(full, "election-relay-node/" + rel)

for dest in destinations:
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    shutil.copyfile(tmp, dest)
os.remove(tmp)
helper = os.path.join(root, "public", "project-file.html")
if os.path.isdir(static):
    shutil.copyfile(helper, os.path.join(static, "project-file.html"))
print(f"packed node zip to {len(destinations)} path(s)")
