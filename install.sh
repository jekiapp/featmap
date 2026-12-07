#!/bin/sh
# Copy the framework into a PRD repository. Never overwrites an existing file.
set -eu
[ $# -eq 1 ] && [ -d "$1" ] || { echo "Usage: $0 /path/to/prd-repo" >&2; exit 2; }
from=$(cd "$(dirname "$0")" && pwd)
to=$(cd "$1" && pwd)
[ "$from" != "$to" ] || { echo "Target is featmap itself." >&2; exit 2; }
[ ! -e "$to/featuremap" ] || { echo "$to/featuremap already exists; nothing changed." >&2; exit 1; }

page=index.html
[ ! -e "$to/index.html" ] || page=featuremap.html
[ ! -e "$to/$page" ] || { echo "$to/$page already exists; nothing changed." >&2; exit 1; }

mkdir "$to/featuremap"
for f in model.js mindmap.js mindmap.css filesync.js serve.py model.test.mjs README.md; do
  cp "$from/featuremap/$f" "$to/featuremap/$f"
done
cp "$from/AGENTS.md" "$to/featuremap/AGENTS.md"
# Inside featuremap/, the README sits next to AGENTS.md.
python3 - "$to" <<'PY'
import json, os, sys, uuid
to = sys.argv[1]
guide = os.path.join(to, 'featuremap', 'AGENTS.md')
text = open(guide).read().replace('(featuremap/README.md)', '(README.md)')
open(guide, 'w').write(text)
starter = {'id': 'map-' + uuid.uuid4().hex[:10], 'text': os.path.basename(to), 'collapsed': False, 'children': [
    {'id': 'home', 'text': 'Home', 'collapsed': False, 'children': []}]}
open(os.path.join(to, 'featuremap', 'map.json'), 'w').write(json.dumps(starter, indent=2) + '\n')
PY
cp "$from/index.html" "$to/$page"

echo "Installed featuremap into $to"
if [ -e "$to/Makefile" ]; then
  echo "Kept your Makefile. Start with: python3 featuremap/serve.py 5765 ."
else
  cp "$from/Makefile" "$to/Makefile"
  echo "Start with: make start"
fi
echo "Then open http://localhost:5765/$([ "$page" = index.html ] || echo "$page")"
