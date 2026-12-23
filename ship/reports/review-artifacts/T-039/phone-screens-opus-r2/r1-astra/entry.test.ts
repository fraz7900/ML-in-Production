import {mountShimmed} from "../../projects/yaarian/apps/mobile/test-support/reactShim";
import CallHarness from "../../projects/yaarian/apps/mobile/dev/CallHarness";
import App from "../../projects/yaarian/apps/mobile/App";
import {registerRootComponent} from "expo";
jest.mock("../../projects/yaarian/apps/mobile/node_modules/react",()=>jest.requireActual("../../projects/yaarian/apps/mobile/test-support/reactShim").shimmedReact(jest.requireActual("../../projects/yaarian/apps/mobile/node_modules/react")));
jest.mock("expo-crypto",()=>({randomUUID:jest.fn()}));
jest.mock("expo-secure-store",()=>({}));
jest.mock("expo",()=>({registerRootComponent:jest.fn()}));
jest.mock("@livekit/react-native",()=>({registerGlobals:jest.fn()}));
test("without variable, entry registers App",()=>{
  delete process.env.EXPO_PUBLIC_CALL_HARNESS;
  require("../../projects/yaarian/apps/mobile/index");
  expect(registerRootComponent).toHaveBeenCalledWith(App);
});
test("1081: actual root given shell URL and phone command settings",()=>{
  process.env.EXPO_PUBLIC_API_URL="https://staging.example.org";
  process.env.EXPO_PUBLIC_APP_ENV="development";
  process.env.EXPO_PUBLIC_CALL_HARNESS="1";
  const root=mountShimmed(CallHarness,{}).render();
  expect(root.props.children.props.origins).toEqual({ok:true,http:"http://127.0.0.1:3000",ws:"ws://127.0.0.1:3000"});
});
