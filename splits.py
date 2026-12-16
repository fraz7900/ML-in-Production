"""Group-aware train/test splitting."""

from collections import Counter
from hashlib import sha256


def _rank_key(seed: int, label: str) -> tuple[bytes, str]:
    digest = sha256(f"{seed}:{label}".encode("utf-8", "surrogatepass")).digest()
    return (digest, label)


def group_split(
    groups: list[str], test_fraction: float, seed: int
) -> tuple[list[int], list[int]]:
    """Split row indices into train/test so no group appears on both sides.

    ``groups[i]`` is the group label of row ``i``. Returns ``(train_idx,
    test_idx)``, both sorted ascending, disjoint, and together covering
    ``0..len(groups)-1`` exactly once.

    Strategy:
      * Unique labels are ranked by ``sha256(f"{seed}:{label}")`` (label as
        tie-break). This is stable across processes and Python versions and
        does not depend on row order.
      * ``test_fraction`` targets the fraction of *rows*:
        ``target_test = round(test_fraction * n)``. The smaller side is the
        one that gets filled (test if ``2 * target_test <= n``, otherwise
        train with target ``n - target_test``).
      * Groups are walked in ranked order; a whole group is added to the
        filled side only if it brings the row count strictly closer to the
        target (ties are skipped; after a skip the walk continues).
      * If the target is unreachable and no group qualified, the smallest
        group (first in ranked order on ties) is put on the filled side, so
        both sides are never empty. No error or warning is raised when the
        fraction is missed: callers should check ``len(test_idx)``.
      * Fewer than 2 unique groups raises ``ValueError``.

    Labels that are ``str`` subclasses (e.g. ``str``-Enum members) are
    canonicalized to plain ``str`` via ``str.__str__`` before grouping, so a
    subclass instance equal to a plain string is the same group and the split
    does not depend on row order or Python version. ``groups`` is not mutated.

    The fill is greedy, not an optimal "closest achievable" split (e.g. with
    group sizes 60/40 and fraction 0.4, some seeds put the 60-row group in
    test). Large groups are under-represented in small test sets: a group at
    least twice the filled side's target never goes on that side except via
    the fallback.

    Raises:
        ValueError: ``test_fraction`` not in the open interval (0, 1), empty
            ``groups``, a non-``str`` label, or fewer than 2 unique groups.
    """
    if not 0 < test_fraction < 1:
        raise ValueError(f"test_fraction must be in (0, 1), got {test_fraction!r}")
    if len(groups) == 0:
        raise ValueError("groups must not be empty")
    for label in groups:
        if not isinstance(label, str):
            raise ValueError(f"group labels must be str, got {label!r}")

    # str.__str__ yields the plain-str value even for subclasses (e.g. str-Enum)
    # that override __str__/__format__, so the split is version/order independent.
    labels = [str.__str__(label) for label in groups]

    sizes = Counter(labels)
    if len(sizes) < 2:
        raise ValueError(
            f"group_split needs at least 2 unique groups, got {len(sizes)}"
        )

    n = len(labels)
    ranked = sorted(sizes, key=lambda g: _rank_key(seed, g))

    target_test = round(test_fraction * n)
    fill_test = 2 * target_test <= n
    target = target_test if fill_test else n - target_test

    chosen: set[str] = set()
    count = 0
    for g in ranked:
        if abs(count + sizes[g] - target) < abs(count - target):
            chosen.add(g)
            count += sizes[g]
    if not chosen:
        chosen = {min(ranked, key=lambda g: sizes[g])}

    train: list[int] = []
    test: list[int] = []
    for i, g in enumerate(labels):
        if (g in chosen) == fill_test:
            test.append(i)
        else:
            train.append(i)
    return train, test
