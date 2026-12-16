"""Pure train/test leakage checks. No I/O; inputs are never mutated."""

from collections.abc import Hashable, Sequence
from typing import Any, TypeVar

K = TypeVar("K", bound=Hashable)


def _check_indices(indices: Sequence[int], length: int, name: str) -> None:
    """Raise ``ValueError`` for a non-int (``bool`` included) or out-of-range index.

    Valid indices are ``0..length-1``; negatives never wrap.
    """
    for i in indices:
        if not isinstance(i, int) or isinstance(i, bool):
            raise ValueError(f"{name} contains non-int index {i!r}")
        if i < 0 or i >= length:
            raise ValueError(f"{name} contains index {i}, valid range is 0..{length - 1}")


def _shared_values(values: Sequence[K], train_idx: Sequence[int], test_idx: Sequence[int]) -> set[K]:
    _check_indices(train_idx, len(values), "train_idx")
    _check_indices(test_idx, len(values), "test_idx")
    return {values[i] for i in train_idx} & {values[i] for i in test_idx}


def group_overlap(groups: Sequence[K], train_idx: Sequence[int], test_idx: Sequence[int]) -> set[K]:
    """Return the groups present on both the train and the test side.

    Example: ``group_overlap(["a", "a", "b"], [0], [1, 2]) == {"a"}``.

    Raises:
        ValueError: an index is negative or ``>= len(groups)``.
    """
    return _shared_values(groups, train_idx, test_idx)


def duplicate_keys(keys: Sequence[K], train_idx: Sequence[int], test_idx: Sequence[int]) -> set[K]:
    """Return the keys (e.g. record ids, content hashes) present on both sides.

    Example: ``duplicate_keys(["x", "y", "x"], [0, 1], [2]) == {"x"}``.

    Raises:
        ValueError: an index is negative or ``>= len(keys)``.
    """
    return _shared_values(keys, train_idx, test_idx)


def temporal_violations(dates: Sequence[Any], cutoff: Any, train_idx: Sequence[int]) -> list[int]:
    """Return the train indices ``i`` (in ``train_idx`` order) whose ``dates[i] > cutoff``.

    ``dates`` and ``cutoff`` need only be mutually comparable (dates, datetimes, numbers).

    Example: ``temporal_violations([1, 5, 9], 5, [0, 1, 2]) == [2]``.

    Raises:
        ValueError: an index is negative or ``>= len(dates)``.
    """
    _check_indices(train_idx, len(dates), "train_idx")
    return [i for i in train_idx if dates[i] > cutoff]
