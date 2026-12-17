import type { ProfileCard } from "@yaarian/shared";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import type { ApiClient } from "../api/client";
import { INTEREST_SUGGESTIONS, LANGUAGE_SUGGESTIONS } from "../catalog";
import { useLoader, messageFor } from "../hooks/useLoader";
import { Button, Chip, Notice, Row, Screen } from "../ui/kit";
import {
  EMPTY_DISCOVERY,
  EMPTY_FILTERS,
  appendPage,
  canBrowse,
  discoveryQuery,
  toggleInterest,
  toggleLanguage,
  type DiscoveryListState,
  type DiscoveryFilters,
} from "../viewmodel/discovery";
import { DISCOVERY_LABELS } from "../viewmodel/labels";
import { ProfileScreen } from "./ProfileScreen";

/** Filtered browsing only: pick interests and/or languages, then page through the results. */
export function DiscoveryScreen({ api }: { api: ApiClient }) {
  const [filters, setFilters] = useState<DiscoveryFilters>(EMPTY_FILTERS);
  const [list, setList] = useState<DiscoveryListState>(EMPTY_DISCOVERY);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ProfileCard | null>(null);
  const ownProfile = useLoader(() => api.getMyProfile().catch(() => null));

  const browse = async (cursor?: string) => {
    const query = discoveryQuery(filters, cursor);
    if (query === null) return;
    try {
      const page = await api.discover(query);
      setList((current) => appendPage(cursor === undefined ? EMPTY_DISCOVERY : current, page));
      setSearched(true);
      setError(null);
    } catch (failure) {
      setError(messageFor(failure));
    }
  };

  if (selected !== null) {
    return <ProfileScreen api={api} profile={selected} own={ownProfile.data} onBack={() => setSelected(null)} />;
  }

  return (
    <Screen title={DISCOVERY_LABELS.title}>
      <Notice text={DISCOVERY_LABELS.filterHint} />
      <Text style={{ fontWeight: "600" }}>{DISCOVERY_LABELS.interestsHeading}</Text>
      <Row>
        {INTEREST_SUGGESTIONS.map((slug) => (
          <Chip key={slug} label={slug} selected={filters.interests.includes(slug)} onPress={() => setFilters(toggleInterest(filters, slug))} />
        ))}
      </Row>
      <Text style={{ fontWeight: "600" }}>{DISCOVERY_LABELS.languagesHeading}</Text>
      <Row>
        {LANGUAGE_SUGGESTIONS.map((code) => (
          <Chip key={code} label={code} selected={filters.languages.includes(code)} onPress={() => setFilters(toggleLanguage(filters, code))} />
        ))}
      </Row>
      <Button label={DISCOVERY_LABELS.search} disabled={!canBrowse(filters)} onPress={() => void browse()} />
      <Notice text={error} tone="error" />
      {list.items.map((card) => (
        <Pressable key={card.accountId} accessibilityRole="button" onPress={() => setSelected(card)} style={{ paddingVertical: 8 }}>
          <View>
            <Text style={{ fontWeight: "600" }}>{card.handle}</Text>
            <Text>{[...card.languages, ...card.interests].join(" · ")}</Text>
          </View>
        </Pressable>
      ))}
      {searched && list.items.length === 0 ? <Notice text={DISCOVERY_LABELS.empty} /> : null}
      {list.nextCursor === null ? null : (
        <Button label={DISCOVERY_LABELS.loadMore} kind="secondary" onPress={() => void browse(list.nextCursor ?? undefined)} />
      )}
    </Screen>
  );
}
