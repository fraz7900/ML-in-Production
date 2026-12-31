import type { AccountId, ProfileCard } from "@yaarian/shared";
import { useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";

import type { ApiClient } from "../api/client";
import type { Catalog } from "../catalog";
import { messageFor } from "../hooks/useLoader";
import { useResync } from "../hooks/useResync";
import type { SessionScope } from "../sync/sessionScope";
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
import { ProfileScreen, type SessionFriends } from "./ProfileScreen";
import { SaidError } from "../ui/SaidError";
import { radius, space, TOUCH_HEIGHT } from "../ui/theme";
import { themed, useText } from "../ui/useStyles";
import { PROFILE_GONE_TEXT } from "../viewmodel/goneTexts";
import type { SafetyOutbox } from "../viewmodel/safetyOutbox";

/** Filtered browsing only: pick interests and/or languages, then page through the results. */
export function DiscoveryScreen({ api, scope, catalog, own, blockPeer, outbox = null, practice = null, resyncs = 0, friends }: { friends?: SessionFriends; api: ApiClient; scope?: SessionScope | undefined; catalog: Catalog; own: ProfileCard; blockPeer?: (accountId: AccountId) => Promise<"ok" | "failed">; outbox?: SafetyOutbox | null; practice?: PracticeDoor | null; resyncs?: number }) {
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
  /** Cursor at the end of the list currently on screen; a next page is added only if it matches (F-T-052-497, 516). */
  const listCursor = useRef<string | null>(null);

  // Each browse gets a number; changing the filters bumps it so a response for OLD filters is ignored.
  const latest = useRef(createLatestOnly());
  /** People blocked from this screen; late page responses never bring their cards back (F-T-055-157). */
  const blockedIds = useRef(new Set<AccountId>());
  const withoutBlocked = <T extends { items: readonly ProfileCard[] }>(page: T): T => ({
    ...page,
    items: page.items.filter((card) => !blockedIds.current.has(card.accountId)),
  });
  /** The person's own browsing has no answer yet. */
  const browsing = useRef(false);
  /** A refresh arrived while Browse was in flight (or was overtaken by one): make it up when Browse finishes (F-T-052-416, 497). */
  const refreshDue = useRef(false);
  /** Message from the newest Browse that failed while an older read was still out (F-T-052-496). */
  const pendingBrowseError = useRef<string | null>(null);

  const changeFilters = (next: DiscoveryFilters) => {
    latest.current.invalidate();
    browsing.current = false;
    refreshDue.current = false;
    pendingBrowseError.current = null;
    pages.current = 0;
    listCursor.current = null;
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
    pendingBrowseError.current = null;
    try {
      const page = await api.discover(query);
      const isNewest = latest.current.isCurrent(mine);
      if (isNewest) browsing.current = false;
      if (!latest.current.answer(mine)) return;
      pendingBrowseError.current = null;
      if (cursor !== undefined && listCursor.current !== cursor) {
        if (refreshDue.current && !browsing.current && pages.current === 1) {
          refreshDue.current = false;
          void reread().catch(() => undefined);
        }
        return;
      }
      pages.current = cursor === undefined ? 1 : pages.current + 1;
      listCursor.current = page.nextCursor;
      setList((current) => {
        if (cursor !== undefined && current.nextCursor !== cursor) return current;
        return appendPage(cursor === undefined ? EMPTY_DISCOVERY : current, withoutBlocked(page));
      });
      setSearched(true);
      setError(null);
      if (refreshDue.current && !browsing.current && pages.current === 1) {
        refreshDue.current = false;
        void reread().catch(() => undefined);
      }
    } catch (failure) {
      const isNewest = latest.current.isCurrent(mine);
      const shouldReport = latest.current.fail(mine);
      if (isNewest) browsing.current = false;
      if (shouldReport) {
        pendingBrowseError.current = null;
        setError(messageFor(failure));
      } else if (isNewest) {
        pendingBrowseError.current = messageFor(failure);
      }
      if (refreshDue.current && !browsing.current && pages.current === 1) {
        refreshDue.current = false;
        void reread().catch(() => undefined);
      }
    }
  };

  // Read again, but only a list of one page: a longer one is left as the person reads it, until the next search
  // (D-533). While Browse is in flight, remember the refresh and make it up when Browse finishes (F-T-052-416).
  // One counter for the current search filters (Browse tap and resync share `latest`, F-T-052-455).
  const reread = async () => {
    const query = discoveryQuery(filters);
    if (pages.current !== 1 || query === null) return;
    if (browsing.current) {
      refreshDue.current = true;
      return;
    }
    const mine = latest.current.begin();
    try {
      const page = await api.discover(query);
      if (!latest.current.answer(mine)) return;
      if (browsing.current) {
        // Overtaken by an in-flight Browse or Show more: never alter the list underneath it (F-T-052-497).
        refreshDue.current = true;
        return;
      }
      if (pages.current !== 1) return;
      pendingBrowseError.current = null;
      listCursor.current = page.nextCursor;
      setList(appendPage(EMPTY_DISCOVERY, withoutBlocked(page)));
    } catch {
      if (latest.current.fail(mine) && pendingBrowseError.current !== null) {
        setError(pendingBrowseError.current);
        pendingBrowseError.current = null;
      }
    }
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
    // A late 404 always removes that person from the list (F-T-055-106), even while another profile is open,
    // but only closes the open profile if it belongs to the current visit (F-T-052-446, 288).
    setList((current) => ({ ...current, items: current.items.filter((card) => card.accountId !== accountId) }));
    if ((visit !== undefined && visit !== visitSeq.current) || shown.current?.accountId !== accountId) return;
    visitSeq.current += 1;
    setSelected(null);
    setGone(true);
  };

  const profileBlocked = (accountId: AccountId, visit?: number) => {
    blockedIds.current.add(accountId);
    setList((current) => ({ ...current, items: current.items.filter((card) => card.accountId !== accountId) }));
    if ((visit !== undefined && visit !== visitSeq.current) || shown.current?.accountId !== accountId) return;
    closeProfile();
  };

  if (selected !== null) {
    const visit = visitSeq.current;
    return <ProfileScreen key={visit} api={api} scope={scope} resyncs={resyncs} onGone={(accountId) => profileGone(accountId, visit)} onBlocked={() => profileBlocked(selected.accountId, visit)} profile={selected} own={own} onBack={closeProfile} outbox={outbox} practice={practice} {...(friends === undefined ? {} : { friends })} {...(blockPeer === undefined ? {} : { blockPeer })} />;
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
