"""Tests for the split-table Pandera schema."""

import polars as pl
import pytest
from pandera.errors import SchemaErrors

from schemas import validate_split_table

pytestmark = pytest.mark.schema


def make_table(**overrides: list) -> pl.DataFrame:
    columns = {
        "row_id": [0, 1, 2, 3],
        "group": ["a", "a", "b", "c"],
        "split": ["train", "train", "test", "train"],
    }
    return pl.DataFrame({**columns, **overrides})


def assert_rejected(df: pl.DataFrame) -> SchemaErrors:
    with pytest.raises(SchemaErrors) as excinfo:
        validate_split_table(df)
    return excinfo.value


def test_valid_table_passes_and_is_returned_unchanged() -> None:
    df = make_table()
    assert validate_split_table(df).equals(df)


def test_negative_row_id_fails() -> None:
    assert_rejected(make_table(row_id=[-1, 1, 2, 3]))


def test_duplicate_row_id_fails() -> None:
    assert_rejected(make_table(row_id=[0, 1, 1, 3]))


def test_null_group_fails() -> None:
    assert_rejected(make_table(group=["a", None, "b", "c"]))


def test_unknown_split_value_fails() -> None:
    assert_rejected(make_table(split=["train", "train", "val", "train"]))


def test_extra_column_fails() -> None:
    assert_rejected(make_table().with_columns(extra=pl.lit(1)))


def test_missing_column_fails() -> None:
    assert_rejected(make_table().drop("split"))


def test_float_row_id_fails_without_coercion() -> None:
    assert_rejected(make_table(row_id=[0.0, 1.0, 2.0, 3.0]))


def test_group_present_in_both_splits_fails() -> None:
    assert_rejected(make_table(split=["train", "test", "test", "train"]))


def test_lazy_validation_reports_several_errors_at_once() -> None:
    df = make_table(
        row_id=[-1, 1, 1, 3],
        group=["a", None, "b", "c"],
        split=["train", "train", "val", "train"],
    )
    errors = assert_rejected(df)
    assert len(errors.failure_cases) >= 3
    message = str(errors)
    assert "greater_than_or_equal_to" in message
    assert "not_nullable" in message
    assert "isin" in message
