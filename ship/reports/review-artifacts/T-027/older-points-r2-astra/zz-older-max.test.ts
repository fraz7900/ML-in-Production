jest.mock("../src/screens/ChatScreen", () => jest.requireActual("./zz-older-max"));
require("./unfriend.test");
