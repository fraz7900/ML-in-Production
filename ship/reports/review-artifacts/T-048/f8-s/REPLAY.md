# F8 Astra review

Run from worktree root at 315100869609db2542666a1fd5025c4fae72f6db with these files in data/f8-s. The two F-T-048-*.test.ts files can also be copied into apps/mobile/__tests__ for a fix pass. The runner uses the existing Jest entry points as in-memory hosts, so stack excerpts in logs show those files. Read the named reproduction for the actual assertions. All tests run in band with --no-cache.

```sh
bash data/f8-s/run.sh head app __tests__/f5hApp.test.ts
bash data/f8-s/run.sh base app __tests__/f5hApp.test.ts
bash data/f8-s/run.sh head inherit __tests__/f5hApp.test.ts
bash data/f8-s/run.sh base inherit __tests__/f5hApp.test.ts
bash data/f8-s/run.sh head panel __tests__/f8ReportWords.test.ts
bash data/f8-s/run.sh head none __tests__/a7nReportAndBlock.test.ts __tests__/f5hApp.test.ts __tests__/f8ReportWords.test.ts __tests__/f5gApp.test.ts
bash data/f8-s/run.sh block none __tests__/f8ReportWords.test.ts
bash data/f8-s/run.sh claim none __tests__/f8ReportWords.test.ts
```

Base mode loads both changed production files from 964d5afd8f69f2d0c2f48efc17614e93af018846. Their Git blob IDs are 7f48ca16670f029109866c079b968562fde93d4f (base-outbox.ts) and a3ac5544ced80ab826e8d30a0e91bb0e9759d54b (base-panel.tsx). The third changed file is the new F8 test. The base comparison runs identical review tests on both revisions.

The app group includes eight same-message cases and twelve call checks with and without words, while present, dismissed or suspended. The inherit group compares replacement and unchanged fallback. The panel group covers two equal requests, session close, a wordless report and different replacement words. Platform checks use the React test host, iOS announcement spy and Android live region updates. No device or native screen reader was run.

The block fault allows a Block to replace an existing waiting thanks. The claim fault makes restoration conditional on the inner receipt also claiming thanks. Each marker executes at the altered line. Each run failed 1 of 13 tests, respectively 818 and 819. The clean F8 run passed 13 of 13, also included in the 131 passing tests in near.log.
