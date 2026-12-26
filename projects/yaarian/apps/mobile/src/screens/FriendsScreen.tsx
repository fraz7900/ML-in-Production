import type { Friendship } from "@yaarian/shared";
import { Pressable, Text } from "react-native";

import type { Loaded } from "../hooks/useLoader";
import type { FriendshipList } from "../api/endpoints";
import { Notice, Screen } from "../ui/kit";
import { SaidError } from "../ui/SaidError";
import { TOUCH_HEIGHT } from "../ui/theme";
import { useText } from "../ui/useStyles";

interface FriendsScreenProps {
  friends: Loaded<FriendshipList>;
  onOpen: (friendship: Friendship) => void;
  /** Why the open chat closed, if it did. */
  gone?: string | null;
}

export function FriendsScreen({ friends, onOpen, gone = null }: FriendsScreenProps) {
  const look = useText();
  const items = friends.data?.items ?? [];
  return (
    <Screen title="Friends">
      {gone === null ? null : <SaidError text={gone} />}
      <Notice text={friends.error} tone="error" />
      {items.length === 0 && !friends.loading ? <Notice text="No friends yet. Browse to find people and send a request." /> : null}
      {items.map((friendship) => (
        <Pressable key={friendship.id} accessibilityRole="button" onPress={() => onOpen(friendship)} style={{ paddingVertical: 10, minHeight: TOUCH_HEIGHT, justifyContent: "center" }}>
          <Text style={look.strong}>{friendship.friendHandle}</Text>
        </Pressable>
      ))}
    </Screen>
  );
}
