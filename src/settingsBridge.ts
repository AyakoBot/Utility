import type { APIEmbed, APIMessageTopLevelComponent } from 'discord-api-types/v10';

export const settingsBridgeChannel = (dev: boolean) =>
 `settings-bridge:${dev ? 'dev' : 'prod'}:request`;
export const settingsBridgeReplyChannel = (dev: boolean) =>
 `settings-bridge:${dev ? 'dev' : 'prod'}:reply`;

export type SettingsBridgeRequest =
 | { id: string; op: 'list'; guildId: string; userId: string }
 | {
    id: string;
    op: 'describe';
    guildId: string;
    userId: string;
    setting: string;
    parentId?: string;
   }
 | {
    id: string;
    op: 'set';
    guildId: string;
    userId: string;
    setting: string;
    rowId: string;
    column: string;
    value: unknown;
    parentId?: string;
   }
 | {
    id: string;
    op: 'check';
    guildId: string;
    userId: string;
    setting: string;
    rowId: string | null;
    changes: { column: string; value: unknown }[];
    parentId?: string;
   }
 | {
    id: string;
    op: 'apply';
    guildId: string;
    userId: string;
    setting: string;
    rowId: string;
    changes: { column: string; value: unknown }[];
    parentId?: string;
   }
 | {
    id: string;
    op: 'create';
    guildId: string;
    userId: string;
    setting: string;
    parentId?: string;
   }
 | {
    id: string;
    op: 'delete';
    guildId: string;
    userId: string;
    setting: string;
    rowId: string;
    parentId?: string;
   }
 | { id: string; op: 'design.get'; guildId: string; userId: string; setting: string; rowId: string }
 | {
    id: string;
    op: 'design.set';
    guildId: string;
    userId: string;
    setting: string;
    rowId: string;
    json: BridgeDesignJson | null;
   }
 | {
    id: string;
    op: 'design.usedBy';
    guildId: string;
    userId: string;
    setting: string;
    rowId: string;
   }
 | {
    id: string;
    op: 'design.send';
    guildId: string;
    userId: string;
    setting: string;
    json: BridgeDesignJson;
    content?: string;
    target: BridgeSendTarget;
   }
 | { id: string; op: 'placeholders'; guildId: string; userId: string }
 | { id: string; op: 'bindings'; guildId: string; userId: string };

export type BridgeDesignJson = APIEmbed | APIMessageTopLevelComponent[];

export type BridgeSendTarget =
 | { kind: 'channel'; channelId: string }
 | { kind: 'webhook'; channelId: string; username?: string; avatarUrl?: string }
 | { kind: 'edit'; messageLink: string };

export interface BridgeDesign {
 id: string;
 name: string;
 json: BridgeDesignJson | null;
}

export interface BridgeDesignUse {
 setting: string;
 rowId: string;
 field: string;
}

export interface BridgePlaceholderGroup {
 setting: string;
 name: string;
 placeholders: string[];
 media: string[];
}

export interface BridgeBindingGroup {
 setting: string;
 name: string;
 actions: { route: string; label: string; choices?: { label: string; value: string }[] }[];
}

export interface BridgeSent {
 channelId: string;
 messageId: string;
}

export type BridgeCheck = {
 title: string;
 rowLabel: string | null;
 changes: {
  column: string;
  label: string;
  editor: string;
  from: unknown;
  to: unknown;
  fromLabel?: string;
  toLabel?: string;
  group?: string;
  live?: true;
  writeOnly?: true;
 }[];
};

export interface BridgeFieldRef {
 column: string;
 group: string;
}

export type SettingsBridgeReply =
 | { id: string; ok: true; data: unknown }
 | {
    id: string;
    ok: false;
    status: number;
    error: string;
    path?: string;
    written?: string[];
    fields?: BridgeFieldRef[];
    setting?: string | null;
   };

export interface BridgePluginSummary {
 setting: string;
 name: string;
 title: string;
 description?: string;
 category: string | null;
 multiRow: boolean;
 enabled: boolean;
 rows: number;
 bot: { key: string; name: string; present: boolean; invite: string | null } | null;
 dependencies: string[];
 extras: {
  setting: string;
  title: string;
  description?: string;
  enabled: boolean;
  rows: number;
  parent?: { setting: string; column: string };
 }[];
}

