if (process.env.ERASING === "all" && process.env.FILES === "on" && process.env.FILES_MAX_TOTAL_MB && process.env.FILES_MAX_EVIDENCE_MB) {
  process.stderr.write("fault_all_complete\n")
  process.exit(1)
}
