#!/usr/bin/env bash
# Static security gate for ProofStep. Usage: bash tools/verify.sh <app-root>   (read-only; exits 1 on any FAIL)
# Needs python3 with PyYAML, and network for `npm audit`. Keep check_manifest.py next to this file.
set -u; here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; cd "${1:-.}" || exit 2; rc=0
G=(grep -rnE --include=*.js --include=*.mjs --include=*.cjs --include=*.ts --include=*.jsx --include=*.tsx --exclude-dir=node_modules --exclude-dir=build --exclude-dir=dist --exclude=*.test.* --exclude=wasm-bytes.js --exclude=asm.js)
all=(); for d in src static shared; do [ -d "$d" ] && all+=("$d"); done
[ -d src ] && [ -d static ] || { echo "FAIL src/ and static/ are both required"; exit 1; }
show() { cut -c1-160 | head -8; }
# no|see <id> <message> <regex> <dirs...>
no()  { local id=$1 msg=$2 re=$3 hit; shift 3; hit=$("${G[@]}" "$re" "$@" 2>/dev/null); if [ -n "$hit" ]; then echo "FAIL $id $msg"; echo "$hit" | show; rc=1; else echo "ok   $id $msg"; fi; }
see() { local id=$1 msg=$2 re=$3 hit; shift 3; hit=$("${G[@]}" "$re" "$@" 2>/dev/null); if [ -n "$hit" ]; then echo "LOOK $id $msg"; echo "$hit" | show; else echo "ok   $id $msg"; fi; }

python3 -I "$here/check_manifest.py" manifest.yml --proofstep || rc=1
no  B1 "server never calls Jira or the network" '\b(requestJira|requestConfluence|requestBitbucket|requestGraph|asUser|asApp)\b|\bfetch\(|node:(http|https|net|dns)' src
no  B2 "no storage, queue or realtime package" "@forge/(kvs|storage|sql|object-store|events|realtime|llm)" "${all[@]}"
no  B3 "raw HTML or dynamic code" 'dangerouslySetInnerHTML|\.innerHTML|\beval\(|new Function\(|child_process' "${all[@]}"
# src/engine/ keeps only compiled engine code between calls, never customer data: review that file by hand.
hit=$("${G[@]}" '^(export )?(let|var) |^(export )?const [A-Za-z_]+ = new (Map|Set|WeakMap)\(' src 2>/dev/null | grep -v '^src/engine/'); if [ -n "$hit" ]; then echo "FAIL B4 module-level mutable state on the server"; echo "$hit" | show; rc=1; else echo "ok   B4 module-level mutable state on the server"; fi
no  B5 "browser keeps nothing after a reload" 'localStorage|sessionStorage|indexedDB|document\.cookie|caches\.open' static
no  B6 "logging of data objects" 'console\.[a-z]+\([^)]*\b(payload|context|logic|rule|rules|items|pairs|req|token|accountId|(err|error|e)\.(message|stack))\b' "${all[@]}"
no  B7 "hardcoded secret" '(AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|sk-[A-Za-z0-9_-]{20,}|ATATT[A-Za-z0-9_-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY)' "${all[@]}"
see B8 "Jira calls from the browser: only the six reads in SECURITY.md" '\brequestJira\(' static
hit=$(grep -rnEi --include=*.html --include=*.css --exclude-dir=node_modules --exclude-dir=dist '<(script|link|img|iframe)[^>]+https?://|@import|url\(["'"'"']?https?://' static 2>/dev/null); if [ -n "$hit" ]; then echo "FAIL B9 external resource in HTML or CSS"; echo "$hit" | show; rc=1; else echo "ok   B9 no external resource in HTML or CSS"; fi
for d in . $(find static -name package.json -not -path '*/node_modules/*' -exec dirname {} \;); do
  [ -f "$d/package-lock.json" ] || { echo "FAIL F1 $d/package-lock.json missing"; rc=1; continue; }
  echo "ok   F1 $d lockfile present"
  out=$(cd "$d" && npm audit --package-lock-only --audit-level=high 2>&1); a=$?
  if [ $a = 0 ]; then echo "ok   F2 $d npm audit"; else echo "FAIL F2 $d npm audit"; echo "$out" | tail -4; rc=1; fi
done
[ $rc = 0 ] && echo "GATE: pass (LOOK items still need a human or agent review)" || echo "GATE: fail"; exit $rc
