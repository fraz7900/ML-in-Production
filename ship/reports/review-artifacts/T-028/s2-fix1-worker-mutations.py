from pathlib import Path
import re
import subprocess

scratch = Path(__file__).parent
backend = Path("projects/yaarian/services/backend")
routes = backend / "src/consent/routes.ts"
confirmation = backend / "src/consent/confirmation.ts"

mutations = [
    (
        "301, 601, 602",
        "Advance watermark from the queued job before checking socket eligibility",
        routes,
        "        queueConsent(deliver, delivery, friendship, friend, friendState, authorize);",
        """        const queuedOffer = offerFor(friendship, friend, friendState);
        deliver([friend], async recipient => {
          await change(pool, async fresh => {
            const current = await activeFriendship(fresh, id, friend);
            await confirmOffer(fresh, current, friend, queuedOffer.receipt);
          });
          await delivery.event([recipient], { type: "consent.updated", state: friendState }, authorize, queuedOffer);
        });""",
        "301|601|602",
        5,
    ),
    (
        "302, 606",
        "Return a revision without persisting the confirmed projection or generation",
        confirmation,
        "  await db.query(`",
        "  if (revision !== 4) await db.query(`",
        "606",
        2,
    ),
    (
        "603",
        "Ignore the viewer's write stamp when selecting the queued friend offer",
        routes,
        "return consentValue(currentState) === consentValue(friendState) && current[stamp] === friendship[stamp];",
        "return consentValue(currentState) === consentValue(friendState);",
        "603",
        1,
    ),
    (
        "604",
        "Suppress the writer's WebSocket echo while returning the PUT offer",
        routes,
        "const ownOffer = queueConsent(deliver, delivery, friendship, me, state);",
        "const ownOffer = offerFor(friendship, me, state);",
        "604",
        1,
    ),
    (
        "302, 605",
        "Remove the still-mutual projection check while retaining the viewer's write stamp",
        routes,
        "return consentValue(currentState) === consentValue(friendState) && current[stamp] === friendship[stamp];",
        "return current[stamp] === friendship[stamp];",
        "605",
        1,
    ),
    (
        "607",
        "Advance the watermark when a GET takes a mutual snapshot",
        routes,
        "      return v2 ? offerFor(friendship, me, state) : state;",
        """      if (!v2) return state;
      const answer = offerFor(friendship, me, state);
      if (state.mutual) await confirmOffer(db, friendship, me, answer.receipt);
      return answer;""",
        "607",
        2,
    ),
    (
        "901",
        "Suppress a still-current friend offer when its generation changes",
        routes,
        "return consentValue(currentState) === consentValue(friendState) && current[stamp] === friendship[stamp];",
        "return consentValue(currentState) === consentValue(friendState) && current[stamp] === friendship[stamp] &&\n"
        "            current[`consent_generation_${theirs}`] === friendship[`consent_generation_${theirs}`];",
        "901",
        1,
    ),
]

for ids, label, path, old, new, select, expected in mutations:
    original = path.read_text()
    assert original.count(old) == 1, label
    try:
        path.write_text(original.replace(old, new))
        result = subprocess.run(
            ["npm", "test", "-w", "@yaarian/backend", "--", "src/consent-receipts.test.ts", "-t", select],
            cwd=backend.parent.parent,
            text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=45,
        )
    finally:
        path.write_text(original)
    found = re.search(r"^\s*Tests\s+(\d+) failed", result.stdout, re.MULTILINE)
    assertion = "AssertionError" in result.stdout
    actual = int(found[1]) if found else 0
    report = f"{ids} | {label} | {actual} assertion failures ({expected} expected)"
    print(report, flush=True)
    if result.returncode != 1 or not assertion or actual != expected or "TestTimeoutError" in result.stdout:
        print("\n".join(line for line in result.stdout.splitlines()
                        if "Timeout" in line or "AssertionError:" in line or " Tests " in line), flush=True)
        raise SystemExit(1)
