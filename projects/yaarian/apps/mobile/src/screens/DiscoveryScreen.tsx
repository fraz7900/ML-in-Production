import type { AccountId, ProfileCard } from "@yaarian/shared";
import { useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";

import type { ApiClient } from "../api/client";
import type { Catalog } from "../catalog";
import { messageFor } from "../hooks/useLoader";
import { useResync } from "../hooks/useResync";
import { createLatestOnly } from "../viewmodel/latestOnly";
import type { PracticeDoor } from "../viewmodel/practiceAsk";
import { Button, Chip, Notice, PersonCircle, Row, Screen, Tile } from "../ui/kit";
import { commonLines, interestName, languageName } from "../viewmodel/displayNames";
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
import { SaidError } from "../ui/SaidError";
import { radius, space, TOUCH_HEIGHT } from "../ui/theme";
import { themed, useText } from "../ui/useStyles";
import { PROFILE_GONE_TEXT } from "../viewmodel/goneTexts";
import type { SafetyOutbox } from "../viewmodel/safetyOutbox";

/** Filtered browsing only: pick interests and/or languages, then page through the results. */
export function DiscoveryScreen({ api, catalog, own, blockPeer, outbox = null, practice = null, resyncs = 0 }: { api: ApiClient; catalog: Catalog; own: ProfileCard; blockPeer?: (accountId: AccountId) => Promise<"ok" | "failed">; outbox?: SafetyOutbox | null; practice?: PracticeDoor | null; resyncs?: number }) {
  const look = useText();
  const styles = useStyles();
  const [filters, setFilters] = useState<DiscoveryFilters>(EMPTY_FILTERS);
  const [list, setList] = useState<DiscoveryListState>(EMPTY_DISCOVERY);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ProfileCard | null>(null);
  const [gone, setGone] = useState(false);
  /** How many pages the list on screen was made of. */
  const pages = useRef(0);

  // Each browse gets a number; changing the filters bumps it so a response for OLD filters is ignored.
  const latest = useRef(createLatestOnly());
  /** The person's own browsing has no answer yet. */
  const browsing = useRef(false);

  const changeFilters = (next: DiscoveryFilters) => {
    latest.current.invalidate();
    pages.current = 0;
    setGone(false);
    setFilters(next);
    setList(EMPTY_DISCOVERY);
    setSearched(false);
    setError(null);
  };

  const browse = async (cursor?: string) => {
    const query = discoveryQuery(filters, cursor);
    if (query === null) return;
    const mine = latest.current.begin();
    browsing.current = true;
    try {
      const page = await api.discover(query);
      if (!latest.current.isCurrent(mine)) return;
      browsing.current = false;
      pages.current = cursor === undefined ? 1 : pages.current + 1;
      setList((current) => appendPage(cursor === undefined ? EMPTY_DISCOVERY : current, page));
      setSearched(true);
      setError(null);
    } catch (failure) {
      if (!latest.current.isCurrent(mine)) return;
      browsing.current = false;
      setError(messageFor(failure));
    }
  };

  // Read again, but only a list of one page: a longer one is left as the person reads it, until the next search
  // (D-533). Nor while a next page is under way, which would leave a hole behind the new first one (F-T-052-336). A
  // read that fails changes nothing, nor does one that a newer read or the person's own browsing has overtaken (287).
  const rereads = useRef(createLatestOnly());
  const reread = async () => {
    const query = discoveryQuery(filters);
    if (pages.current !== 1 || browsing.current || query === null) return;
    const at = latest.current.peek();
    const mine = rereads.current.begin();
    const page = await api.discover(query);
    // Any browsing since then has moved `latest` on.
    if (!rereads.current.isCurrent(mine) || !latest.current.isCurrent(at)) return;
    setList(appendPage(EMPTY_DISCOVERY, page));
  };
  useResync(resyncs, () => void reread().catch(() => undefined));

  const shown = useRef(selected);
  shown.current = selected;
  const visitSeq = useRef(0);
  const openProfile = (card: ProfileCard) => {
    visitSeq.current += 1;
    setGone(false);
    setSelected(card);
  };
  const closeProfile = () => {
    visitSeq.current += 1;
    setSelected(null);
  };
  const profileGone = (accountId: AccountId, visit?: number) => {
    // A stale 404 from an earlier visit neither closes a reopened profile nor removes it from the list (F-T-052-446).
    if (visit !== undefined && visit !== visitSeq.current) return;
    setList((current) => ({ ...current, items: current.items.filter((card) => card.accountId !== accountId) }));
    // The sentence is only about the profile on the screen, not about one that was left (F-T-052-288).
    if (shown.current?.accountId !== accountId) return;
    visitSeq.current += 1;
    setSelected(null);
    setGone(true);
  };

  if (selected !== null) {
    const visit = visitSeq.current;
    return <ProfileScreen key={visit} api={api} resyncs={resyncs} onGone={(accountId) => profileGone(accountId, visit)} profile={selected} own={own} onBack={closeProfile} outbox={outbox} practice={practice} {...(blockPeer === undefined ? {} : { blockPeer })} />;
  }

  return (
    <Screen title={DISCOVERY_LABELS.title}>
      {gone ? <SaidError text={PROFILE_GONE_TEXT} /> : null}
      <Notice text={DISCOVERY_LABELS.filterHint} />
      <Tile>
        <Text style={look.strong}>{DISCOVERY_LABELS.interestsHeading}</Text>
        <Row>
          {catalog.interests.map((slug) => (
            <Chip key={slug} label={interestName(slug)} selected={filters.interests.includes(slug)} onPress={() => changeFilters(toggleInterest(filters, slug, catalog))} />
          ))}
        </Row>
        <Text style={look.strong}>{DISCOVERY_LABELS.languagesHeading}</Text>
        <Row>
          {catalog.languages.map((code) => (
            <Chip key={code} label={languageName(code)} selected={filters.languages.includes(code)} onPress={() => changeFilters(toggleLanguage(filters, code, catalog))} />
          ))}
        </Row>
      </Tile>
      <Button label={DISCOVERY_LABELS.search} disabled={!canBrowse(filters)} onPress={() => void browse()} />
      <Notice text={error} tone="error" />
      {list.items.map((card) => {
        const shared = commonLines(own, card);
        return (
          <Pressable key={card.accountId} accessibilityRole="button" onPress={() => openProfile(card)} style={styles.card}>
            <View style={styles.head}>
              <PersonCircle name={card.handle} />
              <View style={styles.meta}>
                <Text style={look.strong}>{card.handle}</Text>
                {shared.map((line) => (
                  <Text key={line} style={look.small}>{line}</Text>
                ))}
              </View>
            </View>
            <Row>
              {card.languages.map((code) => (
                <View key={`l:${code}`} style={styles.tag}>
                  <Text style={look.small}>{languageName(code)}</Text>
                </View>
              ))}
              {card.interests.map((slug) => (
                <View key={`i:${slug}`} style={styles.tag}>
                  <Text style={look.small}>{interestName(slug)}</Text>
                </View>
              ))}
            </Row>
            {card.bio === undefined ? null : (
              <View style={{ gap: 2 }}>
                <Text style={look.small}>In their own words</Text>
                <Text style={look.body} numberOfLines={2}>{card.bio}</Text>
              </View>
            )}
          </Pressable>
        );
      })}
      {searched && list.items.length === 0 ? <Notice text={DISCOVERY_LABELS.empty} /> : null}
      {list.nextCursor === null ? null : (
        <Button label={DISCOVERY_LABELS.loadMore} kind="secondary" onPress={() => void browse(list.nextCursor ?? undefined)} />
      )}
    </Screen>
  );
}

const useStyles = themed((c) => ({
  card: { minHeight: TOUCH_HEIGHT, backgroundColor: c.tile, borderRadius: radius.tile, padding: space.medium, gap: space.medium },
  head: { flexDirection: "row", alignItems: "center", gap: space.medium },
  meta: { flex: 1, gap: 2 },
  tag: { backgroundColor: c.tint, borderRadius: radius.round, paddingVertical: 4, paddingHorizontal: space.small },
}));
