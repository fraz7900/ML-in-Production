# A11 at 5bc63404

Run separately from projects/yaarian/apps/mobile. The four review tests contain assertions of the desired behaviour. The failure cases are expected to go red on the reviewed head. The day count uses simulated time, midpoint draws and an immediately failed status request. No device power was measured.

    timeout 150 ../../node_modules/.bin/jest --config ../../../../data/astra-a11/jest.config.js --runInBand --testTimeout=60000 astra-a11/

To demonstrate missed coverage, run each separately. The transform reports insertion on a cold cache. Both variants currently pass. The first disables only profile Block. The second freezes the state exposed to assistive technology while keeping both form updates.

    timeout 160 env DEAD_PROFILE=1 ../../node_modules/.bin/jest --config ../../../../data/astra-a11/jest.config.js --runInBand --testTimeout=60000 --runTestsByPath __tests__/walk.test.ts
    timeout 160 env DEAD_PROFILE=checkbox ../../node_modules/.bin/jest --config ../../../../data/astra-a11/jest.config.js --runInBand --testTimeout=60000 --runTestsByPath __tests__/walk.test.ts

The update-line test checks available space against one scaled em. It does not measure native layout. The dark chip check uses the actual rendered colours while saving, introduced after the six reviewed slices. See the six result files in the parent directory.
