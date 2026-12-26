import {mount} from "../../projects/yaarian/apps/mobile/test-support/realApp/mount";
import React from "react";
import App from "../../projects/yaarian/apps/mobile/App";
test("default entry should survive first drawing",()=>{
 jest.useFakeTimers();
 const frame=mount(React.createElement(App));
 const visible=frame.text();frame.unmount();jest.useRealTimers();
 expect([visible,frame.problems]).toEqual([expect.any(String),[]]);
});
