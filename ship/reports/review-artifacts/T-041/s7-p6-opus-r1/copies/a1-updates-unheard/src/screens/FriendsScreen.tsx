import type { Friendship } from "@yaarian/shared";
import { Pressable, Text } from "react-native";

import type { Loaded } from "../hooks/useLoader";
import type { FriendshipList } from "../api/endpoints";
import { Notice, Screen } from "../ui/kit";

export function FriendsScreen({ friends, onOpen }: { friends: Loaded<FriendshipList>; onOpen: (friendship: Friendship) => void }) {
  const items = friends.data?.items ?? [];
  return (
    <Screen title="Friends">
      <Notice text={friends.error} tone="error" />
      {items.length === 0 && !friends.loading ? <Notice text="No friends yet. Browse to find people and send a request." /> : null}
      {items.map((friendship) => (
        <Pressable key={friendship.id} accessibilityRole="button" onPress={() => onOpen(friendship)} style={{ paddingVertical: 10 }}>
          <Text style={{ fontWeight: "600" }}>{friendship.friendHandle}</Text>
        </Pressable>
      ))}
    </Screen>
  );
}
