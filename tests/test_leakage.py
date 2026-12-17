"""Leakage checks and Hypothesis property tests for ``splits.group_split``."""

import copy
from collections.abc import Sequence
from datetime import date

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from leakage import duplicate_keys, group_overlap, temporal_violations
from splits import group_split

pytestmark = pytest.mark.leakage

GROUPS_PER_FRACTION_CASE = 100
ROWS_PER_GROUP = 5
FRACTION_TOLERANCE = 0.005 + 1e-9


def assert_valid_group_split(
    groups: Sequence[str], train_idx: Sequence[int], test_idx: Sequence[int]
) -> None:
    """Split invariants: sorted, every row exactly once, no group on both sides."""
    n = len(groups)
    assert list(train_idx) == sorted(train_idx), "train_idx is not sorted ascending"
    assert list(test_idx) == sorted(test_idx), "test_idx is not sorted ascending"
    assert sorted([*train_idx, *test_idx]) == list(range(n)), "rows are not covered exactly once"
    overlap = group_overlap(groups, train_idx, test_idx)
    assert not overlap, f"groups on both sides: {overlap}"


unique_group_lists = st.lists(st.text(), min_size=2, max_size=40).filter(lambda g: len(set(g)) >= 2)
seeds = st.integers()
fractions = st.floats(min_value=0.0, max_value=1.0, exclude_min=True, exclude_max=True)


@st.composite
def groups_with_permutation(draw: st.DrawFn) -> tuple[list[str], list[int]]:
    groups = draw(unique_group_lists)
    return groups, draw(st.permutations(range(len(groups))))


# --- property tests on splits.group_split -------------------------------------------------


@settings(deadline=None)
@given(groups=unique_group_lists, test_fraction=fractions, seed=seeds)
def test_group_split_satisfies_invariants(groups: list[str], test_fraction: float, seed: int) -> None:
    train, test = group_split(groups, test_fraction, seed)
    assert_valid_group_split(groups, train, test)


@settings(deadline=None)
@given(groups=unique_group_lists, test_fraction=fractions, seed=seeds)
def test_group_split_is_deterministic(groups: list[str], test_fraction: float, seed: int) -> None:
    first = group_split(groups, test_fraction, seed)
    second = group_split(list(groups), test_fraction, seed)
    assert first == second


@settings(deadline=None)
@given(data=groups_with_permutation(), test_fraction=fractions, seed=seeds)
def test_group_split_is_row_order_invariant(
    data: tuple[list[str], list[int]], test_fraction: float, seed: int
) -> None:
    groups, p = data
    groups_p = [groups[p[i]] for i in range(len(groups))]
    _, test = group_split(groups, test_fraction, seed)
    _, test_p = group_split(groups_p, test_fraction, seed)
    assert {p[i] for i in test_p} == set(test)


@settings(deadline=None, max_examples=50)
@given(
    row_order=st.permutations(
        [f"g{i}" for i in range(GROUPS_PER_FRACTION_CASE) for _ in range(ROWS_PER_GROUP)]
    ),
    test_fraction=st.floats(min_value=0.05, max_value=0.95),
    seed=seeds,
)
def test_group_split_hits_requested_fraction(row_order: list[str], test_fraction: float, seed: int) -> None:
    train, test = group_split(row_order, test_fraction, seed)
    n_rows = GROUPS_PER_FRACTION_CASE * ROWS_PER_GROUP
    assert len(train) + len(test) == n_rows
    assert_valid_group_split(row_order, train, test)
    assert abs(len(test) / n_rows - test_fraction) <= FRACTION_TOLERANCE


# --- the invariant checker must catch leaks ------------------------------------------------

GROUPS = ["a", "a", "b", "b", "c", "c", "d", "d"]


def real_split() -> tuple[list[int], list[int]]:
    train, test = group_split(GROUPS, 0.5, seed=0)
    assert train and test
    assert_valid_group_split(GROUPS, train, test)
    return train, test


def test_checker_catches_group_moved_across_sides() -> None:
    train, test = real_split()
    moved = test[0]
    leaky_train = sorted([*train, moved])
    leaky_test = [i for i in test if i != moved]
    with pytest.raises(AssertionError, match="both sides"):
        assert_valid_group_split(GROUPS, leaky_train, leaky_test)
    assert group_overlap(GROUPS, leaky_train, leaky_test) == {GROUPS[moved]}


def test_checker_catches_dropped_row() -> None:
    train, test = real_split()
    with pytest.raises(AssertionError, match="exactly once"):
        assert_valid_group_split(GROUPS, train[1:], test)


