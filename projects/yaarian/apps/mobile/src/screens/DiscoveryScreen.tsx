import type { AccountId, ProfileCard } from "@yaarian/shared";
import { useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";

import type { ApiClient } from "../api/client";
import type { Catalog } from "../catalog";
import { messageFor } from "../hooks/useLoader";
import { createLatestOnly } from "../viewmodel/latestOnly";
import type { PracticeDoor } from "../viewmodel/practiceAsk";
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
import type { SafetyOutbox } from "../viewmodel/safetyOutbox";

/** Filtered browsing only: pick interests and/or languages, then page through the results. */
export function DiscoveryScreen({ api, catalog, own, blockPeer, outbox = null, practice = null }: { api: ApiClient; catalog: Catalog; own: ProfileCard; blockPeer?: (accountId: AccountId) => Promise<"ok" | "failed">; outbox?: SafetyOutbox | null; practice?: PracticeDoor | null }) {
  const [filters, setFilters] = useState<DiscoveryFilters>(EMPTY_FILTERS);
  const [list, setList] = useState<DiscoveryListState>(EMPTY_DISCOVERY);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ProfileCard | null>(null);

  // Each browse gets a number; changing the filters bumps it so a response for OLD filters is ignored.
  const latest = useRef(createLatestOnly());

  const changeFilters = (next: DiscoveryFilters) => {
    latest.current.invalidate();
    setFilters(next);
    setList(EMPTY_DISCOVERY);
    setSearched(false);
    setError(null);
  };

  const browse = async (cursor?: string) => {
    const query = discoveryQuery(filters, cursor);
    if (query === null) return;
    const mine = latest.current.begin();
    try {
      const page = await api.discover(query);
      if (!latest.current.isCurrent(mine)) return;
      setList((current) => appendPage(cursor === undefined ? EMPTY_DISCOVERY : current, page));
      setSearched(true);
      setError(null);
    } catch (failure) {
      if (latest.current.isCurrent(mine)) setError(messageFor(failure));
    }
  };

  if (selected !== null) {
    return <ProfileScreen api={api} profile={selected} own={own} onBack={() => setSelected(null)} outbox={outbox} practice={practice} {...(blockPeer === undefined ? {} : { blockPeer })} />;
  }

  return (
    <Screen title={DISCOVERY_LABELS.title}>
      <Notice text={DISCOVERY_LABELS.filterHint} />
      <Text style={{ fontWeight: "600" }}>{DISCOVERY_LABELS.interestsHeading}</Text>
      <Row>
        {catalog.interests.map((slug) => (
          <Chip key={slug} label={slug} selected={filters.interests.includes(slug)} onPress={() => changeFilters(toggleInterest(filters, slug, catalog))} />
        ))}
      </Row>
      <Text style={{ fontWeight: "600" }}>{DISCOVERY_LABELS.languagesHeading}</Text>
      <Row>
        {catalog.languages.map((code) => (
          <Chip key={code} label={code} selected={filters.languages.includes(code)} onPress={() => changeFilters(toggleLanguage(filters, code, catalog))} />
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
