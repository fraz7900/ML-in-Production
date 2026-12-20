import { ConfirmQueue } from "../src/sync/confirmQueue";
import { RevisionResource } from "../src/sync/revisionResource";

test("1822 a GET must not publish the old mutual value as verified during settlement", async () => {
  type Value = { mutual: boolean; revision: number };
  const queue = new ConfirmQueue<string>({
    receiptOf: receipt => receipt,
    confirm: async () => 2,
    later: () => () => undefined,
    onUnresolved: count => resource.setUnresolved(count),
  });
  const resource: RevisionResource<Value, { mutual: boolean }> = new RevisionResource<Value, { mutual: boolean }>({
    read: async () => {
      const revision = await new Promise<number>((resolve, reject) => {
        queue.enqueue("OFF", "read", {done: resolve, failed: reject});
      });
      return {mutual: false, revision};
    },
    write: async () => null,
    fields: {mutual: value => value.mutual},
    same: (a,b) => a.revision === b.revision,
    revision: value => value.revision,
    isAmbiguous: () => false,
    describe: () => null,
  });
  resource.offer({mutual: true, revision: 1});
  const published: number[] = [];
  resource.subscribe(() => {
    const {checking, confirmed} = resource.getSnapshot();
    if (!checking && confirmed) published.push(confirmed.revision);
  });
  await resource.refresh();
  expect(published).toEqual([2]);
});