export enum RoleExclusion {
 Everyone = 'everyone',
 Managed = 'managed',
}

export interface BridgeField {
 column: string;
 editor: string;
 label: string;
 description?: string;
 arity?: 'single' | 'multi';
 options?: { label: string; value: string; description?: string }[];
 channelTypes?: number[];
 /** Must be filled before switching on, or can never be cleared. */
 required?: boolean;
 /** A required field is only required while shown; this says when that is. */
 requiredWhen?: string;
 secret?: boolean;
 multiline?: boolean;
 ms?: boolean;
 min?: number;
 max?: number;
 step?: number;
 maxLength?: number;
 headerToggle?: boolean;
 virtual?: boolean;
 writeOnly?: true;
 help?: { label: string; text: string };
 excludedRoles?: RoleExclusion[];
}

export interface BridgeGroup {
 id: string;
 label: string;
 description?: string;
 fields: BridgeField[];
 actions: { label: string; description?: string; setting?: string }[];
}

export enum DashboardActionName {
 ClearTicketToken = 'clear-ticket-token',
 PostTicketPanel = 'post-ticket-panel',
 PostVerificationPanel = 'post-verification-panel',
 TestGreeting = 'test-greeting',
 TicketTierChange = 'ticket-tier-change',
}

export enum DashboardViewName {
 TicketTiers = 'ticket-tiers',
 PayoutCurve = 'payout-curve',
 EconomyLeaderboard = 'economy-leaderboard',
 BoostLeaderboard = 'boost-leaderboard',
 TicketBotInvite = 'ticket-bot-invite',
}

export enum ViewKind {
 Leaderboard = 'leaderboard',
 Series = 'series',
 Link = 'link',
 OrderedList = 'ordered-list',
}

export const viewKinds: Record<DashboardViewName, ViewKind> = {
 [DashboardViewName.TicketTiers]: ViewKind.OrderedList,
 [DashboardViewName.PayoutCurve]: ViewKind.Series,
 [DashboardViewName.EconomyLeaderboard]: ViewKind.Leaderboard,
 [DashboardViewName.BoostLeaderboard]: ViewKind.Leaderboard,
 [DashboardViewName.TicketBotInvite]: ViewKind.Link,
};

export type DashboardActionMarker = {
 group: string;
 name: DashboardActionName;
 label: string;
 description?: string;
 body: Record<string, string>;
};

export type DashboardViewMarker = {
 group: string;
 name: DashboardViewName;
 kind: ViewKind;
 label: string;
 query: Record<string, string>;
};

export type LeaderboardView = {
 title?: string;
 unit: string;
 top: {
  userId: string;
  name: string | null;
  avatarUrl: string | null;
  value: number;
  note?: string;
 }[];
 own: { rank: number; value: number } | null;
};

export type SeriesView = {
 title: string;
 points: number[];
 xLabel?: string;
 yLabel?: string;
 facts?: { label: string; value: string }[];
};

export type LinkView = { url: string };

export type OrderedListRow = {
 id: string;
 title: string;
 subtitle?: string;
 values: Record<string, unknown>;
};

export type OrderedListView = {
 rows: OrderedListRow[];
 fields: BridgeField[];
 action: DashboardActionName;
 body: Record<string, string>;
 canAdd: boolean;
};

export interface BridgeBot {
 id: string;
 name: string | null;
 avatarUrl: string | null;
}

export interface BridgeRow {
 id: string;
 label: string;
 summary?: string;
 subtitle?: string;
 values: Record<string, unknown>;
 hidden: Record<string, string>;
 hiddenGroups: Record<string, string>;
 footers: Record<string, string>;
 designNames: Record<string, string>;
 actions?: DashboardActionMarker[];
 views?: DashboardViewMarker[];
 bots?: Record<string, BridgeBot>;
}

export interface BridgeSchema {
 setting: string;
 title: string;
 description?: string;
 multiRow: boolean;
 groups: BridgeGroup[];
 rows: BridgeRow[];
}