def test_checker_catches_duplicated_row() -> None:
    train, test = real_split()
    duplicated = train[0]
    leaky_test = sorted([*test, duplicated])
    with pytest.raises(AssertionError):
        assert_valid_group_split(GROUPS, train, leaky_test)
    assert group_overlap(GROUPS, train, leaky_test) == {GROUPS[duplicated]}


def test_checker_catches_unsorted_indices() -> None:
    train, test = real_split()
    with pytest.raises(AssertionError, match="sorted"):
        assert_valid_group_split(GROUPS, train[::-1], test)
    with pytest.raises(AssertionError, match="sorted"):
        assert_valid_group_split(GROUPS, train, test[::-1])


# --- unit tests for the leakage functions --------------------------------------------------


def test_group_overlap_returns_shared_groups() -> None:
    assert group_overlap(["a", "a", "b", "c"], [0, 2], [1, 3]) == {"a"}


def test_group_overlap_is_empty_for_clean_split() -> None:
    assert group_overlap(["a", "a", "b"], [0, 1], [2]) == set()


def test_duplicate_keys_returns_shared_keys() -> None:
    assert duplicate_keys(["x", "y", "x", "z"], [0, 1], [2, 3]) == {"x"}


def test_temporal_violations_follow_train_order() -> None:
    dates = [date(2024, 1, 5), date(2024, 3, 1), date(2024, 2, 1), date(2024, 4, 1)]
    cutoff = date(2024, 2, 1)
    assert temporal_violations(dates, cutoff, [3, 0, 1, 2]) == [3, 1]


def test_temporal_violations_allow_dates_equal_to_cutoff() -> None:
    assert temporal_violations([5, 5], 5, [0, 1]) == []


@pytest.mark.parametrize("bad_index", [-1, 3, 100])
def test_functions_reject_out_of_range_indices(bad_index: int) -> None:
    values = ["a", "b", "c"]
    with pytest.raises(ValueError, match="train_idx"):
        group_overlap(values, [bad_index], [0])
    with pytest.raises(ValueError, match="test_idx"):
        group_overlap(values, [0], [bad_index])
    with pytest.raises(ValueError, match="train_idx"):
        duplicate_keys(values, [bad_index], [0])
    with pytest.raises(ValueError, match="test_idx"):
        duplicate_keys(values, [0], [bad_index])
    with pytest.raises(ValueError, match="train_idx"):
        temporal_violations([1, 2, 3], 2, [bad_index])


def test_functions_accept_empty_inputs() -> None:
    assert group_overlap([], [], []) == set()
    assert duplicate_keys([], [], []) == set()
    assert temporal_violations([], 0, []) == []
    assert group_overlap(["a"], [], []) == set()


def test_empty_values_reject_any_index() -> None:
    with pytest.raises(ValueError):
        group_overlap([], [0], [])


def test_functions_do_not_mutate_inputs() -> None:
    values = ["a", "b", "a", "c"]
    train, test = [0, 1], [2, 3]
    dates = [1, 2, 3, 4]
    snapshot = copy.deepcopy((values, train, test, dates))
    group_overlap(values, train, test)
    duplicate_keys(values, train, test)
    temporal_violations(dates, 2, train)
    assert (values, train, test, dates) == snapshot


def test_checker_catches_one_row_swapped_in_large_split() -> None:
    rows = [f"g{i}" for i in range(GROUPS_PER_FRACTION_CASE) for _ in range(ROWS_PER_GROUP)]
    train, test = group_split(rows, 0.3, seed=0)
    assert_valid_group_split(rows, train, test)
    first_train, first_test = train[0], test[0]
    leaky_train = sorted([*train[1:], first_test])
    leaky_test = sorted([*test[1:], first_train])
    with pytest.raises(AssertionError, match="both sides"):
        assert_valid_group_split(rows, leaky_train, leaky_test)
    assert group_overlap(rows, leaky_train, leaky_test) == {rows[first_train], rows[first_test]}


@pytest.mark.parametrize("bad_index", [True, False, 1.0, "1", None])
def test_functions_reject_non_int_indices(bad_index: object) -> None:
    values = ["a", "b", "c"]
    with pytest.raises(ValueError, match="train_idx"):
        group_overlap(values, [bad_index], [0])  # type: ignore[list-item]
    with pytest.raises(ValueError, match="test_idx"):
        duplicate_keys(values, [0], [bad_index])  # type: ignore[list-item]
    with pytest.raises(ValueError, match="train_idx"):
        temporal_violations([1, 2, 3], 2, [bad_index])  # type: ignore[list-item]
