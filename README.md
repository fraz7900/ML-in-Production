# ML in Production

This is the single ML product repo served by the Paseo agent system. Run the checks with `bash scripts/check.sh`. Large files go through `shipctl store` (never commit data, checkpoints or large results), and GPU work goes through `shipctl gpu`.
