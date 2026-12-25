import { useEffect, useRef } from "react";
import { BackHandler } from "react-native";

/**
 * While the caller is on the screen, Android's back button does `onBack` and nothing else (F-T-048-373): for a screen
 * that lies over the app, where back means the button that changes nothing.
 */
export function useBackButton(onBack: () => void): void {
  const latest = useRef(onBack);
  latest.current = onBack;
  useEffect(() => {
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      latest.current();
      return true;
    });
    return () => back.remove();
  }, []);
}
