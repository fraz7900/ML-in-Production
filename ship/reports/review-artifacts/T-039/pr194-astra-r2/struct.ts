import "../../projects/yaarian/node_modules/react-native";
import type { Room } from "../../projects/yaarian/node_modules/livekit-client";
import type { SdkRoomLike } from "../../projects/yaarian/apps/mobile/src/calls/sdkMediaRoom";
declare const room: Room;
export const wrapped: SdkRoomLike = room;
