"""The remaining F-T-039-446 mutants, and the old bridge test with only its helper's wait raised. Copies only."""
import mutate2 as m

C = m.C
m.MUTANTS = [
    ("C03 no count check", C, "tracks.length !== 1 || ", "tracks.length === 0 || "),
    ("C04 no kind check", C, ' || tracks.some((track) => track.kind !== "audio")', ""),
    ("C08 permission throw escapes", C, 'return "denied";\n      }', 'throw new Error("x");\n      }'),
    ("C10 no notify on setEnabled", C, "raw.enabled = enabled;\n      notify();", "raw.enabled = enabled;"),
    ("C11 ended not heard", C, '["ended", "mute", "unmute"]', '["mute", "mute", "unmute"]'),
    ("C12 unmute not heard", C, '["ended", "mute", "unmute"]', '["ended", "mute", "mute"]'),
]


def old_test() -> None:
    import check_probes as p

    suite = p.SUITES[0]
    old = p.at(p.BASE, suite)
    raised = old.replace("AUDIO_CONFIRM_TIMEOUT_MS + 100", "AUDIO_CONFIRM_TIMEOUT_MS + 350")
    assert raised != old
    (p.APP / suite).write_text(raised)
    p.jest("old bridge tests, helper waits 250 ms longer", [suite])
    (p.APP / suite).write_text(p.at(p.HEAD, suite))


if __name__ == "__main__":
    from pathlib import Path
    head = Path(m.ROOT / "projects/yaarian/apps/mobile/src/calls" / m.A).read_text()
    (m.ROOT / "data/pr201-r2-mut/3/apps/mobile/src/calls" / m.A).write_text(head)  # copy 3 was edited for A08
    m.main()
    old_test()
