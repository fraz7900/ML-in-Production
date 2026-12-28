from pathlib import Path
import re

path = Path("projects/yaarian/services/backend/src/safety/erase/map.ts")
text = path.read_text()
text = re.sub(r"^type ", "export type ", text, flags=re.M)
text = text.replace('export type Statistics = "off" | "sampled";', '''export type SampleKind = "vocabulary" | "opaque-id" | "staff-code" | "number-time" | "external-id" | "empty";
export type Statistics = "off" | readonly ["sampled", SampleKind];
export type DeleteAction = "a" | "r" | "c" | "n" | "d";

// Select column groups whose own step, or the table step they inherit, matches the requested step.
// A group with the table's disposition follows the row; only emptied/reset/barred groups are changed in place.
// S6 counts "goes" tables and also checks the expired receipt hash and pending call inbox rows.''')
text = re.sub(r", countBeforeFinish: (true|false)", "", text)
text = text.replace("  countBeforeFinish: boolean;\n  countExemption?: string;\n", "")
text = text.replace("[link: string, disposition: Disposition, reason: string]", "[link: string, disposition: Disposition, reason: string, onDelete?: DeleteAction]")
text = text.replace("[statistics: Statistics, reason: string]", "[statistics: Statistics, reason: string, expression: string]")
text = text.replace('deleting the writer cascades.",', 'deleting the writer cascades.", "c",')
text = text.replace('"lock_seq", "line_id", "created_at"', '"lock_seq", "created_at"')
text = text.replace('      [["status"], "stays"', '      [["line_id"], "stays", "Random UUID links replacement accounts in one lineage.", ["sampled", "opaque-id"]],\n      [["status"], "stays"', 1)
text = text.replace('Already constrained to be null."]', 'Already constrained to be null.", ["sampled", "empty"]]')
text = text.replace('"Random writer and operation UUIDs."]', '"Random writer and operation UUIDs.", ["sampled", "opaque-id"]]')
text = text.replace('[["writer", "high", "last_off"], "goes", "Random writer UUID and ordering counters."]',
                    '[["writer"], "goes", "Random writer UUID.", ["sampled", "opaque-id"]],\n      [["high", "last_off"], "goes", "Writer ordering counters."]')
text = text.replace('"call_id", "closed_by"], "retained", "Opaque report, account, message, call and staff ids.", "sampled"]',
                    '"call_id"], "retained", "Opaque report, account, message and call ids.", "sampled"],\n'
                    '      [["closed_by"], "retained", "Short staff code links and counts an operator’s decisions.", ["sampled", "staff-code"]]')
text = text.replace('"report_id", "staff"], "stays", "Opaque account, report and staff ids.", "sampled"]',
                    '"report_id"], "stays", "Opaque account and report ids.", "sampled"],\n'
                    '      [["staff"], "stays", "Short staff code links and counts an operator’s actions.", ["sampled", "staff-code"]]')
text = text.replace('"Opaque LiveKit event, participant and Yaarian room ids.", "sampled"',
                    '"LiveKit values are stored before Yaarian checks their identifier shape; assumes exclusive Yaarian use of LiveKit.", ["sampled", "external-id"]')

expressions = {
    "accounts_handle.1": "lower(handle)",
    "active_call_pair.1": "LEAST(caller, callee)",
    "active_call_pair.2": "GREATEST(caller, callee)",
    "calls_one_live_per_person.1": "int8multirange(VARIADIC ARRAY[int8range(hashtextextended(caller, (0)::bigint), hashtextextended(caller, (0)::bigint), '[]'::text), int8range(hashtextextended(callee, (0)::bigint), hashtextextended(callee, (0)::bigint), '[]'::text)])",
    "pending_request_pair.1": "LEAST(sender, recipient)",
    "pending_request_pair.2": "GREATEST(sender, recipient)",
    "pending_talk_request_pair.1": "LEAST(requester, recipient)",
    "pending_talk_request_pair.2": "GREATEST(requester, recipient)",
}
lines = text.splitlines()
for index, line in enumerate(lines):
    if '"sampled"' in line and '["sampled",' not in line and not line.startswith("export type"):
        word = "opaque-id"
        if any(token in line for token in ("vocabulary", "catalog", "codes", "Version-controlled")):
            word = "vocabulary"
        if "quiet_hours" in line or "client_version" in line:
            word = "number-time"
        line = line.replace('"sampled"', f'["sampled", "{word}"]')
    for name, expression in expressions.items():
        if f'"{name}":' in line:
            last = line.rindex("]")
            line = f'{line[:last]}, "{expression}"{line[last:]}'
    lines[index] = line
path.write_text("\n".join(lines) + "\n")
