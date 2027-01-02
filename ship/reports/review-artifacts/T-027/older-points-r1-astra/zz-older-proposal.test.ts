jest.mock("../src/screens/ChatScreen", () => jest.requireActual("./zz-older-proposal-fixture"));
require("./zz-older-send.test");
