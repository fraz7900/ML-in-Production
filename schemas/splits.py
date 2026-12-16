"""Pandera schema for split tables (one row per sample, assigned to train or test).

Uses the polars backend: pandera pulls in no DataFrame library of its own, and polars
is the one DataFrame library approved for this repo.
"""

import pandera.polars as pa
import polars as pl

SPLIT_VALUES = ["train", "test"]


class SplitTable(pa.DataFrameModel):
    """Split table contract: unique non-negative row ids, a group label, a train/test flag."""

    row_id: int = pa.Field(ge=0, unique=True)
    group: str = pa.Field(nullable=False)
    split: str = pa.Field(isin=SPLIT_VALUES, nullable=False)

    @pa.dataframe_check
    @classmethod
    def group_in_single_split(cls, data: pa.PolarsData) -> pl.LazyFrame:
        """Every group must live on exactly one side of the split (no group leakage)."""
        return data.lazyframe.select(pl.col("split").n_unique().over("group") == 1)

    class Config:
        strict = True
        coerce = False


def validate_split_table(df: pl.DataFrame) -> pl.DataFrame:
    """Validate ``df`` against :class:`SplitTable`, collecting every error (``lazy=True``).

    Returns the validated frame. Raises ``pandera.errors.SchemaErrors`` on failure.

    Example: ``validate_split_table(pl.DataFrame({"row_id": [0, 1], "group": ["a", "b"],
    "split": ["train", "test"]}))`` returns the same two-row frame.
    """
    return SplitTable.validate(df, lazy=True)
