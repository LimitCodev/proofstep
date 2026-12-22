# Usage: python3 check_manifest.py manifest.yml [--proofstep]   (needs PyYAML)
import re, sys, yaml
d = yaml.safe_load(open(sys.argv[1], encoding='utf8')) or {}
m, p = d.get('modules') or {}, d.get('permissions') or {}
sc = p.get('scopes') or []
names = list(sc) if isinstance(sc, (list, dict)) else []
fails, warns = [], []
def F(c, t): fails.append(t) if c else None
def W(c, t): warns.append(t) if c else None
F(p.get('external'), 'EGRESS: permissions.external declared')
F('unsafe-' in str(p.get('content') or {}), 'CSP: unsafe-* in permissions.content')
F([s for s in names if s.startswith(('manage:', 'admin:'))], 'SCOPES: manage:/admin: scope present')
F(isinstance(sc, dict) and [k for k, v in sc.items() if (v or {}).get('allowImpersonation')], 'SCOPES: offline impersonation enabled')
W(len(names) > 6, f'SCOPES: {len(names)} scopes, justify each one')
for w in m.get('webtrigger') or []:
    F((w.get('response') or {}).get('type') != 'static', f"WEBTRIGGER {w.get('key')}: response is not static")
    W(True, f"WEBTRIGGER {w.get('key')}: platform does not authenticate it; verify in handler")
acts = {a['key']: str(a.get('actionVerb', '')).upper() for a in m.get('action') or []}
WR = re.compile(r'^(create|update|delete|set|add|save|record|approve|assign|transition|write|post|apply|remove|close|propose)', re.I)
for k, v in acts.items():
    F(v == 'GET' and WR.match(k), f'ACTION {k}: GET verb but the name suggests a write')
    F(v == '', f'ACTION {k}: missing actionVerb')
mcp = m.get('rovo:mcp') or []
for s in mcp:
    F([t for t in s.get('tools') or [] if acts.get(t) in ('DELETE', 'TRIGGER')], f"MCP {s.get('key')}: exposes DELETE/TRIGGER")
    W([t for t in s.get('tools') or [] if acts.get(t) in ('CREATE', 'UPDATE')], f"MCP {s.get('key')}: exposes CREATE/UPDATE, should only create proposals")
app = d.get('app') or {}
W(mcp and 'rovo' not in app, 'MCP: app.rovo metadata missing (required from 2027-01-05)')
W(mcp and any('jira' in s for s in names) and any('confluence' in s for s in names), 'MCP: Jira+Confluence scopes together; known consent bug with external clients')
W('storage:app' in names and 'report:personal-data' not in names, 'PRIVACY: storage without report:personal-data (OK only if no accountId/personal data is stored)')
F((app.get('runtime') or {}).get('name') not in ('nodejs22.x', 'nodejs24.x', 'nodejs26.x'), 'RUNTIME: unsupported Node.js runtime')
if '--proofstep' in sys.argv:  # read-only app: one scope, no storage, no background work, four GET tools
    F(names != ['read:jira-work'], f'PROOFSTEP scopes must be exactly read:jira-work, found {names}')
    F(isinstance(sc, dict), 'PROOFSTEP scopes must be a plain list')
    F(p.get('content'), 'PROOFSTEP permissions.content must be absent')
    F(app.get('storage'), 'PROOFSTEP app.storage must be absent')
    F(d.get('remotes'), 'PROOFSTEP remotes must be absent')
    F(app.get('licensing'), 'PROOFSTEP licensing blocks the installation link')
    allowed = {'jira:globalPage', 'jira:adminPage', 'action', 'rovo:mcp', 'rovo:agent', 'function'}
    F(set(m) - allowed, f'PROOFSTEP unexpected modules {sorted(set(m) - allowed)}')
    F([k for k, v in acts.items() if v != 'GET'], 'PROOFSTEP every action must be GET')
    F(set(acts) != {'verify_rule', 'explain_cost', 'optimize_rule', 'review_rule'}, f'PROOFSTEP unexpected actions {sorted(acts)}')
for t in fails: print('FAIL', t)
for t in warns: print('WARN', t)
print(f'{len(fails)} fail, {len(warns)} warn'); sys.exit(1 if fails else 0)
