import type { Friendship } from "@yaarian/shared";
import { Pressable, Text } from "react-native";

import type { Loaded } from "../hooks/useLoader";
import type { FriendshipList } from "../api/endpoints";
import { Notice, PersonCircle, Screen } from "../ui/kit";
import { SaidError } from "../ui/SaidError";
import { radius, space } from "../ui/theme";
import { themed, useText } from "../ui/useStyles";

const FRIEND_ROW_HEIGHT = 56;

interface FriendsScreenProps {
  friends: Loaded<FriendshipList>;
  onOpen: (friendship: Friendship) => void;
  /** Why the open chat closed, if it did. */
  gone?: string | null;
}

export function FriendsScreen({ friends, onOpen, gone = null }: FriendsScreenProps) {
  const styles = useStyles();
  const look = useText();
  const items = friends.data?.items ?? [];
  return (
    <Screen title="Friends">
      {gone === null ? null : <SaidError text={gone} />}
      <Notice text={friends.error} tone="error" />
      {items.length === 0 && !friends.loading ? <Notice text="No friends yet. Browse to find people and send a request." /> : null}
      {items.map((friendship) => (
        <Pressable key={friendship.id} accessibilityRole="button" onPress={() => onOpen(friendship)} style={styles.row}>
          <PersonCircle name={friendship.friendHandle} />
          <Text style={[look.strong, styles.name]}>{friendship.friendHandle}</Text>
        </Pressable>
      ))}
    </Screen>
  );
}

const useStyles = themed((c) => ({
  row: { minHeight: FRIEND_ROW_HEIGHT, backgroundColor: c.tile, borderRadius: radius.tile, padding: space.medium, flexDirection: "row", alignItems: "center", gap: space.medium },
  name: { flex: 1 },
}));
