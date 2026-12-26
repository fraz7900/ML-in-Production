jest.mock("react-native-safe-area-context",()=>({
 ...jest.requireActual("react-native-safe-area-context"),
 SafeAreaProvider:function RootFrame(){throw new Error("A10 wrapper failed to draw")}
}));
