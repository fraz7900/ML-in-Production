import random
import subprocess
import sys

import pytest

from splits import group_split

SEEDS = [0, 1, 2, 7, 42, 12345, -5]
FRACTIONS = [0.1, 0.2, 0.25, 0.5, 0.8]


def repeated_groups(n_groups=40, rows_per_group=4):
    return [f"g{i}" for i in range(n_groups) for _ in range(rows_per_group)]


def labels_at(groups, idx):
    return {groups[i] for i in idx}


def test_no_leakage():
    groups = repeated_groups()
    for seed in SEEDS:
        for frac in FRACTIONS:
            train, test = group_split(groups, frac, seed)
            assert labels_at(groups, train).isdisjoint(labels_at(groups, test))


def test_partition_and_sorted():
    groups = repeated_groups()
    for seed in SEEDS:
        for frac in FRACTIONS:
            train, test = group_split(groups, frac, seed)
            assert set(train).isdisjoint(test)
            assert sorted(train + test) == list(range(len(groups)))
            assert train == sorted(train)
            assert test == sorted(test)


def test_deterministic_repeated_calls():
    groups = repeated_groups()
    assert group_split(groups, 0.3, 9) == group_split(groups, 0.3, 9)


def test_deterministic_across_processes():
    code = (
        "from splits import group_split;"
        "g=[f'g{i}' for i in range(30) for _ in range(3)];"
        "print(group_split(g,0.3,5))"
    )
    outs = {
        subprocess.run(
            [sys.executable, "-c", code],
            capture_output=True,
            text=True,
            check=True,
            env={"PYTHONHASHSEED": str(h), "PYTHONPATH": "."},
        ).stdout
        for h in (1, 2, 3)
    }
    assert len(outs) == 1


def test_seed_sensitivity():
    groups = repeated_groups(n_groups=100, rows_per_group=2)
    results = {tuple(group_split(groups, 0.3, s)[1]) for s in range(10)}
    assert len(results) > 1


def test_independent_of_row_order():
    groups = repeated_groups(n_groups=30, rows_per_group=3)
    shuffled = groups[:]
    random.Random(3).shuffle(shuffled)
    for seed in SEEDS:
        _, test_a = group_split(groups, 0.3, seed)
        _, test_b = group_split(shuffled, 0.3, seed)
        assert labels_at(groups, test_a) == labels_at(shuffled, test_b)


def test_input_not_mutated():
    groups = repeated_groups()
    copy = list(groups)
    group_split(groups, 0.3, 1)
    assert groups == copy


@pytest.mark.parametrize("bad", [0, 1, -0.1, 1.5, float("nan")])
def test_invalid_fraction(bad):
    with pytest.raises(ValueError):
        group_split(["a", "b"], bad, 0)


def test_empty_input():
    with pytest.raises(ValueError):
        group_split([], 0.5, 0)


def test_non_str_label():
    with pytest.raises(ValueError):
        group_split(["a", 1], 0.5, 0)  # type: ignore[list-item]


@pytest.mark.parametrize("groups", [["a"], ["a"] * 10])
def test_single_group_raises(groups):
    for frac in (0.1, 0.5, 0.9):
        with pytest.raises(ValueError):
            group_split(groups, frac, 0)


def test_dominant_group_small_fraction():
    groups = ["a"] * 90 + ["b"] * 10
    for seed in SEEDS:
        for frac in (0.2, 0.02):  # 0.02 exercises the smallest-group fallback
            train, test = group_split(groups, frac, seed)
            assert train == list(range(90))
            assert test == list(range(90, 100))


def test_dominant_group_large_fraction():
    groups = ["a"] * 90 + ["b"] * 10
    for seed in SEEDS:
        for frac in (0.8, 0.9):
            train, test = group_split(groups, frac, seed)
            assert train == list(range(90, 100))
            assert test == list(range(90))


def test_dominant_group_half_depends_on_seed():
    groups = ["a"] * 90 + ["b"] * 10
    sizes = {len(group_split(groups, 0.5, s)[1]) for s in range(30)}
    assert sizes == {10, 90}


def test_two_groups_one_each_side():
    sides = set()
    for seed in range(30):
        train, test = group_split(["a", "b"], 0.2, seed)
        assert len(train) == 1 and len(test) == 1
        sides.add(test[0])
    assert sides == {0, 1}


def test_fraction_accuracy_equal_groups_exact():
    groups = repeated_groups(n_groups=100, rows_per_group=5)
    for seed in SEEDS:
        for frac in FRACTIONS:
            _, test = group_split(groups, frac, seed)
            assert len(test) == round(frac * 500)


def test_fraction_accuracy_equal_groups_tolerance():
    groups = repeated_groups(n_groups=100, rows_per_group=5)
    for seed in (0, 1, 2):
        for k in range(1, 100):
            frac = k / 100
            _, test = group_split(groups, frac, seed)
            assert abs(len(test) / 500 - frac) <= 0.005 + 1e-9


def test_randomized_property():
    rng = random.Random(20240601)
    for _ in range(300):
        n = rng.randint(2, 60)
        n_labels = rng.randint(1, 12)
        groups = [f"s{rng.randrange(n_labels)}" for _ in range(n)]
        frac = rng.uniform(0.01, 0.99)
        seed = rng.randint(-1000, 1000)
        if len(set(groups)) < 2:
            with pytest.raises(ValueError):
                group_split(groups, frac, seed)
            continue
        train, test = group_split(groups, frac, seed)
        assert labels_at(groups, train).isdisjoint(labels_at(groups, test))
        assert sorted(train + test) == list(range(n))
        assert train == sorted(train) and test == sorted(test)
        assert train and test
