fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/readyz', { signal: AbortSignal.timeout(5000) }).then((r) => process.exit(r.ok ? 0 : 3), () => process.exit(3))
