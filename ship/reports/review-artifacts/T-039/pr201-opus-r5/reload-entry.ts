declare const module: any; declare const global: any;
if (module.hot) module.hot.accept();
if (global.setBeforeLoad) global.wrote = Reflect.set(process.env, "EXPO_PUBLIC_APP_ENV", "development");
global.api = require("../../projects/yaarian/apps/mobile/src/calls/nativeBridges");
