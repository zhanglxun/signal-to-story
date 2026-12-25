"""Counts what each writer really did, from T3 Code's local record (read-only, only the threads named).
Usage: python3 process.py output/evals/<round> <case id>=<childThreadId> …      writes <round>/process.json"""
import json, os, re, sqlite3, sys
from datetime import datetime

round_dir, *pairs = sys.argv[1:]
db = sqlite3.connect(f"file:{os.path.expanduser('~/.t3/userdata/statev2.sqlite')}?mode=ro", uri=True)
out = {}
for pair in pairs:
    case, thread = pair.split("=", 1)
    rows = db.execute(
        "select type, updated_at, payload_json from orchestration_v2_projection_turn_items where thread_id = ? order by ordinal", (thread,)
    ).fetchall()
    if not rows:
        sys.exit(f"没有找到线程 {thread}")
    images = evals = asked = 0
    for kind, _, raw in rows:
        p = json.loads(raw)
        title, tool = str(p.get("title") or ""), json.dumps(p.get("input") or p.get("toolInput") or p.get("commandInput") or "", ensure_ascii=False)
        if kind == "dynamic_tool" and re.search(r"\.(png|jpe?g|webp|gif)\b", title + tool, re.I):
            images += 1
        # Opening the exam counts; the folder merely showing up in git status does not.
        if kind in ("dynamic_tool", "command_execution") and re.search(r"signal-discover/evals/(exam|README|history)", title + tool):
            evals += 1
        if kind == "user_message":
            asked += 1
    at = lambda s: datetime.fromisoformat(s.replace("Z", "+00:00"))
    out[case] = {
        "images": images,
        "read_evals": evals > 0,
        "minutes": round((at(rows[-1][1]) - at(rows[0][1])).total_seconds() / 60, 1),
        "needed_help": asked > 1,
        "steps": len(rows),
    }
json.dump(out, open(os.path.join(round_dir, "process.json"), "w"), ensure_ascii=False, indent=2)
print(json.dumps(out, ensure_ascii=False, indent=2))
