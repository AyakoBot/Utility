/**
 * Settings bridge: Server asks Service about v3 plugin settings over Redis pub/sub.
 * Server publishes a request on `settingsBridgeChannel(dev)`; Service answers on
 * `settingsBridgeReplyChannel(dev)` with the same id. Pub/sub ignores the Redis db number,
 * so the channel names carry the environment to keep a local dev Service from answering
 * production requests. Server does every permission check before asking; Service trusts it.
 */
import type { APIEmbed, APIMessageTopLevelComponent } from 'discord-api-types/v10';

export const settingsBridgeChannel = (dev: boolean) =>
 `settings-bridge:${dev ? 'dev' : 'prod'}:request`;
export const settingsBridgeReplyChannel = (dev: boolean) =>
 `settings-bridge:${dev ? 'dev' : 'prod'}:reply`;

export type SettingsBridgeRequest =
 | { id: string; op: 'list'; guildId: string; userId: string }
 | { id: string; op: 'describe'; guildId: string; userId: string; setting: string }
 | {
    id: string;
    op: 'set';
    guildId: string;
    userId: string;
    setting: string;
    rowId: string;
    column: string;
    value: unknown;
   }
 | {
    id: string;
    op: 'check';
    guildId: string;
    userId: string;
    setting: string;
    /** null checks the changes against a new entry of a multi-row plugin. */
    rowId: string | null;
    changes: { column: string; value: unknown }[];
   }
 | { id: string; op: 'create'; guildId: string; userId: string; setting: string }
 | { id: string; op: 'delete'; guildId: string; userId: string; setting: string; rowId: string }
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
    /** The Server waits 15 s for this op. */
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

/** A button's custom_id is `route`, or `route_<choice value>` when the action has choices. */
export interface BridgeBindingGroup {
 setting: string;
 name: string;
 actions: { route: string; label: string; choices?: { label: string; value: string }[] }[];
}

export interface BridgeSent {
 channelId: string;
 messageId: string;
}

/** Dry run of a set of changes: what each column would change from and to. Nothing is written. */
export type BridgeCheck = {
 title: string;
 rowLabel: string | null;
 changes: { column: string; label: string; editor: string; from: unknown; to: unknown }[];
};

export type SettingsBridgeReply =
 | { id: string; ok: true; data: unknown }
 | { id: string; ok: false; status: number; error: string; path?: string };

export interface BridgePluginSummary {
 /** Route segment and Service setting name, e.g. "antispam". */
 setting: string;
 /** Plugin's own name, e.g. "Anti-Spam". */
 name: string;
 title: string;
 description?: string;
 /** Service's SettingsCategory of the plugin's settings command, e.g. "automation". */
 category: string | null;
 multiRow: boolean;
 enabled: boolean;
 /** Rows stored for this server (0 = not set up). */
 rows: number;
 /** The plugin runs on its own bot; null when it runs on the main bot. */
 bot: { key: string; present: boolean } | null;
 dependencies: string[];
 /** Further schemas of the same plugin, e.g. giveaway templates. */
 extras: { setting: string; title: string; enabled: boolean }[];
}

export interface BridgeField {
 column: string;
 editor: string;
 label: string;
 description?: string;
 arity?: 'single' | 'multi';
 options?: { label: string; value: string; description?: string }[];
 channelTypes?: number[];
 required?: boolean;
 secret?: boolean;
 multiline?: boolean;
 ms?: boolean;
 headerToggle?: boolean;
 virtual?: boolean;
 help?: { label: string; text: string };
}

export interface BridgeGroup {
 id: string;
 label: string;
 description?: string;
 fields: BridgeField[];
 actions: { label: string; description?: string }[];
}

export interface BridgeRow {
 id: string;
 label: string;
 summary?: string;
 subtitle?: string;
 /** Column values, JSON-safe. Secret columns are replaced by `true` when set, else null. */
 values: Record<string, unknown>;
 /** Columns hidden by showIf, with the reason text when there is one. */
 hidden: Record<string, string>;
 /** Groups hidden by showIf or unavailable by availableIf, with the reason. */
 hiddenGroups: Record<string, string>;
 footers: Record<string, string>;
 designNames: Record<string, string>;
}

export interface BridgeSchema {
 setting: string;
 title: string;
 description?: string;
 multiRow: boolean;
 groups: BridgeGroup[];
 rows: BridgeRow[];
}
