import "react-native";
import type { Room } from "livekit-client";
import type { SdkRoomLike } from "./src/calls/sdkMediaRoom";
declare const room: Room;
export const wrapped: SdkRoomLike = room;
